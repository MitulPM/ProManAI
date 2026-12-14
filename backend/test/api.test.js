// End-to-end tests for the backend: every rule the brief gives the engine is exercised here.
// Run with: npm run test:backend   (node --test backend/test/api.test.js)
import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.js'
import { makeAI } from '../src/ai/index.js'
import { makeMemoryStore } from '../src/store/memory.js'
import { makePostgresStore } from '../src/store/postgres.js'

const stubConfig = { asr: { provider: 'stub' }, llm: { provider: 'stub' }, tts: { provider: 'stub' }, evaluator: { provider: 'stub' } }
const GOOD_ANSWER = 'I would start by defining the metric and its denominator, then cut the drop by platform, channel, new against returning users, and release timing. That separates a mix shift from a real behaviour change, and then I would find the funnel step where it starts and watch a guardrail metric while fixing it.'
const SHORT_ANSWER = 'I would look at the data first.'

async function boot(overrides = {}) {
  const clock = { t: Date.parse('2026-12-14T10:00:00.000Z') }
  const store = makeMemoryStore({})
  await store.ready()
  const ai = makeAI(stubConfig)
  const app = await createApp({
    env: { NODE_ENV: 'test' },
    store,
    ai,
    now: () => clock.t,
    config: { env: 'test', questionsSource: 'markdown', ...(overrides.config || {}) },
  })
  const call = async (method, path, { token, body } = {}) =>
    app.handle({ method, path, headers: token ? { authorization: `Bearer ${token}` } : {}, body: body === undefined ? '' : JSON.stringify(body) })
  const identity = async () => (await call('POST', '/api/v1/identity')).body
  return { app, store, ai, clock, call, identity }
}

test('health and libraries describe what the service runs', async () => {
  const { call } = await boot()
  const health = await call('GET', '/api/v1/health')
  assert.equal(health.status, 200)
  assert.equal(health.body.ok, true)
  assert.equal(health.body.store, 'memory')
  assert.equal(health.body.rules.interview_minutes, 20)
  assert.equal(health.body.rules.follow_ups_per_session, 5)
  assert.equal(health.body.models.evaluator.real, false)
  assert.equal(health.body.questions.total, 30)

  const libs = await call('GET', '/api/v1/libraries')
  assert.equal(libs.body.levels.length, 2)
  assert.equal(libs.body.focus_areas.length, 5)
  assert.equal(libs.body.industries.length, 10)

  const questions = await call('GET', '/api/v1/questions?focus_area=metrics&difficulty=easy&level=APM&industry=fintech')
  assert.ok(questions.body.count >= 1)
  assert.ok(questions.body.questions.every((q) => q.id && q.text && q.focus_area === 'metrics'))
  assert.ok(questions.body.questions[0].text.includes('Northwind Pay'), 'template filled from the industry')
})

test('identity is required for interview calls', async () => {
  const { call } = await boot()
  const denied = await call('POST', '/api/v1/sessions', { body: { level: 'APM', focus_area: 'metrics' } })
  assert.equal(denied.status, 401)
  assert.equal(denied.body.error.code, 'identity_required')
})

