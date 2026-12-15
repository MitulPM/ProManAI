// Object storage: the signer against known vectors, every driver against its own fake, and the
// retention path through the app.
// Run with: npm run test:backend
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { signRequest, presignUrl, encodePath } from '../src/storage/sigv4.js'
import { makeMemoryStorage } from '../src/storage/memory.js'
import { makeLocalStorage } from '../src/storage/local.js'
import { makeS3Storage } from '../src/storage/s3.js'
import { makeMegaStorage } from '../src/storage/mega.js'
import { makeStorage, objectKey, extensionFor } from '../src/storage/index.js'
import { makeAI } from '../src/ai/index.js'
import { makeMemoryStore } from '../src/store/memory.js'
import { createApp } from '../src/app.js'

const CREDS = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' }
const NOW = new Date('2026-12-15T07:00:00.000Z')
const stubConfig = { asr: { provider: 'stub' }, llm: { provider: 'stub' }, tts: { provider: 'stub' }, evaluator: { provider: 'stub' } }
const GOOD_ANSWER = 'I would start by defining the metric and its denominator, then cut the drop by platform, channel, new against returning users, and release timing. That separates a mix shift from a real behaviour change, and then I would find the funnel step where it starts and watch a guardrail metric while fixing it.'

// Expected values were produced independently with botocore's S3SigV4Auth and S3SigV4QueryAuth for
// the same requests, credentials and timestamp.
const VECTORS = [
  { method: 'PUT', url: `https://acct.r2.cloudflarestorage.com/bucket/${encodePath('promanai/sessions/s-1/audio/a-1.webm')}`, headers: { 'content-type': 'audio/webm', 'content-length': '17' }, body: Buffer.from('hello audio bytes'), region: 'auto', signature: '906287d34312fcb08e0ae822a3f632af16e3cb778e7dc13e42428f9ddcfbde7b' },
  { method: 'GET', url: `https://acct.r2.cloudflarestorage.com/bucket/${encodePath('some/key with spaces+plus.txt')}`, headers: {}, body: null, region: 'auto', signature: '61cbb75f52ad9c2e7e715bdcb99b447616fb81cc24ef25e1c4c28a2d9d8e738a' },
  { method: 'GET', url: 'https://s3.us-east-1.amazonaws.com/examplebucket?list-type=2&prefix=promanai%2F&max-keys=1000', headers: {}, body: null, region: 'us-east-1', signature: '9658fe3b8e936e80225a937df7c0e83287979525361069ada4f1e433ce6b88cf' },
  { method: 'HEAD', url: `https://acct.r2.cloudflarestorage.com/bucket/${encodePath('k/üñïcode name.txt')}`, headers: {}, body: null, region: 'auto', signature: '55d0fa28f546512679907f4427efdad510ec15b8021b40d08481076982d03842' },
]

test('sigv4 header signatures match the published vectors', () => {
  for (const v of VECTORS) {
    const out = signRequest({ method: v.method, url: v.url, headers: v.headers, body: v.body, ...CREDS, region: v.region, service: 's3', now: NOW })
    assert.equal(out.signature, v.signature, `${v.method} ${v.url}`)
    assert.match(out.headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20261215\//)
    assert.equal(out.headers['x-amz-date'], '20261215T070000Z')
  }
})

test('sigv4 presigned URLs match the published vectors and carry an expiry', () => {
  const url = presignUrl({ url: `https://acct.r2.cloudflarestorage.com/bucket/${encodePath('promanai/sessions/s-1/audio/a-1.webm')}`, ...CREDS, region: 'auto', expiresSeconds: 300, now: NOW })
  const parsed = new URL(url)
  assert.equal(parsed.searchParams.get('X-Amz-Signature'), '5cb47ccd5bbf1e35eceac0fe1cb199c0915161b0f5b72c2f6ada5317e011bca7')
  assert.equal(parsed.searchParams.get('X-Amz-Expires'), '300')
  assert.equal(parsed.searchParams.get('X-Amz-SignedHeaders'), 'host')
})

test('the memory driver round-trips an object', async () => {
  const s = await makeMemoryStorage().ready()
  await s.put('promanai/a/b.txt', 'hello', { contentType: 'text/plain' })
  assert.equal((await s.get('promanai/a/b.txt')).body.toString(), 'hello')
  assert.equal((await s.head('promanai/a/b.txt')).exists, true)
  assert.equal((await s.list('promanai/a/')).length, 1)
  assert.equal(await s.remove('promanai/a/b.txt'), true)
  assert.equal((await s.head('promanai/a/b.txt')).exists, false)
  await assert.rejects(() => s.get('promanai/a/b.txt'), /No object/)
})

test('the local driver round-trips an object and refuses to escape its directory', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'promanai-'))
  const s = await makeLocalStorage({ storage: { localDir: dir } }).ready()
  await s.put('promanai/sessions/s-1/audio/a-1.webm', Buffer.from('abc'))
  assert.equal((await s.get('promanai/sessions/s-1/audio/a-1.webm')).body.toString(), 'abc')
  assert.equal((await s.list('promanai/sessions/')).length, 1)
  assert.equal(await s.remove('promanai/sessions/s-1/audio/a-1.webm'), true)
  await assert.rejects(() => s.get('../../etc/passwd'), /escapes the storage directory/)
})

