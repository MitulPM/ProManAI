// Shared helpers for the object-store drivers.

export class StorageError extends Error {
  constructor(message, { code = 'storage_error', status = 0, key = '', cause } = {}) {
    super(message)
    this.name = 'StorageError'
    this.code = code
    this.status = status
    this.key = key
    if (cause) this.cause = cause
  }
}

export const toBuffer = (body) => {
  if (Buffer.isBuffer(body)) return body
  if (body instanceof Uint8Array) return Buffer.from(body)
  if (typeof body === 'string') return Buffer.from(body)
  if (body && typeof body.arrayBuffer === 'function') return Buffer.from(body.arrayBuffer)
  throw new StorageError('Object body must be a Buffer, Uint8Array or string.', { code: 'bad_body' })
}

export const notFound = (key) => new StorageError(`No object at ${key}.`, { code: 'not_found', status: 404, key })

// One place that decides where an object lives, so every driver uses the same layout.
export const objectKey = (prefix, ...parts) => [prefix, ...parts].filter(Boolean).join('/')

const EXT = { 'audio/webm': 'webm', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/webm;codecs=opus': 'webm' }
export const extensionFor = (mime) => EXT[String(mime || '').toLowerCase()] || 'bin'
