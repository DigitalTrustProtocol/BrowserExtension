import type { BindingFollow } from './wot-binding-follow'
import type {
  GraphBounds,
  GraphVisId,
  RatingQueryResult,
  ResolveBounds,
  ResolvedStatement,
  TrustSubject as GraphTrustSubject,
  TrustQueryResult,
} from '../graph'
import type { AppMode } from './app-mode'
import type { NetworkSize } from './network-size'
import type { SignerVolumeKeep } from './signer-volume'
import type { SyncStrategy } from './sync-strategy'
import type {
  StorageBudgetStatus,
  StorageRetentionSettings,
} from './storage-retention'
import type { ViewerState } from './session-actor.ts'
import type { ObservedXBioCandidate } from './observed-x-bio'
import type { ObservedXIdentity } from './observed-x-identity'
import type { XPostDetails } from './x-post-details'
import type { PageFault } from './page-fault'
import type { ProblemQuery, ProblemStatus } from './problem-reports'
import type { ActiveXAccountReport } from './x-account'
import type {
  ResolveTimingSnapshot,
  ResolveTimingStored,
} from './resolve-timing'
import type { OperatorBindingCompleteness } from './operator-binding-status.ts'
import type { XVerifiedType } from './x-verified'
import { DEFAULT_RELAYS } from './default-relays'

export type { ViewerState } from './session-actor.ts'
export const BACKGROUND_API_VERSION = 1 as const
export const STORAGE_KEY = 'attentionx-state-v1'

export { DEFAULT_RELAYS }

/**
 * Built-in relays. While one is in use it stays on the active list.
 * Turning it off drops it. The inactive list is only relays the user
 * added that are not in this set.
 */
export const RELAY_CATALOG: readonly string[] = [
  'wss://relay.trust.dance',
  'wss://relay.primal.net',
  'wss://nos.lol',
  'wss://relay.damus.io',
  'wss://relay.momostr.pink',
  'wss://relay.mostr.pub',
  'wss://nostr.mom',
  'wss://relay.nostr.net',
  'wss://nostr.data.haus',
  'wss://nostr.wine',
  'wss://nostr.bitcoiner.social',
  'wss://relay.nostr.band',
  'wss://relay.snort.social',
  'wss://purplepag.es',
  'wss://nostr.land',
  'wss://offchain.pub',
  'wss://nostr-01.yakihonne.com',
]

export interface PublicExtensionState {
  hasIdentity: boolean
  npub?: string
  pubkey?: string
  vaultLocked?: boolean
  relays: string[]
  /** Live, demo, or server. */
  mode?: AppMode
  /** Trust statements: kinds 37909 and 37910. */
  cachedEventCount: number
  /** Sync and Resolve max degree (1–7). */
  wotMaxDegree: number
  /** Red/yellow boundary percent (0–100). Default 25. */
  followTrustRed: number
  /** Yellow/green (hop) boundary percent (0–100). Default 75. */
  followTrustGreen: number
  /** Weakest evidence that lets an X account lead to its Nostr key. */
  bindingFollow?: BindingFollow
  /** Resolve timing summary for popup soft hint. */
  resolveTimingHint?: {
    heaviestDegree: number
    avgMs: number
    samples: number
  }
  activeXAccount?: ActiveXAccountReport
  /** Set when signed-in X has no vault binding yet. */
  needsNostrForX?: string
  /** Vault account id bound to active X (when known). */
  xBoundAccountId?: string
  /** Current trust viewer (operator or impersonation overlay). */
  viewer?: ViewerState
  syncStatus?: WotSyncStatusPublic
}

export type WotSyncLifecycleState =
  | 'idle'
  | 'running'
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'partial'
  | 'complete'
  | 'stopped'
  | 'error'

export interface WotSyncQueryOutcome {
  relayUrl: string
  author: string
  scope: string
  attempts: number
  completed: boolean
  error?: string
}

export interface WotSyncResult {
  authors: string[]
  eventsProcessed: number
  eventsStored: number
  duplicates: number
  rejected: number
  queries: WotSyncQueryOutcome[]
  truncated: boolean
  truncationReasons: string[]
  complete: boolean
}

export interface WotSyncKindStatus {
  kind: number
  received: number
  stored: number
  lastCheckpoint?: number
}

export type WotSyncStatus =
  | { state: 'idle' }
  | {
      state: 'running' | 'connecting' | 'live' | 'reconnecting' | 'partial'
      startedAt: number
      strategy?: SyncStrategy
      kinds?: WotSyncKindStatus[]
    }
  | {
      state: 'complete' | 'partial'
      startedAt: number
      finishedAt: number
      result: WotSyncResult
      strategy?: SyncStrategy
    }
  | { state: 'stopped'; startedAt: number; finishedAt: number }
  | {
      state: 'error'
      startedAt: number
      finishedAt: number
      error: string
    }

export type WotSyncStatusPublic = {
  state: WotSyncLifecycleState
  startedAt?: number
  finishedAt?: number
  error?: string
  strategy?: SyncStrategy
}