test('a full interview runs start to report to plan', async () => {
  const { call, identity } = await boot()
  const { token } = await identity()

  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', industry: 'fintech', focus_area: 'metrics' } })
  assert.equal(start.status, 200)
  const sessionId = start.body.session.id
  assert.equal(start.body.session.status, 'in_progress')
  assert.equal(start.body.session.difficulty, 'easy', 'APM defaults to easy')
  assert.equal(start.body.session.timer_remaining_ms, 1_200_000)
  assert.ok(start.body.question.id, 'the first question carries an id')
  assert.ok(start.body.turn.id, 'the question is stored as a turn')

  const answered = await call('POST', `/api/v1/sessions/${sessionId}/answers`, { token, body: { question_id: start.body.question.id, text: GOOD_ANSWER } })
  assert.equal(answered.status, 200)
  assert.equal(answered.body.answer.submitted, true)
  assert.ok(answered.body.next_question.id)

  const ended = await call('POST', `/api/v1/sessions/${sessionId}/end`, { token, body: {} })
  assert.equal(ended.body.session.status, 'completed')
  assert.equal(ended.body.session.end_reason, 'user_ended')
  const closing = ended.body.turns.at(-1)
  assert.equal(closing.role, 'interviewer')
  assert.match(closing.text, /feedback report/)

  const evaluation = await call('POST', `/api/v1/sessions/${sessionId}/evaluation`, { token })
  assert.equal(evaluation.status, 200)
  assert.equal(evaluation.body.evaluation.status, 'ready')
  const report = evaluation.body.evaluation.report
  assert.equal(report.competency_scores.length, 5)
  const mean = report.competency_scores.reduce((n, c) => n + c.score, 0) / 5
  assert.equal(report.overall_score, Math.round(mean * 10) / 10, 'overall is the mean of the competencies')

  const again = await call('POST', `/api/v1/sessions/${sessionId}/evaluation`, { token })
  assert.equal(again.body.reused, true, 'a ready report is never regenerated')

  const reportView = await call('GET', `/api/v1/sessions/${sessionId}/report`, { token })
  assert.ok(reportView.body.transcript.length >= 4)
  assert.equal(reportView.body.evaluation.status, 'ready')

  const plan = await call('POST', '/api/v1/plans', { token, body: { session_id: sessionId, hours_per_week: 4, weeks: 4 } })
  assert.equal(plan.status, 200)
  assert.equal(plan.body.plan.items.length, 4)
  assert.equal(plan.body.plan.progress_percent, 0)

  const patched = await call('PATCH', `/api/v1/plans/${plan.body.plan.id}`, { token, body: { items: [{ week: 1, done: true }] } })
  assert.equal(patched.body.plan.progress_percent, 25)

  const progress = await call('GET', '/api/v1/progress', { token })
  assert.equal(progress.body.interviews_taken, 1)
  assert.equal(progress.body.interviews_scored, 1)
  assert.equal(progress.body.competencies.length, 5)
  assert.equal(progress.body.retention_days, 30)
})

test('one active interview per user, refused not queued', async () => {
  const { call, identity } = await boot()
  const { token } = await identity()
  await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', focus_area: 'metrics' } })
  const second = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', focus_area: 'metrics' } })
  assert.equal(second.status, 409)
  assert.equal(second.body.error.code, 'already_running')
})

test('five follow-ups per session, then only new questions', async () => {
  const { call, identity } = await boot()
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'PM', industry: 'saas', focus_area: 'product-sense' } })
  const sessionId = start.body.session.id
  let questionId = start.body.question.id
  let followUps = 0
  for (let i = 0; i < 14; i++) {
    const res = await call('POST', `/api/v1/sessions/${sessionId}/answers`, { token, body: { question_id: questionId, text: SHORT_ANSWER } })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    if (res.body.decision.action === 'follow_up') followUps += 1
    questionId = res.body.next_question.id
    if (!questionId) break
  }
  assert.equal(followUps, 5, 'exactly five follow-ups across the session')
  const session = await call('GET', `/api/v1/sessions/${sessionId}`, { token })
  assert.equal(session.body.session.follow_ups_used, 5)
  assert.equal(session.body.session.follow_ups_remaining, 0)
})

test('two skips, then no_skips', async () => {
  const { call, identity } = await boot()
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', focus_area: 'execution' } })
  const sessionId = start.body.session.id
  const first = await call('POST', `/api/v1/sessions/${sessionId}/skip`, { token })
  assert.equal(first.status, 200)
  assert.equal(first.body.skips_remaining, 1)
  const second = await call('POST', `/api/v1/sessions/${sessionId}/skip`, { token })
  assert.equal(second.body.skips_remaining, 0)
  const third = await call('POST', `/api/v1/sessions/${sessionId}/skip`, { token })
  assert.equal(third.status, 409)
  assert.equal(third.body.error.code, 'no_skips')
})

test('the clock is charged server-side, capped per gap, and ends at twenty minutes', async () => {
  const { call, identity, clock } = await boot()
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', focus_area: 'strategy' } })
  const sessionId = start.body.session.id

  clock.t += 10_000
  const beat = await call('POST', `/api/v1/sessions/${sessionId}/heartbeat`, { token })
  assert.equal(beat.body.timer_remaining_ms, 1_190_000)

  // A single long gap only charges the cap, so a sleeping client cannot lose the whole interview at once.
  clock.t += 60_000
  const capped = await call('POST', `/api/v1/sessions/${sessionId}/heartbeat`, { token })
  assert.equal(capped.body.timer_remaining_ms, 1_160_000, 'a 60 second gap charges only the 30 second cap')

  for (let i = 0; i < 40; i++) {
    clock.t += 30_000
    await call('POST', `/api/v1/sessions/${sessionId}/heartbeat`, { token })
  }
  const after = await call('GET', `/api/v1/sessions/${sessionId}`, { token })
  assert.equal(after.body.session.status, 'completed')
  assert.equal(after.body.session.end_reason, 'time_up')
  assert.equal(after.body.session.timer_remaining_ms, 0)
})

