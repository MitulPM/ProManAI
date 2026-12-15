// Runtime configuration. Everything has a working default, so the service runs with no env vars.
// Copy .env.example and fill in what you have; nothing here is required to start.
const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : d)
const str = (v, d) => (typeof v === 'string' && v.trim() ? v.trim() : d)

export function readConfig(env = process.env) {
  return {
    env: str(env.NODE_ENV, 'development'),
    version: '1.0.0',

    // Interview rules (brief section 5). All overridable so testing can shorten them.
    interviewMinutes: num(env.INTERVIEW_MINUTES, 20),
    maxSkips: num(env.MAX_SKIPS, 2),
    maxFollowUps: num(env.MAX_FOLLOW_UPS, 5),
    maxAnswerChars: num(env.MAX_ANSWER_CHARS, 4000),
    maxSessionBytes: num(env.MAX_SESSION_BYTES, 200_000),
    maxGapMs: num(env.MAX_GAP_MS, 30_000),          // most time one call can charge
    dropAfterMs: num(env.DROP_AFTER_MS, 120_000),   // a gap this long ends the session as dropped
    evaluationMaxAttempts: num(env.EVALUATION_MAX_ATTEMPTS, 5),
    evaluationRetentionDays: num(env.EVALUATION_RETENTION_DAYS, 30),
    ratePerMinute: {
      engine: num(env.RATE_ENGINE, 60),
      draft: num(env.RATE_DRAFT, 40),
      evaluation: num(env.RATE_EVALUATION, 6),
      identity: num(env.RATE_IDENTITY, 10),
    },

    // Question bank. "auto" serves the Google Sheet and falls back to the repo files if it is unreachable.
    questionsSource: str(env.QUESTIONS_SOURCE, 'auto'), // auto | sheet | markdown
    questionsSheetId: str(env.QUESTIONS_SHEET_ID, '1pkHkY94wBEkqZ4_hjf9IiRpvEi7HR-0roZXHcPZC_Zo'),
    questionsSheetName: str(env.QUESTIONS_SHEET_NAME, 'QUESTION BANK'),
    questionsSheetUrl: str(env.QUESTIONS_SHEET_URL, ''),
    questionsSheetTimeoutMs: num(env.QUESTIONS_SHEET_TIMEOUT_MS, 6000),

    // Storage: "memory" (default, single instance) or "postgres" when DATABASE_URL is set.
    store: str(env.STORE, env.DATABASE_URL ? 'postgres' : 'memory'),
    databaseUrl: str(env.DATABASE_URL, ''),
    dataFile: str(env.DATA_FILE, ''),

    // Object storage for binary artefacts (retained interview audio). Independent of the database:
    // the store keeps the record, this keeps the bytes.
    //   memory = this process only (default)   local = a directory on one server
    //   mega   = a free MEGA account, 20 GB    s3    = any S3-compatible bucket (R2, B2, Supabase, MinIO)
    storage: {
      driver: str(env.STORAGE_DRIVER, 'memory'),
      prefix: str(env.STORAGE_PREFIX, 'promanai'),
      localDir: str(env.STORAGE_LOCAL_DIR, ''),
      endpoint: str(env.STORAGE_ENDPOINT, ''),
      bucket: str(env.STORAGE_BUCKET, ''),
      region: str(env.STORAGE_REGION, 'auto'),
      accessKeyId: str(env.STORAGE_ACCESS_KEY_ID, ''),
      secretAccessKey: str(env.STORAGE_SECRET_ACCESS_KEY, ''),
      sessionToken: str(env.STORAGE_SESSION_TOKEN, ''),
      pathStyle: env.STORAGE_PATH_STYLE !== 'false',
      megaEmail: str(env.MEGA_EMAIL, ''),
      megaPassword: str(env.MEGA_PASSWORD, ''),
      megaSession: str(env.MEGA_SESSION, ''),
      megaFolder: str(env.MEGA_FOLDER, 'ProManAI'),
    },

    // Models. Each provider is independent; "stub" works with no key.
    asr: { provider: str(env.ASR_PROVIDER, 'stub'), apiKey: str(env.ASR_API_KEY, ''), baseUrl: str(env.ASR_BASE_URL, ''), model: str(env.ASR_MODEL, 'qwen3-asr-flash') },
    llm: { provider: str(env.LLM_PROVIDER, 'stub'), apiKey: str(env.LLM_API_KEY, ''), baseUrl: str(env.LLM_BASE_URL, 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1'), model: str(env.LLM_MODEL, 'qwen-flash') },
    tts: { provider: str(env.TTS_PROVIDER, 'stub'), apiKey: str(env.TTS_API_KEY, ''), baseUrl: str(env.TTS_BASE_URL, ''), model: str(env.TTS_MODEL, '') },
    evaluator: { provider: str(env.EVALUATOR_PROVIDER, 'stub'), apiKey: str(env.EVALUATOR_API_KEY || env.ANTHROPIC_API_KEY, ''), baseUrl: str(env.EVALUATOR_BASE_URL, 'https://api.anthropic.com/v1'), model: str(env.EVALUATOR_MODEL, 'claude-sonnet-5-5'), apiVersion: str(env.EVALUATOR_API_VERSION, '2026-10-21') },

    corsOrigin: str(env.CORS_ORIGIN, '*'),
    // Raw audio is not stored by default: retention and consent are an open decision (brief 13.6).
    retainAudio: env.RETAIN_AUDIO === 'true',
  }
}