/** Rows whose `lastSeen` is older than `days`. */
export interface StorageIdleBucket {
  days: number
  posts: number
  users: number
}

/** Idle subjects at the current knob plus the heap events that target them. */
export interface StorageIdleCandidates {
  rows: number
  /** Rows seen on at most one day (missing `seenDays` counts as one). */
  seenOnce: number
  /** Stored 37909/37914 winners targeting these subjects, excluding own. */
  events: number
  estimatedBytes: number
}

export interface StorageRetentionStats {
  generatedAt: number
  /** `navigator.storage.estimate()`; omitted when unavailable. */
  usageBytes?: number
  quotaBytes?: number
  indexedDbBytes?: number
  /** `navigator.storage.persisted()`; omitted when unavailable. */
  persisted?: boolean
  budgetStatus: StorageBudgetStatus
  eventCount: number
  avgEventBytes: number
  estimatedEventBytes: number
  /** Idle posts (`post:id` leaf evidence) that still hold events. */
  idlePosts: StorageIdleCandidates
  /** Events held 30+ days by authors outside every local key's WoT. */
  outsideWot: StorageOutsideWotCandidates
  prune: StoragePruneStatus
}

export interface StorageOutsideWotCandidates {
  authors: number
  events: number
  estimatedBytes: number
}

export type StoragePruneSkipReason =
  | 'disabled'
  | 'demo'
  | 'server'
  | 'syncRunning'
  | 'withinBudget'
  | 'running'

/** Operational (RAM-only) status of the background pruner. */
export interface StoragePruneStatus {
  lastRunAt?: number
  lastDeleted: number
  totalDeleted: number
  lastSkipped?: StoragePruneSkipReason
}

export interface StorageRetentionState {
  settings: StorageRetentionSettings
  stats: StorageRetentionStats
}

export interface CockpitStorageStats {
  databaseName: string
  databaseVersion: number
  stores: Record<string, number>
  eventsByKind: Record<string, number>
  outboxByStatus: Record<string, number>
  idleBuckets: StorageIdleBucket[]
  avgEventBytes: number
  retention?: StorageRetentionState
}

export interface CockpitChromeStorageSummary {
  localKeys: string[]
  syncKeys: string[]
  localBytesEstimate: number
  syncBytesEstimate: number
  accountCount: number
  allowedDomainCount: number
  activityLogCount: number
  vaultExists: boolean
  autoLockMs: number | null
}

export interface CockpitState {
  generatedAt: number
  extension: PublicExtensionState
  storage: CockpitStorageStats
  chromeStorage: CockpitChromeStorageSummary
  syncStatus: PublicExtensionState['syncStatus']
  resolveTiming: ResolveTimingSnapshot
  /** Running sums persisted in chrome.storage.session. */
  resolveTimingStored: ResolveTimingStored
}

export interface GraphSnapshotNode {
  id: GraphVisId
  kind: 'pubkey' | 'twitter_id' | 'post' | 'other'
  depth: number
  label: string
  /** Heap subject tuple. Path/neighborhood vis ids are heap indexes. */
  subject?: GraphTrustSubject
}

export interface GraphSnapshotEdge {
  /** Heap edge index, or a rating claim eventId. */
  id: GraphVisId
  from: GraphVisId
  to: GraphVisId
  value: 1 | 0 | -1
  context: string
  eventId: string
  depth: number
}

/** Observer root for Graph/Path seed. Vis nodes come from neighborhood / Path. */
export interface GraphSnapshot {
  generatedAt: number
  graphVersion: number
  rootPubkey: string
  /** Heap index of the observer pubkey; Path/Graph seed uses `rootIndex`. */
  rootIndex?: number
}

export type GraphNeighborhoodDirection = 'out' | 'in' | 'both'
export type GraphNeighborhoodValueFilter = 'trust' | 'distrust' | 'both'

export interface GraphNeighborhood {
  generatedAt: number
  graphVersion: number
  centerId: GraphVisId
  truncated: boolean
  nodes: GraphSnapshotNode[]
  edges: GraphSnapshotEdge[]
  /** xIdentities chrome keyed by twitterId and bound pubkey hex. */
  identities: Record<string, XIdentityDisplay>
  /** xPosts chrome keyed by postId. */
  posts: Record<string, XPostDisplay>
}

export interface AppRelayHealthRow {
  relayUrl: string
  status: 'up' | 'down' | 'unknown'
  lastError?: string
  lastCheckedAt: number
  lastSuccessAt?: number
  consecutiveFailures: number
}

export interface AppRelayErrorRow {
  id: string
  relayUrl: string
  at: number
  kind: string
  message: string
}

export interface AppLogsState {
  generatedAt: number
  relayHealth: AppRelayHealthRow[]
  relayErrors: AppRelayErrorRow[]
  activityLog: Array<Record<string, unknown>>
}

