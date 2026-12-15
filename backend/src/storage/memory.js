// In-memory object store: the default. Nothing survives a restart, which is right for a single
// process and for tests, and wrong for a serverless host.
import { toBuffer, notFound } from './util.js'

export function makeMemoryStorage() {
  const objects = new Map()
  const stamp = () => new Date().toISOString()

  return {
    kind: 'memory',
    describe: () => ({ driver: 'memory', durable: false, note: 'Objects live in this process and are gone on restart.' }),
    async ready() { return this },

    async put(key, body, opts = {}) {
      const buf = toBuffer(body)
      objects.set(key, { body: buf, contentType: opts.contentType || 'application/octet-stream', modified_at: stamp() })
      return { key, bytes: buf.length, driver: 'memory' }
    },
    async get(key) {
      const o = objects.get(key)
      if (!o) throw notFound(key)
      return { key, body: o.body, contentType: o.contentType, bytes: o.body.length }
    },
    async head(key) {
      const o = objects.get(key)
      return o ? { key, exists: true, bytes: o.body.length, contentType: o.contentType, modified_at: o.modified_at } : { key, exists: false }
    },
    async remove(key) { return objects.delete(key) },
    async list(prefix = '') {
      return [...objects.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, o]) => ({ key: k, bytes: o.body.length, modified_at: o.modified_at }))
    },
    async reset() { objects.clear() },
  }
}
