import type { XPostDetails } from '../shared/x-post-details'
import type { XVerifiedType } from '../shared/x-verified'

export interface SignedNostrEvent {
  id: string
  pubkey: string
  created_at: number
  kind: number
  tags: string[][]
  content: string
  sig: string
}

/** Local-only system marker on an event row (not part of the signed payload). */
export type EventState = 'demo'

/**
 * Columns filled from the tags before an `nEvents` row is written. The heap
 * load reads these and never the `tags` array. Kinds without a column keep
 * it empty.
 */
export interface NEventColumns {
  /** `d` tag value. */
  d: string
  /** Signer subject on kind 37909. Bound pubkey on kind 37911 (empty = unbind). */
  p: string
  /** Avatar or post subject (`user:id:…` / `post:id:…`) on 37910, 37911, 37914. */
  i: string
  /** Optional `k` tag (`class:property`). Not the event kind. */
  k: string
  /** Single `s` tag value, lowercased. Empty when missing or repeated. */
  s: string
  /** `c` context tag value. Empty when omitted. */
  c: string
  /** Trust value `"1"`, `"0"`, `"-1"`, or `""` for Delete. Kind 37914 has none. */
  v: string
  /** Kind 37914 score `"0"`–`"100"`, or `""` for Delete. `"0"` is a rating. */
  score: string
  /** True only when `v` is `"1"` and the `delegate` tag is `"1"`. */
  delegated: boolean
  /** Activation (unix seconds). */
  x?: number
  /** Expiration (unix seconds). */
  y?: number
  /** Label list. */
  l: string[]
  /** Free-text hints keyed by label, for display only. */
  labelHints?: Record<string, string>
}

/** One `nEvents` row: the signed event intact plus write-time columns. */
export interface EventRecord extends SignedNostrEvent, NEventColumns {
  firstSeenAt: number
  /** Addressable slot key: `kind:pubkey:d` (demo rows add a `:demo` suffix). */
  addressKey: string
  /** Optional local system state (e.g. demo WoT). */
  state?: EventState | string
}

export interface RelayObservationRecord {
  key: string
  relayUrl: string
  eventId: string
  firstSeenAt: number
  lastSeenAt: number
}

export interface RetryState {
  attempts: number
  nextRetryAt?: number
  lastError?: string
}

export interface SyncCursorRecord {
  key: string
  relayUrl: string
  scopeHash: string
  lastSeenCreatedAt: number
  lastEoseAt?: number
  retry: RetryState
  updatedAt: number
}

/**
 * `avatars`: one row per X account, keyed by `twitterId`. Display chrome plus
 * the signer pubkey read from the X bio. Kind 37911 stays in
 * `nEvents`.
 */
export interface AvatarRecord {
  twitterId: string
  /** Latest observed handle (normalized). Empty when unknown / cleared. */
  handle: string
  /** Public display name observed from X profile metadata. */
  displayName?: string
  /** Canonical HTTPS pbs.twimg.com avatar URL, or a legacy path stem. */
  iconPath?: string
  /** pbs.twimg.com profile_banners path stem (no size suffix). */
  bannerPath?: string
  /**
   * X platform verification badge (blue / business / government).
   */
  verifiedType?: XVerifiedType
  /** One highlighted org-logo URL (same allowlist as `iconPath`). */
  affiliationBadgePath?: string
  /** Short org name for alt text. */
  affiliationLabel?: string
  /** Signer pubkey from the X bio: 64 lowercase hex, or empty. */
  identityLink: string
  /** When `identityLink` was observed (ms). Absent when the link is empty. */
  identityLinkAt?: number
  createdAt: number
  /** Last time row *data* changed (handle, profile, identity link, …). */
  updatedAt: number
  /** Last time this X user was observed/ingested (touch). */
  lastSeen: number
  /** Distinct UTC days this X user was observed (see `nextSeenDays`). */
  seenDays?: number
}

/** GraphQL-derived post role for X-content-first `posts` chrome. */
export type XPostRole = 'root' | 'reply' | 'quote' | 'repost'

