// Which question library the service serves, and how a question is chosen.
//
// Order: the Google Sheet when it is reachable, the repo markdown files when it is not.
// The choice, the count, the fetch time and any fallback reason are reported by /health and /libraries,
// so nobody has to guess which questions an interview actually used.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadMarkdown } from './markdown.js'
import { mapSheet, industriesFromSheet } from './sheet.js'
import { parseCsv } from './csv.js'

export { parseLibrary, loadMarkdown } from './markdown.js'
export { parseSheetCsv, mapSheet, industriesFromSheet } from './sheet.js'
export { parseCsv } from './csv.js'

const HERE = dirname(fileURLToPath(import.meta.url))
export const DEFAULT_QUESTIONS_DIR = join(HERE, '..', '..', 'questions')

const DIFFICULTY_ORDER = ['easy', 'medium', 'hard']

export const DEFAULT_SHEET_ID = '1pkHkY94wBEkqZ4_hjf9IiRpvEi7HR-0roZXHcPZC_Zo'
export const DEFAULT_SHEET_NAME = 'QUESTION BANK'
export const sheetCsvUrl = (id, name) => `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(name)}`

function build(meta, questions, extra = {}) {
  const categories = Object.fromEntries(meta.focus_areas.map((c) => [c.id, c]))
  const industries = extra.industries || (meta.industries || []).map((i) => ({ ...i, label: i.label || i.name }))
  return {
    levels: meta.levels,
    difficulties: meta.difficulties,
    focus_areas: meta.focus_areas,
    categories,
    difficulty_defaults: meta.difficulty_defaults || {},
    closing_line: meta.closing_line,
    wrap_up_question: meta.wrap_up_question,
    industries,
    questions,
    byId: new Map(questions.map((q) => [q.id, q])),
    ...extra,
  }
}

export function fillTemplate(text, industry = {}) {
  const values = {
    company: industry.company || 'the company',
    context: industry.context || 'its product',
    user: industry.user || 'a new user',
    metric: industry.metric || 'the main metric',
    tension: industry.tension || 'growth against quality',
    industry: industry.label || industry.name || 'the industry',
  }
  return String(text).replace(/\{(company|context|user|metric|tension|industry)\}/g, (m, k) => values[k])
}

function hash(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

export function difficultiesFor(lib, category) {
  const have = new Set(lib.questions.filter((q) => q.category === category).map((q) => q.difficulty))
  return DIFFICULTY_ORDER.filter((d) => have.has(d))
}

// Keeps a session's recorded difficulty honest: if the library has nothing at the requested level for
// that focus area, the nearest one is used and recorded, rather than serving something else quietly.
export function nearestDifficulty(available, wanted) {
  if (!available.length) return wanted
  if (available.includes(wanted)) return wanted
  const target = DIFFICULTY_ORDER.indexOf(wanted)
  return [...available].sort((a, b) => Math.abs(DIFFICULTY_ORDER.indexOf(a) - target) - Math.abs(DIFFICULTY_ORDER.indexOf(b) - target))[0]
}

export function selectQuestion(lib, { category, difficulty, level, askedIds = [], seed = '', industryValue = null }) {
  const asked = new Set(askedIds)
  const base = lib.questions.filter((q) => q.category === category && (!level || q.levels.includes(level)) && !asked.has(q.id))
  if (!base.length) return null
  const order = [difficulty, ...lib.difficulties.filter((d) => d !== difficulty)]
  const rank = (q) => (Number.isFinite(q.priority_rank) ? q.priority_rank : 9)
  const pick = (pool) => [...pool].sort((a, b) => (rank(a) - rank(b)) || (hash(seed + a.id) - hash(seed + b.id)) || a.id.localeCompare(b.id))[0]
  const byIndustry = (pool) => (industryValue ? pool.filter((q) => !q.industry_value || q.industry_value === industryValue || q.industry_value === 'Cross-industry') : pool)

  for (const want of order) {
    const atDifficulty = base.filter((q) => q.difficulty === want)
    if (!atDifficulty.length) continue
    const matching = byIndustry(atDifficulty)
    return pick(matching.length ? matching : atDifficulty)
  }
  const matching = byIndustry(base)
  return pick(matching.length ? matching : base)
}

async function fetchCsv(url, timeoutMs, fetchImpl) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(url, { signal: controller.signal, headers: { accept: 'text/csv' } })
    if (!res.ok) throw new Error(`the sheet answered ${res.status}`)
    const text = await res.text()
    if (!text.trim()) throw new Error('the sheet returned nothing')
    return text
  } finally {
    clearTimeout(timer)
  }
}

// Loaded once at boot; the library is immutable afterwards, which is what the engine wants.
export async function loadLibrary(cfg = {}, { dir, fetchImpl = fetch, logger = console } = {}) {
  const markdown = loadMarkdown(dir || DEFAULT_QUESTIONS_DIR)
  const mode = cfg.questionsSource || 'auto'
  if (mode === 'markdown') {
    return build(markdown.meta, markdown.questions, {
      source: 'markdown',
      question_source: { kind: 'markdown', count: markdown.questions.length, note: 'Questions served from the repo files in backend/questions.' },
    })
  }

  const url = cfg.questionsSheetUrl || sheetCsvUrl(cfg.questionsSheetId || DEFAULT_SHEET_ID, cfg.questionsSheetName || DEFAULT_SHEET_NAME)
  const started = Date.now()
  try {
    const csv = await fetchCsv(url, cfg.questionsSheetTimeoutMs || 6000, fetchImpl)
    const mapped = mapSheet(parseCsv(csv), markdown.meta, { sheetName: cfg.questionsSheetName || DEFAULT_SHEET_NAME })
    if (!mapped.questions.length) throw new Error('the sheet had no usable question rows')
    if (mapped.unmapped.length) logger.warn?.(`question bank: ${mapped.unmapped.length} competency name(s) not in the map, filed under the default: ${mapped.unmapped.join(', ')}`)
    return build(markdown.meta, mapped.questions, {
      source: 'sheet',
      industries: industriesFromSheet(mapped.questions),
      question_source: {
        kind: 'sheet',
        count: mapped.questions.length,
        url,
        fetched_at: new Date().toISOString(),
        fetch_ms: Date.now() - started,
        skipped_rows: mapped.skipped,
        unmapped_competencies: mapped.unmapped,
      },
    })
  } catch (err) {
    const reason = String(err?.message || err)
    logger.warn?.(`question bank: sheet unavailable (${reason}), serving the repo files`)
    return build(markdown.meta, markdown.questions, {
      source: 'markdown-fallback',
      question_source: {
        kind: 'markdown',
        count: markdown.questions.length,
        url,
        error: reason,
        note: 'The sheet was not reachable, so the repo questions are being served. Check the sheet URL and its link sharing.',
      },
    })
  }
}
