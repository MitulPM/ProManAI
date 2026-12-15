// Small HTTP helpers shared by the local server and the Vercel function.
export const ok = (body = {}, status = 200) => ({ status, body })
export const created = (body = {}) => ({ status: 201, body })
export const fail = (status, code, message, retryable = false) => ({ status, body: { error: { code, message, retryable } } })

export function parseJson(raw) {
  if (raw == null || raw === '') return {}
  if (typeof raw === 'object') return raw
  try {
    const v = JSON.parse(String(raw))
    return v && typeof v === 'object' ? v : {}
  } catch {
    return null // null means "not JSON", so the caller can answer 400 bad_json
  }
}

export function bearer(headers = {}) {
  const raw = headers.authorization || headers.Authorization || ''
  const m = /^Bearer\s+(.+)$/i.exec(String(raw))
  return m ? m[1].trim() : ''
}

export const nowIso = (ms) => new Date(ms).toISOString()
export const addDays = (ms, days) => ms + days * 86_400_000

// Per-user sliding window. Single instance only; a multi-instance deployment should move this to the database.
export function makeLimiter() {
  const hits = new Map()
  return function allow(userId, kind, perMinute) {
    const key = `${userId}:${kind}`
    const now = Date.now()
    const list = (hits.get(key) || []).filter((t) => now - t < 60_000)
    if (list.length >= perMinute) return false
    list.push(now)
    hits.set(key, list)
    return true
  }
}
