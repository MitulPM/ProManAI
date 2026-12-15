// Local HTTP server: `node backend/server.js` (or `npm run api:backend`).
// The same app is served by the Vercel function in api/[...path].js.
import http from 'node:http'
import { createApp } from './src/app.js'

const PORT = Number(process.env.PORT || 8788)

const app = await createApp()
const cors = app.cfg.corsOrigin

http.createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const raw = Buffer.concat(chunks).toString('utf8')
  const out = await app.handle({
    method: req.method,
    url: req.url,
    headers: req.headers,
    body: raw,
    ip: req.socket?.remoteAddress || 'unknown',
  })
  res.writeHead(out.status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': cors,
    'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'access-control-allow-headers': 'authorization,content-type',
    ...(out.headers || {}),
  })
  res.end(out.body == null ? '' : JSON.stringify(out.body))
}).listen(PORT, () => {
  console.log(`ProManAI backend on http://localhost:${PORT}/api/v1`)
  console.log(`store: ${app.store.kind}   models: ${Object.entries(app.ai.describe()).map(([k, v]) => `${k}=${v.provider}`).join(' ')}`)
})
