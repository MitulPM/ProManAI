// Question libraries: editable data files, not code.
//
// One markdown file per focus area in backend/questions/. Each question is a block that starts with
// "## <id>" and then one "key: value" line per field. Indented lines continue the previous field, so a
// question can be wrapped for readability. "follow_up:" may appear more than once.
//
//   ## ps-easy-01
//   difficulty: easy
//   levels: APM, PM
//   time_limit_s: 180
//   follow_ups: 2
//   question: You are the PM at {company} ...
//   follow_up: Who are you not building for?
//
// Placeholders filled from the chosen industry: {company} {context} {user} {metric} {tension} {industry}.
// Editing a file needs no migration and no restart of anything but the service.
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
export const DEFAULT_QUESTIONS_DIR = join(HERE, '..', 'questions')

const FIELDS = new Set(['difficulty', 'levels', 'time_limit_s', 'follow_ups', 'question', 'follow_up', 'note'])
const LIST_FIELDS = new Set(['follow_up'])

export function parseLibrary(text, { file = 'library' } = {}) {
  const out = []
  const blocks = String(text).split(/^## +/m).slice(1)
  for (const block of blocks) {
    const lines = block.split(/\r?\n/)
    const id = (lines.shift() || '').trim()
    const fields = {}
    let last = null
    for (const line of lines) {
      if (!line.trim()) { last = null; continue }
      const m = /^([a-z_]+):\s*(.*)$/.exec(line)
      if (m && FIELDS.has(m[1])) {
        last = m[1]
        if (LIST_FIELDS.has(last)) (fields[last] ||= []).push(m[2].trim())
        else fields[last] = m[2].trim()
        continue
      }
      if (/^\s+/.test(line) && last) {
        if (LIST_FIELDS.has(last)) fields[last][fields[last].length - 1] += ' ' + line.trim()
        else fields[last] = `${fields[last]} ${line.trim()}`.trim()
        continue
      }
      throw new Error(`${file}: ${id}: unexpected line "${line.trim()}"`)
    }
    if (!id) throw new Error(`${file}: a question block has no id`)
    out.push({ id, file, ...fields })
  }
  return out
}

export function loadLibraries(dir = DEFAULT_QUESTIONS_DIR) {
  const meta = JSON.parse(readFileSync(join(dir, '_meta.json'), 'utf8'))
  const categories = Object.fromEntries(meta.focus_areas.map((c) => [c.id, c]))
  const levels = new Set(meta.levels.map((l) => l.id))
  const difficulties = new Set(meta.difficulties)
  const questions = []
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
    const category = file.replace(/\.md$/, '')
    if (!categories[category]) throw new Error(`${file}: no focus area called "${category}" in _meta.json`)
    for (const q of parseLibrary(readFileSync(join(dir, file), 'utf8'), { file })) {
      if (!difficulties.has(q.difficulty)) throw new Error(`${file}: ${q.id}: difficulty must be one of ${[...difficulties].join(', ')}`)
      if (!q.question) throw new Error(`${file}: ${q.id}: missing question text`)
      const qLevels = String(q.levels || '').split(',').map((s) => s.trim()).filter(Boolean)
      if (!qLevels.length || qLevels.some((l) => !levels.has(l))) throw new Error(`${file}: ${q.id}: levels must be a comma list of ${[...levels].join(', ')}`)
      questions.push({
        id: q.id,
        category,
        difficulty: q.difficulty,
        levels: qLevels,
        time_limit_s: Number(q.time_limit_s) || 180,
        follow_ups: Number(q.follow_ups) || 0,
        text: q.question,
        follow_ups_text: q.follow_up || [],
        file,
      })
    }
  }
  const seen = new Set()
  for (const q of questions) {
    if (seen.has(q.id)) throw new Error(`duplicate question id: ${q.id}`)
    seen.add(q.id)
  }
  return { ...meta, categories, questions, byId: new Map(questions.map((q) => [q.id, q])) }
}

export function fillTemplate(text, industry = {}) {
  const values = {
    company: industry.company || 'the company',
    context: industry.context || 'its product',
    user: industry.user || 'a new user',
    metric: industry.metric || 'the main metric',
    tension: industry.tension || 'growth against quality',
    industry: industry.name || 'the industry',
  }
  return String(text).replace(/\{(company|context|user|metric|tension|industry)\}/g, (m, k) => values[k])
}

// Deterministic rotation so a session gets a varied order but the same order on every replay.
function hash(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

export function selectQuestion(lib, { category, difficulty, level, askedIds = [], seed = '' }) {
  const asked = new Set(askedIds)
  const order = [difficulty, ...lib.difficulties.filter((d) => d !== difficulty)]
  for (const want of order) {
    const pool = lib.questions
      .filter((q) => q.category === category && q.difficulty === want && q.levels.includes(level) && !asked.has(q.id))
      .sort((a, b) => (hash(seed + a.id) - hash(seed + b.id)) || a.id.localeCompare(b.id))
    if (pool.length) return pool[0]
  }
  // Last resort: any difficulty, any level, still unasked.
  const rest = lib.questions.filter((q) => q.category === category && !asked.has(q.id))
  return rest.length ? rest.sort((a, b) => hash(seed + a.id) - hash(seed + b.id))[0] : null
}
