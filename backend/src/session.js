// The session engine: the one place that owns the clock, the question order, the follow-up quota,
// the skips and the end of an interview. Clients display; they never decide.
//
// Rules enforced here (brief section 5):
//   one active interview per user, refused not queued
//   server-side clock charged on every call, capped per gap, so a closed tab cannot freeze it
//   a gap longer than dropAfterMs ends the session as dropped, keeping completed turns
//   20 minutes total, closing line appended, end reason recorded
//   five follow-ups per session, two skips, answers capped, session content capped
//   every question passes the output guard before it is served
import { randomUUID, createHash } from 'node:crypto'
import { fail, ok, created } from './http.js'
import { objectKey, extensionFor } from './storage/index.js'
import { fillTemplate, selectQuestion, difficultiesFor, nearestDifficulty } from './questions/index.js'

const TURN_PAD = 600 // bytes of overhead per stored turn, so the size cap counts structure too

export function makeSessions(ctx) {
  const { store, cfg, ai, guard, lib, storage } = ctx
  const now = () => ctx.now()
  const iso = (ms) => new Date(ms).toISOString()
  const newId = (p) => `${p}-${randomUUID()}`

  const focusArea = (id) => lib.categories[id]
  const industryById = (id) => lib.industries.find((i) => i.id === id) || null
  const closingLine = lib.closing_line
  const wrapUp = lib.wrap_up_question

  const bytesOf = (turns) => turns.reduce((n, t) => n + String(t.text || '').length + TURN_PAD, 0)

  const publicSession = (s) => ({
    id: s.id,
    status: s.status,
    level: s.level,
    industry: s.industry,
    focus_area: s.focus_area,
    focus_area_label: focusArea(s.focus_area)?.label || s.focus_area,
    difficulty: s.difficulty,
    time_limit_ms: s.time_limit_ms,
    timer_remaining_ms: s.timer_remaining_ms,
    follow_ups_used: s.follow_ups_used,
    follow_ups_remaining: Math.max(0, cfg.maxFollowUps - s.follow_ups_used),
    skips_used: s.skips_used,
    skips_remaining: Math.max(0, cfg.maxSkips - s.skips_used),
    questions_asked: s.questions_asked.length,
    current_question_id: s.current_question_id,
    current_turn_id: s.current_turn_id,
    end_reason: s.end_reason,
    created_at: s.created_at,
    ended_at: s.ended_at || null,
    draft: s.draft || null,
  })

  // ---------- clock ----------
  async function finish(session, reason, at) {
    if (session.status !== 'in_progress') return session
    session.status = 'completed'
    session.end_reason = reason
    session.ended_at = iso(at)
    session.last_tick = at
    // An answer still being worked on is kept, but marked unsubmitted so it is never scored.
    const turns = await store.listTurns(session.id)
    const last = turns.at(-1)
    if (session.draft?.text && last && last.role === 'interviewer' && last.id === session.current_turn_id) {
      await store.addTurn({
        id: newId('t'), session_id: session.id, turn_no: last.turn_no + 1, role: 'candidate',
        question_id: last.question_id, text: session.draft.text, submitted: false, skipped: false,
        created_at: iso(at),
      })
    }
    session.draft = null
    const all = await store.listTurns(session.id)
    if (!all.some((t) => t.role === 'interviewer' && t.text === closingLine)) {
      await store.addTurn({
        id: newId('t'), session_id: session.id, turn_no: (all.at(-1)?.turn_no || 0) + 1, role: 'interviewer',
        question_id: null, text: closingLine, submitted: false, skipped: false, closing: true, created_at: iso(at),
      })
    }
    session.current_turn_id = null
    session.current_question_id = null
    session.content_bytes = bytesOf(await store.listTurns(session.id))
    await store.updateSession(session)
    return session
  }

  // Charges elapsed time. A long gap ends the session as dropped instead of silently eating the clock.
  async function charge(session, at = now()) {
    if (session.status !== 'in_progress') return session
    const gap = Math.max(0, at - session.last_tick)
    if (gap > cfg.dropAfterMs) return finish(session, 'dropped', at)
    session.timer_remaining_ms = Math.max(0, session.timer_remaining_ms - Math.min(gap, cfg.maxGapMs))
    session.last_tick = at
    if (session.timer_remaining_ms === 0) return finish(session, 'time_up', at)
    await store.updateSession(session)
    return session
  }

  // ---------- questions ----------
  async function askQuestion(session, at, { isFollowUp = false, text = null, questionId = null } = {}) {
    const turns = await store.listTurns(session.id)
    const turnNo = (turns.at(-1)?.turn_no || 0) + 1
    const source = questionId ? lib.byId.get(questionId) : null
    const turn = {
      id: newId('t'), session_id: session.id, turn_no: turnNo, role: 'interviewer',
      question_id: questionId, text, is_follow_up: isFollowUp, submitted: false, skipped: false,
      category_label: source?.sheet_competency || (source ? focusArea(source.category)?.label : null) || null,
      started_at_ms: 0, created_at: iso(at),
    }
    await store.addTurn(turn)
    session.current_turn_id = turn.id
    session.current_question_id = questionId
    session.last_tick = at
    await store.updateSession(session)
    return turn
  }

  // Picks the next unasked question and puts it through the guard. A rejected question is never shown.
  async function nextQuestionTurn(session, at) {
    const industry = industryById(session.industry)
    for (let attempt = 0; attempt < lib.questions.length; attempt++) {
      const q = selectQuestion(lib, {
        category: session.focus_area,
        difficulty: session.difficulty,
        level: session.level,
        askedIds: session.questions_asked,
        seed: session.id,
        industryValue: session.industry_value || null,
      })
      if (!q) break
      session.questions_asked.push(q.id)
      const checked = guard.checkQuestion(fillTemplate(q.text, industry))
      if (!checked.ok) { console.warn(`guard rejected question ${q.id}: ${checked.reason}`); continue }
      session.question_meta = { ...(session.question_meta || {}), [q.id]: { follow_ups_allowed: q.follow_ups, follow_ups_used: 0, time_limit_s: q.time_limit_s } }
      const turn = await askQuestion(session, at, { text: checked.text, questionId: q.id })
      return { turn, question: { id: q.id, text: checked.text, difficulty: q.difficulty, time_limit_s: q.time_limit_s, follow_ups_allowed: q.follow_ups } }
    }
    // Nothing left: wrap up rather than repeat or invent a question.
    const checked = guard.checkQuestion(wrapUp)
    const text = checked.ok ? checked.text : wrapUp
    const turn = await askQuestion(session, at, { text, questionId: null })
    return { turn, question: { id: null, text, difficulty: session.difficulty, time_limit_s: null, follow_ups_allowed: 0 } }
  }

  // ---------- public operations ----------
  async function start({ user, body = {} }) {
    const active = await store.findActiveSession(user.id)
    if (active) return { error: fail(409, 'already_running', 'You already have an interview in progress. Resume or end it before starting another.', true) }

    const level = String(body.level || '').toUpperCase()
    if (!lib.levels.some((l) => l.id === level)) return { error: fail(400, 'invalid_input', `level must be one of: ${lib.levels.map((l) => l.id).join(', ')}`) }
    const focus = String(body.focus_area || body.category || '')
    if (!focusArea(focus)) return { error: fail(400, 'invalid_input', `focus_area must be one of: ${Object.keys(lib.categories).join(', ')}`) }
    const industryId = String(body.industry || lib.industries[0]?.id || '')
    const industry = industryById(industryId)
    if (!industry) return { error: fail(400, 'invalid_input', `industry must be one of: ${lib.industries.map((i) => i.id).join(', ')}`) }
    const requested = body.difficulty ? String(body.difficulty) : ''
    if (requested && !lib.difficulties.includes(requested)) return { error: fail(400, 'invalid_input', `difficulty must be one of: ${lib.difficulties.join(', ')}`) }
    // How setup choices map to difficulty is still an open decision (brief 13.5); this is the documented default.
    // If the library has nothing at that level for the chosen focus area, the nearest level is used and recorded.
    const wantedDifficulty = requested || lib.difficulty_defaults[level] || 'medium'
    const difficulty = nearestDifficulty(difficultiesFor(lib, focus), wantedDifficulty)

    const at = now()
    const session = {
      id: newId('s'), user_id: user.id, level, industry: industryId, focus_area: focus, difficulty,
      difficulty_source: requested ? 'requested' : 'level_default',
      difficulty_requested: wantedDifficulty,
      industry_value: industry.value || null,
      time_limit_ms: cfg.interviewMinutes * 60_000,
      timer_remaining_ms: cfg.interviewMinutes * 60_000,
      status: 'in_progress', end_reason: null,
      created_at: iso(at), ended_at: null, last_tick: at,
      follow_ups_used: 0, skips_used: 0, questions_asked: [], question_meta: {},
      current_turn_id: null, current_question_id: null, content_bytes: 0, draft: null,
    }
    await store.createSession(session)
    const { turn, question } = await nextQuestionTurn(session, at)
    return { session: publicSession(session), turn, question }
  }

  async function load(user, id) {
    const session = await store.getSession(id)
    if (!session || session.user_id !== user.id) return null // someone else's session looks like it does not exist
    return session
  }

  async function get({ user, id, chargeClock = true }) {
    const session = await load(user, id)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    if (chargeClock) await charge(session)
    const turns = await store.listTurns(session.id)
    const evaluation = await store.getEvaluationBySession(session.id)
    return {
      session: publicSession(session),
      turns,
      evaluation: evaluation ? { status: evaluation.status, attempts: evaluation.attempts, retryable: evaluation.status !== 'ready' && evaluation.attempts < cfg.evaluationMaxAttempts, overall_score: evaluation.report?.overall_score ?? null } : null,
    }
  }

  async function list({ user }) {
    const sessions = (await store.listSessions(user.id)).sort((a, b) => b.created_at.localeCompare(a.created_at))
    const out = []
    for (const s of sessions) {
      const e = await store.getEvaluationBySession(s.id)
      out.push({
        id: s.id, status: s.status, focus_area: s.focus_area, focus_area_label: focusArea(s.focus_area)?.label || s.focus_area,
        level: s.level, industry: s.industry, difficulty: s.difficulty, created_at: s.created_at, ended_at: s.ended_at,
        end_reason: s.end_reason, overall_score: e?.report?.overall_score ?? null,
        evaluation_status: e?.status ?? null, questions_asked: s.questions_asked.length,
      })
    }
    return { sessions: out, count: out.length }
  }

  async function heartbeat({ user, id }) {
    const session = await load(user, id)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    await charge(session)
    return { session_id: session.id, status: session.status, timer_remaining_ms: session.timer_remaining_ms, end_reason: session.end_reason, current_question_id: session.current_question_id }
  }

  async function resume({ user, id }) {
    const session = await load(user, id)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    await charge(session) // a long drop ends it here, and the log is still returned
    const turns = await store.listTurns(session.id)
    return { session: publicSession(session), turns, draft: session.draft, timer_remaining_ms: session.timer_remaining_ms, dropped: session.end_reason === 'dropped' }
  }

  // The answer path, shared by the typed answer and the TURN_END event.
  async function answer({ user, id, body = {} }) {
    const session = await load(user, id)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    await charge(session)
    const turns = await store.listTurns(session.id)
    if (session.status !== 'in_progress') return { session: publicSession(session), turns, ended: true, end_reason: session.end_reason }

    const openTurn = turns.find((t) => t.id === session.current_turn_id) || null
    if (!openTurn || openTurn.role !== 'interviewer') return { error: fail(409, 'out_of_order', 'There is no open question. Call next or skip first.') }
    // A wrap-up turn has no question id, so any answer belongs to it.
    if (body.question_id && openTurn.question_id && String(body.question_id) !== String(openTurn.question_id)) {
      return { error: fail(409, 'out_of_order', `The open question is ${openTurn.question_id || 'the wrap-up'}, not ${body.question_id}.`) }
    }
    const already = turns.find((t) => t.role === 'candidate' && t.question_id === openTurn.question_id && t.turn_no === openTurn.turn_no + 1)
    if (already) return { error: fail(409, 'duplicate', 'That answer is already recorded. Ask for the next question.') }

    let text = String(body.text ?? body.transcript ?? '').trim()
    let asr = null
    // TURN_END carries audio timing even when the client already has the transcript; either way the
    // server produces the stored transcript.
    if (!text && (body.audio_base64 || body.audio || body.audio_end_timestamp_ms != null)) {
      try {
        asr = await ai.asr.transcribe({ audioBase64: body.audio_base64, mime: body.mime, transcript: body.transcript, category: session.focus_area, questionText: openTurn.text })
        text = String(asr.text || '').trim()
      } catch (e) {
        return { error: fail(422, e.code || 'asr_failed', e.message || 'Could not transcribe that audio.', e.retryable !== false) }
      }
    }
    if (!text) return { error: fail(400, 'empty_answer', 'Send text, transcript, or audio_base64 for the turn.') }
    if (text.length > cfg.maxAnswerChars) return { error: fail(400, 'too_long', `Keep an answer under ${cfg.maxAnswerChars} characters.`) }
    if (bytesOf(turns) + text.length > cfg.maxSessionBytes) return { error: fail(413, 'session_too_large', 'This interview is too large to continue.') }

    const at = now()
    const answerTurn = {
      id: newId('t'), session_id: session.id, turn_no: openTurn.turn_no + 1, role: 'candidate',
      question_id: openTurn.question_id, text, submitted: true, skipped: false,
      started_at_ms: Number(body.started_at_ms ?? 0) || 0,
      ended_at_ms: Number(body.audio_end_timestamp_ms ?? 0) || 0,
      silence_duration_ms: Number(body.silence_duration_ms ?? 0) || 0,
      asr_provider: asr?.provider || (body.transcript ? 'client' : 'client'),
      synthetic_transcript: !!asr?.synthetic,
      created_at: iso(at),
    }
    await store.addTurn(answerTurn)
    session.draft = null

    // Decision: follow up or move on. The quota is enforced here, not by the model.
    const meta = session.question_meta?.[openTurn.question_id] || { follow_ups_allowed: 0, follow_ups_used: 0 }
    const followUpsLeft = cfg.maxFollowUps - session.follow_ups_used
    const questionLeft = Math.max(0, (meta.follow_ups_allowed || 0) - (meta.follow_ups_used || 0))
    let decision = { action: 'next_question', source: 'quota' }
    if (followUpsLeft > 0 && questionLeft > 0) {
      decision = await ai.llm.nextTurn({
        answer: text,
        question: { id: openTurn.question_id, text: openTurn.text, follow_ups_text: lib.byId.get(openTurn.question_id)?.follow_ups_text || [] },
        focusArea: session.focus_area, level: session.level,
        followUpsLeft, questionFollowUpsLeft: questionLeft,
        remainingMs: session.timer_remaining_ms,
      })
    }

    let next
    if (decision.action === 'follow_up') {
      const checked = guard.checkQuestion(decision.text)
      if (checked.ok) {
        session.follow_ups_used += 1
        session.question_meta[openTurn.question_id] = { ...meta, follow_ups_used: (meta.follow_ups_used || 0) + 1 }
        const turn = await askQuestion(session, at, { isFollowUp: true, text: checked.text, questionId: openTurn.question_id })
        next = { turn, question: { id: openTurn.question_id, text: checked.text, follow_up: true, follow_ups_allowed: meta.follow_ups_allowed } }
      } else {
        console.warn('guard rejected follow-up:', checked.reason)
        decision = { action: 'next_question', source: 'guard' }
      }
    }
    if (!next) next = await nextQuestionTurn(session, at)

    session.content_bytes = bytesOf([...turns, answerTurn, next.turn])
    session.last_tick = at
    await store.updateSession(session)
    return {
      session: publicSession(session),
      answer: answerTurn,
      decision: { action: next.question.follow_up ? 'follow_up' : 'next_question', source: decision.source || 'quota' },
      next_question: next.question,
      turn: next.turn,
      follow_ups_remaining: Math.max(0, cfg.maxFollowUps - session.follow_ups_used),
      skips_remaining: Math.max(0, cfg.maxSkips - session.skips_used),
      timer_remaining_ms: session.timer_remaining_ms,
    }
  }

  // TURN_END: the client's silence boundary, which both pipelines listen for (brief section 6).
  async function turnEnd({ user, id, body = {} }) {
    if (body.event && body.event !== 'TURN_END') return { error: fail(400, 'bad_event', 'event must be "TURN_END".') }
    const session = await load(user, id)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    // The audio segment is recorded as metadata only unless RETAIN_AUDIO is on: retention is an open decision.
    const audio = body.audio || (body.audio_end_timestamp_ms != null ? { started_at_ms: body.audio_start_timestamp_ms, ended_at_ms: body.audio_end_timestamp_ms, bytes: body.audio_bytes, mime: body.mime } : null)
    if (audio) {
      const segment = {
        id: newId('a'), session_id: session.id, turn_no: body.turn_id ?? null, question_id: body.question_id ?? null,
        started_at_ms: Number(audio.started_at_ms ?? 0) || 0, ended_at_ms: Number(audio.ended_at_ms ?? 0) || 0,
        bytes: Number(audio.bytes ?? 0) || 0, mime: audio.mime || null,
        retained: !!cfg.retainAudio, delete_after: iso(now() + cfg.evaluationRetentionDays * 86_400_000),
        created_at: iso(now()),
      }
      // With retention on, the bytes go to the configured object store and the record keeps the key
      // and a hash. A storage failure is recorded on the segment; it never fails the turn.
      if (cfg.retainAudio && body.audio_base64) {
        try {
          const buf = Buffer.from(String(body.audio_base64), 'base64')
          const mime = segment.mime || body.mime || 'audio/webm'
          const key = objectKey('', 'sessions', session.id, 'audio', `${segment.id}.${extensionFor(mime)}`)
          const stored = await storage.put(key, buf, { contentType: mime })
          segment.storage = { driver: stored.driver, key, bytes: stored.bytes, sha256: createHash('sha256').update(buf).digest('hex'), stored_at: iso(now()) }
          segment.bytes = stored.bytes
        } catch (e) {
          segment.storage = { driver: storage.kind, error: e.message, stored_at: iso(now()) }
        }
      }
      await store.addAudioSegment(segment)
    }
    const out = await answer({ user, id, body })
    if (out.error) return out
    return { ...out, turn_end: { question_id: body.question_id ?? null, turn_id: body.turn_id ?? null, silence_duration_ms: Number(body.silence_duration_ms ?? 0) || 0 } }
  }

  // Retry-safe next question: returns the open one if there is one, otherwise asks.
  async function next({ user, id }) {
    const session = await load(user, id)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    await charge(session)
    if (session.status !== 'in_progress') return { session: publicSession(session), ended: true, end_reason: session.end_reason }
    const turns = await store.listTurns(session.id)
    const open = turns.find((t) => t.id === session.current_turn_id)
    if (open && !turns.some((t) => t.role === 'candidate' && t.turn_no === open.turn_no + 1)) {
      return { session: publicSession(session), turn: open, question: { id: open.question_id, text: open.text, follow_up: !!open.is_follow_up }, reused: true }
    }
    const at = now()
    const { turn, question } = await nextQuestionTurn(session, at)
    return { session: publicSession(session), turn, question }
  }

  async function skip({ user, id }) {
    const session = await load(user, id)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    await charge(session)
    if (session.status !== 'in_progress') return { session: publicSession(session), ended: true, end_reason: session.end_reason }
    if (session.skips_used >= cfg.maxSkips) return { error: fail(409, 'no_skips', `No skips left. This interview allows ${cfg.maxSkips}.`) }
    const turns = await store.listTurns(session.id)
    const open = turns.find((t) => t.id === session.current_turn_id)
    if (!open || open.role !== 'interviewer') return { error: fail(409, 'out_of_order', 'There is nothing to skip.') }
    open.skipped = true
    await store.updateTurn(open)
    session.skips_used += 1
    session.draft = null
    const { turn, question } = await nextQuestionTurn(session, now())
    return { session: publicSession(session), skipped_turn_id: open.id, turn, question, skips_remaining: Math.max(0, cfg.maxSkips - session.skips_used) }
  }

  async function draft({ user, id, body = {} }) {
    const session = await load(user, id)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    await charge(session)
    if (session.status !== 'in_progress') return { saved: false, ended: true, session: publicSession(session) }
    const turns = await store.listTurns(session.id)
    const open = turns.find((t) => t.id === session.current_turn_id)
    if (!open) return { error: fail(409, 'out_of_order', 'There is no open question to save a draft for.') }
    const text = String(body.text ?? '').slice(0, cfg.maxAnswerChars)
    session.draft = text.trim() ? { text, for_turn: open.id, at: now() } : null
    await store.updateSession(session)
    return { saved: true, timer_remaining_ms: session.timer_remaining_ms }
  }

  async function end({ user, id, body = {} }) {
    const session = await load(user, id)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    if (session.status === 'in_progress') {
      if (typeof body.draft === 'string' && body.draft.trim()) session.draft = { text: body.draft.slice(0, cfg.maxAnswerChars), for_turn: session.current_turn_id, at: now() }
      // The client may only end its own session early; time_up and dropped are the server's to decide.
      await finish(session, 'user_ended', now())
    }
    const turns = await store.listTurns(session.id)
    return { session: publicSession(session), turns, evaluation_ready: false }
  }

  async function remove({ user, id }) {
    const session = await load(user, id)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    await store.deleteSession(session.id)
    return { deleted: true, session_id: session.id }
  }

  // Audio segments for a session: metadata always, bytes only when they were retained.
  async function audio({ user, id }) {
    const session = await load(user, id)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    const segments = await store.listAudioSegments(id)
    return {
      session_id: id,
      retain_audio: !!cfg.retainAudio,
      storage: storage.describe(),
      segments: segments.map((s) => ({
        id: s.id,
        turn_no: s.turn_no,
        question_id: s.question_id,
        started_at_ms: s.started_at_ms,
        ended_at_ms: s.ended_at_ms,
        bytes: s.bytes,
        mime: s.mime,
        retained: !!s.retained,
        stored: !!s.storage?.key,
        storage_driver: s.storage?.driver || null,
        delete_after: s.delete_after,
      })),
    }
  }

  // The bytes of one retained segment, base64, so the app can play back an answer without a public link.
  async function audioSegment({ user, id, segmentId }) {
    const session = await load(user, id)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    const segment = (await store.listAudioSegments(id)).find((s) => s.id === segmentId)
    if (!segment) return { error: fail(404, 'not_found', 'Audio segment not found.') }
    if (!segment.storage?.key) return { error: fail(404, 'not_retained', 'That segment was not retained: raw audio is off unless RETAIN_AUDIO is on.') }
    try {
      const object = await storage.get(segment.storage.key)
      return { segment_id: segment.id, mime: segment.mime || object.contentType, bytes: object.body.length, audio_base64: object.body.toString('base64') }
    } catch (e) {
      return { error: fail(502, 'storage_failed', `Could not read the stored audio: ${e.message}`) }
    }
  }

  async function transcribe({ user, id, body = {} }) {
    const session = await load(user, id)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    try {
      const out = await ai.asr.transcribe({ audioBase64: body.audio_base64, mime: body.mime, transcript: body.transcript, category: session.focus_area, questionText: body.question_text })
      return out
    } catch (e) {
      return { error: fail(422, e.code || 'asr_failed', e.message || 'Could not transcribe that audio.', e.retryable !== false) }
    }
  }

  async function speak({ user, id, body = {} }) {
    const session = await load(user, id)
    if (!session) return { error: fail(404, 'not_found', 'Interview not found.') }
    const text = String(body.text || '').trim()
    if (!text) return { error: fail(400, 'empty_text', 'Send the text the interviewer should say.') }
    try {
      return await ai.tts.speak(text.slice(0, 1000))
    } catch (e) {
      return { error: fail(502, e.code || 'tts_failed', e.message || 'Speech synthesis failed.', true) }
    }
  }

  return { start, get, list, heartbeat, resume, answer, turnEnd, next, skip, draft, end, remove, transcribe, speak, audio, audioSegment, publicSession, charge, finish, load }
}
