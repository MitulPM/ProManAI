// Postgres store (Neon or any Postgres). Same interface as the memory store.
// `pg` is imported only when this store is used, so the default build needs no dependencies.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
export const SCHEMA_FILE = join(HERE, 'schema.sql')

export function makePostgresStore(config, { query } = {}) {
  let run = query
  const q = (text, params = []) => run(text, params)

  const store = {
    kind: 'postgres',

    async ready() {
      if (!run) {
        const pg = await import('pg')
        const Pool = pg.Pool || pg.default?.Pool
        const pool = new Pool({
          connectionString: config.databaseUrl,
          max: Number(process.env.PG_POOL_MAX || 3),
          ssl: /sslmode=disable/.test(config.databaseUrl) ? false : { rejectUnauthorized: false },
        })
        run = (text, params) => pool.query(text, params)
      }
      const schema = readFileSync(SCHEMA_FILE, 'utf8')
      for (const statement of schema.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) await q(statement)
      return store
    },

    async createUser(u) { await q('INSERT INTO users (id, kind, created_at) VALUES ($1,$2,$3) ON CONFLICT (id) DO NOTHING', [u.id, u.kind, u.created_at]) },
    async getUser(id) { const r = await q('SELECT id, kind, created_at FROM users WHERE id=$1', [id]); return r.rows[0] || null },
    async createToken(token, userId) { await q('INSERT INTO tokens (token, user_id) VALUES ($1,$2) ON CONFLICT (token) DO NOTHING', [token, userId]) },
    async getUserIdByToken(token) { const r = await q('SELECT user_id FROM tokens WHERE token=$1', [token]); return r.rows[0]?.user_id || null },

    async createSession(s) { await q('INSERT INTO sessions (id, user_id, status, created_at, data) VALUES ($1,$2,$3,$4,$5)', [s.id, s.user_id, s.status, s.created_at, JSON.stringify(s)]) },
    async getSession(id) { const r = await q('SELECT data FROM sessions WHERE id=$1', [id]); return r.rows[0]?.data || null },
    async updateSession(s) { await q('UPDATE sessions SET status=$2, data=$3 WHERE id=$1', [s.id, s.status, JSON.stringify(s)]) },
    async listSessions(userId) { const r = await q('SELECT data FROM sessions WHERE user_id=$1 ORDER BY created_at DESC', [userId]); return r.rows.map((x) => x.data) },
    async findActiveSession(userId) {
      const r = await q("SELECT data FROM sessions WHERE user_id=$1 AND status='in_progress' ORDER BY created_at DESC LIMIT 1", [userId])
      return r.rows[0]?.data || null
    },
    async deleteSession(id) {
      await q('DELETE FROM sessions WHERE id=$1', [id]) // turns, evaluations and audio cascade
    },

    async addTurn(t) { await q('INSERT INTO turns (id, session_id, turn_no, role, data) VALUES ($1,$2,$3,$4,$5)', [t.id, t.session_id, t.turn_no, t.role, JSON.stringify(t)]) },
    async getTurn(id) { const r = await q('SELECT data FROM turns WHERE id=$1', [id]); return r.rows[0]?.data || null },
    async updateTurn(t) { await q('UPDATE turns SET data=$2 WHERE id=$1', [t.id, JSON.stringify(t)]) },
    async listTurns(sessionId) { const r = await q('SELECT data FROM turns WHERE session_id=$1 ORDER BY turn_no ASC', [sessionId]); return r.rows.map((x) => x.data) },

    async createEvaluation(e) { await q('INSERT INTO evaluations (id, session_id, status, delete_after, data) VALUES ($1,$2,$3,$4,$5)', [e.id, e.session_id, e.status, e.delete_after, JSON.stringify(e)]) },
    async getEvaluation(id) { const r = await q('SELECT data FROM evaluations WHERE id=$1', [id]); return r.rows[0]?.data || null },
    async getEvaluationBySession(sessionId) {
      const r = await q('SELECT data FROM evaluations WHERE session_id=$1 ORDER BY delete_after DESC, id DESC LIMIT 1', [sessionId])
      return r.rows[0]?.data || null
    },
    async updateEvaluation(e) { await q('UPDATE evaluations SET status=$2, delete_after=$3, data=$4 WHERE id=$1', [e.id, e.status, e.delete_after, JSON.stringify(e)]) },
    async purgeExpired(nowMs) {
      const iso = new Date(nowMs).toISOString()
      const a = await q('DELETE FROM evaluations WHERE delete_after <= $1', [iso])
      const b = await q('DELETE FROM audio_segments WHERE delete_after <= $1', [iso])
      return (a.rowCount || 0) + (b.rowCount || 0)
    },

    async createPlan(p) { await q('INSERT INTO plans (id, user_id, created_at, data) VALUES ($1,$2,$3,$4)', [p.id, p.user_id, p.created_at, JSON.stringify(p)]) },
    async getPlan(id) { const r = await q('SELECT data FROM plans WHERE id=$1', [id]); return r.rows[0]?.data || null },
    async updatePlan(p) { await q('UPDATE plans SET data=$2 WHERE id=$1', [p.id, JSON.stringify(p)]) },
    async listPlans(userId) { const r = await q('SELECT data FROM plans WHERE user_id=$1 ORDER BY created_at DESC', [userId]); return r.rows.map((x) => x.data) },

    async addAudioSegment(a) { await q('INSERT INTO audio_segments (id, session_id, delete_after, data) VALUES ($1,$2,$3,$4)', [a.id, a.session_id, a.delete_after, JSON.stringify(a)]) },
    async listAudioSegments(sessionId) { const r = await q('SELECT data FROM audio_segments WHERE session_id=$1 ORDER BY id ASC', [sessionId]); return r.rows.map((x) => x.data) },
    async listExpiredAudio(nowMs) { const r = await q('SELECT data FROM audio_segments WHERE delete_after <= $1', [new Date(nowMs).toISOString()]); return r.rows.map((x) => x.data) },

    async reset() { await q('TRUNCATE users, tokens, sessions, turns, evaluations, plans, audio_segments CASCADE') },
  }
  return store
}
