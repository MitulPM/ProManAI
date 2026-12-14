import { makeMemoryStore } from './memory.js'

// One switch, two implementations. The engine only ever talks to this interface.
export async function makeStore(config) {
  if (config.store === 'postgres') {
    if (!config.databaseUrl) throw new Error('STORE=postgres needs DATABASE_URL (a Neon or Postgres connection string).')
    const { makePostgresStore } = await import('./postgres.js')
    const store = makePostgresStore(config)
    await store.ready()
    return store
  }
  const store = makeMemoryStore(config)
  await store.ready()
  return store
}
