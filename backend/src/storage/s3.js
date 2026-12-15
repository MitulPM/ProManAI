// Any S3-compatible object store: Cloudflare R2, Backblaze B2, Supabase Storage, MinIO, AWS S3.
// The signature is computed here (see sigv4.js) so this driver adds no dependency.
import { encodePath, signRequest } from './sigv4.js'
import { toBuffer, notFound, StorageError } from './util.js'

export function makeS3Storage(config = {}, { fetchImpl = globalThis.fetch } = {}) {
  const s = config.storage || {}
  const endpoint = String(s.endpoint || '').replace(/\/+$/, '')
  const bucket = s.bucket || ''
  const region = s.region || 'auto'
  const prefix = String(s.prefix || '').replace(/^\/+|\/+$/g, '')
  const pathStyle = s.pathStyle !== false

  const fullKey = (key) => [prefix, key].filter(Boolean).join('/')

  const urlFor = (key, query) => {
    const encoded = encodePath(fullKey(key))
    const url = new URL(pathStyle ? `${endpoint}/${bucket}/${encoded}` : `${new URL(endpoint).protocol}//${bucket}.${new URL(endpoint).host}/${encoded}`)
    for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, v)
    return url
  }

  async function send(method, key, { body = null, contentType, query } = {}) {
    const url = urlFor(key, query)
    const headers = {}
    if (contentType) headers['content-type'] = contentType
    if (body != null) headers['content-length'] = String(body.length)
    const signed = signRequest({
      method, url, headers, body,
      accessKeyId: s.accessKeyId, secretAccessKey: s.secretAccessKey, sessionToken: s.sessionToken,
      region, service: 's3',
    })
    const res = await fetchImpl(url.toString(), {
      method,
      headers: { ...headers, authorization: signed.headers.authorization, 'x-amz-date': signed.amzDate, 'x-amz-content-sha256': signed.headers['x-amz-content-sha256'], ...(s.sessionToken ? { 'x-amz-security-token': s.sessionToken } : {}) },
      body: body == null ? undefined : body,
    })
    if (res.status === 404) return { res, missing: true }
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new StorageError(`S3 ${method} ${key} failed with ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`, { code: 's3_error', status: res.status, key })
    }
    return { res }
  }

  const storage = {
    kind: 's3',
    describe: () => ({ driver: 's3', bucket, endpoint, region, prefix, durable: true, note: 'S3-compatible object store; keys never leave the server.' }),
    async ready() {
      if (!endpoint || !bucket || !s.accessKeyId || !s.secretAccessKey) {
        throw new StorageError('STORAGE_DRIVER=s3 needs STORAGE_ENDPOINT, STORAGE_BUCKET, STORAGE_ACCESS_KEY_ID and STORAGE_SECRET_ACCESS_KEY.', { code: 's3_config' })
      }
      return storage
    },

    async put(key, body, opts = {}) {
      const buf = toBuffer(body)
      await send('PUT', key, { body: buf, contentType: opts.contentType || 'application/octet-stream' })
      return { key, bytes: buf.length, driver: 's3' }
    },
    async get(key) {
      const { res, missing } = await send('GET', key)
      if (missing) throw notFound(key)
      return { key, body: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get('content-type') || 'application/octet-stream' }
    },
    async head(key) {
      const { res, missing } = await send('HEAD', key)
      if (missing) return { key, exists: false }
      return { key, exists: true, bytes: Number(res.headers.get('content-length') || 0), modified_at: res.headers.get('last-modified') || null }
    },
    async remove(key) {
      const { missing } = await send('DELETE', key)
      return !missing
    },
    async list(keyPrefix = '') {
      const { res } = await send('GET', '', { query: { 'list-type': '2', prefix: fullKey(keyPrefix), 'max-keys': '1000' } })
      const xml = await res.text()
      const out = []
      for (const block of xml.split('<Contents>').slice(1)) {
        const key = /<Key>([\s\S]*?)<\/Key>/.exec(block)?.[1]
        if (!key) continue
        const bytes = Number(/<Size>(\d+)<\/Size>/.exec(block)?.[1] || 0)
        const modified = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(block)?.[1] || null
        out.push({ key: decodeXml(key).replace(`${prefix}/`, ''), bytes, modified_at: modified })
      }
      return out
    },
  }
  return storage
}

const decodeXml = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
