// One switch, four implementations. The engine only ever talks to this interface:
//   put(key, body, {contentType}) -> {key, bytes}
//   get(key) -> {body: Buffer, contentType, bytes}
//   head(key) -> {exists, bytes}
//   remove(key) -> boolean
//   list(prefix) -> [{key, bytes, modified_at}]
//
// memory is the default and needs nothing. local is a directory on one server. mega is a free MEGA
// account (20 GB). s3 is any S3-compatible store (Cloudflare R2, Backblaze B2, Supabase, MinIO, S3).
export async function makeStorage(config = {}) {
  const driver = config.storage?.driver || 'memory'
  let storage
  if (driver === 'mega') {
    const { makeMegaStorage } = await import('./mega.js')
    storage = makeMegaStorage(config)
  } else if (driver === 's3') {
    const { makeS3Storage } = await import('./s3.js')
    storage = makeS3Storage(config)
  } else if (driver === 'local') {
    const { makeLocalStorage } = await import('./local.js')
    storage = makeLocalStorage(config)
  } else {
    const { makeMemoryStorage } = await import('./memory.js')
    storage = makeMemoryStorage(config)
  }
  await storage.ready()
  return storage
}

export { objectKey, extensionFor } from './util.js'
