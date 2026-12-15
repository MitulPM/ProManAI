// MEGA, through megajs (the maintained Node client for MEGA's API). This is the driver behind
// STORAGE_DRIVER=mega: a free MEGA account gives 20 GB, and uploads do not use transfer quota.
//
// Two ways to authenticate: MEGA_EMAIL + MEGA_PASSWORD, or a session string from `npm run storage:session`
// (which is what a serverless host should use, because it skips a password login on every cold start).
import { toBuffer, notFound, StorageError } from './util.js'

export function makeMegaStorage(config = {}, { megajs } = {}) {
  const s = config.storage || {}
  const folderName = s.megaFolder || 'ProManAI'
  let pending = null

  // MEGA has one flat namespace per account, so a key becomes a file name and a directory per prefix.
  const fileName = (key) => String(key).split('/').filter(Boolean).join('__')
  const keyFromName = (name) => String(name).split('__').join('/')

  async function connect() {
    const lib = megajs || (await import('megajs'))
    const Storage = lib.Storage || lib.default?.Storage
    if (!Storage) throw new StorageError('megajs did not export Storage.', { code: 'mega_client' })
    let storage
    if (s.megaSession) {
      let json
      try { json = JSON.parse(s.megaSession) } catch { throw new StorageError('MEGA_SESSION must be the JSON string printed by npm run storage:session.', { code: 'mega_session' }) }
      try { storage = Storage.fromJSON(json) }
      catch (e) { throw new StorageError(`MEGA_SESSION could not be read (${e.message}). Regenerate it with npm run storage:session.`, { code: 'mega_session', cause: e }) }
    } else if (s.megaEmail && s.megaPassword) {
      storage = new Storage({ email: s.megaEmail, password: s.megaPassword })
    } else {
      throw new StorageError('STORAGE_DRIVER=mega needs MEGA_SESSION, or MEGA_EMAIL and MEGA_PASSWORD.', { code: 'mega_config' })
    }
    await storage.ready
    return storage
  }

  const client = () => (pending ||= connect())

  async function folder() {
    const storage = await client()
    const existing = (storage.root.children || []).find((c) => c.directory && c.name === folderName)
    return existing || storage.root.mkdir(folderName)
  }

  const findFile = async (key) => {
    const dir = await folder()
    return (dir.children || []).find((c) => !c.directory && c.name === fileName(key)) || null
  }

  const storage = {
    kind: 'mega',
    describe: () => ({ driver: 'mega', folder: folderName, auth: s.megaSession ? 'session' : s.megaEmail ? 'password' : 'none', durable: true, note: 'Files in a free MEGA account. Uploads use storage quota only; downloads count against transfer quota.' }),
    async ready() { return storage },

    async put(key, body, opts = {}) {
      const buf = toBuffer(body)
      const dir = await folder()
      const upload = dir.upload({ name: fileName(key), size: buf.length }, buf)
      const file = await (upload.complete || upload)
      if (!file) throw new StorageError(`MEGA did not return the uploaded file for ${key}.`, { code: 'mega_upload', key })
      return { key, bytes: buf.length, driver: 'mega', node: file.nodeId || null, contentType: opts.contentType || 'application/octet-stream' }
    },
    async get(key) {
      const file = await findFile(key)
      if (!file) throw notFound(key)
      const body = await file.downloadBuffer({})
      return { key, body, contentType: 'application/octet-stream', bytes: body.length }
    },
    async head(key) {
      const file = await findFile(key)
      if (!file) return { key, exists: false }
      return { key, exists: true, bytes: Number(file.size || 0), modified_at: file.timestamp ? new Date(file.timestamp * 1000).toISOString() : null }
    },
    async remove(key) {
      const file = await findFile(key)
      if (!file) return false
      await file.delete(true)
      return true
    },
    async list(keyPrefix = '') {
      const dir = await folder()
      const want = fileName(keyPrefix)
      return (dir.children || [])
        .filter((c) => !c.directory && c.name.startsWith(want))
        .map((c) => ({ key: keyFromName(c.name), bytes: Number(c.size || 0), modified_at: c.timestamp ? new Date(c.timestamp * 1000).toISOString() : null }))
    },
  }
  return storage
}