test('a two minute drop ends the session and keeps the completed turns', async () => {
  const { call, identity, clock } = await boot()
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', focus_area: 'behavioral' } })
  const sessionId = start.body.session.id
  await call('POST', `/api/v1/sessions/${sessionId}/answers`, { token, body: { question_id: start.body.question.id, text: GOOD_ANSWER } })

  clock.t += 3 * 60_000
  const resumed = await call('POST', `/api/v1/sessions/${sessionId}/resume`, { token })
  assert.equal(resumed.body.session.status, 'completed')
  assert.equal(resumed.body.session.end_reason, 'dropped')
  assert.equal(resumed.body.dropped, true)
  assert.ok(resumed.body.turns.some((t) => t.role === 'candidate' && t.submitted), 'the answer survived the drop')
})

test('another identity cannot see or touch a session', async () => {
  const { call, identity } = await boot()
  const a = await identity()
  const b = await identity()
  const start = await call('POST', '/api/v1/sessions', { token: a.token, body: { level: 'APM', focus_area: 'metrics' } })
  const sessionId = start.body.session.id
  for (const [method, path] of [['GET', `/api/v1/sessions/${sessionId}`], ['POST', `/api/v1/sessions/${sessionId}/heartbeat`], ['DELETE', `/api/v1/sessions/${sessionId}`]]) {
    const out = await call(method, path, { token: b.token })
    assert.equal(out.status, 404, `${method} ${path} must look like it does not exist`)
  }
})

test('a report that fails the guard is retryable and never blank', async () => {
  const { call, identity, ai } = await boot()
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', focus_area: 'metrics' } })
  const sessionId = start.body.session.id
  await call('POST', `/api/v1/sessions/${sessionId}/answers`, { token, body: { question_id: start.body.question.id, text: GOOD_ANSWER } })
  await call('POST', `/api/v1/sessions/${sessionId}/end`, { token })

  const realEvaluate = ai.evaluator.evaluate
  ai.evaluator.evaluate = async ({ competencies }) => ({
    competency_scores: competencies.map((name) => ({ name, score: 4, explanation: 'As an AI language model I cannot say. Evidence: "a quote the candidate never said at all"' })),
    strengths: ['Here is a model answer you can copy.'], improvement_areas: ['x'], suggestions: ['y'], model: 'bad-model',
  })
  const failed = await call('POST', `/api/v1/sessions/${sessionId}/evaluation`, { token })
  assert.equal(failed.body.evaluation.status, 'failed')
  assert.equal(failed.body.evaluation.report, null, 'nothing from a rejected report is shown')
  assert.equal(failed.body.evaluation.failure.reason, 'prompt_leak')
  assert.equal(failed.body.evaluation.retryable, true)

  const status = await call('GET', `/api/v1/sessions/${sessionId}/evaluation`, { token })
  assert.equal(status.body.status, 'failed')

  ai.evaluator.evaluate = realEvaluate
  const retried = await call('POST', `/api/v1/sessions/${sessionId}/evaluation`, { token })
  assert.equal(retried.body.evaluation.status, 'ready')
  assert.equal(retried.body.evaluation.attempts, 2)
})

test('invented quotes are stripped, real ones kept', async () => {
  const { call, identity, ai } = await boot()
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', focus_area: 'metrics' } })
  const sessionId = start.body.session.id
  await call('POST', `/api/v1/sessions/${sessionId}/answers`, { token, body: { question_id: start.body.question.id, text: GOOD_ANSWER } })
  await call('POST', `/api/v1/sessions/${sessionId}/end`, { token })
  ai.evaluator.evaluate = async ({ competencies }) => ({
    competency_scores: competencies.map((name) => ({ name, score: 3.5, explanation: `Solid. Evidence: "a sentence the candidate never actually said in this interview" and "${GOOD_ANSWER.slice(0, 60)}"` })),
    strengths: ['ok'], improvement_areas: ['Metric selection'], suggestions: ['ok'], model: 'test-model',
  })
  const out = await call('POST', `/api/v1/sessions/${sessionId}/evaluation`, { token })
  const explanation = out.body.evaluation.report.competency_scores[0].explanation
  assert.ok(!explanation.includes('never actually said'), 'the invented quote is gone')
  assert.ok(explanation.includes('defining the metric'), 'the real quote stays')
})

