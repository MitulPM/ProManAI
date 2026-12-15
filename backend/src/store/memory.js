// In-memory store: the default, so the service runs with no database at all.
// Single process only. With DATA_FILE set it writes a JSON snapshot after every change, which is enough
// for one long-running instance (a VM or a container). Vercel functions need the Postgres store.
import { readFileSync, writeFileSync, renameSync } from 'node:fs'

const clone = (v) => (v == null ? v : structuredClone(v))

export function makeMemoryStore(config = {}) {
  const empty = () => ({ users: new Map(), tokens: new Map(), sessions: new Map(), turns: new Map(), evaluations: new Map(), plans: new Map(), audio: new Map() })
  let db = empty()

  const save = () => {
    if (!config.dataFile) return
    const plain = {
      users: [...db.users.values()],
      tokens: [...db.tokens],
      sessions: [...db.sessions.values()],
      turns: [...db.turns.values()],
      evaluations: [...db.evaluations.values()],
      plans: [...db.plans.values()],
      audio: [...db.audio.values()],
    }
    const tmp = `${config.dataFile}.tmp`
    writeFileSync(tmp, JSON.stringify(plain))
    renameSync(tmp, config.dataFile)
  }

  return {
    kind: 'memory',
    async ready() {
      if (!config.dataFile) return
      try {
        const saved = JSON.parse(readFileSync(config.dataFile, 'utf8'))
        db = {
          users: new Map(saved.users.map((u) => [u.id, u])),
          tokens: new Map(saved.tokens),
          sessions: new Map(saved.sessions.map((s) => [s.id, s])),
          turns: new Map(saved.turns.map((t) => [t.id, t])),
          evaluations: new Map(saved.evaluations.map((e) => [e.id, e])),
          plans: new Map(saved.plans.map((p) => [p.id, p])),
          audio: new Map(saved.audio.map((a) => [a.id, a])),
        }
      } catch { /* no snapshot yet, or unreadable: start empty */ }
    },

    async createUser(u) { db.users.set(u.id, clone(u)); save() },
    async getUser(id) { return clone(db.users.get(id) || null) },
    async createToken(token, userId) { db.tokens.set(token, userId); save() },
    async getUserIdByToken(token) { return db.tokens.get(token) || null },

    async createSession(s) { db.sessions.set(s.id, clone(s)); save() },
    async getSession(id) { return clone(db.sessions.get(id) || null) },
    async updateSession(s) { if (db.sessions.has(s.id)) { db.sessions.set(s.id, clone(s)); save() } },
    async listSessions(userId) { return [...db.sessions.values()].filter((s) => s.user_id === userId).map(clone) },
    async findActiveSession(userId) { const s = [...db.sessions.values()].find((x) => x.user_id === userId && x.status === 'in_progress'); return clone(s || null) },
    async deleteSession(id) {
      db.sessions.delete(id)
      for (const [k, t] of db.turns) if (t.session_id === id) db.turns.delete(k)
      for (const [k, e] of db.evaluations) if (e.session_id === id) db.evaluations.delete(k)
      for (const [k, a] of db.audio) if (a.session_id === id) db.audio.delete(k)
      save()
    },

    async addTurn(t) { db.turns.set(t.id, clone(t)); save() },
    async getTurn(id) { return clone(db.turns.get(id) || null) },
    async updateTurn(t) { if (db.turns.has(t.id)) { db.turns.set(t.id, clone(t)); save() } },
    async listTurns(sessionId) {
      return [...db.turns.values()].filter((t) => t.session_id === sessionId).sort((a, b) => a.turn_no - b.turn_no).map(clone)
    },

    async createEvaluation(e) { db.evaluations.set(e.id, clone(e)); save() },
    async getEvaluation(id) { return clone(db.evaluations.get(id) || null) },
    async getEvaluationBySession(sessionId) {
      const all = [...db.evaluations.values()].filter((e) => e.session_id === sessionId).sort((a, b) => a.created_at.localeCompare(b.created_at))
      return clone(all.at(-1) || null)
    },
    async updateEvaluation(e) { if (db.evaluations.has(e.id)) { db.evaluations.set(e.id, clone(e)); save() } },
    async purgeExpired(nowMs) {
      let n = 0
      for (const [k, e] of db.evaluations) if (Date.parse(e.delete_after) <= nowMs) { db.evaluations.delete(k); n++ }
      for (const [k, a] of db.audio) if (Date.parse(a.delete_after) <= nowMs) { db.audio.delete(k); n++ }
      if (n) save()
      return n
    },

    async createPlan(p) { db.plans.set(p.id, clone(p)); save() },
    async getPlan(id) { return clone(db.plans.get(id) || null) },
    async updatePlan(p) { if (db.plans.has(p.id)) { db.plans.set(p.id, clone(p)); save() } },
    async listPlans(userId) { return [...db.plans.values()].filter((p) => p.user_id === userId).map(clone) },

    async addAudioSegment(a) { db.audio.set(a.id, clone(a)); save() },
    async listAudioSegments(sessionId) { return [...db.audio.values()].filter((a) => a.session_id === sessionId).map(clone) },
    async listExpiredAudio(nowMs) { return [...db.audio.values()].filter((a) => Date.parse(a.delete_after) <= nowMs).map(clone) },

    // Test helper: wipe everything.
    async reset() { db = empty(); save() },
  }
}
