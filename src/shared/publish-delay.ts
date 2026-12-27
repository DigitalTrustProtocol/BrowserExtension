/**
 * How long a new statement waits before it is sent to relays. A later
 * statement in the same slot replaces it, so only the last click goes out.
 */
export const PUBLISH_DELAY_DEFAULT_SECONDS = 3

export const PUBLISH_DELAY_MIN_SECONDS = 1

export const PUBLISH_DELAY_MAX_SECONDS = 5 * 60

export function normalizePublishDelaySeconds(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return PUBLISH_DELAY_DEFAULT_SECONDS
  }
  return Math.min(
    PUBLISH_DELAY_MAX_SECONDS,
    Math.max(PUBLISH_DELAY_MIN_SECONDS, Math.round(value)),
  )
}
