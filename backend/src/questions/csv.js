// A small RFC 4180 CSV reader: quoted fields, doubled quotes, embedded commas and newlines, CRLF.
// Google Sheets' CSV export uses all of them, so splitting on commas is not enough.
export function parseCsv(text) {
  const src = String(text).replace(/^\uFEFF/, '')
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 2; continue }
        quoted = false; i++; continue
      }
      field += c; i++; continue
    }
    if (c === '"') { quoted = true; i++; continue }
    if (c === ',') { row.push(field); field = ''; i++; continue }
    if (c === '\r') { i++; continue }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue }
    field += c; i++
  }
  if (field.length || row.length) { row.push(field); rows.push(row) }
  return rows
}

// Google Sheets puts a title, a subtitle and a note above the real header, so find the header by name
// rather than by position. Column order can change without breaking the import.
export function findHeader(rows, required = ['id', 'interview question']) {
  for (let i = 0; i < rows.length; i++) {
    const cells = (rows[i] || []).map((c) => String(c).trim().toLowerCase())
    if (required.every((need) => cells.some((c) => c === need || c.startsWith(need)))) return i
  }
  return -1
}

export const columnIndex = (header, names) => {
  const cells = header.map((c) => String(c).trim().toLowerCase())
  for (const name of names) {
    const exact = cells.indexOf(name.toLowerCase())
    if (exact >= 0) return exact
  }
  for (const name of names) {
    const partial = cells.findIndex((c) => c.startsWith(name.toLowerCase()))
    if (partial >= 0) return partial
  }
  return -1
}