function fakeS3() {
  const objects = new Map()
  const seen = []
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = Buffer.concat(chunks)
    const url = new URL(req.url, 'http://fake')
    const key = decodeURIComponent(url.pathname.replace(/^\/bucket\/?/, ''))
    seen.push({ method: req.method, key, authorization: req.headers.authorization, date: req.headers['x-amz-date'], sha: req.headers['x-amz-content-sha256'] })
    if (req.method === 'PUT') { objects.set(key, body); res.writeHead(200); return res.end('') }
    if (req.method === 'GET' && url.searchParams.get('list-type') === '2') {
      const prefix = url.searchParams.get('prefix') || ''
      const items = [...objects.entries()].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => `<Contents><Key>${k}</Key><Size>${v.length}</Size><LastModified>2026-12-15T07:00:00.000Z</LastModified></Contents>`).join('')
      res.writeHead(200, { 'content-type': 'application/xml' })
      return res.end(`<?xml version="1.0"?><ListBucketResult>${items}</ListBucketResult>`)
    }
    if (req.method === 'GET') { if (!objects.has(key)) { res.writeHead(404); return res.end('') } res.writeHead(200, { 'content-type': 'audio/webm' }); return res.end(objects.get(key)) }
    if (req.method === 'HEAD') { if (!objects.has(key)) { res.writeHead(404); return res.end() } res.writeHead(200, { 'content-length': String(objects.get(key).length) }); return res.end() }
    if (req.method === 'DELETE') { const had = objects.delete(key); res.writeHead(had ? 204 : 404); return res.end('') }
    res.writeHead(400); res.end('')
  })
  return { server, objects, seen }
}

