// The learning plan and progress view (brief sections 2 and 4). The plan is derived from the latest
// report's gaps plus focus areas the candidate has never practised, and it is stored so progress sticks.

import { randomUUID } from 'node:crypto'
import { fail } from './http.js'

const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : d)

export function makePlans(ctx) {
  const { store, cfg, lib } = ctx
  const now = () => ctx.now()
  const iso = (ms) => new Date(ms).toISOString()

  async function create({ user, body = {} }) {
    const sessionId = String(body.session_id || '')
    const session = sessionId ? await store.getSession(sessionId) : null
    if (!session || session.user_id !== user.id) return { error: fail(404, 'not_found', 'Interview not found.') }
    const evaluation = await store.getEvaluationBySession(session.id)
    if (!evaluation || evaluation.status !== 'ready') return { error: fail(409, 'no_report', 'That interview has no ready report yet. Request the evaluation first.') }

    const hours = clamp(body.hours_per_week, 1, 40, 4)
    const weeks = clamp(body.weeks, 1, 12, 4)
    const report = evaluation.report
    const gaps = (report.improvement_areas || []).map(String)
    const practiced = new Set((await store.listSessions(user.id)).map((s) => s.focus_area))
    const untried = Object.keys(lib.categories).filter((c) => !practiced.has(c))

    const topics = []
    for (const gap of gaps) topics.push({ title: gap, kind: 'gap', detail: `Weakest area in your last report: ${gap}.` })
    for (const area of untried.slice(0, 2)) topics.push({ title: lib.categories[area].label, kind: 'untried', detail: `You have not practised ${lib.categories[area].label} yet.`, focus_area: area })
    if (!topics.length) topics.push({ title: lib.categories[session.focus_area].label, kind: 'repeat', detail: 'Practise the same focus area again and aim for a higher score.', focus_area: session.focus_area })

    const budget = hours * 60
    const items = []
    for (let w = 1; w <= weeks; w++) {
      const topic = topics[(w - 1) % topics.length]
      const minutes = Math.max(20, Math.round(budget / 2))
      items.push({
        week: w,
        title: `${topic.title} - week ${w}`,
        focus_area: topic.focus_area || session.focus_area,
        minutes,
        kind: topic.kind,
        detail: topic.detail,
        actions: [
          `Run one ${topic.focus_area ? lib.categories[topic.focus_area].label : session.focus_area} mock interview this week.`,
          `Re-read your last report and pick the single sentence you would change about ${topic.title.toLowerCase()}.`,
          `Write a 5-line answer to one question from the library, out loud, then compare it with what you said.`,
        ],
        done: false,
      })
    }
    const plan = {
      id: `p-${randomUUID()}`, user_id: user.id, session_id: session.id,
      hours_per_week: hours, weeks, items,
      source_report: { overall_score: report.overall_score, improvement_areas: gaps, rubric_version: evaluation.rubric_version },
      created_at: iso(now()),
    }
    await store.createPlan(plan)
    return { plan: view(plan) }
  }

  const view = (p) => ({
    ...p,
    total_minutes: p.items.reduce((n, i) => n + i.minutes, 0),
    done_items: p.items.filter((i) => i.done).length,
    progress_percent: p.items.length ? Math.round((p.items.filter((i) => i.done).length / p.items.length) * 100) : 0,
  })

  async function get({ user, id }) {
    const plan = await store.getPlan(id)
    if (!plan || plan.user_id !== user.id) return { error: fail(404, 'not_found', 'Plan not found.') }
    return { plan: view(plan) }
  }

  async function list({ user }) {
    const plans = await store.listPlans(user.id)
    return { plans: plans.map(view), count: plans.length }
  }

  async function update({ user, id, body = {} }) {
    const plan = await store.getPlan(id)
    if (!plan || plan.user_id !== user.id) return { error: fail(404, 'not_found', 'Plan not found.') }
    if (Array.isArray(body.items)) {
      for (const patch of body.items) {
        const item = plan.items.find((i) => i.week === Number(patch.week))
        if (item && typeof patch.done === 'boolean') item.done = patch.done
      }
    }
    await store.updatePlan(plan)
    return { plan: view(plan) }
  }

  // Average score per competency across every ready report, plus how much practice there has been.
  async function progress({ user }) {
    const sessions = await store.listSessions(user.id)
    const byCompetency = new Map()
    let scored = 0
    let total = 0
    const history = []
    for (const s of sessions) {
      const e = await store.getEvaluationBySession(s.id)
      if (e?.status === 'ready' && e.report) {
        scored += 1
        total += Number(e.report.overall_score) || 0
        for (const c of e.report.competency_scores || []) {
          if (!byCompetency.has(c.name)) byCompetency.set(c.name, [])
          byCompetency.get(c.name).push(Number(c.score))
        }
        history.push({ session_id: s.id, created_at: s.created_at, focus_area: s.focus_area, overall_score: e.report.overall_score })
      }
    }
    return {
      interviews_taken: sessions.length,
      interviews_scored: scored,
      average_overall_score: scored ? Math.round((total / scored) * 10) / 10 : null,
      competencies: [...byCompetency.entries()].map(([name, scores]) => ({ name, average: Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10, samples: scores.length })).sort((a, b) => a.average - b.average),
      focus_areas_practised: [...new Set(sessions.map((s) => s.focus_area))],
      history: history.sort((a, b) => a.created_at.localeCompare(b.created_at)),
      retention_days: cfg.evaluationRetentionDays,
    }
  }

  return { create, get, list, update, progress, view }
}
