/** Shared crypto parameters, timeouts and limits. */
export const PBKDF2_ITERATIONS = 210_000
export const PROFILE_CACHE_TTL_MS = 30 * 60 * 1000
export const ACTIVITY_LOG_MAX_PER_DOMAIN = 200
export const ACTIVITY_LOG_GLOBAL_MAX = 2000
export const DEFAULT_AUTO_LOCK_MS = 900_000
/** Re-export for callers that import vault constants. */
export { AUTO_LOCK_MAX_MS } from './auto-lock-bounds.ts'
/** Soft cap for a single Easy / roaming Sync entry (JSON bytes). */
export const MAX_ROAMING_ENTRY_BYTES = 5 * 1024