test('evaluation attempts are capped', async () => {
  const { call, identity, ai } = await boot({ config: { evaluationMaxAttempts: 2 } })
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', focus_area: 'metrics' } })
  const sessionId = start.body.session.id
  await call('POST', `/api/v1/sessions/${sessionId}/answers`, { token, body: { question_id: start.body.question.id, text: GOOD_ANSWER } })
  await call('POST', `/api/v1/sessions/${sessionId}/end`, { token })
  ai.evaluator.evaluate = async () => { throw Object.assign(new Error('model down'), { code: 'evaluator_failed', retryable: true }) }
  const one = await call('POST', `/api/v1/sessions/${sessionId}/evaluation`, { token })
  assert.equal(one.body.evaluation.status, 'failed')
  assert.equal(one.body.evaluation.failure.reason, 'evaluator_failed')
  const two = await call('POST', `/api/v1/sessions/${sessionId}/evaluation`, { token })
  assert.equal(two.body.evaluation.attempts, 2)
  const three = await call('POST', `/api/v1/sessions/${sessionId}/evaluation`, { token })
  assert.equal(three.status, 429)
  assert.equal(three.body.error.code, 'too_many_attempts')
})

test('an interview with no submitted answers has nothing to evaluate', async () => {
  const { call, identity } = await boot()
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', focus_area: 'metrics' } })
  const sessionId = start.body.session.id
  await call('POST', `/api/v1/sessions/${sessionId}/end`, { token })
  const out = await call('POST', `/api/v1/sessions/${sessionId}/evaluation`, { token })
  assert.equal(out.status, 422)
  assert.equal(out.body.error.code, 'no_answers')
})

test('evaluation data is purged after its retention window', async () => {
  const { call, identity, clock } = await boot({ config: { evaluationRetentionDays: 1 } })
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', focus_area: 'metrics' } })
  const sessionId = start.body.session.id
  await call('POST', `/api/v1/sessions/${sessionId}/answers`, { token, body: { question_id: start.body.question.id, text: GOOD_ANSWER } })
  await call('POST', `/api/v1/sessions/${sessionId}/end`, { token })
  const made = await call('POST', `/api/v1/sessions/${sessionId}/evaluation`, { token })
  assert.equal(made.body.evaluation.status, 'ready')
  clock.t += 25 * 60 * 60 * 1000
  const after = await call('GET', `/api/v1/sessions/${sessionId}/evaluation`, { token })
  assert.equal(after.body.evaluation, null, 'the evaluation is gone after the retention window')
})

test('TURN_END stores the turn boundary and works with no transcript at all', async () => {
  const { call, identity } = await boot()
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'PM', industry: 'travel', focus_area: 'product-sense' } })
  const sessionId = start.body.session.id
  const out = await call('POST', `/api/v1/sessions/${sessionId}/turns/end`, {
    token,
    body: {
      event: 'TURN_END', question_id: start.body.question.id, turn_id: 5,
      silence_duration_ms: 3000, audio_end_timestamp_ms: 46000,
      audio: { started_at_ms: 34000, ended_at_ms: 46000, bytes: 24000, mime: 'audio/webm' },
    },
  })
  assert.equal(out.status, 200, JSON.stringify(out.body))
  assert.equal(out.body.answer.silence_duration_ms, 3000)
  assert.equal(out.body.answer.ended_at_ms, 46000)
  assert.equal(out.body.answer.synthetic_transcript, true, 'the stub says so plainly')
  assert.ok(out.body.answer.text.length > 100)
  const view = await call('GET', `/api/v1/sessions/${sessionId}`, { token })
  assert.ok(view.body.turns.length >= 3)
})

test('TURN_END with only the silence boundary still produces a turn', async () => {
  const { call, identity } = await boot()
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', industry: 'edtech', focus_area: 'behavioral' } })
  const out = await call('POST', `/api/v1/sessions/${start.body.session.id}/turns/end`, {
    token,
    body: { event: 'TURN_END', question_id: start.body.question.id, turn_id: 2, silence_duration_ms: 2800, audio_end_timestamp_ms: 61000 },
  })
  assert.equal(out.status, 200, JSON.stringify(out.body))
  assert.equal(out.body.answer.silence_duration_ms, 2800)
  assert.ok(out.body.next_question.text.length > 10)
})

test('a bad TURN_END event is refused', async () => {
  const { call, identity } = await boot()
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', focus_area: 'metrics' } })
  const out = await call('POST', `/api/v1/sessions/${start.body.session.id}/turns/end`, { token, body: { event: 'SOMETHING_ELSE' } })
  assert.equal(out.status, 400)
  assert.equal(out.body.error.code, 'bad_event')
})

