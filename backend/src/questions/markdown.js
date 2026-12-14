// The repo question files: editable markdown, used when the Sheet is not configured or not reachable.
// Format: one block per question, "## <id>" then "key: value" lines; indented lines continue the field.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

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

export function loadMarkdown(dir) {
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
        id: q.id, category, difficulty: q.difficulty, levels: qLevels,
        time_limit_s: Number(q.time_limit_s) || 180,
        follow_ups: Number(q.follow_ups) || 0,
        text: q.question, follow_ups_text: q.follow_up || [], file,
        priority_rank: 1, industry_value: null, sheet_competency: null,
      })
    }
  }
  const seen = new Set()
  for (const q of questions) {
    if (seen.has(q.id)) throw new Error(`duplicate question id: ${q.id}`)
    seen.add(q.id)
  }
  return { meta, categories, questions }
}
