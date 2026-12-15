// AWS Signature Version 4 for S3-compatible object stores: Cloudflare R2, Backblaze B2,
// Supabase Storage, MinIO and S3 itself. Written here rather than pulled from an SDK so the
// default build still installs nothing; only the object-store driver uses it.
//
// Two forms are implemented: a header signature (used for PUT/GET/DELETE/HEAD/LIST from the
// server) and a query signature (a presigned URL, handed to a browser so it can fetch one object
// without holding a key).
import { createHash, createHmac } from 'node:crypto'

export const EMPTY_SHA256 = createHash('sha256').update('').digest('hex')
export const UNSIGNED_PAYLOAD = 'UNSIGNED-PAYLOAD'

const sha256Hex = (data) => createHash('sha256').update(data).digest('hex')
const hmac = (key, data) => createHmac('sha256', key).update(data).digest()

// RFC 3986: everything except A-Z a-z 0-9 - _ . ~ is percent-encoded, and a space is %20.
export const encodeRfc3986 = (value) =>
  encodeURIComponent(String(value)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

// A path is encoded segment by segment so the separators survive.
export const encodePath = (pathname) => pathname.split('/').map(encodeRfc3986).join('/')

// Canonical query string: every pair encoded, sorted by key then value.
export function canonicalQuery(params) {
  const pairs = []
  for (const [k, v] of params instanceof URLSearchParams ? params.entries() : Object.entries(params || {})) {
    if (v == null) continue
    pairs.push([encodeRfc3986(k), encodeRfc3986(v)])
  }
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
  return pairs.map(([k, v]) => `${k}=${v}`).join('&')
}

export const amzDate = (date = new Date()) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
export const dateStampOf = (stamp) => stamp.slice(0, 8)

const signingKey = (secretAccessKey, dateStamp, region, service) => {
  let key = hmac(`AWS4${secretAccessKey}`, dateStamp)
  key = hmac(key, region)
  key = hmac(key, service)
  return hmac(key, 'aws4_request')
}

const scopeOf = (dateStamp, region, service) => `${dateStamp}/${region}/${service}/aws4_request`

const payloadHashOf = (body) => {
  if (body == null) return EMPTY_SHA256
  if (typeof body === 'string') return sha256Hex(body)
  return sha256Hex(Buffer.isBuffer(body) ? body : Buffer.from(body))
}

// Header signing. Returns the headers to send (lowercase names, including Authorization).
export function signRequest({ method = 'GET', url, headers = {}, body = null, accessKeyId, secretAccessKey, sessionToken, region = 'auto', service = 's3', now = new Date() }) {
  const u = typeof url === 'string' ? new URL(url) : new URL(url.toString())
  const stamp = amzDate(now)
  const dateStamp = dateStampOf(stamp)
  const payloadHash = payloadHashOf(body)

  const signed = {}
  for (const [k, v] of Object.entries(headers)) if (v != null && v !== '') signed[k.toLowerCase()] = String(v).trim()
  signed.host = u.host
  signed['x-amz-date'] = stamp
  signed['x-amz-content-sha256'] = payloadHash
  if (sessionToken) signed['x-amz-security-token'] = sessionToken

  const names = Object.keys(signed).sort()
  const canonicalHeaders = names.map((n) => `${n}:${signed[n].replace(/\s+/g, ' ')}\n`).join('')
  // The caller passes a URL whose path is already RFC 3986 encoded (the driver encodes the key),
  // so the canonical URI is the pathname exactly as it appears. Encoding it again would double-encode.
  const canonicalRequest = [
    method.toUpperCase(),
    u.pathname,
    canonicalQuery(u.searchParams),
    canonicalHeaders,
    names.join(';'),
    payloadHash,
  ].join('\n')

  const scope = scopeOf(dateStamp, region, service)
  const stringToSign = ['AWS4-HMAC-SHA256', stamp, scope, sha256Hex(canonicalRequest)].join('\n')
  const signature = hmac(signingKey(secretAccessKey, dateStamp, region, service), stringToSign).toString('hex')

  const out = { ...signed }
  delete out.authorization
  out.authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`
  return { headers: out, signature, amzDate: stamp, canonicalRequest, stringToSign, signedHeaders: names }
}

// Query signing: the URL a browser can use until it expires. Only the host header is signed.
export function presignUrl({ method = 'GET', url, accessKeyId, secretAccessKey, sessionToken, region = 'auto', service = 's3', expiresSeconds = 300, now = new Date() }) {
  const u = new URL(typeof url === 'string' ? url : url.toString())
  const stamp = amzDate(now)
  const dateStamp = dateStampOf(stamp)
  const scope = scopeOf(dateStamp, region, service)

  u.searchParams.set('X-Amz-Algorithm', 'AWS4-HMAC-SHA256')
  u.searchParams.set('X-Amz-Credential', `${accessKeyId}/${scope}`)
  u.searchParams.set('X-Amz-Date', stamp)
  u.searchParams.set('X-Amz-Expires', String(Math.max(1, Math.floor(expiresSeconds))))
  u.searchParams.set('X-Amz-SignedHeaders', 'host')
  if (sessionToken) u.searchParams.set('X-Amz-Security-Token', sessionToken)

  // The caller passes a URL whose path is already RFC 3986 encoded (the driver encodes the key),
  // so the canonical URI is the pathname exactly as it appears. Encoding it again would double-encode.
  const canonicalRequest = [
    method.toUpperCase(),
    u.pathname,
    canonicalQuery(u.searchParams),
    `host:${u.host}\n`,
    'host',
    UNSIGNED_PAYLOAD,
  ].join('\n')

  const stringToSign = ['AWS4-HMAC-SHA256', stamp, scope, sha256Hex(canonicalRequest)].join('\n')
  const signature = hmac(signingKey(secretAccessKey, dateStamp, region, service), stringToSign).toString('hex')
  u.searchParams.set('X-Amz-Signature', signature)
  return u.toString()
}