/**
 * Broadcast when an `avatars` row changes.
 * `identityLinkChanged` is true only when `identityLink` changed —
 * content-script trust overlays invalidate on that flag alone so Me-profile
 * chrome / lastSeen updates do not flash chip spinners.
 */
export interface XIdentityUpdatedMessage {
  type: 'X_IDENTITY_UPDATED'
  twitterId: string
  handle: string
  /** Bio signer pubkey (64 hex), or empty. */
  identityLink: string
  /** True when `identityLink` changed; false for chrome-only. */
  identityLinkChanged: boolean
}

/** Broadcast when operator kind 0 metadata is written to the local profile cache. */
export const PROFILE_METADATA_UPDATED_MESSAGE = 'PROFILE_METADATA_UPDATED' as const

export interface ProfileMetadataUpdatedMessage {
  type: typeof PROFILE_METADATA_UPDATED_MESSAGE
  pubkey: string
}

/** One `avatars` row for the Application Users list. */
export interface XIdentityListRow {
  twitterId: string
  handle: string
  displayName?: string
  iconPath?: string
  bannerPath?: string
  verifiedType?: XVerifiedType
  affiliationBadgePath?: string
  affiliationLabel?: string
  /** Bio signer pubkey (64 hex), or empty. */
  identityLink: string
  identityLinkAt?: number
  createdAt: number
  updatedAt: number
  lastSeen: number
}

export type XIdentitySortField =
  | 'username'
  | 'twitterId'
  | 'identityLink'
  | 'npub'
  | 'updatedAt'
  | 'lastSeen'

export type XIdentitySortDir = 'asc' | 'desc'

export interface XIdentitiesState {
  generatedAt: number
  total: number
  offset: number
  limit: number
  query: string
  sortBy: XIdentitySortField
  sortDir: XIdentitySortDir
  identities: XIdentityListRow[]
  /** Signers with no identity-link avatar. Kind 0 chrome, no twitter id. */
  signers?: UnboundSignerRow[]
}

/** A pubkey the heap did not resolve to an avatar. */
export interface UnboundSignerRow {
  pubkey: string
  name?: string
  picture?: string
  banner?: string
}

/** Cached IndexedDB event row for the Application Events list. */
export interface EventListRow {
  id: string
  pubkey: string
  npub: string
  created_at: number
  kind: number
  tags: string[][]
  content: string
  sig: string
  firstSeenAt: number
  /** Addressable slot key: `kind:pubkey:d`. */
  addressKey: string
  /** Local system marker (e.g. `demo`); omitted when unset. */
  state?: string
  /** Kind 37909 / 37910 `v` when parseable (`""` = cancel). */
  trustValue?: string
  /** Kind 37911 key bound to the X user (`""` = no key). */
  bindPubkey?: string
  /** Kind 37914 canonical score when parseable (`""` = cancel). */
  ratingScore?: string
  /** Kind 37914 labels. */
  ratingLabels?: string[]
  /** Parsed subject wire id (e.g. `i:post:id:…`). */
  subjectId?: string
  /** Human subject summary (raw `i` / `p` / `e` value). */
  subjectSummary?: string
  /** Enriched subject label from avatars / posts when known. */
  subjectLabel?: string
  subjectKind?: 'pubkey' | 'twitter_id' | 'post' | 'other'
  subjectHandle?: string
  subjectHeadline?: string
  subjectRole?: 'root' | 'reply' | 'quote' | 'repost'
  subjectPicturePath?: string
}

export type EventSortField =
  | 'kind'
  | 'id'
  | 'pubkey'
  | 'created_at'
  | 'firstSeenAt'
  | 'addressKey'
  | 'state'

export type EventSortDir = 'asc' | 'desc'

export interface EventsState {
  generatedAt: number
  total: number
  offset: number
  limit: number
  query: string
  sortBy: EventSortField
  sortDir: EventSortDir
  events: EventListRow[]
  /** When filtered by Users drill-down. */
  filterTwitterId?: string
  filterPubkeys?: string[]
}

/** Trust-gated X post chrome row for Application Posts list. */
export interface XPostListRow {
  postId: string
  authorTwitterId?: string
  authorHandle?: string
  headline?: string
  role?: 'root' | 'reply' | 'quote' | 'repost'
  parentPostId?: string
  createdAt: number
  updatedAt: number
  lastSeen: number
}

/** Compact `posts` chrome for Graph node enrichment. */
export interface XPostDisplay {
  headline?: string
  authorHandle?: string
  authorTwitterId?: string
  role?: 'root' | 'reply' | 'quote' | 'repost'
  details?: XPostDetails
  /** Events were pruned for storage; see `PostRecord.prunedAt`. */
  prunedAt?: number
}

export type XPostSortField = 'postId' | 'lastSeen' | 'updatedAt' | 'authorHandle'
export type XPostSortDir = 'asc' | 'desc'

export interface XPostsState {
  generatedAt: number
  total: number
  offset: number
  limit: number
  query: string
  sortBy: XPostSortField
  sortDir: XPostSortDir
  posts: XPostListRow[]
}

