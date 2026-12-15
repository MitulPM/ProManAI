// The output guard is shared with the prototype: one set of rules for every AI word the product shows.
// The prototype's file is the source of truth (server/guard.js), so this module only re-exports it.
// A rejected question is never shown; a rejected report becomes a retryable failure, never a blank report.
export { makeGuard } from '../../server/guard.js'
export { SECRET_PROMPTS } from '../../server/prompts.js'
