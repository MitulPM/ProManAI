// The question bank: the CSV reader, the sheet mapping, the loader and its fallback.
// Offline by design: the sheet is represented by a fixture with the same shape as the real export.
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCsv } from '../src/questions/csv.js'
import { mapSheet, industriesFromSheet } from '../src/questions/sheet.js'
import { loadLibrary, selectQuestion, nearestDifficulty, difficultiesFor } from '../src/questions/index.js'
import { loadMarkdown } from '../src/questions/markdown.js'

const META = loadMarkdown(new URL('../questions', import.meta.url).pathname).meta

const FIXTURE = [
  '"PM INTERVIEW QUESTION BANK | 2026","",""',
  '"769 unique prompts  ·  15 competencies","",""',
  '"IMPORTANT: ""Product / brand context"" is not evidence","",""',
  '"ID","Competency / category","Priority","Difficulty","Interview question","Subskill","Product / brand context","Industry","Evidence","Reported at","Report / guide date","Source identification","Public source URL","Practice status"',
  '"PM-0001","Behavioral, Leadership & Stakeholders","P0","Medium","A colleague needs help when you are overloaded, and the deadline is today. How would you respond?","Ownership / execution story","","Cross-industry","2026 reporting guide","Google","October 2026","Web: Google","https://example.com/a","Not started"',
  '"PM-0002","Metrics & Success Measurement","P1 / India: P0–P1","Easy–Medium","""Revenue"" fell 8% week over week. What do you do first?","Metric-drop investigation","","Fintech & Payments","","","","","","Not started"',
  '"PM-0003","Something New Nobody Mapped","P2","Hard","A question under a competency the map does not know.","","","Social Media & Messaging","","","","","","Not started"',
  '"PM-0004","Product Design / 0-to-1","P0","Hard","Design onboarding for a two-sided marketplace, with one quarter and two engineers.","Problem-to-MVP","Cartly","E-commerce & Marketplaces","","","","","","Not started"',
  ',,,,,,,,,,,,,',
].join('\r\n')

test('the CSV reader handles quotes, commas, doubled quotes and CRLF', () => {
  const rows = parseCsv(FIXTURE)
  assert.equal(rows[0][0], 'PM INTERVIEW QUESTION BANK | 2026')
  assert.equal(rows[2][0], 'IMPORTANT: "Product / brand context" is not evidence')
  assert.equal(rows[4][4], 'A colleague needs help when you are overloaded, and the deadline is today. How would you respond?')
  assert.equal(rows[5][4], '"Revenue" fell 8% week over week. What do you do first?')
  assert.equal(rows[4].length, 14)
})

test('the sheet maps onto the backend: competencies, difficulties, priorities, derived limits', () => {
  const { questions, unmapped, skipped } = mapSheet(parseCsv(FIXTURE), META)
  assert.equal(questions.length, 4)
  assert.equal(skipped, 0)
  assert.deepEqual(unmapped, ['Something New Nobody Mapped'], 'an unknown competency is reported, not silently dropped')

  const p1 = questions.find((q) => q.id === 'PM-0001')
  assert.equal(p1.category, 'behavioral')
  assert.equal(p1.difficulty, 'medium')
  assert.equal(p1.priority_rank, 0)
  assert.equal(p1.time_limit_s, 240)
  assert.equal(p1.follow_ups, 2)
  assert.deepEqual(p1.levels, ['APM', 'PM'])

  const p2 = questions.find((q) => q.id === 'PM-0002')
  assert.equal(p2.category, 'metrics')
  assert.equal(p2.difficulty, 'medium', 'Easy-Medium with an en dash becomes medium')
  assert.equal(p2.priority_rank, 1, 'a compound priority takes its leading value')
  assert.equal(p2.sheet_competency, 'Metrics & Success Measurement')
  assert.equal(p2.industry_value, 'Fintech & Payments')

  const p3 = questions.find((q) => q.id === 'PM-0003')
  assert.equal(p3.category, 'product-sense', 'an unmapped competency falls back to the documented default')
  assert.equal(p3.difficulty, 'hard')
  assert.equal(p3.follow_ups, 3)

  const industries = industriesFromSheet(questions)
  assert.equal(industries[0].value, 'Cross-industry', 'Cross-industry sorts first')
  assert.ok(industries.some((i) => i.id === 'fintech-and-payments' && i.label === 'Fintech & Payments'))
})