/** Per-relay delivery snapshot for Outbox Manager. */
export interface OutboxRelayRow {
  relayUrl: string
  status: 'pending' | 'published' | 'failed' | 'exhausted'
  attempts: number
  nextAttemptAt?: number
  lastAttemptAt?: number
  publishedAt?: number
  lastError?: string
}

/** One outbox row joined with a short event preview. */
export interface OutboxListRow {
  eventId: string
  createdAt: number
  updatedAt: number
  /** Earliest pending/failed nextAttemptAt (hold / retry). */
  heldUntil?: number
  kind?: number
  pubkey?: string
  created_at?: number
  content?: string
  tags?: string[][]
  sig?: string
  /** Subject (`type:value`) of a trust, bind, or rating row. */
  subjectSummary?: string
  /** Kind 37909 / 37910 `v` when parseable (`""` = cancel). */
  trustValue?: string
  /** Kind 37911 key bound to the X user (`""` = no key). */
  bindPubkey?: string
  /** Kind 37914 canonical score when parseable (`""` = cancel). */
  ratingScore?: string
  /** Kind 37914 labels. */
  ratingLabels?: string[]
  relays: OutboxRelayRow[]
  /** True when any relay already has status published. */
  anyPublished: boolean
}

export interface OutboxState {
  generatedAt: number
  items: OutboxListRow[]
}

/** Minimal `avatars` fields for graph / UI display (the heap avatar chrome). */
export interface XIdentityDisplay {
  displayName?: string
  handle?: string
  /** Canonical HTTPS pbs.twimg.com avatar URL, or a legacy path stem. */
  iconPath?: string
  twitterId?: string
  verifiedType?: XVerifiedType
  affiliationBadgePath?: string
  affiliationLabel?: string
  /** Bio identity link matches an active kind 37911 self-bind for this X id. */
  nostrConfirmed?: boolean
  /** Bio signer pubkey (64 hex). Omitted when the bio has no npub. */
  identityLink?: string
  /** When `identityLink` was observed (ms). */
  identityLinkAt?: number
}

/** `signers` kind 0 display columns kept on the heap, keyed by pubkey. */
export interface SignerDisplay {
  name?: string
  displayName?: string
  picture?: string
  banner?: string
  /** Kind 0 event id these columns came from. */
  eventId: string
}

/** Operator Bindings page row: a known X user and optional vault Nostr. */
export interface OperatorXBindingRow {
  twitterId: string
  handle?: string
  displayName?: string
  iconPath?: string
  bannerPath?: string
  verifiedType?: XVerifiedType
  affiliationBadgePath?: string
  affiliationLabel?: string
  accountId?: string
  pubkey?: string
  signedIn?: boolean
  completeness: OperatorBindingCompleteness
}

export type {
  OperatorBindingCompleteness,
  BindingMissingIssue,
  Kind0CompareResult,
} from './operator-binding-status.ts'

export type {
  ActiveXAccountReport,
  XBindingPublishResult,
} from './x-account'

export type {
  IngestSavedXBioResult,
  OpenXProfileEditResult,
  OpenXProfileEditStatus,
  SuggestedXBio,
  XBioEditMode,
  XBioEditPreview,
  XBioSuffixUsed,
} from './x-bio-edit'

export { X_BIO_MAX_CHARS, X_EDIT_PROFILE_URL } from './x-bio-edit'

export {
  APP_MODE_CHANGED_MESSAGE,
  APP_MODE_STORAGE_KEY,
  DEFAULT_APP_MODE,
  isAppMode,
  parseAppMode,
  type AppMode,
} from './app-mode'

export interface PublishResult {
  eventId: string
  deliveredTo: number
  attemptedRelays: number
  deliveryStatus?: 'complete' | 'partial' | 'pending' | 'failed'
  /** True when the statement was stored locally only (demo mode). */
  localOnly?: boolean
  /** Unix ms when the regret hold ends (relay publish not attempted yet). */
  heldUntil?: number
}

export type SerializableTrustSubject = GraphTrustSubject

/** Cap for subjects resolved in one QUERY_TRUST_BATCH request. */
export const MAX_TRUST_BATCH_ITEMS = 200
/** Largest neighborhood the graph draws. */
export const MAX_SIGNER_AVATAR_PUBKEYS = 500

/** People listed by one QUERY_OTHERS request. */
export const MAX_OTHERS = 50

/** Cap for artifacts resolved in one QUERY_RATING_BATCH request. */
export const MAX_RATING_BATCH_ITEMS = 200

export interface QueryTrustBatchItem {
  key: string
  subject: SerializableTrustSubject
  context?: string
}

export interface QueryTrustBatchResult {
  graphVersion: number
  results: Record<string, TrustQueryResult>
  errors?: Record<string, string>
}

export interface QueryOutgoingTrustResult {
  subject: SerializableTrustSubject
  statements: ResolvedStatement[]
  truncated: boolean
  /** True when the subject has no author pubkey (empty is not "trusts nobody"). */
  unavailable?: boolean
}

