// The question bank in Google Sheets, read as CSV.
//
// The sheet is the team's source of record. The service reads it over the Sheet's own CSV endpoint, so
// nothing has to be copied into the repo and the team keeps editing one place. The sheet has to stay
// readable by link for that to work; if it is made private the service falls back to the repo files.
import { parseCsv, findHeader, columnIndex } from './csv.js'

const COLUMNS = {
  id: ['id'],
  competency: ['competency / category', 'competency', 'category'],
  priority: ['priority'],
  difficulty: ['difficulty'],
  text: ['interview question', 'question'],
  subskill: ['subskill'],
  context: ['product / brand context', 'context'],
  industry: ['industry'],
  evidence: ['evidence'],
  reported_at: ['reported at'],
  reported_date: ['report / guide date'],
  source: ['source identification', 'source'],
  url: ['public source url', 'url'],
  status: ['practice status'],
}

const normaliseDifficulty = (raw, map) => {
  const key = String(raw || '').toLowerCase().replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' ').trim()
  return map[key] || map[key.replace(/-/g, ' ')] || 'medium'
}

const priorityRank = (raw) => {
  const m = /P([0-2])/i.exec(String(raw || ''))
  return m ? Number(m[1]) : 3
}

// Time limit and follow-up allowance are not columns in the sheet, so they are derived from difficulty.
const timeLimitFor = (difficulty) => ({ easy: 180, medium: 240, hard: 300 }[difficulty] || 240)
const followUpsFor = (difficulty) => ({ easy: 2, medium: 2, hard: 3 }[difficulty] || 2)

export function mapSheet(rows, meta, { sheetName = 'QUESTION BANK' } = {}) {
  const headerRow = findHeader(rows)
  if (headerRow < 0) throw new Error(`${sheetName}: could not find the header row (looked for an "ID" column and an "Interview question" column)`)
  const header = rows[headerRow]
  const col = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, columnIndex(header, names)]))
  if (col.id < 0 || col.text < 0) throw new Error(`${sheetName}: the ID or the question column is missing`)

  const competencyMap = meta.sheet?.competency_map || {}
  const difficultyMap = meta.sheet?.difficulty_map || { easy: 'easy', 'easy-medium': 'medium', medium: 'medium', hard: 'hard' }
  const levels = meta.levels.map((l) => l.id)

  const questions = []
  const unmapped = new Set()
  let skipped = 0
  for (const row of rows.slice(headerRow + 1)) {
    const id = String(row[col.id] || '').trim()
    const text = String(row[col.text] || '').trim()
    if (!id && !text) continue
    if (!id || !text) { skipped += 1; continue }
    const competency = String(row[col.competency] || '').trim()
    let category = competencyMap[competency]
    if (!category) { unmapped.add(competency || '(blank)'); category = meta.sheet?.default_category || 'product-sense' }
    const difficulty = normaliseDifficulty(row[col.difficulty], difficultyMap)
    questions.push({
      id,
      category,
      sheet_competency: competency,
      subskill: col.subskill >= 0 ? String(row[col.subskill] || '').trim() : '',
      difficulty,
      levels,
      priority: String(row[col.priority] || '').trim(),
      priority_rank: priorityRank(row[col.priority]),
      time_limit_s: timeLimitFor(difficulty),
      follow_ups: followUpsFor(difficulty),
      text,
      follow_ups_text: [],
      industry_value: col.industry >= 0 ? String(row[col.industry] || '').trim() : '',
      context: col.context >= 0 ? String(row[col.context] || '').trim() : '',
      evidence: col.evidence >= 0 ? String(row[col.evidence] || '').trim() : '',
      reported_at: col.reported_at >= 0 ? String(row[col.reported_at] || '').trim() : '',
      reported_date: col.reported_date >= 0 ? String(row[col.reported_date] || '').trim() : '',
      source: col.source >= 0 ? String(row[col.source] || '').trim() : '',
      source_url: col.url >= 0 ? String(row[col.url] || '').trim() : '',
      status: col.status >= 0 ? String(row[col.status] || '').trim() : '',
      file: `sheet:${sheetName}`,
    })
  }

  const seen = new Set()
  for (const q of questions) {
    if (seen.has(q.id)) throw new Error(`${sheetName}: duplicate question id ${q.id}`)
    seen.add(q.id)
  }
  return { questions, unmapped: [...unmapped], skipped }
}

// The industries the sheet itself uses, so the setup screen offers the ones the questions are written for.
export function industriesFromSheet(questions) {
  const seen = new Map()
  for (const q of questions) {
    const value = (q.industry_value || '').trim()
    if (!value) continue
    const id = value.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    if (!seen.has(id)) seen.set(id, { id, label: value, value, source: 'sheet' })
  }
  return [...seen.values()].sort((a, b) => (a.value === 'Cross-industry' ? -1 : b.value === 'Cross-industry' ? 1 : a.label.localeCompare(b.label)))
}

export function parseSheetCsv(csv, meta, opts = {}) {
  return mapSheet(parseCsv(csv), meta, opts)
}
