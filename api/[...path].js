// Vercel serverless entry point. Every /api/* request lands here and goes through the same router.
// Runtime: Node. No framework, no build step.
import { createApp } from '../backend/src/app.js'

let appPromise = null
const app = () => (appPromise ||= createApp())

export default async function handler(req, res) {
  const instance = await app()
  // Vercel parses JSON bodies for us; re-serialise so the router sees one shape in every runtime.
  const body = req.body == null ? '' : typeof req.body === 'string' ? req.body : JSON.stringify(req.body)
  const out = await instance.handle({
    method: req.method,
    url: req.url,
    headers: req.headers,
    body,
    ip: (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown',
  })
  res.statusCode = out.status
  for (const [k, v] of Object.entries(out.headers || {})) res.setHeader(k, v)
  if (out.body == null) return res.end()
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(out.body))
}