/**
 * `signers`: kind 0 display cache keyed by pubkey. Written when a kind 0
 * event is stored. A pubkey with no kind 0 has no row.
 */
export interface SignerRecord {
  pubkey: string
  name?: string
  displayName?: string
  picture?: string
  banner?: string
  /** Kind 0 event id these columns came from. */
  eventId: string
}

/**
 * `posts`: display chrome for an X post seen on X with trust evidence. Not a
 * full tweet archive — capped headline + optional role/parent only. The
 * rating stays a kind 37914 event.
 */
export interface PostRecord {
  postId: string
  authorTwitterId?: string
  /** Latest observed author handle (normalized). */
  authorHandle?: string
  /** Capped snippet from DOM / timeline (see CARD_TITLE_MAX_CHARS). */
  headline?: string
  /** Omit when classification is unknown (e.g. DOM-only path). */
  role?: XPostRole
  /** Parent / quoted / reposted post id when role is reply|quote|repost. */
  parentPostId?: string
  /** Only of posts the user opened or rated. */
  details?: XPostDetails
  createdAt: number
  updatedAt: number
  lastSeen: number
  /** Distinct UTC days this post was observed (see `nextSeenDays`). */
  seenDays?: number
  /**
   * Set when storage pruning removed this post's events. The row stays as a
   * skeleton; ingest drops events for it until the post is seen on X again.
   */
  prunedAt?: number
}

/** Keys of idle `posts` / `avatars` rows (`lastSeen` below a cutoff). */
export interface IdleSubjectScan {
  ids: string[]
  /** Rows with `seenDays` <= 1; rows written before `seenDays` count as 1. */
  seenOnce: number
}

export type OutboxRelayStatus =
  | 'pending'
  | 'published'
  | 'failed'
  | 'exhausted'

export interface OutboxRelayState {
  status: OutboxRelayStatus
  attempts: number
  lastAttemptAt?: number
  nextAttemptAt?: number
  publishedAt?: number
  lastError?: string
  /**
   * Set while a flush owns this relay. Cleared on complete; stale claims
   * (see OUTBOX_CLAIM_TTL_MS) are reclaimable after a service-worker death.
   */
  claimedAt?: number
}

export interface OutboxRecord {
  eventId: string
  relays: Record<string, OutboxRelayState>
  /**
   * The statement this one replaced, while no relay has the new one yet.
   * Removing the row restores it. Only a statement that relays may have.
   */
  replaced?: EventRecord
  /** An earlier statement in this slot was offered to a relay. */
  offered?: boolean
  createdAt: number
  updatedAt: number
}

export interface RawEventExport {
  format: 'attentionx-raw-events'
  version: 1
  exportedAt: number
  events: EventRecord[]
}

export interface RawEventImportResult {
  imported: number
  duplicates: number
  rejected: number
}

export interface EventIngestion {
  event: SignedNostrEvent
  firstSeenAt?: number
  relayUrl?: string
  observedAt?: number
  /** Local system state to persist on the event row (e.g. `'demo'`). */
  state?: EventState | string
}

export interface OutboxAttemptResult {
  ok: boolean
  /** Attempts to keep after a failure. Default: the claimed number. */
  attempts?: number
  exhausted?: boolean
  error?: string
  nextAttemptAt?: number
  publishedAt?: number
}

export interface StoreEventAndEnqueueOptions {
  now?: number
  /** How long the statement waits before relays get it. */
  holdMs?: number
  /** Local system state to persist on the event row. */
  state?: EventState | string
}

export type RelayHealthStatus = 'up' | 'down' | 'unknown'

export type RelayFailureKind =
  | 'websocket'
  | 'query'
  | 'publish'
  | 'health'
  | 'handshake'

export interface RelayHealthRecord {
  relayUrl: string
  status: RelayHealthStatus
  lastError?: string
  lastCheckedAt: number
  lastSuccessAt?: number
  consecutiveFailures: number
  updatedAt: number
}

export interface RelayErrorLogRecord {
  id: string
  relayUrl: string
  at: number
  kind: RelayFailureKind
  message: string
}