test('the S3 driver signs every call and round-trips an object against a bucket', async () => {
  const { server, objects, seen } = fakeS3()
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const endpoint = `http://127.0.0.1:${server.address().port}`
  try {
    const s = await makeS3Storage({ storage: { endpoint, bucket: 'bucket', region: 'auto', prefix: 'promanai', ...CREDS } }).ready()
    const put = await s.put('sessions/s-1/audio/a-1.webm', Buffer.from('audio!'), { contentType: 'audio/webm' })
    assert.equal(put.key, 'sessions/s-1/audio/a-1.webm')
    assert.equal(put.bytes, 6)
    assert.equal(objects.get('promanai/sessions/s-1/audio/a-1.webm').toString(), 'audio!')

    const got = await s.get('sessions/s-1/audio/a-1.webm')
    assert.equal(got.body.toString(), 'audio!')
    assert.equal((await s.head('sessions/s-1/audio/a-1.webm')).bytes, 6)
    assert.equal((await s.head('sessions/s-1/audio/missing.webm')).exists, false)
    const listed = await s.list('sessions/s-1/')
    assert.deepEqual(listed.map((o) => o.key), ['sessions/s-1/audio/a-1.webm'])
    assert.equal(await s.remove('sessions/s-1/audio/a-1.webm'), true)
    assert.equal(await s.remove('sessions/s-1/audio/a-1.webm'), false)

    assert.ok(seen.length >= 6)
    for (const call of seen) {
      assert.match(call.authorization, /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\//, `${call.method} ${call.key} is signed`)
      assert.ok(call.date, 'x-amz-date is sent')
      assert.ok(call.sha, 'x-amz-content-sha256 is sent')
    }
  } finally {
    await new Promise((r) => server.close(r))
  }
})

test('the S3 driver refuses to start without credentials', async () => {
  await assert.rejects(() => makeS3Storage({ storage: { endpoint: 'https://x', bucket: 'b' } }).ready(), /STORAGE_DRIVER=s3 needs/)
})

function fakeMegajs() {
  const dir = { name: 'ProManAI', directory: true, children: [] }
  dir.mkdir = async () => dir
  dir.upload = (opts, buf) => {
    const file = {
      name: opts.name, size: buf.length, directory: false, nodeId: `n-${opts.name}`, timestamp: 1765782000,
      downloadBuffer: async () => buf,
      delete: async () => { dir.children = dir.children.filter((c) => c !== file); return true },
    }
    dir.children.push(file)
    return { complete: Promise.resolve(file) }
  }
  class Storage {
    constructor() { this.root = { children: [dir] }; this.ready = Promise.resolve(this) }
    static fromJSON() { return new Storage() }
  }
  return { Storage, dir }
}

test('the MEGA driver round-trips an object through the client', async () => {
  const fake = fakeMegajs()
  const s = await makeMegaStorage({ storage: { driver: 'mega', megaSession: '{"fake":true}', megaFolder: 'ProManAI' } }, { megajs: fake }).ready()
  const put = await s.put('sessions/s-1/audio/a-1.webm', Buffer.from('mega-bytes'))
  assert.equal(put.bytes, 10)
  assert.equal(fake.dir.children[0].name, 'sessions__s-1__audio__a-1.webm', 'the key becomes a flat file name')
  assert.equal((await s.get('sessions/s-1/audio/a-1.webm')).body.toString(), 'mega-bytes')
  assert.equal((await s.head('sessions/s-1/audio/a-1.webm')).bytes, 10)
  assert.equal((await s.list('sessions/')).length, 1)
  assert.equal(await s.remove('sessions/s-1/audio/a-1.webm'), true)
  assert.equal((await s.head('sessions/s-1/audio/a-1.webm')).exists, false)
})

test('the MEGA driver says what is missing instead of failing silently', async () => {
  const fake = fakeMegajs()
  const s = makeMegaStorage({ storage: { driver: 'mega' } }, { megajs: fake })
  await assert.rejects(() => s.put('k', Buffer.from('x')), /needs MEGA_SESSION, or MEGA_EMAIL and MEGA_PASSWORD/)
})

test('makeStorage picks the driver from configuration', async () => {
  assert.equal((await makeStorage({ storage: { driver: 'memory' } })).kind, 'memory')
  assert.equal((await makeStorage({ storage: { driver: 'local', localDir: await mkdtemp(join(tmpdir(), 'promanai-')) } })).kind, 'local')
  const fake = fakeMegajs()
  const mega = await import('../src/storage/mega.js')
  assert.equal(mega.makeMegaStorage({ storage: { driver: 'mega', megaSession: '{}' } }, { megajs: fake }).kind, 'mega')
})

test('object keys and extensions follow one layout', () => {
  assert.equal(objectKey('promanai', 'sessions', 's-1', 'audio', 'a-1.webm'), 'promanai/sessions/s-1/audio/a-1.webm')
  assert.equal(extensionFor('audio/webm'), 'webm')
  assert.equal(extensionFor('audio/mpeg'), 'mp3')
  assert.equal(extensionFor('application/octet-stream'), 'bin')
})

async function boot(overrides = {}) {
  const clock = { t: Date.parse('2026-12-14T10:00:00.000Z') }
  const store = makeMemoryStore({})
  await store.ready()
  const storage = await makeMemoryStorage().ready()
  const app = await createApp({
    env: { NODE_ENV: 'test' },
    store,
    storage,
    ai: makeAI(stubConfig),
    now: () => clock.t,
    config: { env: 'test', questionsSource: 'markdown', ...(overrides.config || {}) },
  })
  const call = async (method, path, { token, body } = {}) =>
    app.handle({ method, path, headers: token ? { authorization: `Bearer ${token}` } : {}, body: body === undefined ? '' : JSON.stringify(body) })
  return { app, store, storage, clock, call, identity: async () => (await call('POST', '/api/v1/identity')).body }
}

test('retained audio goes to object storage and can be read back through the API', async () => {
  const { call, identity, storage, store } = await boot({ config: { retainAudio: true } })
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', industry: 'fintech', focus_area: 'metrics' } })
  const sessionId = start.body.session.id
  const audio = Buffer.from('pretend this is opus audio')

  const turn = await call('POST', `/api/v1/sessions/${sessionId}/turns/end`, {
    token,
    body: { event: 'TURN_END', question_id: start.body.question.id, turn_id: start.body.turn.id, text: GOOD_ANSWER, audio_base64: audio.toString('base64'), mime: 'audio/webm', audio_end_timestamp_ms: 4200 },
  })
  assert.equal(turn.status, 200)

  const listed = await call('GET', `/api/v1/sessions/${sessionId}/audio`, { token })
  assert.equal(listed.status, 200)
  assert.equal(listed.body.retain_audio, true)
  assert.equal(listed.body.storage.driver, 'memory')
  assert.equal(listed.body.segments.length, 1)
  const segment = listed.body.segments[0]
  assert.equal(segment.stored, true)
  assert.equal(segment.storage_driver, 'memory')
  assert.equal(segment.bytes, audio.length)

  const fetched = await call('GET', `/api/v1/sessions/${sessionId}/audio/${segment.id}`, { token })
  assert.equal(fetched.status, 200)
  assert.equal(Buffer.from(fetched.body.audio_base64, 'base64').toString(), 'pretend this is opus audio')

  const health = await call('GET', '/api/v1/health')
  assert.equal(health.body.storage.driver, 'memory')

  // The purge path removes the object before the record, and both go.
  const later = Date.parse('2026-12-14T10:00:00.000Z') + 31 * 86_400_000
  const expired = await store.listExpiredAudio(later)
  assert.equal(expired.length, 1)
  for (const s of expired) if (s.storage?.key) await storage.remove(s.storage.key)
  await store.purgeExpired(later)
  assert.equal((await storage.list('promanai/')).length, 0)
  const after = await call('GET', `/api/v1/sessions/${sessionId}/audio`, { token })
  assert.equal(after.body.segments.length, 0)
})

test('with retention off, audio is metadata only and there is nothing to fetch', async () => {
  const { call, identity, storage } = await boot()
  const { token } = await identity()
  const start = await call('POST', '/api/v1/sessions', { token, body: { level: 'APM', focus_area: 'metrics' } })
  const sessionId = start.body.session.id

  await call('POST', `/api/v1/sessions/${sessionId}/turns/end`, {
    token,
    body: { event: 'TURN_END', question_id: start.body.question.id, turn_id: start.body.turn.id, text: GOOD_ANSWER, audio_base64: Buffer.from('x').toString('base64'), mime: 'audio/webm', audio_end_timestamp_ms: 1000 },
  })

  const listed = await call('GET', `/api/v1/sessions/${sessionId}/audio`, { token })
  assert.equal(listed.body.retain_audio, false)
  assert.equal(listed.body.segments.length, 1)
  assert.equal(listed.body.segments[0].stored, false)
  assert.equal((await storage.list('')).length, 0, 'no bytes were written')

  const fetched = await call('GET', `/api/v1/sessions/${sessionId}/audio/${listed.body.segments[0].id}`, { token })
  assert.equal(fetched.status, 404)
  assert.equal(fetched.body.error.code, 'not_retained')
})

test('audio routes belong to the session owner', async () => {
  const { call, identity } = await boot({ config: { retainAudio: true } })
  const first = await identity()
  const second = await identity()
  const start = await call('POST', '/api/v1/sessions', { token: first.token, body: { level: 'APM', focus_area: 'metrics' } })
  const sessionId = start.body.session.id
  const other = await call('GET', `/api/v1/sessions/${sessionId}/audio`, { token: second.token })
  assert.equal(other.status, 404, 'another identity cannot list the segments')
  const anon = await call('GET', `/api/v1/sessions/${sessionId}/audio`)
  assert.equal(anon.status, 401)
})