test('the loader serves the sheet when it answers and says so', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, text: async () => FIXTURE })
  const lib = await loadLibrary({ questionsSource: 'auto' }, { fetchImpl, logger: { warn() {} } })
  assert.equal(lib.source, 'sheet')
  assert.equal(lib.question_source.kind, 'sheet')
  assert.equal(lib.question_source.count, 4)
  assert.ok(lib.question_source.fetched_at)
  assert.equal(lib.questions.length, 4)
  assert.ok(lib.industries.some((i) => i.value === 'Social Media & Messaging'), 'setup industries come from the sheet')
})

test('the loader falls back to the repo questions when the sheet is unreachable', async () => {
  const fetchImpl = async () => ({ ok: false, status: 403, text: async () => '' })
  const lib = await loadLibrary({ questionsSource: 'auto' }, { fetchImpl, logger: { warn() {} } })
  assert.equal(lib.source, 'markdown-fallback')
  assert.equal(lib.question_source.kind, 'markdown')
  assert.match(lib.question_source.error, /403/)
  assert.equal(lib.questions.length, 30, 'the repo questions still serve')
  assert.ok(lib.question_source.note.includes('link sharing'))
})

test('a timeout falls back too, and never throws out of boot', async () => {
  const fetchImpl = async () => { throw Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }) }
  const lib = await loadLibrary({ questionsSource: 'auto', questionsSheetTimeoutMs: 10 }, { fetchImpl, logger: { warn() {} } })
  assert.equal(lib.source, 'markdown-fallback')
  assert.equal(lib.questions.length, 30)
})

test('markdown mode never calls the network', async () => {
  let called = false
  const fetchImpl = async () => { called = true; return { ok: true, status: 200, text: async () => FIXTURE } }
  const lib = await loadLibrary({ questionsSource: 'markdown' }, { fetchImpl, logger: { warn() {} } })
  assert.equal(called, false)
  assert.equal(lib.source, 'markdown')
})

test('a broken sheet (no header) falls back rather than serving nonsense', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, text: async () => 'nothing,like,a,header\n1,2,3,4' })
  const lib = await loadLibrary({ questionsSource: 'auto' }, { fetchImpl, logger: { warn() {} } })
  assert.equal(lib.source, 'markdown-fallback')
  assert.match(lib.question_source.error, /header row/)
})

test('selection prefers the session industry, then any industry, and P0 before P2', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, text: async () => FIXTURE })
  const lib = await loadLibrary({ questionsSource: 'auto' }, { fetchImpl, logger: { warn() {} } })

  const fintech = selectQuestion(lib, { category: 'metrics', difficulty: 'medium', level: 'APM', seed: 's1', industryValue: 'Fintech & Payments' })
  assert.equal(fintech.id, 'PM-0002')

  const design = selectQuestion(lib, { category: 'product-sense', difficulty: 'hard', level: 'PM', seed: 's1', industryValue: 'E-commerce & Marketplaces' })
  assert.equal(design.id, 'PM-0004', 'the matching industry wins')

  const noMatch = selectQuestion(lib, { category: 'product-sense', difficulty: 'hard', level: 'PM', seed: 's1', industryValue: 'Streaming & Entertainment' })
  assert.ok(['PM-0003', 'PM-0004'].includes(noMatch.id), 'falls back to any industry rather than serving nothing')

  const asked = selectQuestion(lib, { category: 'product-sense', difficulty: 'hard', level: 'PM', seed: 's1', askedIds: ['PM-0004'] })
  assert.equal(asked.id, 'PM-0003')
})

test('a requested difficulty the library does not have is replaced by the nearest one, visibly', () => {
  const fake = { questions: [{ category: 'metrics', difficulty: 'medium' }, { category: 'metrics', difficulty: 'hard' }], difficulties: ['easy', 'medium', 'hard'] }
  assert.deepEqual(difficultiesFor(fake, 'metrics'), ['medium', 'hard'])
  assert.equal(nearestDifficulty(['medium', 'hard'], 'easy'), 'medium')
  assert.equal(nearestDifficulty(['easy', 'hard'], 'medium'), 'easy')
  assert.equal(nearestDifficulty(['medium'], 'hard'), 'medium')
})
