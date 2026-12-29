/**
 * Parse X tweet `created_at` (GraphQL `legacy.created_at`) to unix ms.
 * Typical value: "Wed Oct 10 20:19:24 +0000 2018". Also accepts ISO strings.
 */
export function parseXTweetCreatedAtMs(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 64) return undefined
  const ms = Date.parse(trimmed)
  if (!Number.isFinite(ms) || !Number.isSafeInteger(ms) || ms <= 0) {
    return undefined
  }
  return ms
}

/** Read creation time from an unwrapped GraphQL tweet record. */
export function readTweetCreatedAtMs(
  tweet: Record<string, unknown>,
): number | undefined {
  const legacy =
    tweet.legacy && typeof tweet.legacy === 'object' && !Array.isArray(tweet.legacy)
      ? (tweet.legacy as Record<string, unknown>)
      : undefined
  return (
    parseXTweetCreatedAtMs(legacy?.created_at) ??
    parseXTweetCreatedAtMs(tweet.created_at)
  )
}
