// The HTTP surface. One router, no framework: it runs under the local Node server, under Vercel's
// serverless runtime, and inside the tests. Everything it needs is injected, so a test can swap the
// store, the clock or any model.
import { readConfig } from './config.js'
import { makeStore } from './store/index.js'
import { makeStorage } from './storage/index.js'
import { makeAI } from './ai/index.js'
import { makeIdentity } from './identity.js'
import { makeGuard, SECRET_PROMPTS } from './guard.js'
import { loadLibrary, fillTemplate } from './questions/index.js'
import { makeSessions } from './session.js'
import { makeEvaluations } from './evaluation.js'
import { makePlans } from './plan.js'
import { RUBRIC_VERSION } from './ai/evaluator.js'
import { ok, created, fail, parseJson, makeLimiter } from './http.js'

export async function createApp(opts = {}) {
  const cfg = { ...readConfig(opts.env), ...(opts.config || {}) }
  const now = opts.now || (() => Date.now())
  const store = opts.store || (await makeStore(cfg))
  const storage = opts.storage || (await makeStorage(cfg))
  const ai = opts.ai || makeAI(cfg)
  const lib = opts.lib || (await loadLibrary(cfg, { dir: opts.questionsDir, fetchImpl: opts.fetchImpl, logger: opts.logger }))
  const guard = makeGuard(SECRET_PROMPTS)
  const ctx = { store, cfg, ai, guard, lib, now, storage }
  const sessions = makeSessions(ctx)
  const evaluations = makeEvaluations(ctx)
  const plans = makePlans(ctx)
  const identity = makeIdentity(store)
  const allow = makeLimiter()

  const info = () => ({
    service: 'promanai-backend',
    version: cfg.version,
    api: '/api/v1',
    docs: 'docs/backend-rest.md',
    note: 'No sign-in in this build: POST /api/v1/identity once, then send the token as a bearer token.',
  })

  const routes = [
    { method: 'GET', path: '/', auth: false, handler: () => info() },
    { method: 'GET', path: '/api/v1', auth: false, handler: () => info() },
    { method: 'GET', path: '/api/v1/health', auth: false, handler: () => ({
      ok: true,
      version: cfg.version,
      env: cfg.env,
      store: store.kind,
      storage: storage.describe(),
      models: ai.describe(),
      rules: {
        interview_minutes: cfg.interviewMinutes,
        follow_ups_per_session: cfg.maxFollowUps,
        skips: cfg.maxSkips,
        drop_after_ms: cfg.dropAfterMs,
        evaluation_attempts: cfg.evaluationMaxAttempts,
        evaluation_retention_days: cfg.evaluationRetentionDays,
        retain_audio: cfg.retainAudio,
      },
      rubric_version: RUBRIC_VERSION,
      questions: { total: lib.questions.length, focus_areas: Object.keys(lib.categories).length, industries: lib.industries.length },
      question_source: lib.question_source,
      time: new Date(now()).toISOString(),
    }) },

    { method: 'POST', path: '/api/v1/identity', auth: false, limit: 'identity', handler: async ({ ip }) => {
      if (!allow(`ip:${ip}`, 'identity', cfg.ratePerMinute.identity)) return { error: fail(429, 'rate_limited', 'Too many identities from this address. Wait a minute.', true) }
      return created(await identity.create())
    } },
    { method: 'GET', path: '/api/v1/me', auth: true, handler: ({ user }) => ({ user_id: user.id, kind: user.kind, created_at: user.created_at }) },

    // Libraries: what the front end needs to build the setup screen.
    { method: 'GET', path: '/api/v1/libraries', auth: false, handler: () => ({
      levels: lib.levels,
      difficulties: lib.difficulties,
      focus_areas: lib.focus_areas,
      industries: lib.industries,
      difficulty_defaults: lib.difficulty_defaults,
      rubric_version: RUBRIC_VERSION,
      question_source: lib.question_source,
      question_counts: Object.fromEntries(Object.keys(lib.categories).map((c) => [c, lib.questions.filter((q) => q.category === c).length])),
    }) },
    { method: 'GET', path: '/api/v1/questions', auth: false, handler: ({ query }) => {
      const focus = query.focus_area || query.category || ''
      const difficulty = query.difficulty || ''
      const level = query.level || ''
      const industry = query.industry ? lib.industries.find((i) => i.id === query.industry) : null
      if (query.industry && !industry) return { error: fail(400, 'invalid_input', 'Unknown industry.') }
      const items = lib.questions
        .filter((q) => (!focus || q.category === focus) && (!difficulty || q.difficulty === difficulty) && (!level || q.levels.includes(level)))
        .map((q) => ({ id: q.id, focus_area: q.category, difficulty: q.difficulty, levels: q.levels, time_limit_s: q.time_limit_s, follow_ups_allowed: q.follow_ups, text: fillTemplate(q.text, industry || {}), follow_ups: (q.follow_ups_text || []).map((f) => fillTemplate(f, industry || {})) }))
      return { count: items.length, questions: items }
    } },

    // Interview sessions.
    { method: 'POST', path: '/api/v1/sessions', auth: true, limit: 'engine', handler: ({ user, body }) => sessions.start({ user, body }) },
    { method: 'GET', path: '/api/v1/sessions', auth: true, handler: ({ user }) => sessions.list({ user }) },
    { method: 'GET', path: '/api/v1/sessions/:id', auth: true, limit: 'engine', handler: ({ user, params }) => sessions.get({ user, id: params.id }) },
    { method: 'DELETE', path: '/api/v1/sessions/:id', auth: true, handler: ({ user, params }) => sessions.remove({ user, id: params.id }) },
    { method: 'POST', path: '/api/v1/sessions/:id/heartbeat', auth: true, limit: 'engine', handler: ({ user, params }) => sessions.heartbeat({ user, id: params.id }) },
    { method: 'POST', path: '/api/v1/sessions/:id/resume', auth: true, limit: 'engine', handler: ({ user, params }) => sessions.resume({ user, id: params.id }) },
    { method: 'POST', path: '/api/v1/sessions/:id/answers', auth: true, limit: 'engine', handler: ({ user, params, body }) => sessions.answer({ user, id: params.id, body }) },
    { method: 'POST', path: '/api/v1/sessions/:id/turns/end', auth: true, limit: 'engine', handler: ({ user, params, body }) => sessions.turnEnd({ user, id: params.id, body }) },
    { method: 'POST', path: '/api/v1/sessions/:id/next', auth: true, limit: 'engine', handler: ({ user, params }) => sessions.next({ user, id: params.id }) },
    { method: 'POST', path: '/api/v1/sessions/:id/skip', auth: true, limit: 'engine', handler: ({ user, params }) => sessions.skip({ user, id: params.id }) },
    { method: 'POST', path: '/api/v1/sessions/:id/draft', auth: true, limit: 'draft', handler: ({ user, params, body }) => sessions.draft({ user, id: params.id, body }) },
    { method: 'POST', path: '/api/v1/sessions/:id/end', auth: true, limit: 'engine', handler: ({ user, params, body }) => sessions.end({ user, id: params.id, body }) },

    // Audio and voice.
    { method: 'POST', path: '/api/v1/sessions/:id/transcribe', auth: true, limit: 'engine', handler: ({ user, params, body }) => sessions.transcribe({ user, id: params.id, body }) },
    { method: 'POST', path: '/api/v1/sessions/:id/speech', auth: true, limit: 'engine', handler: ({ user, params, body }) => sessions.speak({ user, id: params.id, body }) },
    { method: 'GET', path: '/api/v1/sessions/:id/audio', auth: true, handler: ({ user, params }) => sessions.audio({ user, id: params.id }) },
    { method: 'GET', path: '/api/v1/sessions/:id/audio/:segment_id', auth: true, handler: ({ user, params }) => sessions.audioSegment({ user, id: params.id, segmentId: params.segment_id }) },

    // Evaluation, report, plan, progress.
    { method: 'POST', path: '/api/v1/sessions/:id/evaluation', auth: true, limit: 'evaluation', handler: ({ user, params }) => evaluations.start({ user, sessionId: params.id }) },
    { method: 'GET', path: '/api/v1/sessions/:id/evaluation', auth: true, handler: ({ user, params }) => evaluations.get({ user, sessionId: params.id }) },
    { method: 'GET', path: '/api/v1/sessions/:id/report', auth: true, handler: ({ user, params }) => evaluations.report({ user, sessionId: params.id }) },
    { method: 'POST', path: '/api/v1/plans', auth: true, handler: ({ user, body }) => plans.create({ user, body }) },
    { method: 'GET', path: '/api/v1/plans', auth: true, handler: ({ user }) => plans.list({ user }) },
    { method: 'GET', path: '/api/v1/plans/:id', auth: true, handler: ({ user, params }) => plans.get({ user, id: params.id }) },
    { method: 'PATCH', path: '/api/v1/plans/:id', auth: true, handler: ({ user, params, body }) => plans.update({ user, id: params.id, body }) },
    { method: 'GET', path: '/api/v1/progress', auth: true, handler: ({ user }) => plans.progress({ user }) },
  ]

  // Path first, then method: a real path with the wrong method is 405, not 404 or a silent wrong handler.
  const matchRoute = (method, path) => {
    const parts = path.split('/').filter(Boolean)
    const candidates = []
    for (const route of routes) {
      const want = route.path.split('/').filter(Boolean)
      if (want.length !== parts.length) continue
      const params = {}
      let hit = true
      for (let i = 0; i < want.length; i++) {
        if (want[i].startsWith(':')) params[want[i].slice(1)] = decodeURIComponent(parts[i])
        else if (want[i] !== parts[i]) { hit = false; break }
      }
      if (hit) candidates.push({ route, params })
    }
    if (!candidates.length) return null
    const exact = candidates.find((c) => c.route.method === method)
    return exact ? { route: exact.route, params: exact.params } : { methodNotAllowed: candidates[0].route }
  }

  async function handle(req = {}) {
    const method = String(req.method || 'GET').toUpperCase()
    const url = String(req.path || req.url || '/')
    const path = url.split('?')[0].replace(/\/+$/, '') || '/'
    const query = Object.fromEntries(new URLSearchParams(url.split('?')[1] || '').entries())
    const headers = req.headers || {}

    if (method === 'OPTIONS') return { status: 204, body: null, headers: { 'access-control-allow-origin': cfg.corsOrigin, 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS', 'access-control-allow-headers': 'authorization,content-type' } }

    const found = matchRoute(method, path)
    if (!found) return fail(404, 'not_found', `No route for ${method} ${path}. See /api/v1 or docs/backend-rest.md.`)
    if (found.methodNotAllowed) return fail(405, 'method_not_allowed', `${found.methodNotAllowed.path} does not accept ${method}.`)

    let body = {}
    if (method !== 'GET' && method !== 'DELETE') {
      const parsed = parseJson(req.body)
      if (parsed === null) return fail(400, 'bad_json', 'The request body is not valid JSON.')
      body = parsed
    }

    let user = null
    if (found.route.auth) {
      const resolved = await identity.resolve(headers)
      if (resolved.error) return resolved.error
      user = resolved.user
    }
    if (found.route.limit && user && !allow(user.id, found.route.limit, cfg.ratePerMinute[found.route.limit] || 30)) {
      return fail(429, 'rate_limited', 'You are going too quickly. Wait a few seconds and try again.', true)
    }

    try {
      const out = await found.route.handler({ user, params: found.params, body, query, headers, ip: req.ip || 'unknown' })
      if (!out) return fail(500, 'internal', 'The handler returned nothing.')
      if (out.error) return out.error
      if (typeof out.status === 'number' && 'body' in out) return out
      return ok(out)
    } catch (err) {
      const retryable = err?.retryable === true
      if (cfg.env !== 'test') console.error(`${method} ${path} failed:`, err?.stack || err)
      return fail(retryable ? 503 : 500, err?.code || 'internal', String(err?.message || 'Something went wrong.').slice(0, 300), retryable)
    }
  }

  return { handle, store, ai, lib, cfg, guard, sessions, evaluations, plans, identity }
}

export const SERVICE_INFO = { name: 'promanai-backend', api: '/api/v1' }
