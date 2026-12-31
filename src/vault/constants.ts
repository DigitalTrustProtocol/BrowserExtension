/** Shared crypto parameters, timeouts and limits. */
export const PBKDF2_ITERATIONS = 210_000
export const PROFILE_CACHE_TTL_MS = 30 * 60 * 1000
export const ACTIVITY_LOG_MAX_PER_DOMAIN = 200
export const ACTIVITY_LOG_GLOBAL_MAX = 2000
export const DEFAULT_AUTO_LOCK_MS = 900_000
/**
 * Words in a recovery phrase, and the only length in use. 24 words are 256 bits,
 * the most the standard has, and enough to make a quantum-safe key from the same
 * words later.
 */
export const PHRASE_WORDS = 24
/** How long setup can be taken up again after the panel was closed, with the same words. */
export const SETUP_TTL_MS = 30 * 60 * 1000
/** The new key waits longer than its words, so words shown at the last moment still work. */
export const PENDING_KEY_TTL_MS = 60 * 60 * 1000
/** How long Settings shows the recovery phrase. */
export const PHRASE_SHOWN_MS = 3 * 60 * 1000
/** Re-export for callers that import vault constants. */
export { AUTO_LOCK_MAX_MS } from './auto-lock-bounds.ts'
/** Soft cap for a single Easy / roaming Sync entry (JSON bytes). */
export const MAX_ROAMING_ENTRY_BYTES = 5 * 1024