/** Local 1-hop inbound statements (`Graph.in`), not last-degree WoT witnesses. */
export interface QueryIncomingTrustResult {
  subject: SerializableTrustSubject
  statements: ResolvedStatement[]
  truncated: boolean
}

export interface QueryRatingBatchItem {
  key: string
  subject: SerializableTrustSubject
  context?: string
  labels?: string[]
}

export interface QueryRatingBatchResult {
  graphVersion: number
  results: Record<string, RatingQueryResult>
  errors?: Record<string, string>
}

interface VersionedRequest {
  version: typeof BACKGROUND_API_VERSION
}

export type ExtensionRequest =
  | { type: 'GET_STATE' }
  | { type: 'GET_PANEL_SESSION' }
  | { type: 'CLOSE_PANEL_NOTES' }
  | { type: 'GET_COCKPIT_STATE' }
  | (VersionedRequest & { type: 'EXPORT_CHROME_STORAGE' })
  | (VersionedRequest & { type: 'GET_GRAPH_SNAPSHOT' })
  | (VersionedRequest & {
      type: 'GET_GRAPH_NEIGHBORHOOD'
      centerId: GraphVisId
      direction?: GraphNeighborhoodDirection
      valueFilter?: GraphNeighborhoodValueFilter
      context?: string
      limit?: number
    })
  | (VersionedRequest & {
      type: 'OPEN_GRAPH_PAGE'
      /** Full extension URL or search string built by graph-deeplink. */
      url: string
    })
  | (VersionedRequest & { type: 'CLOSE_GRAPH_PAGE' })
  | (VersionedRequest & { type: 'OPEN_OUTBOX_PAGE' })
  | (VersionedRequest & { type: 'GET_OUTBOX' })
  | (VersionedRequest & {
      type: 'DELETE_OUTBOX_EVENT'
      eventId: string
    })
  | (VersionedRequest & {
      type: 'PUBLISH_OUTBOX_NOW'
      eventId: string
    })
  | (VersionedRequest & { type: 'PUBLISH_OUTBOX_ALL_NOW' })
  | (VersionedRequest & {
      type: 'GET_APP_LOGS'
      errorLimit?: number
      activityLimit?: number
      /** Return every relay-error and activity row. Ignores the page caps. */
      exportAll?: boolean
    })
  | (VersionedRequest & {
      type: 'GET_X_IDENTITIES'
      query?: string
      offset?: number
      limit?: number
      sortBy?: XIdentitySortField
      sortDir?: XIdentitySortDir
      /** Return every row that matches the query. Ignores offset and limit. */
      exportAll?: boolean
    })
  | (VersionedRequest & {
      type: 'GET_EVENTS'
      query?: string
      offset?: number
      limit?: number
      sortBy?: EventSortField
      sortDir?: EventSortDir
      /** Users drill-down: events authored by linked pubkeys for this X user. */
      twitterId?: string
      /** Return every row that matches the query. Ignores offset and limit. */
      exportAll?: boolean
    })
  | (VersionedRequest & {
      type: 'GET_X_POSTS'
      query?: string
      offset?: number
      limit?: number
      sortBy?: XPostSortField
      sortDir?: XPostSortDir
      /** Return every row that matches the query. Ignores offset and limit. */
      exportAll?: boolean
    })
  | (VersionedRequest & {
      type: 'GET_X_POST_DISPLAYS'
      postIds: string[]
      /** Text and picture as well, for the panel of one post. */
      details?: boolean
    })
  | (VersionedRequest & {
      type: 'UPSERT_X_POST_CHROME'
      posts: Array<{
        postId: string
        authorTwitterId?: string
        authorHandle?: string
        headline?: string
        role?: 'root' | 'reply' | 'quote' | 'repost'
        parentPostId?: string
        observedAt?: number
        details?: XPostDetails
      }>
    })
  | { type: 'SAVE_RELAYS'; relays: string[] }
  | (VersionedRequest & {
      type: 'INGEST_X_IDENTITIES'
      observations: ObservedXIdentity[]
    })
  | (VersionedRequest & {
      /**
       * Passive Bio (primary X) npub candidates from `legacy.description`.
       * Never carries raw bio text — only the extracted npubs and public
       * observation metadata. Backend `#ingestXBioCandidates` writes
       * `avatars.identityLink` / `identityLinkAt` (see `x-identity.mdc`).
       */
      type: 'REPORT_X_BIO_CANDIDATES'
      candidates: ObservedXBioCandidate[]
    })
  | (VersionedRequest & {
      type: 'GET_X_IDENTITY'
      twitterId: string
    })
  | (VersionedRequest & {
      type: 'GET_X_IDENTITY_DISPLAYS'
      twitterIds: string[]
    })
  | (VersionedRequest & {
      type: 'GET_X_IDENTITY_DISPLAYS_FOR_PUBKEYS'
      pubkeys: string[]
    })
  /**
   * X users shown in place of these keys: `user:id:` subjects, strongest
   * first. A key without one is absent and is shown as a Nostr user.
   */
  | (VersionedRequest & {
      type: 'GET_SIGNER_AVATARS'
      pubkeys: string[]
    })
  | (VersionedRequest & {
      type: 'GET_OPERATOR_X_BINDINGS'
    })
  | (VersionedRequest & {
      type: 'REPORT_ACTIVE_X_ACCOUNT'
      account: ActiveXAccountReport | null
    })
  | (VersionedRequest & { type: 'GET_ACTIVE_X_ACCOUNT' })
  | (VersionedRequest & { type: 'ENSURE_ACTIVE_X_ACCOUNT' })
  | (VersionedRequest & {
      type: 'PREPARE_X_BIO_EDIT'
      handle: string
      twitterId: string
      /** When true, produce the replace suggestion for a conflicting bio npub. */
      confirmReplace?: boolean
      /** When true, produce a bio with the active npub stripped (Unlink). */
      removeNpub?: boolean
      /**
       * When true, read only the saved profile description
       * (`UserDescription`). The Edit profile textarea is ignored.
       */
      savedBioOnly?: boolean
    })
  | (VersionedRequest & {
      type: 'OPEN_X_PROFILE_EDIT'
      tabId: number
      handle: string
    })
  | (VersionedRequest & {
      type: 'INGEST_SAVED_X_BIO'
      handle: string
      twitterId: string
    })
  | (VersionedRequest & {
      type: 'PUBLISH_X_BINDING'
      /** Optional when `xIdentities` already has a handle for this twitterId. */
      handle?: string
      twitterId: string
      /** When true, publish again even if this self-bind already exists. */
      force?: boolean
    })
  | (VersionedRequest & {
      type: 'MARK_X_BINDING_SETUP'
      handle: string
      twitterId: string
      /** Persist that the X bio embeds the active npub (no further bio probes). */
      bioUpdated?: boolean
      /** Persist that the kind 37911 self-bind is published for this pair. */
      publishedBinding?: boolean
    })
  | (VersionedRequest & { type: 'MARK_MASTER_BACKUP_DONE' })
  | (VersionedRequest & {
      type: 'CLEAR_X_IDENTITY_SIDES'
      twitterId: string
      /** Clear `avatars.identityLink` / `identityLinkAt` locally. */
      bio?: boolean
      /** Publish a kind 37911 unbind (`p=""`) for this X id. */
      selfBind?: boolean
    })
  | (VersionedRequest & {
      type: 'PUBLISH_TRUST_STATEMENT'
      subject: SerializableTrustSubject
      value: '1' | '0' | '-1'
      context?: string
      content?: string
      activationTime?: number
      expirationTime?: number
      /** Optional X handle hint for one-shot proof discovery on trust. */
      hintHandle?: string
      /**
       * Trust hop. Omitted on Trust writes `delegate="1"`.
       * `false` publishes Trust as an endpoint. Ignored unless value is `"1"`.
       */
      delegate?: boolean
    })
  | (VersionedRequest & {
      type: 'CANCEL_TRUST_STATEMENT'
      subject: SerializableTrustSubject
      context?: string
      content?: string
    })
  | (VersionedRequest & {
      type: 'QUERY_TRUST'
      subject: SerializableTrustSubject
      context?: string
      rootPubkey?: string
      now?: number
      bounds?: Partial<ResolveBounds>
      /** default = score only; path = reconstruct paths for graph UI */
      format?: 'default' | 'path'
    })
  | (VersionedRequest & {
      /** Binding panel for an avatar (`user:id`). */
      type: 'QUERY_BINDING'
      subject: SerializableTrustSubject
      rootPubkey?: string
      now?: number
      bounds?: Partial<ResolveBounds>
    })
  | (VersionedRequest & {
      /** Signer panel Bindings: avatars whose resolution is this pubkey (`p`). */
      type: 'QUERY_SIGNER_BINDINGS'
      subject: SerializableTrustSubject
      rootPubkey?: string
      now?: number
      bounds?: Partial<ResolveBounds>
    })
  | (VersionedRequest & {
      /**
       * Publish, replace, or clear the operator's kind 37911 for this X id.
       * Empty `pubkey` clears the slot. With `none` it says that this X user
       * has no Nostr user. Repeating a statement renews its date, which is
       * how the operator overrules a pair both sides confirmed.
       */
      type: 'PUBLISH_AVATAR_BIND'
      twitterId: string
      pubkey: string
      none?: boolean
    })
  | (VersionedRequest & {
      /** Nostr users whose profile is stored here, by name or npub. */
      type: 'SEARCH_NOSTR_USERS'
      query: string
    })
  | (VersionedRequest & {
      type: 'QUERY_TRUST_BATCH'
      items: QueryTrustBatchItem[]
      rootPubkey?: string
      now?: number
      bounds?: Partial<ResolveBounds>
      format?: 'default' | 'path'
    })
  | (VersionedRequest & {
      type: 'QUERY_OUTGOING_TRUST'
      subject: SerializableTrustSubject
    })
  | (VersionedRequest & {
      type: 'QUERY_INCOMING_TRUST'
      subject: SerializableTrustSubject
    })
  | (VersionedRequest & {
      type: 'PUBLISH_RATING_STATEMENT'
      subject: SerializableTrustSubject
      score: string
      labels?: string[]
      context?: string
      content?: string
      activationTime?: number
      expirationTime?: number
      /** X account that wrote the post, when the sender sees it. */
      authorTwitterId?: string
    })
  | (VersionedRequest & {
      type: 'CANCEL_RATING_STATEMENT'
      subject: SerializableTrustSubject
      context?: string
      content?: string
    })
  | (VersionedRequest & {
      type: 'QUERY_RATING'
      subject: SerializableTrustSubject
      context?: string
      labels?: string[]
      rootPubkey?: string
      now?: number
      bounds?: Partial<ResolveBounds>
      format?: 'default' | 'path'
    })
  /** Whether Attention still finds what it needs on X, once in each page load. */
  | (VersionedRequest & { type: 'REPORT_PAGE_CHECK'; result: PageFault | 'ok' })
  | (VersionedRequest & { type: 'GET_PAGE_FAULT' })
  /** What others said, nearest first, also after the user's own answer. */
  | (VersionedRequest & {
      type: 'QUERY_OTHERS'
      subject: SerializableTrustSubject
      limit: number
      /** Only notes that fit in a card. */
      notesOnly: boolean
    })
  | (VersionedRequest & {
      type: 'QUERY_RATING_BATCH'
      items: QueryRatingBatchItem[]
      rootPubkey?: string
      now?: number
      bounds?: Partial<ResolveBounds>
    })
  | (VersionedRequest & {
      type: 'OPEN_SIDE_PANEL'
      subject: SerializableTrustSubject
      context?: string
      /** Visible article chrome. Written when Notes opens a post that has no row yet. */
      postChrome?: {
        headline?: string
        authorTwitterId?: string
        authorHandle?: string
        role?: 'root' | 'reply' | 'quote' | 'repost'
        details?: XPostDetails
      }
    })
  /** The post in the panel has a mark in the timeline, as long as the panel is open. */
  | (VersionedRequest & { type: 'SIDE_PANEL_STATE'; open: boolean })
  | (VersionedRequest & {
      /** Focus Notes on a subject without calling `sidePanel.open`. */
      type: 'SELECT_SUBJECT'
      subject: SerializableTrustSubject
      context?: string
    })
  | (VersionedRequest & {
      type: 'SELECT_SUBJECT_HISTORY'
      direction: 'back' | 'forward'
    })
  | (VersionedRequest & {
      type: 'START_WOT_SYNC'
      overlapSeconds?: number
      limits?: Partial<GraphBounds>
    })
  | (VersionedRequest & { type: 'GET_WOT_SYNC_STATUS' })
  | (VersionedRequest & { type: 'STOP_WOT_SYNC' })
  /** Local-only demo WoT seed (clears demo state, then ingests; never relays). */
  | (VersionedRequest & { type: 'SEED_DEMO_WOT' })
  | (VersionedRequest & { type: 'CLEAR_DEMO_WOT' })
  | (VersionedRequest & { type: 'GET_DEMO_WOT_STATUS' })
  | (VersionedRequest & { type: 'GET_APP_MODE' })
  | (VersionedRequest & {
      type: 'SET_APP_MODE'
      mode: AppMode
    })
  | (VersionedRequest & { type: 'GET_GRAPH_SERVERS' })
  | (VersionedRequest & {
      type: 'SET_GRAPH_SERVER'
      url: string
    })
  | (VersionedRequest & {
      type: 'ADD_GRAPH_SERVER'
      url: string
    })
  | (VersionedRequest & {
      type: 'REMOVE_GRAPH_SERVER'
      url: string
    })
  | (VersionedRequest & {
      type: 'HANDSHAKE_GRAPH_SERVER'
      url?: string
    })
  | (VersionedRequest & {
      type: 'SET_VIEWER'
      twitterId: string | null
    })
  | (VersionedRequest & { type: 'GET_VIEWER' })
  | (VersionedRequest & { type: 'GET_WOT_MAX_DEGREE' })
  | (VersionedRequest & {
      type: 'SET_WOT_MAX_DEGREE'
      degree: number
    })
  | (VersionedRequest & { type: 'GET_WOT_FOLLOW_TRUST_BAND' })
  | (VersionedRequest & {
      type: 'SET_WOT_FOLLOW_TRUST_BAND'
      red: number
      green: number
    })
  | (VersionedRequest & {
      type: 'SET_WOT_BINDING_FOLLOW'
      follow: BindingFollow
    })
  | (VersionedRequest & { type: 'GET_WOT_SYNC_INTERVAL' })
  | (VersionedRequest & {
      type: 'SET_WOT_SYNC_INTERVAL'
      intervalMinutes: number
    })
  | (VersionedRequest & { type: 'GET_TIMELINE_REFRESH' })
  | (VersionedRequest & {
      type: 'SET_TIMELINE_REFRESH'
      seconds: number
    })
  | (VersionedRequest & { type: 'GET_PUBLISH_DELAY' })
  | (VersionedRequest & {
      type: 'SET_PUBLISH_DELAY'
      seconds: number
    })
  /** Answers `ProblemReportInfo`. */
  | (VersionedRequest & { type: 'GET_PROBLEM_REPORT_INFO' })
  | (VersionedRequest & {
      type: 'SEND_PROBLEM_REPORT'
      /** Everyone can read it. */
      text: string
      /** Add settings and relay status. */
      details?: boolean
    })
  /** Answers `ProblemOverview`. */
  | (VersionedRequest &
      Partial<ProblemQuery> & {
        type: 'GET_PROBLEMS'
        /** Read the relay again, instead of what is in memory. */
        refresh?: boolean
      })
  /** Answers `ProblemIssue[]`: known problems like the one somebody is writing about. */
  | (VersionedRequest & { type: 'GET_SIMILAR_PROBLEMS'; text: string })
  /** Answers `ProblemThread`. */
  | (VersionedRequest & { type: 'GET_PROBLEM_THREAD'; issueId: string })
  | (VersionedRequest & {
      type: 'COMMENT_ON_PROBLEM'
      issueId: string
      text: string
    })
  | (VersionedRequest & {
      type: 'SET_PROBLEM_STATUS'
      issueId: string
      status: ProblemStatus
      comment?: string
    })
  /** Answers `NetworkSizeState`. */
  | (VersionedRequest & { type: 'GET_NETWORK_SIZE' })
  | (VersionedRequest & { type: 'SET_NETWORK_SIZE'; size: NetworkSize })
  /** Answers `SignerVolume[]`: who publishes unusually much, or one person. */
  | (VersionedRequest & { type: 'GET_SIGNER_VOLUMES'; pubkey?: string })
  | (VersionedRequest & {
      type: 'SET_SIGNER_VOLUME'
      pubkey: string
      keep: SignerVolumeKeep
    })
  | (VersionedRequest & { type: 'GET_SYNC_STRATEGY' })
  | (VersionedRequest & {
      type: 'SET_SYNC_STRATEGY'
      strategy: SyncStrategy
    })
  | (VersionedRequest & { type: 'GET_EXTERNAL_PROFILES' })
  | (VersionedRequest & {
      type: 'SET_EXTERNAL_PROFILES'
      enabled: boolean
    })
  | (VersionedRequest & { type: 'GET_AUTO_SELF_BIND' })
  | (VersionedRequest & {
      type: 'SET_AUTO_SELF_BIND'
      enabled: boolean
    })
  | (VersionedRequest & { type: 'GET_STORAGE_RETENTION' })
  | (VersionedRequest & {
      type: 'SET_STORAGE_RETENTION'
      settings: StorageRetentionSettings
    })
  | (VersionedRequest & {
      type: 'GET_KIND0_PROFILES'
      pubkeys: string[]
      /**
       * The user asked for this key by pasting it. Ask the relays even when
       * automatic loading of external profiles is off.
       */
      lookup?: boolean
      /** Ask no relay: a card on X opens while the user only reads. */
      storedOnly?: boolean
    })
  | (VersionedRequest & { type: 'GET_WOT_AUTO_LOWER' })
  | (VersionedRequest & {
      type: 'SET_WOT_AUTO_LOWER'
      enabled: boolean
    })
  /** Danger-zone wipe from Security settings. */
  | (VersionedRequest & {
      type: 'DELETE_USER_DATA'
      mode: DeleteUserDataMode
    })
  /** Admin-only wipe of events and the cursors that track them. */
  | (VersionedRequest & { type: 'CLEAR_SYNC_DATA' })

export type DeleteUserDataMode = 'all' | 'keys' | 'cache'

export interface ClearSyncDataResult {
  events: number
  cursors: number
  observations: number
}

export interface DeleteUserDataResult {
  mode: DeleteUserDataMode
}

export interface DemoWotStatus {
  eventCount: number
}

export interface GraphServerState {
  selected: string
  servers: Array<{ url: string; builtin: boolean }>
}

export interface GraphServerHandshake {
  url: string
  status: 'up' | 'down'
  error?: string
  api?: string
  instanceId?: string
  graphVersion?: number
  restrictedWrites?: boolean
}

export interface DemoWotSeedResult extends DemoWotStatus {
  fakeAuthors: number
  maxDepth: number
  statements: number
  identitySubjects: number
  postSubjects: number
  clearedBeforeSeed: number
}

export interface DemoWotClearResult extends DemoWotStatus {
  deleted: number
}

export type ExtensionResponse<T> =
  | { ok: true; version: typeof BACKGROUND_API_VERSION; data: T }
  | {
      ok: false
      version: typeof BACKGROUND_API_VERSION
      error: string
    }
