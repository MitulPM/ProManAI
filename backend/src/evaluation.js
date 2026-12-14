// The evaluation pipeline (brief section 10). Separate from the live interview: it reads the finished
// transcript, asks the strong model for a rubric report, and puts the result through the guard.
//
// Guarantees this module owns:
//   never a blank report - a failure is stored as failed with a reason and is retryable
//   attempts capped per interview, so a failing model is not retried forever
//   the overall score is recomputed by the guard, never taken from the model
//   quotes that the candidate did not say are stripped by the guard
//   evaluation data carries a delete_after date (30 days by default) and is purged on read
import { randomUUID } from 'node:crypto'
import { fail } from './http.js'
import { RUBRIC_VERSION } from './ai/evaluator.js'

export function makeEvaluations(ctx) {
  const { store, cfg, ai, guard, lib } = ctx
  const now = () => ctx.now()
  const iso = (ms) => new Date(ms).toISOString()

  const publicEvaluation = (e) => ({
    id: e.id,
    session_id: e.session_id,
    status: e.status,
    attempts: e.attempts,
    attempts_remaining: Math.max(0, cfg.evaluationMaxAttempts - e.attempts),
    retryable: e.status !== 'ready' && e.attempts < cfg.evaluationMaxAttempts,
    failure: e.failure || null,
    report: e.status === 'ready' ? e.report : null,
    rubric_version: e.rubric_version,
    model: e.model,
    created_at: e.created_at,
    delete_after: e.delete_after,
  })

  async function load(user, sessionId) {
    const session = await store.getSession(sessionId)
    if (!session || session.user_id !== user.id) return null
    return session
  }

  async function purge() {
    try { await store.purgeExpired(now()) } catch (e) { console.warn('purge failed', e.message) }
  }

  async function run(e, { session, answers, competencies }) {
    try {
      const raw = await ai.evaluator.evaluate({
        competencies,
        answers,
        focusArea: session.focus_area,
        level: session.level,
        transcript: null,
      })
      const checked = guard.checkFeedback(raw, { competencies, answers })
      if (!checked.ok) {
        e.status = 'failed'
        e.failure = { reason: checked.reason, retryable: true, at: iso(now()), note: 'The evaluator output did not pass the output guard, so none of it is shown.' }
      } else {
        e.status = 'ready'
        e.failure = null
        e.report = checked.feedback
        e.model = checked.feedback.model
      }
    } catch (err) {
      e.status = 'failed'
      e.failure = { reason: err.code || 'evaluator_error', retryable: err.retryable !== false, message: String(err.message || '').slice(0, 200), at: iso(now()) }
    }
    await store.updateEvaluation(e)
    return e
  }

  // Start, retry, or return the existing evaluation. Idempotent: a ready report is never regenerated.
  async function start({ user, sessionId }) {
    const session = await load(user, sessionId)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    if (session.status === 'in_progress') return { error: fail(409, 'not_finished', 'End the interview before asking for its evaluation.') }

    const turns = await store.listTurns(session.id)
    const answers = turns.filter((t) => t.role === 'candidate' && t.submitted && String(t.text || '').trim()).map((t) => t.text)
    const competencies = lib.categories[session.focus_area]?.competencies || []
    if (!answers.length) return { error: fail(422, 'no_answers', 'There is nothing to evaluate: this interview has no submitted answers.') }

    await purge()
    let e = await store.getEvaluationBySession(session.id)
    if (e?.status === 'ready') return { evaluation: publicEvaluation(e), reused: true }
    if (e && e.attempts >= cfg.evaluationMaxAttempts) {
      return { error: fail(429, 'too_many_attempts', `This interview has used its ${cfg.evaluationMaxAttempts} evaluation attempts.`) }
    }
    if (!e) {
      e = {
        id: `e-${randomUUID()}`, session_id: session.id, status: 'pending', attempts: 0,
        rubric_version: RUBRIC_VERSION, model: null, report: null, failure: null,
        created_at: iso(now()), delete_after: iso(now() + cfg.evaluationRetentionDays * 86_400_000),
      }
      await store.createEvaluation(e)
    }
    e.attempts += 1
    e.status = 'pending'
    e.delete_after = iso(now() + cfg.evaluationRetentionDays * 86_400_000) // each attempt refreshes retention
    await store.updateEvaluation(e)
    await run(e, { session, answers, competencies })
    return { evaluation: publicEvaluation(e), reused: false }
  }

  async function get({ user, sessionId }) {
    const session = await load(user, sessionId)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    await purge()
    const e = await store.getEvaluationBySession(session.id)
    if (!e) return { evaluation: null, status: 'none', session_id: session.id, session_status: session.status }
    return { evaluation: publicEvaluation(e), status: e.status, session_id: session.id, session_status: session.status }
  }

  async function report({ user, sessionId }) {
    const session = await load(user, sessionId)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    await purge()
    const e = await store.getEvaluationBySession(session.id)
    const turns = await store.listTurns(session.id)
    return {
      session: {
        id: session.id, status: session.status, focus_area: session.focus_area,
        focus_area_label: lib.categories[session.focus_area]?.label || session.focus_area,
        level: session.level, industry: session.industry, difficulty: session.difficulty,
        created_at: session.created_at, ended_at: session.ended_at, end_reason: session.end_reason,
        questions_asked: session.questions_asked.length, follow_ups_used: session.follow_ups_used,
      },
      evaluation: e ? publicEvaluation(e) : { status: 'none' },
      transcript: turns.map((t) => ({ turn_no: t.turn_no, role: t.role, question_id: t.question_id, text: t.text, skipped: !!t.skipped, submitted: t.submitted !== false, is_follow_up: !!t.is_follow_up })),
    }
  }

  return { start, get, report, purge, publicEvaluation }
}