test('answering the wrong question, or twice, is refused', async () => {
  const { call, identity } = await boot()
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', focus_area: 'metrics' } })
  const sessionId = start.body.session.id
  const wrong = await call('POST', `/api/v1/sessions/${sessionId}/answers`, { token, body: { question_id: 'not-the-open-one', text: GOOD_ANSWER } })
  assert.equal(wrong.status, 409)
  assert.equal(wrong.body.error.code, 'out_of_order')
  await call('POST', `/api/v1/sessions/${sessionId}/answers`, { token, body: { question_id: start.body.question.id, text: GOOD_ANSWER } })
  const twice = await call('POST', `/api/v1/sessions/${sessionId}/answers`, { token, body: { question_id: start.body.question.id, text: GOOD_ANSWER } })
  assert.equal(twice.status, 409)
})

test('drafts autosave against the open question', async () => {
  const { call, identity } = await boot()
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', focus_area: 'metrics' } })
  const sessionId = start.body.session.id
  const saved = await call('POST', `/api/v1/sessions/${sessionId}/draft`, { token, body: { text: 'half an answer' } })
  assert.equal(saved.body.saved, true)
  const resumed = await call('POST', `/api/v1/sessions/${sessionId}/resume`, { token })
  assert.equal(resumed.body.draft.text, 'half an answer')
})

test('speech returns text with the stub and never pretends to have audio', async () => {
  const { call, identity } = await boot()
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', focus_area: 'metrics' } })
  const out = await call('POST', `/api/v1/sessions/${start.body.session.id}/speech`, { token, body: { text: 'Tell me about your last launch.' } })
  assert.equal(out.status, 200)
  assert.equal(out.body.audio_base64, null)
  assert.ok(out.body.duration_ms_estimate > 0)
})

test('bad JSON, unknown routes and wrong methods answer in the documented shape', async () => {
  const { app } = await boot()
  const bad = await app.handle({ method: 'POST', path: '/api/v1/identity', headers: {}, body: '{not json' })
  assert.equal(bad.status, 400)
  assert.equal(bad.body.error.code, 'bad_json')
  const missing = await app.handle({ method: 'GET', path: '/api/v1/nope', headers: {} })
  assert.equal(missing.status, 404)
  const wrong = await app.handle({ method: 'PUT', path: '/api/v1/sessions', headers: {} })
  assert.equal(wrong.status, 405)
})

test('the postgres store issues the same operations as the memory store', async () => {
  // Exercised against a fake client: what matters here is the SQL and its parameters. Only a live Neon
  // database can prove the queries run, and that needs an account this build does not have.
  const seen = []
  const query = async (text, params = []) => { seen.push([text.replace(/\s+/g, ' ').trim(), params]); return { rows: [], rowCount: 0 } }
  const store = makePostgresStore({ databaseUrl: 'postgres://fake', store: 'postgres' }, { query })
  await store.ready()
  assert.ok(seen.some(([sql]) => sql.startsWith('CREATE TABLE IF NOT EXISTS sessions')), 'schema applied')

  await store.createUser({ id: 'u1', kind: 'anonymous', created_at: '2026-12-14T10:00:00.000Z' })
  await store.createToken('tok', 'u1')
  await store.createSession({ id: 's1', user_id: 'u1', status: 'in_progress', created_at: '2026-12-14T10:00:00.000Z', timer_remaining_ms: 1 })
  await store.updateSession({ id: 's1', user_id: 'u1', status: 'completed', created_at: '2026-12-14T10:00:00.000Z' })
  await store.addTurn({ id: 't1', session_id: 's1', turn_no: 1, role: 'interviewer', text: 'hi' })
  await store.createEvaluation({ id: 'e1', session_id: 's1', status: 'pending', delete_after: '2027-01-13T00:00:00.000Z' })
  await store.purgeExpired(Date.parse('2027-02-01T00:00:00.000Z'))

  const sqls = seen.map(([sql]) => sql)
  assert.ok(sqls.some((s) => s.startsWith('INSERT INTO sessions')))
  assert.ok(sqls.some((s) => s.startsWith('UPDATE sessions SET status=')))
  assert.ok(sqls.some((s) => s.startsWith('INSERT INTO turns')))
  assert.ok(sqls.some((s) => s.startsWith('DELETE FROM evaluations WHERE delete_after')))
  const evalInsert = seen.find(([sql]) => sql.startsWith('INSERT INTO evaluations'))
  assert.equal(evalInsert[1][3], '2027-01-13T00:00:00.000Z', 'delete_after is stored as a timestamp')
})
