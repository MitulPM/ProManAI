-- ProManAI backend schema (Postgres / Neon).
-- Every entity keeps its full document in `data jsonb`; the columns beside it exist only for lookups and
-- retention. That keeps the memory and Postgres stores identical, so the engine has one behaviour.
CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  kind text NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS tokens (
  token text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL,
  created_at timestamptz NOT NULL,
  data jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_status ON sessions (user_id, status);

CREATE TABLE IF NOT EXISTS turns (
  id text PRIMARY KEY,
  session_id text NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  turn_no integer NOT NULL,
  role text NOT NULL,
  data jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS turns_session ON turns (session_id, turn_no);

CREATE TABLE IF NOT EXISTS evaluations (
  id text PRIMARY KEY,
  session_id text NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  status text NOT NULL,
  delete_after timestamptz NOT NULL,
  data jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS evaluations_delete_after ON evaluations (delete_after);
CREATE INDEX IF NOT EXISTS evaluations_session ON evaluations (session_id);

CREATE TABLE IF NOT EXISTS plans (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  data jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS plans_user ON plans (user_id);

CREATE TABLE IF NOT EXISTS audio_segments (
  id text PRIMARY KEY,
  session_id text NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  delete_after timestamptz NOT NULL,
  data jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS audio_segments_session ON audio_segments (session_id);
