import {
  PUBLISH_DELAY_DEFAULT_SECONDS,
  PUBLISH_DELAY_MAX_SECONDS,
} from '../shared/publish-delay.ts'

/** Regret window before outbox items are offered to relays, unless set. */
export const OUTBOX_HOLD_MS = PUBLISH_DELAY_DEFAULT_SECONDS * 1_000

/** The longest regret window anyone can set. */
export const OUTBOX_HOLD_MAX_MS = PUBLISH_DELAY_MAX_SECONDS * 1_000

/**
 * Chrome alarms cannot be shorter than this. A shorter wait runs on a timer in
 * the worker, and the alarm is there in case Chrome stops the worker first.
 */
export const OUTBOX_ALARM_MIN_MS = 30_000

/**
 * How long a flush may hold an event-relay claim before another flush can
 * reclaim it (covers service-worker death mid-publish).
 */
export const OUTBOX_CLAIM_TTL_MS = 5 * 60 * 1000

/** chrome.alarms name for releasing held outbox publishes. */
export const OUTBOX_HOLD_ALARM = 'attentionx-outbox-hold'

export function isOutboxClaimActive(
  claimedAt: number | undefined,
  now: number,
  ttlMs = OUTBOX_CLAIM_TTL_MS,
): boolean {
  return (
    claimedAt !== undefined &&
    Number.isFinite(claimedAt) &&
    now - claimedAt < ttlMs
  )
}
