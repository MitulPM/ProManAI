// Netlify function entry point. Same router as the Vercel function and the local server.
// netlify.toml redirects /api/* here, so the browser keeps calling /api/v1/...
import { createApp } from '../../backend/src/app.js'

let appPromise = null
const app = () => (appPromise ||= createApp())

// Netlify hands over either the original URL (rawUrl) or the function path; both are mapped back to /api/...
export function apiPath(event) {
  const raw = event.rawUrl || event.path || '/'
  let path = raw
  if (/^https?:\/\//.test(raw)) {
    const u = new URL(raw)
    path = u.pathname + u.search
  }
  const direct = path.indexOf('/api/')
  if (direct >= 0) return path.slice(direct)
  const m = /^\/\.netlify\/functions\/api(\/.*)?$/.exec(path)
  if (m) return `/api${m[1] || ''}`
  return path
}

export const handler = async (event) => {
  const instance = await app()
  const headers = event.headers || {}
  const out = await instance.handle({
    method: event.httpMethod,
    url: apiPath(event),
    headers,
    body: event.body || '',
    ip: headers['x-nf-client-connection-ip'] || headers['client-ip'] || 'unknown',
  })
  return {
    statusCode: out.status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...(out.headers || {}) },
    body: out.body == null ? '' : JSON.stringify(out.body),
  }
}
