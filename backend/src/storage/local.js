// A directory on disk. Right for one long-running server (a laptop, a VPS, `node backend/server.js`),
// wrong for a serverless host where each invocation starts on a fresh filesystem.
import { mkdir, readFile, writeFile, stat, rm, readdir } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { toBuffer, notFound, StorageError } from './util.js'

export function makeLocalStorage(config = {}) {
  const root = resolve(config.storage?.localDir || config.dataFileDir || '.data/objects')

  const pathFor = (key) => {
    const full = resolve(join(root, key))
    if (full !== root && !full.startsWith(root + sep)) throw new StorageError(`Refusing a key that escapes the storage directory: ${key}`, { code: 'bad_key', key })
    return full
  }

  return {
    kind: 'local',
    describe: () => ({ driver: 'local', dir: root, durable: true, note: 'Files on the local disk of the instance that wrote them.' }),
    async ready() { await mkdir(root, { recursive: true }); return this },

    async put(key, body, opts = {}) {
      const buf = toBuffer(body)
      const path = pathFor(key)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, buf)
      return { key, bytes: buf.length, driver: 'local', contentType: opts.contentType || 'application/octet-stream' }
    },
    async get(key) {
      const path = pathFor(key)
      try { return { key, body: await readFile(path), contentType: 'application/octet-stream', bytes: (await stat(path)).size } }
      catch (e) { if (e.code === 'ENOENT') throw notFound(key); throw e }
    },
    async head(key) {
      try { const s = await stat(pathFor(key)); return { key, exists: true, bytes: s.size, modified_at: s.mtime.toISOString() } }
      catch (e) { if (e.code === 'ENOENT') return { key, exists: false }; throw e }
    },
    async remove(key) {
      try { await rm(pathFor(key)); return true } catch (e) { if (e.code === 'ENOENT') return false; throw e }
    },
    async list(prefix = '') {
      const out = []
      const walk = async (dir) => {
        for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
          const full = join(dir, entry.name)
          if (entry.isDirectory()) await walk(full)
          else {
            const key = full.slice(root.length + 1).split(sep).join('/')
            if (key.startsWith(prefix)) { const s = await stat(full); out.push({ key, bytes: s.size, modified_at: s.mtime.toISOString() }) }
          }
        }
      }
      await walk(root)
      return out
    },
  }
}
