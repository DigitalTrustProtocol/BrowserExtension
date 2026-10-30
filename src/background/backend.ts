import {
  finalizeEvent,
  getEventHash,
  getPublicKey,
  nip19,
  validateEvent,
  verifyEvent,
  type Event,
} from 'nostr-tools'
import * as vault from '../vault/vault.ts'
import { npubDecode } from '../vault/crypto/bech32.ts'
import { importNsec } from '../accounts/accounts.ts'
import {
  accountIsBoundTo,
  boundTwitterIdsOf,
  collectOperatorKnownTwitterIds,
  findAccountByBoundTwitterId,
  isWritableNostrAccount,
  normalizeBoundTwitterId,
  preferredBoundTwitterId,
  toBoundAccountView,
} from '../accounts/x-binding.ts'
import {
  clearLocalAccounts,
  listLocalBoundAccountViews,
  readLocalAccounts,
  removeOperatorLifecycle,
  toLocalAccountEntry,
  writeLocalAccounts,
} from '../accounts/local-account-mirror.ts'
import {
  closePanelNotes,
  getPanelSessionSnapshot,
  requestPanelSessionRecompute,
  resetJustWorksProvisionKick,
} from './panel-session-controller.ts'
import { setOperatorBindingChangedListener } from '../accounts/operator-binding-changed.ts'
import {
  patchXNostrBindingSetup,
  readXNostrBindings,
} from '../vault/x-nostr-bindings-sync.ts'
import { readEasyBlobsMap } from '../vault/easy-roaming.ts'
import {
  decideAlreadyProven,
  generateNip39ProofText,
  verifyNip39Proof,
  type ProofVerificationResult,
} from '../identity'
import {
  fillXIdentityDisplayGaps,
  overlayLiveXChromeOnIdentity,
  xIdentityDisplayFromLiveChrome,
  withDemoChainNostrConfirmed,
  xIdentityDisplayFromRow,
  xIdentityDisplayHasChrome,
} from '../identity/x-identity-display'
import {
  buildXIdentityFromObservation,
  collectXIdentityPubkeyHexes,
  evaluateXIdentityRow,
  isNewerSourceDate,
  npubFromPubkey,
  preserveXIdentityProofFields,
  primaryNpubFromRow,
  pubkeyFromNpub,
} from '../identity/x-identity-row'
import { parseHeapIndexId, parseWireCenterId } from '../graph/adapter'
import {
  incomingSubjectKeys,
  selectIncomingUserStatements,
  selectOutgoingUserStatements,
  type GraphBounds,
  type RatingQuery,
  type RatingQueryResult,
  type ResolveBounds,
  type TrustQuery,
  type TrustQueryResult,
  type TrustSubject,
} from '../graph'
import {
  DEFAULT_GRAPH_SYNC_LIMITS,
  DurableOutboxPublisher,
  LiveSyncSupervisor,
  OUTBOX_HOLD_ALARM,
  outboxHoldUntil,
  RelaySynchronizer,
  type EventIngestResult,
  type GraphSyncLimits,
  type LiveSyncStatus,
  type OutboxPublishResult,
  type RelayPublishClient,
  type RelayQueryClient,
  type RelaySubscribeClient,
  type SynchronizeResult,
} from '../relay'
import {
  AttentionXRepository,
  DEMO_EVENT_STATE,
  addressKeyForEvent,
  eventAddress,
  type EventRecord,
  type IdleSubjectScan,
  type XIdentityProofSource,
  type XIdentityRecord,
  type XPostRecord,
} from '../storage'
import {
  exportChromeStorageAreas,
  type ChromeStorageExport,
} from '../shared/chrome-storage-export.ts'
import { normalizeRelayUrl } from '../shared/url.ts'
import {
  BACKGROUND_API_VERSION,
  DEFAULT_RELAYS,
  NIP39_EVENT_KIND,
  STORAGE_KEY,
  type ActiveXAccountReport,
  type ExtensionRequest,
  type PublicExtensionState,
  type PublishResult,
  type CockpitState,
  type StorageIdleCandidates,
  type StorageOutsideWotCandidates,
  type StoragePruneStatus,
  type StorageRetentionState,
  type StorageRetentionStats,
  type CockpitChromeStorageSummary,
  type GraphNeighborhood,
  type GraphNeighborhoodDirection,
  type GraphNeighborhoodValueFilter,
  type GraphSnapshot,
  type AppLogsState,
  type XIdentityDisplay,
  type OperatorXBindingRow,
  type EventListRow,
  type EventSortDir,
  type EventSortField,
  type EventsState,
  type OutboxListRow,
  type OutboxState,
  type XIdentitiesState,
  type XIdentityListRow,
  type XIdentityPublishResult,
  type XIdentityClearPreview,
  type XIdentityClearResult,
  type XBindingPublishResult,
  type XIdentitySuggestFlags,
  type XIdentitySortDir,
  type XIdentitySortField,
  type XIdentityStatusSyncResult,
  type XPostListRow,
  type XPostDisplay,
  type XPostsState,
  type XPostSortDir,
  type XPostSortField,
  type XProofCheckResult,
  type QueryTrustBatchItem,
  type QueryTrustBatchResult,
  type QueryOutgoingTrustResult,
  type QueryIncomingTrustResult,
  type QueryRatingBatchItem,
  type QueryRatingBatchResult,
  MAX_TRUST_BATCH_ITEMS,
  MAX_RATING_BATCH_ITEMS,
  type DeleteUserDataMode,
  type DeleteUserDataResult,
  type DemoWotClearResult,
  type DemoWotSeedResult,
  type DemoWotStatus,
  type GraphServerHandshake,
  type GraphServerState,
  type XBioEditPreview,
} from '../shared/contracts'
import {
  MAX_X_POST_CHROME_PER_MESSAGE,
  sanitizeXPostChromeInput,
} from '../shared/x-post-chrome'
import { config } from '../lib/nostr/nip07/bg/state.ts'
import {
  dropObsoleteKind0StorageKeys,
  forgetProfileMetadata,
  peekProfileMetadata,
  saveKind0Event,
  setKind0RecordStore,
} from '../lib/nostr/nip07/bg/profile-handlers.ts'
import { fetchKind0Batch, setKind0QueryEvents } from '../lib/nostr/kind-0-fetch.ts'
import { externalKind0Display, parseKind0Content } from '../lib/nostr/kind-0.ts'
import {
  DEMO_WOT_EXTRA_TAGS,
  demoWotAuthorProfile,
  demoWotMissingChainMembers,
  isDemoWotChainTwitterId,
  isDemoWotEvent,
  materializeDemoSubject,
  planDemoWotNetwork,
} from '../shared/demo-wot'
import {
  createDemoWotGrower,
  type DemoWotGrower,
} from './demo-wot-grow.ts'
import {
  graphViewMessageFromDeepLink,
  isGraphChromeTabUrl,
  isGraphDeepLink,
  parseGraphPageUrl,
  type GraphDeepLink,
} from '../shared/graph-deeplink'
import {
  SELECTED_SUBJECT_HISTORY_STORAGE_KEY,
  SELECTED_SUBJECT_STORAGE_KEY,
  OPEN_NOTES_ON_LAUNCH_KEY,
  emptySelectedSubjectHistory,
  isSelectedSubject,
  isSelectedSubjectHistory,
  moveSelectedSubjectHistory,
  pushSelectedSubjectHistory,
  selectedSubjectHistoryFlags,
  selectedSubjectIdentity,
  type SelectedSubject,
  type SelectedSubjectHistory,
  type SelectedSubjectHistoryDirection,
  type SelectedSubjectSnapshot,
} from '../shared/selected-subject'
import {
  APP_MODE_STORAGE_KEY,
  DEFAULT_APP_MODE,
  parseAppMode,
  type AppMode,
} from '../shared/app-mode'
import {
  SERVER_READ_ONLY_ERROR,
  addGraphServer,
  graphServerRows,
  normalizeGraphServerUrl,
  parseGraphServerSelection,
  removeGraphServer,
  selectGraphServer,
  type GraphServerSelection,
} from '../shared/server-list'
import { chromeForNeighborhoodNodes } from '../graph/chrome'
import {
  ResolverClient,
  ResolverUnavailable,
  chromeResolverTransport,
  type GraphResolver,
  type ResolverSessionDefaults,
} from './resolver-client'
import { emptyRatingResult, emptyTrustResult } from './resolver-protocol'
import {
  VIEWER_BOUND_ERROR,
  VIEWER_FORBIDDEN_ERROR,
  VIEWER_NO_IDENTITY_ERROR,
  VIEWER_NO_LIVE_NPUB_ERROR,
  VIEWER_OVERLAY_SESSION_KEY,
  VIEWER_UNLOCK_ERROR,
  lockedOperatorViewerState,
  parseViewerOverlay,
  resolveViewer,
  viewerStateFromIdentity,
  type OperatorIdentity,
  type PublishDestination,
  type ViewerIdentity,
  type ViewerOverlay,
  type ViewerState,
} from '../shared/session-actor'
import { demoActorPubkey, demoOperatorPubkey, isDemoActorNpub } from '../shared/demo-actor-key.ts'
import { unsignedDemoEvent } from '../shared/demo-local-event.ts'
import {
  JUST_WORKS_DEMO_PENDING_KEY,
  JUST_WORKS_FAILED_KEY,
} from '../shared/panel-session.ts'
import {
  ResolveTimingTracker,
} from '../shared/resolve-timing'
import {
  WOT_MAX_DEGREE_DEFAULT,
  WOT_MAX_DEGREE_HARD_CAP,
  WOT_MAX_DEGREE_MIN,
  WOT_RESOLVE_AUTO_LOWER_MS,
  WOT_RESOLVE_SOFT_HINT_MS,
  clampWotMaxDegree,
  RESOLVE_TIMING_STORAGE_KEY,
} from '../shared/wot-max-degree'
import {
  FOLLOW_TRUST_GREEN_DEFAULT,
  FOLLOW_TRUST_RED_DEFAULT,
  clampFollowTrustBand,
  clampFollowTrustRed,
  clampFollowTrustThreshold,
  followTrustBandFromStored,
  sameFollowTrustBand,
  type FollowTrustBand,
} from '../shared/wot-follow-trust-threshold'
import { meetsFollowTrustGreen } from '../shared/trust-score'
import {
  STATE_TOPICS,
  stateTopicMessage,
  type StateTopic,
  type StateTopicPayloads,
} from '../shared/state-topics.ts'
import {
  MAINTENANCE_ALARM,
  WOT_SYNC_INTERVAL_DEFAULT_MINUTES,
  WOT_SYNC_INTERVAL_PAUSED_MINUTES,
  normalizeSyncIntervalMinutes,
} from '../shared/wot-sync-interval'
import { assertAdminKeyScenarioOperator } from '../shared/admin-key-scenarios'
import {
  normalizeTimelineRefreshSeconds,
  TIMELINE_REFRESH_DEFAULT_SECONDS,
} from '../shared/timeline-refresh'
import {
  DEFAULT_SYNC_STRATEGY,
  EXTERNAL_PROFILES_DEFAULT,
  isContinuousSyncStrategy,
  isSyncStrategy,
  LIVE_SYNC_KEEPALIVE_ALARM,
  LIVE_SYNC_KEEPALIVE_PERIOD_MIN,
  normalizeExternalProfilesEnabled,
  normalizeSyncStrategy,
  type SyncStrategy,
} from '../shared/sync-strategy'
import {
  isStoragePruningEnabled,
  normalizeStorageRetention,
  STORAGE_PRUNE_ALARM,
  STORAGE_PRUNE_PERIOD_MIN,
  storageBudgetStatus,
  USER_EVENT_PRUNE_MIN_HELD_DAYS,
  type StorageRetentionSettings,
} from '../shared/storage-retention'
import { isOutsideWotPrunable, StoragePruner } from './storage-pruner'
import { PostReloadQueue, type PostReloadLimits } from './post-reload-queue'
import { estimateJsonBytes } from '../shared/format/bytes'
import { DAY_MS } from '../storage/seen-days'
import {
  accountsMatch,
  normalizeProofDestination,
  type ProofDestinationAccount,
} from '../shared/proof-composer'
import {
  MAX_X_PROOF_CANDIDATES_PER_MESSAGE,
  sanitizeObservedXProofCandidate,
} from '../shared/observed-x-proof'
import {
  MAX_X_BIO_CANDIDATES_PER_MESSAGE,
  classifyBioNpubs,
  sanitizeObservedXBioCandidate,
  type ObservedXBioCandidate,
} from '../shared/observed-x-bio'
import {
  buildSuggestedXBio,
  X_EDIT_PROFILE_URL,
  type IngestSavedXBioResult,
  type OpenXProfileEditResult,
} from '../shared/x-bio-edit'
import {
  buildKind10011ClearEvent,
  countPreservedKind10011Tags,
  inspectExistingTwitterTags,
  validateSignedKind10011Event,
  validateKind10011TwitterIdentity,
} from '../lib/nostr/kind-10011'
import {
  buildKind32009D,
  buildKind32009Event,
  canonicalizeNpubHint,
  getTrustSubjectValidationError,
  isCanonicalTrustContext,
  isTrustStatementActive,
  reduceKind32009Events,
  validateKind32009Event,
  type SubjectHint,
  type TrustValue,
} from '../lib/nostr/kind-32009'
import {
  buildKind32010D,
  buildKind32010Event,
  validateKind32010Event,
} from '../lib/nostr/kind-32010'
import { ratingD } from '../lib/nostr/addressable-tags'
import {
  BINDING_STATEMENT_KIND,
  buildKind32011D,
  buildKind32011Event,
  validateKind32011Event,
} from '../lib/nostr/kind-32011'
import {
  RATING_STATEMENT_KIND,
  buildKind32014Event,
  canonicalizeRatingScore,
  canonicalRatingLabels,
  isCanonicalRatingLabel,
  validateKind32014Event,
} from '../lib/nostr/kind-32014'
import { sanitizeTrustContent } from '../shared/trust-content'
import {
  MAX_OBSERVATIONS_PER_MESSAGE,
  isAllowedXOperation,
  normalizeObservedHandle,
  sanitizeObservedXIdentity,
} from '../shared/observed-x-identity'
import {
  isXProfileIconPath,
  normalizeXDisplayName,
  normalizeXProfileIconPath,
} from '../shared/x-profile-display'
import { pickXVerifiedChrome } from '../shared/x-verified'
import {
  liveSetupIssues,
  MASTER_BACKUP_DONE_KEY,
  resolveOperatorBindingCompleteness,
  UNBOUND_COMPLETENESS,
  type OperatorBindingCompleteness,
} from '../shared/operator-binding-status.ts'
import {
  canonicalTwitterAccountClass,
  canonicalTwitterPostClass,
  isEligibleXRatingScope,
  isEligibleXTrustScope,
  isTwitterNumericId,
  parseCanonicalTwitterSubject,
  scopesFromEventTags,
  statementScopeForSubject,
  xTrustScopeRank,
  X_TRUST_SCOPE,
} from '../shared/x-identity'
import {
  CURATE_INFORMATION_CONTEXT,
  isPostTrustSubject,
  ratingPublishContextForSubject,
  ratingQueryContextForSubject,
  trustPublishContextForSubject,
  trustQueryContextForSubject,
} from '../shared/trust-context'
import { normalizeNpubOrHex } from '../shared/npub-lookup'
import {
  RepositoryOutboxAdapter,
  RepositorySyncAdapter,
  type RelayEventQuery,
} from './adapters'
import { createRuntimeContext, type RuntimeContext } from './runtimeContext'
import { logActivity } from '../lib/nostr/nip07/bg/activity-handlers.ts'
import {
  ACTIVE_X_ACCOUNT_SESSION_KEY,
  observationForTab,
  removeActiveXTabObservation,
  upsertActiveXTabObservation,
  type ActiveXTabObservation,
} from '../shared/active-x-session'
import { twitterIdFromTwidCookie } from '../shared/x-twid'
import {
  getCachedFocusedProductTab,
  hydrateFocusedProductTab,
} from './focused-tab-cache.ts'
import {
  loadActiveXTabRegistry,
  saveActiveXTabRegistry,
} from './active-x-tab-store.ts'

const WOT_SCOPE = 'attentionx-wot-v1'
const ACTIVE_ACCOUNT_TTL_MS = 24 * 60 * 60_000
const WOT_OVERLAP_SECONDS = 60
const MAX_NIP39_EVENTS = 100
/** Fail fast on silent relays so CHECK can finish from local data. */
const DEFAULT_NIP39_RELAY_REFRESH_MS = 1_500
const MAX_RELAYS = 20
const SERVER_HOLD_SESSION_KEY = 'attentionxServerHold'
const SERVER_SENT_SESSION_KEY = 'attentionxServerSent'

export interface StoredBackgroundSettings {
  /** @deprecated Migrated into encrypted vault; kept for one-time import only. */
  secretKeyHex?: string
  relays: string[]
  mode?: AppMode
  /** Selected resolver origin (`https://…` or loopback `http://…`). */
  graphServerUrl?: string
  /** Custom resolver origins. Built-ins are not stored here. */
  graphServerCustom?: string[]
  /** Sync and Resolve max degree (1–7). */
  wotMaxDegree?: number
  /** Red/yellow boundary percent (0–100). Default 25. */
  followTrustRed?: number
  /** Yellow/green hop boundary percent (0–100). Default 75. */
  followTrustGreen?: number
  /** @deprecated Migrated to followTrustGreen. */
  followTrustThreshold?: number
  /** Periodic network refresh interval in minutes; 0 = paused (manual). */
  syncIntervalMinutes?: number
  /** How often x.com trust labels refresh while events arrive. Seconds. */
  timelineRefreshSeconds?: number
  /** Auto-lower max degree when a cold resolve is slow. Default true. */
  wotAutoLower?: boolean
  /** Relay sync strategy. Missing values migrate to interval frontier. */
  syncStrategy?: SyncStrategy
  /** Demand-driven external kind 0 hydration. Default true. */
  externalProfilesEnabled?: boolean
  /** When false, a confirmed bio does not auto-publish a kind 32011 self-bind. */
  autoSelfBind?: boolean
  /** Storage budget and idle-age knobs. Missing values use defaults. */
  storageRetention?: StorageRetentionSettings
}

/** Subset of `navigator.storage` the backend uses (injectable for tests). */
export type BackendStorageManager = Pick<
  StorageManager,
  'estimate' | 'persisted' | 'persist'
>

interface LegacyStoredBackgroundSettings extends StoredBackgroundSettings {
  cachedEvents?: unknown[]
}

export interface BackgroundSettingsStore {
  read(): Promise<unknown>
  write(settings: StoredBackgroundSettings): Promise<void>
}

export interface BackgroundRelayTransport
  extends RelayQueryClient,
    RelayPublishClient,
    RelayEventQuery,
    RelaySubscribeClient {}

export interface AttentionXBackendDependencies {
  repository: AttentionXRepository
  settingsStore: BackgroundSettingsStore
  relay: BackgroundRelayTransport
  now?: () => number
  /** Override NIP-39 relay refresh budget (tests / tuning). */
  nip39RelayRefreshMs?: number
  /** Defaults to `navigator.storage` when available. */
  storageManager?: BackendStorageManager
  /** Override pruned-post reload timing (tests). */
  postReloadLimits?: Partial<PostReloadLimits>
  /** Resolver socket. Tests inject a double; production uses the Chrome transport. */
  resolver?: GraphResolver
}

export type WotSyncStatus =
  | { state: 'idle' }
  | {
      state: 'running' | 'connecting' | 'live' | 'reconnecting' | 'partial'
      startedAt: number
      strategy?: SyncStrategy
      kinds?: Array<{
        kind: number
        received: number
        stored: number
        lastCheckpoint?: number
      }>
    }
  | {
      state: 'complete' | 'partial'
      startedAt: number
      finishedAt: number
      result: SynchronizeResult
      strategy?: SyncStrategy
    }
  | { state: 'stopped'; startedAt: number; finishedAt: number }
  | {
      state: 'error'
      startedAt: number
      finishedAt: number
      error: string
    }

export function normalizeRelays(relays: readonly string[]): string[] {
  const normalized = new Set<string>()
  for (const relay of relays) {
    const url = normalizeRelayUrl(relay)
    if (!url) throw new Error(`Relay must use ws:// or wss://: ${relay}`)
    normalized.add(url)
  }
  if (normalized.size === 0) throw new Error('Configure at least one relay')
  return [...normalized]
}

/** Parse chrome.storage.sync relays CSV; returns undefined when unset/invalid. */
export function parseSyncRelayList(value: unknown): string[] | undefined {
  if (typeof value !== 'string') return undefined
  const parts = value
    .split(',')
    .map((relay) => relay.trim())
    .filter(Boolean)
  if (parts.length === 0) return []
  try {
    return normalizeRelays(parts)
  } catch {
    return undefined
  }
}

function sameRelayList(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false
  return left.every((relay, index) => relay === right[index])
}

function parseSettings(value: unknown): LegacyStoredBackgroundSettings {
  if (typeof value !== 'object' || value === null) {
    return {
      relays: [...DEFAULT_RELAYS],
      mode: DEFAULT_APP_MODE,
      wotMaxDegree: WOT_MAX_DEGREE_DEFAULT,
      followTrustRed: FOLLOW_TRUST_RED_DEFAULT,
      followTrustGreen: FOLLOW_TRUST_GREEN_DEFAULT,
      syncIntervalMinutes: WOT_SYNC_INTERVAL_DEFAULT_MINUTES,
      timelineRefreshSeconds: TIMELINE_REFRESH_DEFAULT_SECONDS,
      wotAutoLower: true,
      syncStrategy: DEFAULT_SYNC_STRATEGY,
      externalProfilesEnabled: EXTERNAL_PROFILES_DEFAULT,
      autoSelfBind: true,
    }
  }
  const stored = value as Partial<LegacyStoredBackgroundSettings>
  let relays: string[]
  try {
    relays =
      Array.isArray(stored.relays) && stored.relays.length > 0
        ? normalizeRelays(stored.relays.filter(
            (relay): relay is string => typeof relay === 'string',
          ))
        : [...DEFAULT_RELAYS]
  } catch {
    relays = [...DEFAULT_RELAYS]
  }
  const band = followTrustBandFromStored(stored)
  const graphServers = parseGraphServerSelection(
    stored.graphServerUrl,
    stored.graphServerCustom,
  )
  return {
    ...(typeof stored.secretKeyHex === 'string' &&
    /^[0-9a-f]{64}$/i.test(stored.secretKeyHex)
      ? { secretKeyHex: stored.secretKeyHex.toLowerCase() }
      : {}),
    relays,
    mode: parseAppMode(stored.mode),
    wotMaxDegree: clampWotMaxDegree(stored.wotMaxDegree),
    followTrustRed: band.red,
    followTrustGreen: band.green,
    syncIntervalMinutes: normalizeSyncIntervalMinutes(
      stored.syncIntervalMinutes,
    ),
    timelineRefreshSeconds: normalizeTimelineRefreshSeconds(
      stored.timelineRefreshSeconds,
    ),
    wotAutoLower: stored.wotAutoLower !== false,
    graphServerUrl: graphServers.selected,
    graphServerCustom: graphServers.custom,
    syncStrategy: normalizeSyncStrategy(stored.syncStrategy),
    externalProfilesEnabled: normalizeExternalProfilesEnabled(
      stored.externalProfilesEnabled,
    ),
    autoSelfBind: stored.autoSelfBind !== false,
    storageRetention: normalizeStorageRetention(stored.storageRetention),
    ...(Array.isArray(stored.cachedEvents)
      ? { cachedEvents: stored.cachedEvents }
      : {}),
  }
}

function publishResult(result: OutboxPublishResult): PublishResult {
  return {
    eventId: result.eventId,
    deliveredTo: result.deliveredRelays,
    attemptedRelays: result.attemptedRelays,
    deliveryStatus: result.status,
  }
}

function defaultTrustPublishTags(subject: TrustSubject): {
  scopes: string[]
  k?: string
} {
  // One scope from the subject. See docs/architecture.md § Scope policy.
  const scope = statementScopeForSubject(subject)
  if (subject.type !== 'i') return { scopes: [scope] }
  const parsed = parseCanonicalTwitterSubject(subject.value)
  if (parsed?.type === 'account') {
    return { scopes: [scope], k: canonicalTwitterAccountClass() }
  }
  if (parsed?.type === 'post') {
    return { scopes: [scope], k: canonicalTwitterPostClass() }
  }
  return { scopes: [scope] }
}

/**
 * Keep X-eligible scopes only; when both `*` and `x.com` exist for the same
 * author/subject/context, keep the `x.com` statement(s).
 */
function selectXEligibleTrustEvents(
  events: readonly EventRecord[],
): EventRecord[] {
  const eligible = events.filter((event) =>
    isEligibleXTrustScope(scopesFromEventTags(event.tags)),
  )
  const bestRank = new Map<string, number>()
  for (const event of eligible) {
    const key = xTrustGraphGroupKey(event)
    if (!key) continue
    const rank = xTrustScopeRank(scopesFromEventTags(event.tags))
    bestRank.set(key, Math.max(bestRank.get(key) ?? 0, rank))
  }
  return eligible.filter((event) => {
    const key = xTrustGraphGroupKey(event)
    if (!key) return false
    return (
      xTrustScopeRank(scopesFromEventTags(event.tags)) === bestRank.get(key)
    )
  })
}

function xTrustGraphGroupKey(event: EventRecord): string | undefined {
  let subjectType: string | undefined
  let subjectValue: string | undefined
  let context = ''
  for (const tag of event.tags) {
    if (
      (tag[0] === 'i' || tag[0] === 'p' || tag[0] === 'e') &&
      typeof tag[1] === 'string' &&
      subjectType === undefined
    ) {
      subjectType = tag[0]
      subjectValue = tag[1]
      continue
    }
    if (tag[0] === 'c' && typeof tag[1] === 'string') {
      context = tag[1]
    }
  }
  if (!subjectType || !subjectValue) return undefined
  return `${event.pubkey.toLowerCase()}|${subjectType}:${subjectValue.toLowerCase()}|${context}`
}

function syncLimits(bounds?: Partial<GraphBounds>): GraphSyncLimits {
  const limits = { ...DEFAULT_GRAPH_SYNC_LIMITS, ...bounds }
  for (const [name, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(`${name} must be a non-negative safe integer`)
    }
  }
    if (
      limits.maxAuthorsPerLevel < 1 ||
      limits.maxTotalAuthors < 1 ||
      limits.maxEvents < 1 ||
      (limits.maxRatingEvents !== undefined && limits.maxRatingEvents < 1)
    ) {
      throw new Error('WoT synchronization bounds must be positive')
    }
  return limits
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected Attention error'
}

function assertVersion(request: { version?: unknown }): void {
  if (request.version !== BACKGROUND_API_VERSION) {
    throw new Error(`Unsupported background API version: ${String(request.version)}`)
  }
}

function requireString(
  value: unknown,
  name: string,
  maxLength: number,
): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    throw new Error(`Invalid ${name}`)
  }
  return value
}

function requireGraphCenterId(value: unknown): number | string {
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error('Invalid centerId')
    }
    return value
  }
  return requireString(value, 'centerId', 1_100)
}

function isEvent(value: unknown): value is Event {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    'sig' in value
  )
}

const X_IDENTITY_SORT_FIELDS = [
  'username',
  'twitterId',
  'proofState',
  'npub',
  'updatedAt',
  'lastSeen',
] as const satisfies readonly XIdentitySortField[]

function parseXIdentitySortField(value: unknown): XIdentitySortField {
  return X_IDENTITY_SORT_FIELDS.includes(value as XIdentitySortField)
    ? (value as XIdentitySortField)
    : 'username'
}

function parseXIdentitySortDir(
  value: unknown,
  sortBy: XIdentitySortField,
): XIdentitySortDir {
  if (value === 'asc' || value === 'desc') return value
  return sortBy === 'updatedAt' || sortBy === 'lastSeen' ? 'desc' : 'asc'
}

const EVENT_SORT_FIELDS = [
  'kind',
  'id',
  'pubkey',
  'created_at',
  'firstSeenAt',
  'addressKey',
  'state',
] as const satisfies readonly EventSortField[]

function parseEventSortField(value: unknown): EventSortField {
  return EVENT_SORT_FIELDS.includes(value as EventSortField)
    ? (value as EventSortField)
    : 'created_at'
}

function parseEventSortDir(
  value: unknown,
  sortBy: EventSortField,
): EventSortDir {
  if (value === 'asc' || value === 'desc') return value
  return sortBy === 'created_at' || sortBy === 'firstSeenAt' ? 'desc' : 'asc'
}

const XPOST_SORT_FIELDS = [
  'postId',
  'lastSeen',
  'updatedAt',
  'authorHandle',
] as const satisfies readonly XPostSortField[]

function parseXPostSortField(value: unknown): XPostSortField {
  return XPOST_SORT_FIELDS.includes(value as XPostSortField)
    ? (value as XPostSortField)
    : 'lastSeen'
}

function parseXPostSortDir(
  value: unknown,
  sortBy: XPostSortField,
): XPostSortDir {
  if (value === 'asc' || value === 'desc') return value
  return sortBy === 'postId' || sortBy === 'authorHandle' ? 'asc' : 'desc'
}

function compareXPostRows(
  a: XPostListRow,
  b: XPostListRow,
  sortBy: XPostSortField,
  sortDir: XPostSortDir,
): number {
  let result = 0
  switch (sortBy) {
    case 'postId':
      result = a.postId.localeCompare(b.postId)
      break
    case 'lastSeen':
      result = a.lastSeen - b.lastSeen
      break
    case 'updatedAt':
      result = a.updatedAt - b.updatedAt
      break
    case 'authorHandle':
      result = (a.authorHandle ?? '').localeCompare(b.authorHandle ?? '')
      break
    default: {
      const _exhaustive: never = sortBy
      void _exhaustive
      result = 0
    }
  }
  if (result === 0) result = a.postId.localeCompare(b.postId)
  return sortDir === 'asc' ? result : -result
}

function enrichEventSubject(
  event: EventRecord,
  identityByTwitterId?: Map<string, XIdentityRecord>,
  postById?: Map<string, XPostRecord>,
): Partial<EventListRow> {
  if (event.kind !== 32009 && event.kind !== RATING_STATEMENT_KIND) return {}
  let trustValue: string | undefined
  let ratingScore: string | undefined
  const ratingLabels: string[] = []
  let subjectType: 'p' | 'e' | 'i' | undefined
  let subjectValue: string | undefined
  for (const tag of event.tags) {
    if (event.kind === 32009 && tag[0] === 'v' && typeof tag[1] === 'string') {
      trustValue = tag[1]
    }
    if (
      event.kind === RATING_STATEMENT_KIND &&
      tag[0] === 'score' &&
      typeof tag[1] === 'string'
    ) {
      ratingScore = tag[1]
    }
    if (
      event.kind === RATING_STATEMENT_KIND &&
      tag[0] === 'l' &&
      typeof tag[1] === 'string' &&
      tag[1].length > 0
    ) {
      ratingLabels.push(tag[1])
    }
    if (
      (tag[0] === 'p' || tag[0] === 'e' || tag[0] === 'i') &&
      typeof tag[1] === 'string' &&
      !subjectType
    ) {
      subjectType = tag[0]
      subjectValue = tag[1]
    }
  }
  const extras: Partial<EventListRow> = {
    ...(trustValue !== undefined ? { trustValue } : {}),
    ...(ratingScore !== undefined ? { ratingScore } : {}),
    ...(ratingLabels.length > 0 ? { ratingLabels } : {}),
  }
  if (!subjectType || !subjectValue) {
    return extras
  }
  const subjectId = `${subjectType}:${subjectValue}`
  const base: Partial<EventListRow> = {
    ...extras,
    subjectId,
    subjectSummary: subjectValue,
  }
  if (subjectType === 'p') {
    return { ...base, subjectKind: 'pubkey', subjectLabel: subjectValue.slice(0, 12) + '…' }
  }
  if (subjectType === 'i' && subjectValue.startsWith('user:id:')) {
    const twitterId = subjectValue.slice('user:id:'.length)
    const identity = identityByTwitterId?.get(twitterId)
    return {
      ...base,
      subjectKind: 'twitter_id',
      subjectLabel:
        identity?.displayName?.trim() ||
        (identity?.handle ? `@${identity.handle}` : undefined) ||
        subjectValue,
      ...(identity?.handle ? { subjectHandle: identity.handle } : {}),
      ...(identity?.iconPath ? { subjectPicturePath: identity.iconPath } : {}),
    }
  }
  if (subjectType === 'i' && subjectValue.startsWith('post:id:')) {
    const postId = subjectValue.slice('post:id:'.length)
    const post = postById?.get(postId)
    return {
      ...base,
      subjectKind: 'post',
      subjectLabel: post?.headline || subjectValue,
      ...(post?.headline ? { subjectHeadline: post.headline } : {}),
      ...(post?.authorHandle ? { subjectHandle: post.authorHandle } : {}),
      ...(post?.role ? { subjectRole: post.role } : {}),
    }
  }
  if (subjectType === 'e') {
    return { ...base, subjectKind: 'post', subjectLabel: `Event · ${subjectValue.slice(0, 12)}…` }
  }
  return { ...base, subjectKind: 'other' }
}

function compareEventRows(
  a: EventListRow,
  b: EventListRow,
  sortBy: EventSortField,
  sortDir: EventSortDir,
): number {
  let result = 0
  switch (sortBy) {
    case 'kind':
      result = a.kind - b.kind
      break
    case 'id':
      result = a.id.localeCompare(b.id)
      break
    case 'pubkey':
      result = a.npub.localeCompare(b.npub) || a.pubkey.localeCompare(b.pubkey)
      break
    case 'created_at':
      result = a.created_at - b.created_at
      break
    case 'firstSeenAt':
      result = a.firstSeenAt - b.firstSeenAt
      break
    case 'addressKey':
      result = a.addressKey.localeCompare(b.addressKey)
      break
    case 'state':
      result = (a.state ?? '').localeCompare(b.state ?? '')
      break
    default: {
      const _exhaustive: never = sortBy
      void _exhaustive
      break
    }
  }
  if (result === 0) {
    result = a.id.localeCompare(b.id)
  }
  return sortDir === 'desc' ? -result : result
}

function primaryHandleKey(row: XIdentityListRow): string {
  return row.handle.toLowerCase()
}

function primaryNpubKey(row: XIdentityListRow): string {
  return primaryNpubFromRow(row) ?? ''
}

function compareXIdentityRows(
  a: XIdentityListRow,
  b: XIdentityListRow,
  sortBy: XIdentitySortField,
  sortDir: XIdentitySortDir,
): number {
  let result = 0
  switch (sortBy) {
    case 'username': {
      const handleA = primaryHandleKey(a)
      const handleB = primaryHandleKey(b)
      if (handleA && handleB) result = handleA.localeCompare(handleB)
      else if (handleA !== handleB) result = handleA ? -1 : 1
      break
    }
    case 'twitterId':
      result = a.twitterId.localeCompare(b.twitterId)
      break
    case 'proofState':
      result = a.state.localeCompare(b.state)
      break
    case 'npub': {
      const npubA = primaryNpubKey(a)
      const npubB = primaryNpubKey(b)
      if (npubA && npubB) result = npubA.localeCompare(npubB)
      else if (npubA !== npubB) result = npubA ? -1 : 1
      break
    }
    case 'updatedAt':
      result = a.updatedAt - b.updatedAt
      break
    case 'lastSeen':
      result = a.lastSeen - b.lastSeen
      break
    default: {
      const _exhaustive: never = sortBy
      void _exhaustive
      break
    }
  }
  if (result === 0) {
    result = a.twitterId.localeCompare(b.twitterId)
  }
  return sortDir === 'desc' ? -result : result
}

/**
 * A single bio token must decode as an npub. A bad checksum is "no npub",
 * not a match against the bound key.
 */
function acceptBioCandidateNpub(
  candidate: ObservedXBioCandidate,
): ObservedXBioCandidate {
  if (candidate.npubCount !== 1 || !candidate.npub) return candidate
  try {
    npubDecode(candidate.npub.trim().toLowerCase())
    return candidate
  } catch {
    return {
      twitterId: candidate.twitterId,
      handle: candidate.handle,
      npubCount: 0,
      ...(candidate.postId ? { postId: candidate.postId } : {}),
      ...(candidate.postCreatedAt !== undefined
        ? { postCreatedAt: candidate.postCreatedAt }
        : {}),
      observedAt: candidate.observedAt,
    }
  }
}

export class AttentionXBackend {
  readonly #ctx: RuntimeContext
  readonly #settingsStore: BackgroundSettingsStore
  readonly #relay: BackgroundRelayTransport
  readonly #now: () => number
  readonly #nip39RelayRefreshMs: number
  readonly #storageManager: BackendStorageManager | undefined
  readonly #pruner: StoragePruner
  readonly #postReload: PostReloadQueue
  readonly #syncRepository: RepositorySyncAdapter
  readonly #publisher: DurableOutboxPublisher
  readonly #synchronizer: RelaySynchronizer
  #liveSupervisor?: LiveSyncSupervisor
  /** Collapses a live ingest burst into one message to x.com tabs. */
  #trustGraphTabTimer: ReturnType<typeof setTimeout> | undefined
  #trustGraphTabFull = false
  #trustGraphTabRatings = false

  #resolver: GraphResolver
  #settings: StoredBackgroundSettings = {
    relays: [...DEFAULT_RELAYS],
    mode: DEFAULT_APP_MODE,
    wotMaxDegree: WOT_MAX_DEGREE_DEFAULT,
    followTrustRed: FOLLOW_TRUST_RED_DEFAULT,
    followTrustGreen: FOLLOW_TRUST_GREEN_DEFAULT,
    syncIntervalMinutes: WOT_SYNC_INTERVAL_DEFAULT_MINUTES,
    timelineRefreshSeconds: TIMELINE_REFRESH_DEFAULT_SECONDS,
    wotAutoLower: true,
    syncStrategy: DEFAULT_SYNC_STRATEGY,
    externalProfilesEnabled: EXTERNAL_PROFILES_DEFAULT,
  }
  #syncStatus: WotSyncStatus = { state: 'idle' }
  #syncController?: AbortController
  #maintenance?: Promise<WotSyncStatus>
  #activeXAccount?: ActiveXAccountReport
  /** Impersonation overlay; pubkey is a SET_VIEWER snapshot. */
  #overlay: ViewerOverlay | null = null
  /** Per-subject trust query memo, invalidated when graphVersion advances. */
  readonly #trustMemo = new Map<string, TrustQueryResult>()
  #trustMemoVersion = 0
  /** Graph tab id → opener tab id for Close focus restoration. */
  readonly #graphPageOpeners = new Map<number, number>()
  /** Tab ids opened as fullscreen Graph chrome (`?mode=graph|path`). */
  readonly #graphChromeTabIds = new Set<number>()
  readonly #resolveTiming = new ResolveTimingTracker()
  /** Coalesce concurrent auto-lower / SET_WOT_MAX_DEGREE writes. */
  #wotMaxDegreeWrite?: Promise<number>
  /** Coalesce concurrent SET_WOT_FOLLOW_TRUST_BAND writes. */
  #followTrustBandWrite?: Promise<FollowTrustBand>
  /** One in-flight demo You adopt when the signed-in X id changes. */
  #demoWotAdoptInFlight?: Promise<void>
  /** Continuous demo growth. RAM queue; catch-up refills it after restart. */
  #demoGrow?: DemoWotGrower
  #demoGrowCatchUpDone = false
  /** Operator kind 0 / 10011 pubkeys already requested this SW session. */
  readonly #operatorMetadataSynced = new Set<string>()
  /** Bio pubkeys whose kind 10011 was requested this SW session. */
  readonly #bioKind10011Requested = new Set<string>()

  private constructor(
    ctx: RuntimeContext,
    dependencies: AttentionXBackendDependencies,
  ) {
    this.#ctx = ctx
    this.#settingsStore = dependencies.settingsStore
    this.#relay = dependencies.relay
    this.#resolver =
      dependencies.resolver ??
      new ResolverClient({
        transport: chromeResolverTransport(),
        onGraphPush: () => this.#onResolverGraph(),
      })
    this.#now = dependencies.now ?? Date.now
    this.#nip39RelayRefreshMs =
      dependencies.nip39RelayRefreshMs ?? DEFAULT_NIP39_RELAY_REFRESH_MS
    this.#storageManager =
      dependencies.storageManager ?? globalThis.navigator?.storage
    this.#pruner = new StoragePruner({
      now: () => this.#now(),
      clockMs: () => performance.now(),
      settings: () => this.#storageRetention(),
      wotMaxDegree: () => this.#wotMaxDegree(),
      isDemoMode: () => this.#appMode() === 'demo',
      isServerMode: () => this.#appMode() === 'server',
      isBatchSyncRunning: () => this.#syncStatus.state === 'running',
      usageBytes: async () => (await this.#estimateStorageUsage()).usageBytes,
      rootPubkeys: async () => [...(await this.#ownAuthorPubkeys())],
      ensureGraphReady: () => this.#ensureGraphReady(),
      graph: this.#ctx.graphManager,
      repository: this.#ctx.repository,
      onPostsPruned: (rows) => {
        for (const row of rows) this.#ctx.graphManager.putPostChrome(row)
      },
      onEventsRemoved: () => {
        this.#trustMemo.clear()
        this.#trustMemoVersion = this.#ctx.graphManager.graphVersion
        this.#publishStateChange('trustGraph')
      },
    })
    this.#postReload = new PostReloadQueue({
      ...(dependencies.postReloadLimits
        ? { limits: dependencies.postReloadLimits }
        : {}),
      now: () => this.#now(),
      // RAM only: the ingest check reads Graph chrome, IndexedDB keeps the
      // retry marker until the fetch is known to be complete.
      begin: async (postIds) => {
        for (const postId of postIds) {
          const row = await this.#ctx.repository.getXPost(postId)
          if (row?.prunedAt === undefined) continue
          const unmarked = { ...row }
          delete unmarked.prunedAt
          this.#ctx.graphManager.putPostChrome(unmarked)
        }
      },
      fetch: async (postIds, signal) => {
        if (this.#appMode() !== 'production') return true
        const result = await this.#synchronizer.refreshXPostSubjects({
          relayUrls: this.#settings.relays,
          postIds,
          signal,
        })
        return result.complete
      },
      commit: async (postIds) => {
        for (const postId of postIds) {
          const row = await this.#ctx.repository.getXPost(postId)
          if (row?.prunedAt === undefined) continue
          // The upsert rewrites the row without `prunedAt` and counts the sighting.
          await this.#writeXPostChrome({ postId }, this.#now())
        }
      },
      rollback: async (postIds) => {
        for (const postId of postIds) {
          const row = await this.#ctx.repository.getXPost(postId)
          if (row) this.#ctx.graphManager.putPostChrome(row)
        }
      },
      onDone: () => {
        this.#trustMemo.clear()
        this.#trustMemoVersion = this.#ctx.graphManager.graphVersion
        this.#publishStateChange('trustGraph')
      },
    })
    this.#syncRepository = new RepositorySyncAdapter(this.#ctx.repository, {
      onStored: (record) => {
        this.#applyGraphRecord(record)
      },
      isPrunedSubject: (subject) => {
        const parsed = parseCanonicalTwitterSubject(subject)
        return (
          parsed?.type === 'post' &&
          this.#ctx.graphManager.postDisplay(parsed.postId)?.prunedAt !==
            undefined
        )
      },
    })
    this.#publisher = new DurableOutboxPublisher({
      repository: new RepositoryOutboxAdapter(this.#ctx.repository),
      client: this.#relay,
    })
    setKind0QueryEvents((relayUrls, filter, signal) =>
      this.#relay.queryEvents(relayUrls, filter, signal),
    )
    this.#synchronizer = new RelaySynchronizer({
      client: this.#relay,
      cursors: this.#syncRepository,
      events: this.#syncRepository,
      frontier: this.#ctx.graphManager,
      onProvenance: async (observation) => {
        if (observation.ingestResult === 'rejected') return
        const event = await this.#ctx.repository.getEvent(observation.eventId)
        if (event) {
          await this.#ctx.repository.ingestEvent({
            event,
            relayUrl: observation.relayUrl,
            observedAt: observation.observedAt,
          })
        }
      },
    })
  }

  static async create(
    dependencies: AttentionXBackendDependencies,
  ): Promise<AttentionXBackend> {
    const ctx = createRuntimeContext({
      repository: dependencies.repository,
    })
    const backend = new AttentionXBackend(ctx, dependencies)
    await backend.#initialize()
    setOperatorBindingChangedListener((twitterId) =>
      backend.#refreshOperatorBinding(twitterId),
    )
    chrome.tabs.onRemoved.addListener((tabId) => {
      void backend.#onGraphRelatedTabRemoved(tabId)
      void backend.#onActiveXTabRemoved(tabId)
    })
    return backend
  }

  async #initialize(): Promise<void> {
    setKind0RecordStore({
      read: (pubkey) => this.#readKind0Metadata(pubkey),
      save: async (event) => {
        await this.#ctx.repository.ingestEvent({ event })
      },
    })
    await dropObsoleteKind0StorageKeys().catch(() => undefined)
    await chrome.storage.local.remove('dismissedRelays').catch(() => undefined)
    const legacy = parseSettings(await this.#settingsStore.read())
    const syncArea = await chrome.storage.sync.get('relays')
    const syncRelays = parseSyncRelayList(syncArea.relays)
    // Network settings (sync.relays) are the user-facing source of truth.
    const band = followTrustBandFromStored(legacy)
    this.#settings = {
      relays:
        syncRelays && syncRelays.length > 0 ? syncRelays : legacy.relays,
      mode: legacy.mode ?? DEFAULT_APP_MODE,
      wotMaxDegree: clampWotMaxDegree(legacy.wotMaxDegree),
      followTrustRed: band.red,
      followTrustGreen: band.green,
      syncIntervalMinutes: normalizeSyncIntervalMinutes(
        legacy.syncIntervalMinutes,
      ),
      timelineRefreshSeconds: normalizeTimelineRefreshSeconds(
        legacy.timelineRefreshSeconds,
      ),
      wotAutoLower: legacy.wotAutoLower !== false,
      graphServerUrl: legacy.graphServerUrl,
      graphServerCustom: legacy.graphServerCustom,
      syncStrategy: normalizeSyncStrategy(legacy.syncStrategy),
      externalProfilesEnabled: normalizeExternalProfilesEnabled(
        legacy.externalProfilesEnabled,
      ),
      autoSelfBind: legacy.autoSelfBind !== false,
      storageRetention: normalizeStorageRetention(legacy.storageRetention),
    }
    void this.#ensurePersistentStorage()
    void this.reconcileStoragePruneAlarm()

    if (legacy.secretKeyHex) {
      await this.#migrateLegacySecretKey(legacy.secretKeyHex)
    }

    for (const candidate of legacy.cachedEvents ?? []) {
      if (!isEvent(candidate)) continue
      await this.#ingestSupportedEvent(candidate)
    }
    await this.#settingsStore.write(this.#settings)
    await this.#mirrorAppMode(this.#settings.mode ?? DEFAULT_APP_MODE)
    await this.#applyModeActionChrome(this.#settings.mode ?? DEFAULT_APP_MODE)
    // Keep Network UI / NIP-07 in sync with the active backend list.
    const syncCsv = this.#settings.relays.join(',')
    if (syncArea.relays !== syncCsv) {
      await chrome.storage.sync.set({ relays: syncCsv })
    }
    await this.#ctx.repository.pruneOutboxRelays(this.#settings.relays, this.#now())
    await this.#ctx.repository.ensureDemoAddressKeysNamespaced()
    await this.#resolveTiming.load()
    await this.#restoreViewerOverlay()
    await this.#loadActiveXAccount()
    this.#syncDemoRootTwitterId()
    await this.#reloadGraph()
    await this.#rebuildNip39Winners()
    await this.reconcileMaintenanceAlarm()
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.accounts) return
      const next = changes.accounts.newValue
      if (!Array.isArray(next)) return
      const pubkeys: string[] = []
      for (const row of next) {
        if (!row || typeof row !== 'object') continue
        const pubkey = (row as { pubkey?: unknown }).pubkey
        if (typeof pubkey === 'string') pubkeys.push(pubkey)
      }
      this.requestOperatorMetadataSync(pubkeys)
    })
  }

  /**
   * Fire-and-forget operator kind 0 / 10011 pull. Never awaited by UI RPCs.
   */
  requestOperatorMetadataSync(pubkeys?: readonly string[]): Promise<void> {
    return this.#syncOperatorMetadataFromRelays(pubkeys).catch(() => undefined)
  }

  async #operatorMetadataAuthors(
    onlyPubkeys?: readonly string[],
  ): Promise<string[]> {
    const seen = new Set<string>()
    const push = (raw: string | undefined) => {
      const pk = raw?.trim().toLowerCase()
      if (pk && /^[0-9a-f]{64}$/.test(pk)) seen.add(pk)
    }
    if (onlyPubkeys && onlyPubkeys.length > 0) {
      for (const pk of onlyPubkeys) push(pk)
      return [...seen]
    }
    if (!vault.isLocked()) {
      for (const acct of vault.listAccounts()) push(acct.pubkey)
    }
    try {
      const { accounts } = await readLocalAccounts()
      for (const acct of accounts) push(acct.pubkey)
    } catch {
      /* local mirror optional */
    }
    try {
      const sync = await readXNostrBindings()
      for (const row of Object.values(sync.byTwitterId)) push(row.pubkey)
    } catch {
      /* Sync optional */
    }
    return [...seen]
  }

  async #syncOperatorMetadataFromRelays(
    onlyPubkeys?: readonly string[],
  ): Promise<void> {
    if (this.#appMode() !== 'production') return
    const authors = await this.#operatorMetadataAuthors(onlyPubkeys)
    const needed = authors.filter(
      (pk) => !this.#operatorMetadataSynced.has(pk),
    )
    if (needed.length === 0) return
    for (const pk of needed) this.#operatorMetadataSynced.add(pk)
    const controller = new AbortController()
    const timer = setTimeout(
      () => controller.abort(),
      this.#nip39RelayRefreshMs,
    )
    try {
      const relayEvents = await this.#relay.queryEvents(
        this.#settings.relays,
        {
          kinds: [0, NIP39_EVENT_KIND],
          authors: needed,
          limit: Math.min(MAX_NIP39_EVENTS, Math.max(needed.length * 4, 4)),
        },
        controller.signal,
      )
      const allowed = new Set(needed)
      for (const relayEvent of relayEvents) {
        if (relayEvent.kind === 0) {
          await this.#ingestOperatorKind0(relayEvent, allowed)
        } else {
          await this.#ingestSupportedEvent(relayEvent)
        }
      }
    } catch {
      for (const pk of needed) this.#operatorMetadataSynced.delete(pk)
    } finally {
      clearTimeout(timer)
    }
  }

  async #readKind0Metadata(
    pubkey: string,
  ): Promise<Record<string, unknown> | null> {
    const rows = await this.#ctx.repository.getEventsByPubkey(
      pubkey.trim().toLowerCase(),
    )
    let winner: EventRecord | undefined
    for (const row of rows) {
      if (row.kind !== 0) continue
      if (
        !winner ||
        row.created_at > winner.created_at ||
        (row.created_at === winner.created_at && row.id < winner.id)
      ) {
        winner = row
      }
    }
    if (!winner) return null
    return parseKind0Content(winner.content)
  }

  async #ingestOperatorKind0(
    event: Event,
    allowedPubkeys: ReadonlySet<string>,
  ): Promise<boolean> {
    if (event.kind !== 0) return false
    const pubkey = event.pubkey.trim().toLowerCase()
    if (!allowedPubkeys.has(pubkey)) return false
    if (
      !validateEvent(event) ||
      getEventHash(event) !== event.id ||
      !verifyEvent(event)
    ) {
      return false
    }
    try {
      const parsed: unknown = JSON.parse(event.content)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return false
      }
    } catch {
      return false
    }
    const stored = await this.#ctx.repository.ingestEvent({
      event,
      observedAt: this.#now(),
    })
    if (stored.id !== event.id) return false
    this.#publishStateChange('profileMetadata', { pubkey })
    return true
  }

  async #migrateLegacySecretKey(secretKeyHex: string): Promise<void> {
    if (await vault.exists()) {
      delete this.#settings.secretKeyHex
      return
    }
    const account = await importNsec(secretKeyHex, 'Migrated')
    // Empty password = "never lock" path used by nostr-wot; user can set a
    // real password from Security settings.
    await vault.create('', {
      accounts: [account],
      activeAccountId: account.id,
    })
    await writeLocalAccounts({
      accounts: [toLocalAccountEntry(account)],
      activeAccountId: account.id,
      markPersisted: true,
    })
    await chrome.storage.local.set({
      autoLockMs: 0,
    })
    await chrome.storage.sync.set({ myPubkey: account.pubkey })
    delete this.#settings.secretKeyHex
  }

  async handleRequest(
    request: ExtensionRequest,
    context: {
      senderTabId?: number
      senderWindowId?: number
      senderUrl?: string
    } = {},
  ): Promise<unknown> {
    switch (request.type) {
      case 'GET_STATE':
        return this.getPublicState()
      case 'GET_PANEL_SESSION':
        return getPanelSessionSnapshot()
      case 'CLOSE_PANEL_NOTES':
        return closePanelNotes()
      case 'GET_COCKPIT_STATE':
        return this.getCockpitState()
      case 'EXPORT_CHROME_STORAGE':
        assertVersion(request)
        return this.#exportChromeStorage()
      case 'GET_GRAPH_SNAPSHOT':
        assertVersion(request)
        return this.#getGraphSnapshot()
      case 'GET_GRAPH_NEIGHBORHOOD':
        assertVersion(request)
        return this.#getGraphNeighborhood({
          centerId: requireGraphCenterId(request.centerId),
          direction:
            request.direction === 'out' ||
            request.direction === 'in' ||
            request.direction === 'both'
              ? request.direction
              : undefined,
          valueFilter:
            request.valueFilter === 'trust' ||
            request.valueFilter === 'distrust' ||
            request.valueFilter === 'both'
              ? request.valueFilter
              : undefined,
          limit: typeof request.limit === 'number' ? request.limit : undefined,
        })
      case 'OPEN_GRAPH_PAGE':
        assertVersion(request)
        return this.#openGraphPage(
          requireString(request.url, 'url', 4_096),
          context.senderTabId,
          context.senderUrl,
        )
      case 'CLOSE_GRAPH_PAGE':
        assertVersion(request)
        return this.#closeGraphPage(context.senderTabId)
      case 'OPEN_OUTBOX_PAGE':
        assertVersion(request)
        return this.#openOutboxPage(context.senderTabId)
      case 'GET_OUTBOX':
        assertVersion(request)
        return this.#getOutbox()
      case 'DELETE_OUTBOX_EVENT':
        assertVersion(request)
        return this.#deleteOutboxEvent(
          requireString(request.eventId, 'eventId', 128),
        )
      case 'PUBLISH_OUTBOX_NOW':
        assertVersion(request)
        return this.#publishOutboxNow(
          requireString(request.eventId, 'eventId', 128),
        )
      case 'PUBLISH_OUTBOX_ALL_NOW':
        assertVersion(request)
        return this.#publishOutboxAllNow()
      case 'GET_APP_LOGS':
        assertVersion(request)
        return this.#getAppLogs({
          errorLimit:
            typeof request.errorLimit === 'number'
              ? request.errorLimit
              : undefined,
          activityLimit:
            typeof request.activityLimit === 'number'
              ? request.activityLimit
              : undefined,
          exportAll: request.exportAll === true,
        })
      case 'GET_X_IDENTITIES':
        assertVersion(request)
        return this.#getXIdentities({
          query:
            typeof request.query === 'string' ? request.query : undefined,
          offset:
            typeof request.offset === 'number' ? request.offset : undefined,
          limit:
            typeof request.limit === 'number' ? request.limit : undefined,
          sortBy: request.sortBy,
          sortDir: request.sortDir,
          exportAll: request.exportAll === true,
        })
      case 'GET_EVENTS':
        assertVersion(request)
        return this.#getEvents({
          query:
            typeof request.query === 'string' ? request.query : undefined,
          offset:
            typeof request.offset === 'number' ? request.offset : undefined,
          limit:
            typeof request.limit === 'number' ? request.limit : undefined,
          sortBy: request.sortBy,
          sortDir: request.sortDir,
          twitterId:
            typeof request.twitterId === 'string'
              ? request.twitterId
              : undefined,
          exportAll: request.exportAll === true,
        })
      case 'GET_X_POSTS':
        assertVersion(request)
        return this.#getXPosts({
          query:
            typeof request.query === 'string' ? request.query : undefined,
          offset:
            typeof request.offset === 'number' ? request.offset : undefined,
          limit:
            typeof request.limit === 'number' ? request.limit : undefined,
          sortBy: request.sortBy,
          sortDir: request.sortDir,
          exportAll: request.exportAll === true,
        })
      case 'GET_X_POST_DISPLAYS':
        assertVersion(request)
        if (
          !Array.isArray(request.postIds) ||
          request.postIds.length === 0 ||
          request.postIds.length > 50
        ) {
          throw new Error('Invalid xPosts display batch')
        }
        return this.#getXPostDisplays(request.postIds)
      case 'UPSERT_X_POST_CHROME':
        assertVersion(request)
        if (
          !Array.isArray(request.posts) ||
          request.posts.length === 0 ||
          request.posts.length > MAX_X_POST_CHROME_PER_MESSAGE
        ) {
          throw new Error('Invalid xPosts chrome batch')
        }
        return this.#upsertXPostChrome(request.posts)
      case 'GENERATE_IDENTITY':
        return this.#generateIdentity()
      case 'IMPORT_IDENTITY':
        return this.#importIdentity(requireString(request.nsec, 'nsec', 200))
      case 'CLEAR_IDENTITY':
        return this.#clearIdentity()
      case 'SAVE_RELAYS':
        if (
          !Array.isArray(request.relays) ||
          request.relays.length === 0 ||
          request.relays.length > MAX_RELAYS ||
          request.relays.some(
            (relay) => typeof relay !== 'string' || relay.length > 2_048,
          )
        ) {
          throw new Error('Invalid relay list')
        }
        return this.#saveRelays(request.relays)
      case 'INGEST_X_IDENTITIES':
        assertVersion(request)
        if (
          !Array.isArray(request.observations) ||
          request.observations.length === 0 ||
          request.observations.length > MAX_OBSERVATIONS_PER_MESSAGE
        ) {
          throw new Error('Invalid X identity observation batch')
        }
        {
          const receivedAt = this.#now()
          const observations = request.observations.map((value) => {
            const observation = sanitizeObservedXIdentity({
              ...value,
              observedAt: receivedAt,
            })
            if (
              !observation ||
              !isAllowedXOperation(observation.sourceOperation)
            ) {
              return undefined
            }
            return { ...observation, observedAt: receivedAt }
          })
          if (observations.some((observation) => !observation)) {
            throw new Error('Invalid X identity observation')
          }
          const validObservations =
            observations as NonNullable<(typeof observations)[number]>[]
          for (const observation of validObservations) {
            const existing = await this.#ctx.repository.getXIdentity(
              observation.twitterId,
            )
            const { record, dataChanged } = buildXIdentityFromObservation(
              existing,
              observation,
            )
            await this.#putXIdentity(record)
            if (existing === undefined) this.#enqueueDemoGrow(observation.twitterId)
            if (dataChanged) {
              await this.#syncXIdentityStatus(observation.twitterId)
              const latest =
                (await this.#ctx.repository.getXIdentity(observation.twitterId)) ??
                record
              this.#publishStateChange('identity', {
                twitterId: latest.twitterId,
                state: latest.state,
                handle: latest.handle,
                statusChanged: false,
                ...(latest.proofSource
                  ? { proofSource: latest.proofSource }
                  : {}),
              })
            }
          }
          return { ingested: observations.length }
        }
      case 'REPORT_X_PROOF_CANDIDATES':
        assertVersion(request)
        if (
          !Array.isArray(request.candidates) ||
          request.candidates.length === 0 ||
          request.candidates.length > MAX_X_PROOF_CANDIDATES_PER_MESSAGE
        ) {
          throw new Error('Invalid X proof candidate batch')
        }
        return this.#ingestXProofCandidates(request.candidates)
      case 'REPORT_X_BIO_CANDIDATES':
        assertVersion(request)
        if (
          !Array.isArray(request.candidates) ||
          request.candidates.length === 0 ||
          request.candidates.length > MAX_X_BIO_CANDIDATES_PER_MESSAGE
        ) {
          throw new Error('Invalid X bio candidate batch')
        }
        return this.#ingestXBioCandidates(request.candidates)
      case 'GET_X_IDENTITY':
        assertVersion(request)
        return this.#getXIdentity(
          requireString(request.twitterId, 'X account ID', 24),
        )
      case 'GET_X_IDENTITY_DISPLAYS':
        assertVersion(request)
        if (
          !Array.isArray(request.twitterIds) ||
          request.twitterIds.length === 0 ||
          request.twitterIds.length > 50
        ) {
          throw new Error('Invalid X identity display batch')
        }
        return this.#getXIdentityDisplays(request.twitterIds)
      case 'GET_X_IDENTITY_DISPLAYS_FOR_PUBKEYS':
        assertVersion(request)
        if (
          !Array.isArray(request.pubkeys) ||
          request.pubkeys.length === 0 ||
          request.pubkeys.length > 50
        ) {
          throw new Error('Invalid X identity pubkey display batch')
        }
        return this.#getXIdentityDisplaysForPubkeys(request.pubkeys)
      case 'GET_OPERATOR_X_BINDINGS':
        assertVersion(request)
        return this.#getOperatorXBindings()
      case 'SYNC_X_IDENTITY_STATUS':
        assertVersion(request)
        return this.#syncXIdentityStatusForUi(
          requireString(request.twitterId, 'X account ID', 24),
        )
      case 'CHECK_X_PROOF':
        assertVersion(request)
        return this.#checkXProof(
          requireString(request.handle, 'X handle', 16),
          requireString(request.twitterId, 'X account ID', 24),
          {
            queryRelays: request.queryRelays !== false,
            forceRescan: request.forceRescan === true,
          },
        )
      case 'VERIFY_X_PROOF':
        assertVersion(request)
        if (!isEvent(request.event)) throw new Error('Invalid Nostr event')
        return this.#verifyXProof(request.event)
      case 'REPORT_ACTIVE_X_ACCOUNT':
        assertVersion(request)
        return this.#reportActiveXAccount(request.account, {
          tabId: context.senderTabId,
          windowId: context.senderWindowId,
        })
      case 'GET_ACTIVE_X_ACCOUNT':
        assertVersion(request)
        return this.#loadActiveXAccount()
      case 'ENSURE_ACTIVE_X_ACCOUNT':
        assertVersion(request)
        return this.#ensureActiveXAccount()
      case 'PREPARE_X_BIO_EDIT':
        assertVersion(request)
        return this.#prepareXBioEdit(
          requireString(request.handle, 'X handle', 16),
          requireString(request.twitterId, 'X account ID', 24),
          request.confirmReplace === true,
          request.removeNpub === true,
          request.savedBioOnly === true,
        )
      case 'OPEN_X_PROFILE_EDIT':
        assertVersion(request)
        return this.#openXProfileEdit(
          request.tabId,
          requireString(request.handle, 'X handle', 16),
        )
      case 'INGEST_SAVED_X_BIO':
        assertVersion(request)
        return this.#ingestSavedXBio(
          requireString(request.handle, 'X handle', 16),
          requireString(request.twitterId, 'X account ID', 24),
        )
      case 'GET_X_IDENTITY_SUGGEST_FLAGS':
        assertVersion(request)
        return this.#getXIdentitySuggestFlags(
          typeof request.handle === 'string' ? request.handle : undefined,
          requireString(request.twitterId, 'X account ID', 24),
        )
      case 'PUBLISH_X_BINDING':
        assertVersion(request)
        return this.#publishXBinding(
          typeof request.handle === 'string' ? request.handle : undefined,
          requireString(request.twitterId, 'X account ID', 24),
          request.force === true,
        )
      case 'MARK_X_BINDING_SETUP': {
        assertVersion(request)
        const destination = normalizeProofDestination(
          requireString(request.handle, 'X handle', 16),
          requireString(request.twitterId, 'X account ID', 24),
        )
        await this.#requireMatchingActiveAccount(destination)
        const pubkey = this.#requireLiveOperatorPubkey()
        await this.#markXBindingSetup({
          twitterId: destination.twitterId,
          pubkey,
          bioUpdated: request.bioUpdated === true,
          publishedBinding: request.publishedBinding === true,
        })
        return { ok: true }
      }
      case 'MARK_MASTER_BACKUP_DONE':
        assertVersion(request)
        return this.#markMasterBackupDone()
      case 'PREPARE_X_IDENTITY_CLEAR':
        assertVersion(request)
        return this.#prepareXIdentityClear(
          requireString(request.handle, 'X handle', 16),
          requireString(request.twitterId, 'X account ID', 24),
        )
      case 'CONFIRM_X_IDENTITY_CLEAR':
        assertVersion(request)
        return this.#confirmXIdentityClear({
          handle: requireString(request.handle, 'X handle', 16),
          twitterId: requireString(request.twitterId, 'X account ID', 24),
          existingEventId:
            request.existingEventId === null
              ? null
              : requireString(
                  request.existingEventId ?? '',
                  'existingEventId',
                  128,
                ),
        })
      case 'CLEAR_X_IDENTITY_SIDES':
        assertVersion(request)
        return this.#clearXIdentitySides(
          requireString(request.twitterId, 'X account ID', 24),
          {
            bio: request.bio === true,
            post: request.post === true,
            selfBind: request.selfBind === true,
          },
        )
      case 'PUBLISH_TRUST_STATEMENT':
        assertVersion(request)
        if (
          request.content !== undefined &&
          (typeof request.content !== 'string' ||
            request.content.length > 10_000)
        ) {
          throw new Error('Invalid trust statement content')
        }
        if (
          request.context !== undefined &&
          (typeof request.context !== 'string' || request.context.length > 256)
        ) {
          throw new Error('Invalid trust statement context')
        }
        if (
          request.hintHandle !== undefined &&
          (typeof request.hintHandle !== 'string' ||
            request.hintHandle.length > 32)
        ) {
          throw new Error('Invalid hint handle')
        }
        if (
          request.value !== '1' &&
          request.value !== '0' &&
          request.value !== '-1'
        ) {
          throw new Error('Invalid trust statement value')
        }
        return this.#publishTrustStatement({
          subject: request.subject,
          value: request.value,
          context: request.context,
          content:
            request.content === undefined
              ? undefined
              : sanitizeTrustContent(request.content),
          activationTime: request.activationTime,
          expirationTime: request.expirationTime,
          hintHandle: request.hintHandle,
        })
      case 'CANCEL_TRUST_STATEMENT':
        assertVersion(request)
        if (
          request.content !== undefined &&
          (typeof request.content !== 'string' ||
            request.content.length > 10_000)
        ) {
          throw new Error('Invalid trust statement content')
        }
        return this.#publishTrustStatement({
          subject: request.subject,
          value: '',
          context: request.context,
          content:
            request.content === undefined
              ? undefined
              : sanitizeTrustContent(request.content),
        })
      case 'QUERY_TRUST':
        assertVersion(request)
        return this.#queryTrust(
          request.subject,
          request.rootPubkey,
          request.now,
          request.bounds,
          request.format,
        )
      case 'QUERY_TRUST_BATCH':
        assertVersion(request)
        if (
          !Array.isArray(request.items) ||
          request.items.length === 0 ||
          request.items.length > MAX_TRUST_BATCH_ITEMS
        ) {
          throw new Error('Invalid trust batch')
        }
        return this.#queryTrustBatch(
          request.items,
          request.rootPubkey,
          request.now,
          request.bounds,
          request.format,
        )
      case 'QUERY_OUTGOING_TRUST':
        assertVersion(request)
        return this.#queryOutgoingTrust(request.subject)
      case 'QUERY_INCOMING_TRUST':
        assertVersion(request)
        return this.#queryIncomingTrust(request.subject)
      case 'PUBLISH_RATING_STATEMENT':
        assertVersion(request)
        if (
          request.content !== undefined &&
          (typeof request.content !== 'string' ||
            request.content.length > 10_000)
        ) {
          throw new Error('Invalid rating statement content')
        }
        if (
          request.context !== undefined &&
          (typeof request.context !== 'string' || request.context.length > 256)
        ) {
          throw new Error('Invalid rating statement context')
        }
        if (typeof request.score !== 'string') {
          throw new Error('Invalid rating score')
        }
        if (request.labels !== undefined && !Array.isArray(request.labels)) {
          throw new Error('Invalid rating labels')
        }
        return this.#publishRatingStatement({
          subject: request.subject,
          score: request.score,
          labels: request.labels,
          context: request.context,
          content:
            request.content === undefined
              ? undefined
              : sanitizeTrustContent(request.content),
          activationTime: request.activationTime,
          expirationTime: request.expirationTime,
        })
      case 'CANCEL_RATING_STATEMENT':
        assertVersion(request)
        if (
          request.content !== undefined &&
          (typeof request.content !== 'string' ||
            request.content.length > 10_000)
        ) {
          throw new Error('Invalid rating statement content')
        }
        return this.#publishRatingStatement({
          subject: request.subject,
          score: '',
          context: request.context,
          content:
            request.content === undefined
              ? undefined
              : sanitizeTrustContent(request.content),
        })
      case 'QUERY_RATING':
        assertVersion(request)
        return this.#queryRating(
          request.subject,
          request.labels,
          request.rootPubkey,
          request.now,
          request.bounds,
          request.format,
        )
      case 'QUERY_RATING_BATCH':
        assertVersion(request)
        if (
          !Array.isArray(request.items) ||
          request.items.length === 0 ||
          request.items.length > MAX_RATING_BATCH_ITEMS
        ) {
          throw new Error('Invalid rating batch')
        }
        return this.#queryRatingBatch(
          request.items,
          request.rootPubkey,
          request.now,
          request.bounds,
        )
      case 'OPEN_SIDE_PANEL':
        assertVersion(request)
        return this.#openSidePanel(
          request.subject,
          request.context,
          context.senderTabId,
          request.postChrome,
        )
      case 'SELECT_SUBJECT':
        assertVersion(request)
        return this.#selectSubject(request.subject, request.context)
      case 'SELECT_SUBJECT_HISTORY':
        assertVersion(request)
        if (request.direction !== 'back' && request.direction !== 'forward') {
          throw new Error('Invalid history direction')
        }
        return this.#moveSelectedSubjectHistory(request.direction)
      case 'START_WOT_SYNC':
        assertVersion(request)
        return this.#startSync(request.overlapSeconds, request.limits)
      case 'GET_WOT_SYNC_STATUS':
        assertVersion(request)
        return structuredClone(this.#syncStatus)
      case 'STOP_WOT_SYNC': {
        assertVersion(request)
        const status = this.#stopSync()
        await this.reconcileMaintenanceAlarm()
        return status
      }
      case 'SEED_DEMO_WOT':
        assertVersion(request)
        return this.#seedDemoWot()
      case 'CLEAR_DEMO_WOT':
        assertVersion(request)
        return this.#clearDemoWot({ clearOverlay: true })
      case 'GET_DEMO_WOT_STATUS':
        assertVersion(request)
        return this.#getDemoWotStatus()
      case 'GET_APP_MODE':
        assertVersion(request)
        return { mode: this.#appMode() }
      case 'SET_APP_MODE':
        assertVersion(request)
        return this.#setAppMode(request.mode)
      case 'GET_GRAPH_SERVERS':
        assertVersion(request)
        return this.#graphServerState()
      case 'SET_GRAPH_SERVER':
        assertVersion(request)
        return this.#selectGraphServer(request.url)
      case 'ADD_GRAPH_SERVER':
        assertVersion(request)
        return this.#addGraphServer(request.url)
      case 'REMOVE_GRAPH_SERVER':
        assertVersion(request)
        return this.#removeGraphServer(request.url)
      case 'HANDSHAKE_GRAPH_SERVER':
        assertVersion(request)
        return this.#handshakeGraphServer(request.url)
      case 'SET_VIEWER':
        assertVersion(request)
        return this.#setViewer(request.twitterId)
      case 'GET_VIEWER':
        assertVersion(request)
        return this.#viewerState()
      case 'GET_WOT_MAX_DEGREE':
        assertVersion(request)
        return { degree: this.#wotMaxDegree() }
      case 'SET_WOT_MAX_DEGREE':
        assertVersion(request)
        return this.#setWotMaxDegree(request.degree).then((degree) => ({
          degree,
        }))
      case 'GET_WOT_FOLLOW_TRUST_BAND':
        assertVersion(request)
        return this.#followTrustBand()
      case 'SET_WOT_FOLLOW_TRUST_BAND':
        assertVersion(request)
        return this.#setWotFollowTrustBand(request.red, request.green)
      case 'GET_WOT_SYNC_INTERVAL':
        assertVersion(request)
        return { intervalMinutes: this.#syncIntervalMinutes() }
      case 'SET_WOT_SYNC_INTERVAL':
        assertVersion(request)
        return this.#setSyncIntervalMinutes(request.intervalMinutes).then(
          (intervalMinutes) => ({ intervalMinutes }),
        )
      case 'GET_TIMELINE_REFRESH':
        assertVersion(request)
        return { seconds: this.#timelineRefreshSeconds() }
      case 'SET_TIMELINE_REFRESH':
        assertVersion(request)
        return this.#setTimelineRefreshSeconds(request.seconds).then(
          (seconds) => ({ seconds }),
        )
      case 'GET_SYNC_STRATEGY':
        assertVersion(request)
        return { strategy: this.#syncStrategy() }
      case 'SET_SYNC_STRATEGY':
        assertVersion(request)
        return this.#setSyncStrategy(request.strategy).then((strategy) => ({
          strategy,
        }))
      case 'GET_EXTERNAL_PROFILES':
        assertVersion(request)
        return { enabled: this.#externalProfilesEnabled() }
      case 'SET_EXTERNAL_PROFILES':
        assertVersion(request)
        return this.#setExternalProfilesEnabled(request.enabled).then(
          (enabled) => ({ enabled }),
        )
      case 'GET_AUTO_SELF_BIND':
        assertVersion(request)
        return { enabled: this.#settings.autoSelfBind !== false }
      case 'SET_AUTO_SELF_BIND':
        assertVersion(request)
        return this.#setAutoSelfBind(request.enabled).then((enabled) => ({
          enabled,
        }))
      case 'GET_STORAGE_RETENTION':
        assertVersion(request)
        return this.#getStorageRetentionState()
      case 'SET_STORAGE_RETENTION':
        assertVersion(request)
        return this.#setStorageRetention(request.settings)
      case 'GET_KIND0_PROFILES':
        assertVersion(request)
        if (
          !Array.isArray(request.pubkeys) ||
          request.pubkeys.length === 0 ||
          request.pubkeys.length > 50
        ) {
          throw new Error('Invalid kind 0 profile batch')
        }
        return this.#getKind0Profiles(request.pubkeys)
      case 'GET_WOT_AUTO_LOWER':
        assertVersion(request)
        return { enabled: this.#wotAutoLowerEnabled() }
      case 'SET_WOT_AUTO_LOWER':
        assertVersion(request)
        return this.#setWotAutoLower(request.enabled).then((enabled) => ({
          enabled,
        }))
      case 'DELETE_USER_DATA':
        assertVersion(request)
        return this.#deleteUserData(request.mode)
      case 'CLEAR_SYNC_DATA':
        assertVersion(request)
        return this.#clearSyncData()
      default:
        throw new Error(
          `Unknown Attention background request type: ${String(
            (request as { type?: unknown }).type,
          )}`,
        )
    }
  }

  async getPublicState(): Promise<PublicExtensionState> {
    const active = vault.getActiveAccount()
    const pubkey =
      active?.pubkey ||
      (vault.isLocked() ? undefined : vault.getActivePubkey() || undefined)
    const accounts = (await chrome.storage.local.get('accounts')) as {
      accounts?: unknown[]
    }
    const hasIdentity =
      this.#appMode() === 'demo' ||
      Boolean(pubkey || accounts.accounts?.length)
    const heaviest = this.#resolveTiming.heaviestDegreeAvgMs()
    const activeXAccount = await this.#loadActiveXAccount()
    const twitterId = normalizeBoundTwitterId(activeXAccount?.twitterId)
    let needsNostrForX: string | undefined
    let xBoundAccountId: string | undefined
    if (twitterId) {
      const { accounts: localAccounts } = await readLocalAccounts()
      const bound = findAccountByBoundTwitterId(
        listLocalBoundAccountViews(localAccounts),
        twitterId,
      )
      if (bound) xBoundAccountId = bound.id
      else needsNostrForX = twitterId
    }
    return {
      hasIdentity,
      npub: pubkey ? nip19.npubEncode(pubkey) : undefined,
      pubkey: pubkey || undefined,
      vaultLocked: await vault.exists() ? vault.isLocked() : false,
      relays: [...this.#settings.relays],
      mode: this.#appMode(),
      cachedEventCount: (
        await this.#ctx.repository.getEventsByKind(32009)
      ).length,
      wotMaxDegree: this.#wotMaxDegree(),
      followTrustRed: this.#followTrustBand().red,
      followTrustGreen: this.#followTrustBand().green,
      ...(heaviest && heaviest.avgMs >= WOT_RESOLVE_SOFT_HINT_MS
        ? {
            resolveTimingHint: {
              heaviestDegree: heaviest.degree,
              avgMs: heaviest.avgMs,
              samples: heaviest.samples,
            },
          }
        : {}),
      activeXAccount,
      ...(needsNostrForX ? { needsNostrForX } : {}),
      ...(xBoundAccountId ? { xBoundAccountId } : {}),
      viewer: this.#viewerState(),
      syncStatus: (() => {
        const status = this.#syncStatus
        return {
          state: status.state,
          ...('startedAt' in status ? { startedAt: status.startedAt } : {}),
          ...('finishedAt' in status ? { finishedAt: status.finishedAt } : {}),
          ...('error' in status ? { error: status.error } : {}),
          ...('strategy' in status && status.strategy
            ? { strategy: status.strategy }
            : {}),
        }
      })(),
    }
  }

  async getCockpitState(): Promise<CockpitState> {
    const extension = await this.getPublicState()
    const storage = await this.#ctx.repository.getStorageStats(this.#now())
    const retention = await this.#storageRetentionState(storage)
    const chromeStorage = await this.#readChromeStorageSummary()
    return {
      generatedAt: this.#now(),
      extension,
      storage: { ...storage, retention },
      chromeStorage,
      syncStatus: extension.syncStatus,
      resolveTiming: this.#resolveTiming.snapshot(),
      resolveTimingStored: this.#resolveTiming.stored(),
    }
  }

  async #getGraphSnapshot(): Promise<GraphSnapshot> {
    await this.#ensureGraphReady()
    const rootPubkey = this.#viewer().pubkey.toLowerCase()
    const rootIndex = this.#ctx.graph.nodesIndex.get(rootPubkey)
    return {
      generatedAt: this.#now(),
      graphVersion: this.#ctx.graphManager.graphVersion,
      rootPubkey,
      ...(rootIndex !== undefined ? { rootIndex } : {}),
    }
  }

  async #getGraphNeighborhood(options: {
    centerId: number | string
    direction?: GraphNeighborhoodDirection
    valueFilter?: GraphNeighborhoodValueFilter
    limit?: number
  }): Promise<GraphNeighborhood> {
    if (this.#appMode() === 'server') return this.#neighborhoodFromServer(options)
    await this.#ensureGraphReady()
    const centerId =
      typeof options.centerId === 'string'
        ? options.centerId.trim()
        : options.centerId
    if (centerId === '') {
      throw new Error('centerId is required')
    }
    let heapIndex = parseHeapIndexId(centerId)
    if (heapIndex === undefined) {
      if (typeof centerId !== 'string') {
        throw new Error('centerId is required')
      }
      const parsedCenter = parseWireCenterId(centerId)
      const index =
        parsedCenter === undefined
          ? undefined
          : this.#ctx.graph.nodesIndex.get(parsedCenter.graphId)
      if (index === undefined) {
        return {
          generatedAt: this.#now(),
          graphVersion: this.#ctx.graphManager.graphVersion,
          centerId,
          truncated: false,
          nodes: [],
          edges: [],
          identities: {},
          posts: {},
        }
      }
      heapIndex = index
    }
    const result = this.#ctx.graphManager.neighborhood(heapIndex, {
      direction: options.direction ?? 'both',
      valueFilter: options.valueFilter ?? 'both',
      context: CURATE_INFORMATION_CONTEXT,
      ratingContext: '',
      now: Math.floor(this.#now() / 1_000),
      limit: options.limit ?? 200,
    })
    return {
      generatedAt: this.#now(),
      graphVersion: result.graphVersion,
      centerId: result.centerId,
      truncated: result.truncated,
      nodes: result.nodes,
      edges: result.edges,
      identities: result.identities,
      posts: result.posts,
    }
  }

  async #resolveOpenerTabId(
    explicit?: number,
  ): Promise<number | undefined> {
    if (explicit !== undefined) return explicit
    const tabs = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true,
    })
    const id = tabs[0]?.id
    return typeof id === 'number' ? id : undefined
  }

  async #openGraphPage(
    url: string,
    openerTabId?: number,
    senderUrl?: string,
  ): Promise<{ opened: true }> {
    const raw = typeof url === 'string' ? url.trim() : ''
    if (!raw) throw new Error('url is required')
    const base = chrome.runtime.getURL('src/cockpit/index.html')
    const target =
      raw.startsWith('?') || !raw.includes('://')
        ? new URL(raw.startsWith('?') ? raw : `?${raw}`, base)
        : new URL(raw)
    const expected = new URL(base)
    if (
      target.origin !== expected.origin ||
      target.pathname !== expected.pathname ||
      target.hash
    ) {
      throw new Error('Graph page URL must be the Application page')
    }
    const opener = await this.#resolveOpenerTabId(openerTabId)
    const requested = parseGraphPageUrl(target.search)
    if (isGraphDeepLink(requested)) {
      const reuseId = await this.#graphTabToReuse(
        expected,
        openerTabId,
        senderUrl,
      )
      if (reuseId !== undefined) {
        await chrome.tabs.update(reuseId, { active: true })
        this.#rememberGraphChromeTab(reuseId, opener)
        this.#notifyGraphView(reuseId, requested)
        return { opened: true }
      }
    }
    const tab = await chrome.tabs.create({ url: target.href })
    if (tab.id !== undefined) {
      if (isGraphDeepLink(requested)) {
        this.#rememberGraphChromeTab(tab.id, opener)
      } else if (opener !== undefined) {
        this.#graphPageOpeners.set(tab.id, opener)
      }
    }
    return { opened: true }
  }

  #notifyGraphView(tabId: number, link: GraphDeepLink): void {
    const message = graphViewMessageFromDeepLink(tabId, link)
    try {
      void chrome.runtime.sendMessage(message).catch(() => undefined)
    } catch {
      /* no extension page listening */
    }
  }

  #rememberGraphChromeTab(tabId: number, opener?: number): void {
    this.#graphChromeTabIds.add(tabId)
    if (opener !== undefined && !this.#graphPageOpeners.has(tabId)) {
      this.#graphPageOpeners.set(tabId, opener)
    }
  }

  #isKnownGraphChromeTab(
    expected: URL,
    tabId: number,
    url?: string,
  ): boolean {
    if (typeof url === 'string' && url.length > 0) {
      return isGraphChromeTabUrl(url, {
        origin: expected.origin,
        pathname: expected.pathname,
      })
    }
    return this.#graphChromeTabIds.has(tabId)
  }

  async #graphTabToReuse(
    expected: URL,
    senderTabId?: number,
    senderUrl?: string,
  ): Promise<number | undefined> {
    if (
      senderTabId !== undefined &&
      this.#isKnownGraphChromeTab(expected, senderTabId, senderUrl)
    ) {
      return senderTabId
    }
    const tabs = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true,
    })
    const tab = tabs[0]
    if (tab?.id === undefined) return undefined
    if (this.#isKnownGraphChromeTab(expected, tab.id, tab.url)) {
      return tab.id
    }
    return undefined
  }

  async #onGraphRelatedTabRemoved(tabId: number): Promise<void> {
    this.#graphChromeTabIds.delete(tabId)
    const openerTabId = this.#graphPageOpeners.get(tabId)
    if (openerTabId !== undefined) {
      // Browser closed the Application tab — restore focus like Close.
      this.#graphPageOpeners.delete(tabId)
      await this.#restoreFocusAfterGraphPageClose(openerTabId)
      return
    }
    for (const [graphTabId, opener] of this.#graphPageOpeners) {
      if (opener === tabId) this.#graphPageOpeners.delete(graphTabId)
    }
  }

  async #restoreFocusAfterGraphPageClose(
    openerTabId?: number,
  ): Promise<void> {
    let focused = false
    if (openerTabId !== undefined) {
      try {
        await chrome.tabs.update(openerTabId, { active: true })
        focused = true
      } catch {
        // Opener may have been closed.
      }
    }
    if (!focused) {
      const xTab = await this.#findLatestXProductTab()
      if (xTab?.id !== undefined) {
        try {
          await chrome.tabs.update(xTab.id, { active: true })
        } catch {
          // X tab may have been closed.
        }
      }
    }
  }

  async #closeGraphPage(graphTabId?: number): Promise<{ closed: true }> {
    if (graphTabId === undefined) {
      throw new Error('Graph page tab is unknown')
    }
    const openerTabId = this.#graphPageOpeners.get(graphTabId)
    this.#graphPageOpeners.delete(graphTabId)
    this.#graphChromeTabIds.delete(graphTabId)
    await this.#restoreFocusAfterGraphPageClose(openerTabId)
    try {
      await chrome.tabs.remove(graphTabId)
    } catch {
      // Tab may already be gone.
    }
    return { closed: true }
  }

  async #findLatestXProductTab(): Promise<chrome.tabs.Tab | undefined> {
    const all = await chrome.tabs.query({
      url: [
        'https://x.com/*',
        'https://www.x.com/*',
        'https://twitter.com/*',
        'https://www.twitter.com/*',
      ],
    })
    if (all.length === 0) return undefined
    return [...all].sort(
      (a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0),
    )[0]
  }

  async #openOutboxPage(openerTabId?: number): Promise<{ opened: true }> {
    return this.#openGraphPage('?page=outbox', openerTabId)
  }

  async #scheduleOutboxHoldRelease(heldUntil: number): Promise<void> {
    if (typeof chrome === 'undefined' || !chrome.alarms?.create) return
    try {
      const existing = await chrome.alarms.get(OUTBOX_HOLD_ALARM)
      if (
        existing?.scheduledTime !== undefined &&
        existing.scheduledTime <= heldUntil
      ) {
        return
      }
      await chrome.alarms.create(OUTBOX_HOLD_ALARM, { when: heldUntil })
    } catch {
      // Alarms unavailable in some test environments.
    }
  }

  async #getOutbox(): Promise<OutboxState> {
    const records = await this.#ctx.repository.listOutbox()
    const items: OutboxListRow[] = []
    for (const record of records) {
      const event = await this.#ctx.repository.getEvent(record.eventId)
      const holdTimes = Object.values(record.relays)
        .filter(
          (relay) =>
            (relay.status === 'pending' || relay.status === 'failed') &&
            typeof relay.nextAttemptAt === 'number',
        )
        .map((relay) => relay.nextAttemptAt!)
      const heldUntil =
        holdTimes.length === 0 ? undefined : Math.min(...holdTimes)
      let subjectSummary: string | undefined
      let trustValue: string | undefined
      let ratingScore: string | undefined
      let ratingLabels: string[] | undefined
      if (event?.kind === 32009) {
        try {
          const parsed = await validateKind32009Event(event)
          if (parsed.valid) {
            const subject = parsed.statement.subject
            subjectSummary = `${subject.type}:${subject.value}`
            trustValue = parsed.statement.value
          }
        } catch {
          // Preview best-effort.
        }
      } else if (event?.kind === RATING_STATEMENT_KIND) {
        try {
          const parsed = await validateKind32014Event(event)
          if (parsed.valid) {
            const subject = parsed.statement.subject
            subjectSummary = `${subject.type}:${subject.value}`
            ratingScore = parsed.statement.score
            if (parsed.statement.labels.length > 0) {
              ratingLabels = [...parsed.statement.labels]
            }
          }
        } catch {
          // Preview best-effort.
        }
      }
      const relays = Object.entries(record.relays).map(([relayUrl, state]) => ({
        relayUrl,
        status: state.status,
        attempts: state.attempts,
        ...(state.nextAttemptAt !== undefined
          ? { nextAttemptAt: state.nextAttemptAt }
          : {}),
        ...(state.lastAttemptAt !== undefined
          ? { lastAttemptAt: state.lastAttemptAt }
          : {}),
        ...(state.publishedAt !== undefined
          ? { publishedAt: state.publishedAt }
          : {}),
        ...(state.lastError !== undefined ? { lastError: state.lastError } : {}),
      }))
      items.push({
        eventId: record.eventId,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        ...(heldUntil !== undefined ? { heldUntil } : {}),
        ...(event
          ? {
              kind: event.kind,
              pubkey: event.pubkey,
              created_at: event.created_at,
              content: event.content,
              tags: event.tags.map((tag) => [...tag]),
              sig: event.sig,
            }
          : {}),
        ...(subjectSummary !== undefined ? { subjectSummary } : {}),
        ...(trustValue !== undefined ? { trustValue } : {}),
        ...(ratingScore !== undefined ? { ratingScore } : {}),
        ...(ratingLabels !== undefined ? { ratingLabels } : {}),
        relays,
        anyPublished: Object.values(record.relays).some(
          (relay) => relay.status === 'published',
        ),
      })
    }
    items.sort(
      (left, right) =>
        right.createdAt - left.createdAt ||
        left.eventId.localeCompare(right.eventId),
    )
    return { generatedAt: this.#now(), items }
  }

  async #readServerHolds(): Promise<Array<{ eventId: string; heldUntil: number }>> {
    try {
      const stored = await chrome.storage.session.get(SERVER_HOLD_SESSION_KEY)
      const value = stored[SERVER_HOLD_SESSION_KEY]
      if (!Array.isArray(value)) return []
      return value.flatMap((item) => {
        if (typeof item !== 'object' || item === null) return []
        const row = item as { eventId?: unknown; heldUntil?: unknown }
        if (typeof row.eventId !== 'string' || typeof row.heldUntil !== 'number') {
          return []
        }
        return [{ eventId: row.eventId, heldUntil: row.heldUntil }]
      })
    } catch {
      return []
    }
  }

  async #writeServerHolds(
    holds: Array<{ eventId: string; heldUntil: number }>,
  ): Promise<void> {
    try {
      await chrome.storage.session.set({ [SERVER_HOLD_SESSION_KEY]: holds })
    } catch {
      /* session unavailable */
    }
  }

  async #rememberServerHold(eventId: string, heldUntil: number): Promise<void> {
    const holds = (await this.#readServerHolds()).filter(
      (hold) => hold.eventId !== eventId,
    )
    holds.push({ eventId, heldUntil })
    await this.#writeServerHolds(holds)
  }

  async #dropServerHold(eventId: string): Promise<void> {
    const holds = await this.#readServerHolds()
    if (!holds.some((hold) => hold.eventId === eventId)) return
    await this.#writeServerHolds(holds.filter((hold) => hold.eventId !== eventId))
  }

  async #readServerSent(): Promise<Set<string>> {
    try {
      const stored = await chrome.storage.session.get(SERVER_SENT_SESSION_KEY)
      const value = stored[SERVER_SENT_SESSION_KEY]
      if (!Array.isArray(value)) return new Set()
      return new Set(
        value.filter((item): item is string => typeof item === 'string'),
      )
    } catch {
      return new Set()
    }
  }

  async #writeServerSent(ids: Set<string>): Promise<void> {
    try {
      await chrome.storage.session.set({
        [SERVER_SENT_SESSION_KEY]: [...ids],
      })
    } catch {
      /* session unavailable */
    }
  }

  async #isServerSent(eventId: string): Promise<boolean> {
    return (await this.#readServerSent()).has(eventId)
  }

  async #markServerSent(eventId: string): Promise<void> {
    const ids = await this.#readServerSent()
    ids.add(eventId)
    await this.#writeServerSent(ids)
  }

  async #unmarkServerSent(eventId: string): Promise<void> {
    const ids = await this.#readServerSent()
    if (!ids.delete(eventId)) return
    await this.#writeServerSent(ids)
  }

  async #releaseServerHolds(): Promise<void> {
    if (this.#appMode() !== 'server') return
    const now = this.#now()
    const holds = await this.#readServerHolds()
    const waiting = holds.filter((hold) => hold.heldUntil > now)
    const due = holds.filter((hold) => hold.heldUntil <= now)
    if (due.length === 0) return
    this.#prepareResolver()
    const kept = [...waiting]
    for (const hold of due) {
      const event = await this.#ctx.repository.getEvent(hold.eventId)
      if (!event) continue
      try {
        const result = await this.#resolver.ingestEvent(event)
        if (result.ok) {
          await this.#markServerSent(hold.eventId)
          this.#publishStateChange('trustGraph')
          continue
        }
        if (!result.restricted) kept.push(hold)
      } catch (error) {
        if (this.#resolverDown(error)) kept.push(hold)
      }
    }
    await this.#writeServerHolds(kept)
  }

  async #withdrawServerEvent(eventId: string): Promise<void> {
    const deletion = finalizeEvent(
      {
        kind: 5,
        created_at: Math.floor(this.#now() / 1000),
        tags: [['e', eventId]],
        content: '',
      },
      this.#operatorSecretKey(),
    )
    this.#prepareResolver()
    const result = await this.#resolver.ingestEvent(deletion)
    if (!result.ok && !result.message.startsWith('blocked:')) {
      throw new Error(result.message || 'Server refused the withdrawal')
    }
    await this.#unmarkServerSent(eventId)
  }

  async #deleteOutboxEvent(
    eventId: string,
  ): Promise<{ deleted: boolean }> {
    if (this.#appMode() === 'server' && (await this.#isServerSent(eventId))) {
      await this.#withdrawServerEvent(eventId)
    }
    await this.#dropServerHold(eventId)
    const existing = await this.#ctx.repository.getEvent(eventId)
    const deleted = await this.#ctx.repository.deleteEvent(eventId)
    if (deleted) {
      if (existing) this.#ctx.graphManager.removeRecord(existing)
      this.#trustMemo.clear()
      this.#trustMemoVersion = this.#ctx.graphManager.graphVersion
      this.#publishStateChange('trustGraph')
      this.#publishStateChange('activity')
    }
    return { deleted }
  }

  async #publishOutboxNow(eventId: string): Promise<PublishResult> {
    const cleared = await this.#ctx.repository.clearOutboxHold(
      eventId,
      this.#now(),
    )
    if (!cleared) throw new Error(`Outbox event not found: ${eventId}`)
    const delivery = publishResult(await this.#publisher.flush(eventId))
    const event = await this.#ctx.repository.getEvent(eventId)
    if (event) this.#logPublishedEvent(event, delivery)
    return delivery
  }

  async #publishOutboxAllNow(): Promise<{
    published: number
    results: PublishResult[]
  }> {
    const records = await this.#ctx.repository.listOutbox()
    const results: PublishResult[] = []
    for (const record of records) {
      const needsPublish = Object.values(record.relays).some(
        (relay) =>
          relay.status === 'pending' ||
          relay.status === 'failed' ||
          relay.status === 'exhausted',
      )
      if (!needsPublish) continue
      await this.#ctx.repository.clearOutboxHold(record.eventId, this.#now())
      let delivery: PublishResult
      try {
        delivery = publishResult(await this.#publisher.flush(record.eventId))
      } catch (error) {
        delivery = {
          eventId: record.eventId,
          deliveredTo: 0,
          attemptedRelays: 0,
          deliveryStatus: 'failed',
        }
        void error
      }
      results.push(delivery)
      const event = await this.#ctx.repository.getEvent(record.eventId)
      if (event) this.#logPublishedEvent(event, delivery)
    }
    return { published: results.length, results }
  }

  async #getAppLogs(options: {
    errorLimit?: number
    activityLimit?: number
    exportAll?: boolean
  }): Promise<AppLogsState> {
    const exportAll = options.exportAll === true
    const errorLimit = exportAll
      ? 1_000_000
      : Math.min(200, Math.max(1, options.errorLimit ?? 80))
    const activityLimit = exportAll
      ? 1_000_000
      : Math.min(200, Math.max(1, options.activityLimit ?? 50))
    const [relayHealth, relayErrors, activityRaw] = await Promise.all([
      this.#ctx.repository.listRelayHealth(),
      this.#ctx.repository.listRelayErrorLog(errorLimit),
      chrome.storage.local.get('activityLog'),
    ])
    const activityLog = Array.isArray(
      (activityRaw as { activityLog?: unknown }).activityLog,
    )
      ? ((activityRaw as { activityLog: Array<Record<string, unknown>> })
          .activityLog)
          .slice()
          .reverse()
          .slice(0, activityLimit)
      : []
    return {
      generatedAt: this.#now(),
      relayHealth: relayHealth.map((row) => ({
        relayUrl: row.relayUrl,
        status: row.status,
        ...(row.lastError ? { lastError: row.lastError } : {}),
        lastCheckedAt: row.lastCheckedAt,
        ...(row.lastSuccessAt !== undefined
          ? { lastSuccessAt: row.lastSuccessAt }
          : {}),
        consecutiveFailures: row.consecutiveFailures,
      })),
      relayErrors: relayErrors.map((row) => ({
        id: row.id,
        relayUrl: row.relayUrl,
        at: row.at,
        kind: row.kind,
        message: row.message,
      })),
      activityLog,
    }
  }

  async #getXIdentities(options: {
    query?: string
    offset?: number
    limit?: number
    sortBy?: XIdentitySortField
    sortDir?: XIdentitySortDir
    exportAll?: boolean
  }): Promise<XIdentitiesState> {
    const exportAll = options.exportAll === true
    const limit = exportAll
      ? Number.MAX_SAFE_INTEGER
      : Math.min(100, Math.max(1, options.limit ?? 50))
    const offset = exportAll ? 0 : Math.max(0, Math.floor(options.offset ?? 0))
    const query = (options.query ?? '').trim().toLowerCase()
    const sortBy = parseXIdentitySortField(options.sortBy)
    const sortDir = parseXIdentitySortDir(options.sortDir, sortBy)
    const rows = (await this.#ctx.repository.getAllXIdentities()).map((identity) =>
      this.#toXIdentityListRow(identity),
    )
    const filtered = query
      ? rows.filter((row) => this.#matchesXIdentityQuery(row, query))
      : rows
    filtered.sort((a, b) => compareXIdentityRows(a, b, sortBy, sortDir))
    // Keep the signed-in X account visible at the top of the current page set.
    const activeId = (await this.#loadActiveXAccount())?.twitterId
    if (activeId) {
      const activeIndex = filtered.findIndex((row) => row.twitterId === activeId)
      if (activeIndex > 0) {
        const [activeRow] = filtered.splice(activeIndex, 1)
        filtered.unshift(activeRow)
      }
    }
    const pageLimit = exportAll ? filtered.length : limit
    return {
      generatedAt: this.#now(),
      total: filtered.length,
      offset,
      limit: pageLimit,
      query: options.query?.trim() ?? '',
      sortBy,
      sortDir,
      identities: filtered.slice(offset, offset + pageLimit),
    }
  }

  #toXIdentityListRow(identity: XIdentityRecord): XIdentityListRow {
    return {
      twitterId: identity.twitterId,
      handle: identity.handle,
      ...(identity.displayName ? { displayName: identity.displayName } : {}),
      ...(identity.iconPath ? { iconPath: identity.iconPath } : {}),
      ...(identity.bannerPath ? { bannerPath: identity.bannerPath } : {}),
      ...pickXVerifiedChrome(identity),
      ...(identity.xNpub ? { xNpub: identity.xNpub } : {}),
      ...(identity.xDate !== undefined ? { xDate: identity.xDate } : {}),
      ...(identity.xObservedAt !== undefined
        ? { xObservedAt: identity.xObservedAt }
        : {}),
      ...(identity.postNpub ? { postNpub: identity.postNpub } : {}),
      ...(identity.postId ? { postId: identity.postId } : {}),
      ...(identity.postHandle ? { postHandle: identity.postHandle } : {}),
      ...(identity.postDate !== undefined
        ? { postDate: identity.postDate }
        : {}),
      ...(identity.postObservedAt !== undefined
        ? { postObservedAt: identity.postObservedAt }
        : {}),
      ...(identity.eventNpub ? { eventNpub: identity.eventNpub } : {}),
      ...(identity.eventDate !== undefined
        ? { eventDate: identity.eventDate }
        : {}),
      ...(identity.eventId ? { eventId: identity.eventId } : {}),
      ...(identity.eventIssuer ? { eventIssuer: identity.eventIssuer } : {}),
      state: identity.state,
      ...(identity.proofSource ? { proofSource: identity.proofSource } : {}),
      ...(identity.verifiedAt !== undefined
        ? { verifiedAt: identity.verifiedAt }
        : {}),
      createdAt: identity.createdAt,
      updatedAt: identity.updatedAt,
      lastSeen: identity.lastSeen,
    }
  }

  #matchesXIdentityQuery(row: XIdentityListRow, query: string): boolean {
    if (row.twitterId.toLowerCase().includes(query)) return true
    if (row.state.toLowerCase().includes(query)) return true
    if (row.proofSource?.toLowerCase().includes(query)) return true
    if (row.handle.toLowerCase().includes(query)) return true
    if (row.displayName?.toLowerCase().includes(query)) return true
    const npubs = [row.xNpub, row.postNpub, row.eventNpub].filter(
      Boolean,
    ) as string[]
    if (npubs.some((npub) => npub.toLowerCase().includes(query))) return true
    if (row.eventId?.toLowerCase().includes(query)) return true
    if (row.postId?.toLowerCase().includes(query)) return true
    return false
  }

  async #getEvents(options: {
    query?: string
    offset?: number
    limit?: number
    sortBy?: EventSortField
    sortDir?: EventSortDir
    twitterId?: string
    exportAll?: boolean
  }): Promise<EventsState> {
    const exportAll = options.exportAll === true
    const limit = exportAll
      ? Number.MAX_SAFE_INTEGER
      : Math.min(100, Math.max(1, options.limit ?? 50))
    const offset = exportAll ? 0 : Math.max(0, Math.floor(options.offset ?? 0))
    const query = (options.query ?? '').trim().toLowerCase()
    const sortBy = parseEventSortField(options.sortBy)
    const sortDir = parseEventSortDir(options.sortDir, sortBy)

    let filterPubkeys: string[] | undefined
    const twitterId = options.twitterId?.trim()
    if (twitterId) {
      if (!/^\d{1,24}$/.test(twitterId)) {
        throw new Error('Invalid twitterId')
      }
      const identity = await this.#ctx.repository.getXIdentity(twitterId)
      const pubkeys = new Set<string>()
      for (const npub of [
        identity?.xNpub,
        identity?.postNpub,
        identity?.eventNpub,
      ]) {
        const pk = npub ? pubkeyFromNpub(npub) : undefined
        if (pk) pubkeys.add(pk)
      }
      filterPubkeys = [...pubkeys]
      if (filterPubkeys.length === 0) {
        return {
          generatedAt: this.#now(),
          total: 0,
          offset,
          limit: exportAll ? 0 : limit,
          query: options.query?.trim() ?? '',
          sortBy,
          sortDir,
          events: [],
          filterTwitterId: twitterId,
          filterPubkeys: [],
        }
      }
    }

    const identities = await this.#ctx.repository.getAllXIdentities()
    const identityByTwitterId = new Map(
      identities.map((row) => [row.twitterId, row] as const),
    )
    const posts = await this.#ctx.repository.getAllXPosts()
    const postById = new Map(posts.map((row) => [row.postId, row] as const))

    let rows = (await this.#ctx.repository.getAllEvents()).map((event) =>
      this.#toEventListRow(event, identityByTwitterId, postById),
    )
    if (filterPubkeys) {
      const allowed = new Set(filterPubkeys)
      rows = rows.filter((row) => allowed.has(row.pubkey))
    }
    const filtered = query
      ? rows.filter((row) => this.#matchesEventQuery(row, query))
      : rows
    filtered.sort((a, b) => compareEventRows(a, b, sortBy, sortDir))
    const pageLimit = exportAll ? filtered.length : limit
    return {
      generatedAt: this.#now(),
      total: filtered.length,
      offset,
      limit: pageLimit,
      query: options.query?.trim() ?? '',
      sortBy,
      sortDir,
      events: filtered.slice(offset, offset + pageLimit),
      ...(twitterId ? { filterTwitterId: twitterId } : {}),
      ...(filterPubkeys ? { filterPubkeys } : {}),
    }
  }

  #toEventListRow(
    event: EventRecord,
    identityByTwitterId?: Map<string, XIdentityRecord>,
    postById?: Map<string, XPostRecord>,
  ): EventListRow {
    let npub = event.pubkey
    try {
      npub = nip19.npubEncode(event.pubkey)
    } catch {
      // Keep hex pubkey when encoding fails.
    }
    const enrichment = enrichEventSubject(
      event,
      identityByTwitterId,
      postById,
    )
    return {
      id: event.id,
      pubkey: event.pubkey,
      npub,
      created_at: event.created_at,
      kind: event.kind,
      tags: event.tags.map((tag) => [...tag]),
      content: event.content,
      sig: event.sig,
      firstSeenAt: event.firstSeenAt,
      addressKey: event.addressKey,
      ...(event.state !== undefined ? { state: event.state } : {}),
      ...enrichment,
    }
  }

  async #getXPosts(options: {
    query?: string
    offset?: number
    limit?: number
    sortBy?: XPostSortField
    sortDir?: XPostSortDir
    exportAll?: boolean
  }): Promise<XPostsState> {
    const exportAll = options.exportAll === true
    const limit = exportAll
      ? Number.MAX_SAFE_INTEGER
      : Math.min(100, Math.max(1, options.limit ?? 50))
    const offset = exportAll ? 0 : Math.max(0, Math.floor(options.offset ?? 0))
    const query = (options.query ?? '').trim().toLowerCase()
    const sortBy = parseXPostSortField(options.sortBy)
    const sortDir = parseXPostSortDir(options.sortDir, sortBy)
    const rows: XPostListRow[] = (await this.#ctx.repository.getAllXPosts()).map(
      (post) => ({
        postId: post.postId,
        ...(post.authorTwitterId
          ? { authorTwitterId: post.authorTwitterId }
          : {}),
        ...(post.authorHandle ? { authorHandle: post.authorHandle } : {}),
        ...(post.headline ? { headline: post.headline } : {}),
        ...(post.role ? { role: post.role } : {}),
        ...(post.parentPostId ? { parentPostId: post.parentPostId } : {}),
        createdAt: post.createdAt,
        updatedAt: post.updatedAt,
        lastSeen: post.lastSeen,
      }),
    )
    const filtered = query
      ? rows.filter((row) => {
          if (row.postId.includes(query)) return true
          if (row.authorTwitterId?.includes(query)) return true
          if (row.authorHandle?.toLowerCase().includes(query)) return true
          if (row.headline?.toLowerCase().includes(query)) return true
          if (row.role?.includes(query)) return true
          return false
        })
      : rows
    filtered.sort((a, b) => compareXPostRows(a, b, sortBy, sortDir))
    const pageLimit = exportAll ? filtered.length : limit
    return {
      generatedAt: this.#now(),
      total: filtered.length,
      offset,
      limit: pageLimit,
      query: options.query?.trim() ?? '',
      sortBy,
      sortDir,
      posts: filtered.slice(offset, offset + pageLimit),
    }
  }

  async #upsertXPostChrome(
    rawPosts: unknown[],
  ): Promise<{ upserted: number }> {
    await this.#ctx.graphManager.ensureLoaded()
    const root = this.#viewer().pubkey.toLowerCase()
    let upserted = 0
    for (const raw of rawPosts) {
      const chrome = sanitizeXPostChromeInput(raw)
      if (!chrome) continue
      const subject = {
        type: 'i' as const,
        value: `post:id:${chrome.postId}`,
      }
      const result = this.#memoizedTrustQuery({
        rootPubkey: root,
        subject,
        context: trustQueryContextForSubject(subject),
      })
      const rating = this.#ctx.graphManager.queryRating({
        rootPubkey: root,
        subject,
        context: '',
        ...this.#followTrustBandFields(),
      })
      const hasEvidence =
        result.resolution !== 'none' ||
        result.direct?.value === 1 ||
        result.direct?.value === -1 ||
        rating.claimCount > 0
      if (!hasEvidence) continue
      await this.#writeXPostChrome(
        {
          postId: chrome.postId,
          ...(chrome.authorTwitterId
            ? { authorTwitterId: chrome.authorTwitterId }
            : {}),
          ...(chrome.authorHandle ? { authorHandle: chrome.authorHandle } : {}),
          ...(chrome.headline ? { headline: chrome.headline } : {}),
          ...(chrome.role ? { role: chrome.role } : {}),
          ...(chrome.parentPostId
            ? { parentPostId: chrome.parentPostId }
            : {}),
        },
        chrome.observedAt ?? this.#now(),
      )
      upserted += 1
    }
    return { upserted }
  }

  /**
   * After publishing/cancelling post trust: ensure a row exists for active
   * statements; prune orphans when cancelled or evidence is gone.
   */
  async #syncXPostRowAfterTrustPublish(
    subject: TrustSubject,
    value: TrustValue,
  ): Promise<void> {
    if (subject.type !== 'i') return
    const parsed = parseCanonicalTwitterSubject(subject.value)
    if (parsed?.type !== 'post') return
    if (value === '1' || value === '0' || value === '-1') {
      await this.#writeXPostChrome(
        { postId: parsed.postId },
        this.#now(),
      )
    }
    await this.#pruneOrphanXPosts()
  }

  /** After publishing/cancelling a post rating, keep or prune xPosts chrome. */
  async #syncXPostRowAfterRatingPublish(
    subject: TrustSubject,
    score: string,
  ): Promise<void> {
    if (subject.type !== 'i') return
    const parsed = parseCanonicalTwitterSubject(subject.value)
    if (parsed?.type !== 'post') return
    const selected = await this.#readSelectedSubject()
    const selectedThisPost =
      selected?.subject.type === 'i' && selected.subject.value === subject.value
    // Keep Notes chrome after Delete so the still-selected post can be rated again.
    if (score !== '' || selectedThisPost) {
      await this.#writeXPostChrome(
        { postId: parsed.postId },
        this.#now(),
      )
    }
    await this.#pruneOrphanXPosts()
  }

  /** Drop xPosts rows that no longer have local trust evidence. */
  async #pruneOrphanXPosts(): Promise<number> {
    await this.#ctx.graphManager.ensureLoaded()
    const roots = new Set<string>()
    const operator = this.#operator().pubkey
    if (operator) roots.add(operator.toLowerCase())
    try {
      roots.add(this.#viewer().pubkey.toLowerCase())
    } catch {
      /* locked vault without overlay */
    }
    if (roots.size === 0) return 0
    const proofPostIds = new Set(
      (await this.#ctx.repository.getAllXIdentities())
        .map((identity) => identity.postId)
        .filter(
          (postId): postId is string =>
            typeof postId === 'string' && isTwitterNumericId(postId),
        ),
    )
    const keep = new Set<string>()
    const selected = await this.#readSelectedSubject()
    const selectedParsed =
      selected?.subject.type === 'i'
        ? parseCanonicalTwitterSubject(selected.subject.value)
        : undefined
    if (selectedParsed?.type === 'post') {
      keep.add(selectedParsed.postId)
    }
    const hasEvidence = (root: string, postId: string): boolean => {
      const subject = { type: 'i' as const, value: `post:id:${postId}` }
      const result = this.#memoizedTrustQuery({
        rootPubkey: root,
        subject,
        context: trustQueryContextForSubject(subject),
      })
      const rating = this.#ctx.graphManager.queryRating({
        rootPubkey: root,
        subject,
        context: '',
        ...this.#followTrustBandFields(),
      })
      return (
        result.resolution !== 'none' ||
        result.direct?.value === 1 ||
        result.direct?.value === -1 ||
        rating.claimCount > 0
      )
    }
    for (const post of await this.#ctx.repository.getAllXPosts()) {
      // Pruned skeletons have no evidence on purpose; they mark what to refill.
      // A reload clears `prunedAt` before its events land, so keep those too.
      if (
        proofPostIds.has(post.postId) ||
        post.prunedAt !== undefined ||
        this.#postReload.has(post.postId)
      ) {
        keep.add(post.postId)
        continue
      }
      for (const root of roots) {
        if (hasEvidence(root, post.postId)) {
          keep.add(post.postId)
          break
        }
      }
    }
    return this.#ctx.repository.deleteXPostsNotIn(keep)
  }

  #matchesEventQuery(row: EventListRow, query: string): boolean {
    if (row.id.toLowerCase().includes(query)) return true
    if (row.pubkey.toLowerCase().includes(query)) return true
    if (row.npub.toLowerCase().includes(query)) return true
    if (String(row.kind).includes(query)) return true
    if (row.content.toLowerCase().includes(query)) return true
    if (row.sig.toLowerCase().includes(query)) return true
    if (row.addressKey.toLowerCase().includes(query)) return true
    if (row.state?.toLowerCase().includes(query)) return true
    if (row.subjectSummary?.toLowerCase().includes(query)) return true
    if (row.subjectLabel?.toLowerCase().includes(query)) return true
    if (row.subjectHeadline?.toLowerCase().includes(query)) return true
    if (row.trustValue?.includes(query)) return true
    if (row.ratingScore?.includes(query)) return true
    if (row.ratingLabels?.some((label) => label.toLowerCase().includes(query))) {
      return true
    }
    if (
      row.tags.some((tag) =>
        tag.some((part) => part.toLowerCase().includes(query)),
      )
    ) {
      return true
    }
    return false
  }

  async #exportChromeStorage(): Promise<ChromeStorageExport> {
    const [local, syncArea] = await Promise.all([
      chrome.storage.local.get(null),
      chrome.storage.sync.get(null),
    ])
    return exportChromeStorageAreas(
      local as Record<string, unknown>,
      syncArea as Record<string, unknown>,
      this.#now(),
    )
  }

  async #readChromeStorageSummary(): Promise<CockpitChromeStorageSummary> {
    const [local, syncArea] = await Promise.all([
      chrome.storage.local.get(null),
      chrome.storage.sync.get(null),
    ])
    const localRecord = local as Record<string, unknown>
    const syncRecord = syncArea as Record<string, unknown>
    const activityLog = localRecord.activityLog
    const activityLogCount = Array.isArray(activityLog)
      ? activityLog.length
      : typeof activityLog === 'object' && activityLog
        ? Object.values(activityLog as Record<string, unknown[]>).reduce(
            (sum, entries) =>
              sum + (Array.isArray(entries) ? entries.length : 0),
            0,
          )
        : 0
    const accounts = Array.isArray(localRecord.accounts)
      ? localRecord.accounts
      : []
    const allowedDomains = Array.isArray(localRecord.allowedDomains)
      ? localRecord.allowedDomains
      : []
    return {
      localKeys: Object.keys(localRecord).sort(),
      syncKeys: Object.keys(syncRecord).sort(),
      localBytesEstimate: estimateJsonBytes(localRecord),
      syncBytesEstimate: estimateJsonBytes(syncRecord),
      accountCount: accounts.length,
      allowedDomainCount: allowedDomains.length,
      activityLogCount,
      vaultExists: await vault.exists(),
      autoLockMs:
        typeof localRecord.autoLockMs === 'number'
          ? localRecord.autoLockMs
          : null,
    }
  }

  async runMaintenance(): Promise<WotSyncStatus> {
    if (this.#maintenance) return this.#maintenance
    this.#maintenance = (async () => {
      if (this.#appMode() === 'server') {
        await this.#releaseServerHolds()
        return structuredClone(this.#syncStatus)
      }
      await this.#publisher.retryDue()
      await this.#retryPendingIdentityProofs()
      // Demo mode: never pull kind 32009 from relays (local fixtures only).
      // NIP-39 refresh still runs via identity/proof paths.
      if (this.#appMode() === 'demo') {
        return structuredClone(this.#syncStatus)
      }
      const hasRoot = Boolean(await this.#readSyncRootPubkey())
      const continuous = isContinuousSyncStrategy(this.#syncStrategy())
      const syncEnabled =
        continuous ||
        this.#syncIntervalMinutes() > WOT_SYNC_INTERVAL_PAUSED_MINUTES
      if (hasRoot) {
        void this.requestOperatorMetadataSync()
      }
      if (
        hasRoot &&
        syncEnabled &&
        !this.#isSyncBusy()
      ) {
        return this.#startSync()
      }
      return structuredClone(this.#syncStatus)
    })()
    try {
      return await this.#maintenance
    } finally {
      this.#maintenance = undefined
    }
  }

  async #generateIdentity(): Promise<PublicExtensionState> {
    throw new Error(
      'Use the Attention onboarding wizard to create or import an identity',
    )
  }

  async #importIdentity(_nsec: string): Promise<PublicExtensionState> {
    throw new Error(
      'Use the Attention onboarding wizard to create or import an identity',
    )
  }

  async #clearIdentity(): Promise<PublicExtensionState> {
    throw new Error(
      'Remove accounts from the Attention account menu or Security settings',
    )
  }

  async #saveRelays(relays: string[]): Promise<PublicExtensionState> {
    const next = normalizeRelays(relays)
    if (sameRelayList(next, this.#settings.relays)) {
      return this.getPublicState()
    }
    this.#settings.relays = next
    await this.#persistSettings()
    // Keep NIP-07 getRelays() / Network settings in sync with Attention.
    const syncCsv = this.#settings.relays.join(',')
    const syncArea = await chrome.storage.sync.get('relays')
    if (syncArea.relays !== syncCsv) {
      await chrome.storage.sync.set({ relays: syncCsv })
    }
    await this.#ctx.repository.pruneOutboxRelays(this.#settings.relays, this.#now())
    await this.#applyActiveRelaysToLiveSync()
    return this.getPublicState()
  }

  /**
   * Continuous sync holds relay sockets. Rebuild them from the active list
   * so a new relay is queried and a removed relay is disconnected.
   * Interval sync has no socket; its next run reads the saved list.
   */
  async #applyActiveRelaysToLiveSync(): Promise<void> {
    if (this.#appMode() !== 'production') return
    if (!isContinuousSyncStrategy(this.#syncStrategy())) return
    if (this.#syncStatus.state === 'stopped') return
    const supervisor = this.#liveSupervisor
    if (!supervisor?.running) return
    await supervisor.replaceRelays(this.#settings.relays)
  }

  async #persistSettings(): Promise<void> {
    await this.#settingsStore.write({
      relays: [...this.#settings.relays],
      mode: this.#appMode(),
      wotMaxDegree: this.#wotMaxDegree(),
      followTrustRed: this.#followTrustBand().red,
      followTrustGreen: this.#followTrustBand().green,
      syncIntervalMinutes: this.#syncIntervalMinutes(),
      timelineRefreshSeconds: this.#timelineRefreshSeconds(),
      wotAutoLower: this.#wotAutoLowerEnabled(),
      graphServerUrl: this.#graphServers().selected,
      graphServerCustom: [...this.#graphServers().custom],
      syncStrategy: this.#syncStrategy(),
      externalProfilesEnabled: this.#externalProfilesEnabled(),
      storageRetention: this.#storageRetention(),
    })
  }

  #operator(): OperatorIdentity {
    if (this.#appMode() === 'demo') {
      const twitterId = this.#operatorTwitterId()
      return {
        pubkey: twitterId ? demoActorPubkey(twitterId) : demoOperatorPubkey(),
        canSign: true,
      }
    }
    const active = vault.getActiveAccount()
    if (active?.pubkey) {
      return {
        pubkey: active.pubkey.toLowerCase(),
        accountId: active.id,
        canSign: active.readOnly !== true,
      }
    }
    if (!vault.isLocked()) {
      const pubkey = vault.getActivePubkey()
      if (pubkey) {
        return { pubkey: pubkey.toLowerCase(), canSign: false }
      }
    }
    return { canSign: false }
  }

  #requireOperatorPubkey(): string {
    const pubkey = this.#operator().pubkey
    if (pubkey) return pubkey
    if (vault.isLocked()) throw new Error(VIEWER_UNLOCK_ERROR)
    throw new Error(VIEWER_NO_IDENTITY_ERROR)
  }

  /** Live identity / proof RPCs — never the Demo sentinel. */
  #requireLiveOperatorPubkey(): string {
    if (this.#appMode() === 'demo') {
      throw new Error(VIEWER_NO_IDENTITY_ERROR)
    }
    return this.#requireOperatorPubkey()
  }

  #operatorTwitterId(): string | undefined {
    const fromTab = normalizeBoundTwitterId(this.#activeXAccount?.twitterId)
    if (fromTab) return fromTab
    const active = vault.getActiveAccount()
    if (!active) return undefined
    return (
      preferredBoundTwitterId(active) ?? boundTwitterIdsOf(active)[0] ?? undefined
    )
  }

  #viewerResolveArgs(overlay: ViewerOverlay | null): {
    operator: OperatorIdentity
    overlayTwitterId: string | null
    impersonationPubkey?: string
    appMode: AppMode
    operatorTwitterId: string | null
  } {
    return {
      operator: this.#operator(),
      overlayTwitterId: overlay?.twitterId ?? null,
      ...(overlay?.pubkey ? { impersonationPubkey: overlay.pubkey } : {}),
      appMode: this.#appMode(),
      operatorTwitterId: this.#operatorTwitterId() ?? null,
    }
  }

  #viewer(): ViewerIdentity {
    const operator = this.#operator()
    if (!this.#overlay && !operator.pubkey) {
      if (vault.isLocked()) throw new Error(VIEWER_UNLOCK_ERROR)
      throw new Error(VIEWER_NO_IDENTITY_ERROR)
    }
    return resolveViewer(this.#viewerResolveArgs(this.#overlay))
  }

  #viewerState(): ViewerState {
    const operator = this.#operator()
    if (!this.#overlay && !operator.pubkey) return lockedOperatorViewerState()
    return viewerStateFromIdentity(
      resolveViewer(this.#viewerResolveArgs(this.#overlay)),
    )
  }

  async #restoreViewerOverlay(): Promise<void> {
    try {
      const stored = await chrome.storage.session.get(VIEWER_OVERLAY_SESSION_KEY)
      this.#overlay = parseViewerOverlay(stored[VIEWER_OVERLAY_SESSION_KEY])
    } catch {
      this.#overlay = null
    }
  }

  async #persistViewerOverlay(): Promise<void> {
    try {
      if (!this.#overlay) {
        await chrome.storage.session.remove(VIEWER_OVERLAY_SESSION_KEY)
        return
      }
      await chrome.storage.session.set({
        [VIEWER_OVERLAY_SESSION_KEY]: this.#overlay,
      })
    } catch {
      /* session storage unavailable */
    }
  }

  async #clearViewerOverlay(): Promise<void> {
    this.#overlay = null
    await this.#persistViewerOverlay()
  }

  async #recomputeViewer(): Promise<void> {
    this.#trustMemo.clear()
    this.#trustMemoVersion = 0
    this.#publishStateChange('viewer', this.#viewerState())
    this.#publishStateChange('trustGraph')
  }

  async #setViewer(twitterId: string | null): Promise<ViewerState> {
    if (twitterId === null || twitterId.trim() === '') {
      await this.#clearViewerOverlay()
      await this.#recomputeViewer()
      return this.#viewerState()
    }
    const tid = twitterId.trim()
    if (!isTwitterNumericId(tid)) throw new Error('Invalid X account ID')

    const signedIn = normalizeBoundTwitterId(
      (await this.#loadActiveXAccount())?.twitterId,
    )
    if (signedIn && signedIn === tid) {
      await this.#clearViewerOverlay()
      await this.#recomputeViewer()
      return this.#viewerState()
    }

    const active = vault.getActiveAccount()
    if (active && accountIsBoundTo(active, tid)) {
      throw new Error(VIEWER_BOUND_ERROR)
    }

    if (this.#appMode() === 'demo') {
      const pubkey = demoActorPubkey(tid)
      this.#overlay = { twitterId: tid, pubkey }
      await this.#persistViewerOverlay()
      await this.#ensureDemoActorKind0(tid, pubkey)
      await this.#recomputeViewer()
      return this.#viewerState()
    }

    const identity = await this.#ctx.repository.getXIdentity(tid)
    const hasLiveNpub = Boolean(
      identity && (identity.xNpub || identity.postNpub),
    )
    const pubkey = identity
      ? pubkeyFromNpub(primaryNpubFromRow(identity))
      : undefined
    if (!hasLiveNpub || !pubkey) throw new Error(VIEWER_NO_LIVE_NPUB_ERROR)
    this.#overlay = { twitterId: tid, pubkey }
    await this.#persistViewerOverlay()
    await this.#recomputeViewer()
    return this.#viewerState()
  }

  async #ensureDemoActorKind0(
    twitterId: string,
    pubkey: string,
  ): Promise<boolean> {
    const existing = (await this.#ctx.repository.getEventsByPubkey(pubkey)).some(
      (event) => event.kind === 0 && isDemoWotEvent(event),
    )
    if (existing) return false
    const identity = await this.#ctx.repository.getXIdentity(twitterId)
    const profile = demoWotAuthorProfile(0, {
      handle: identity?.handle ?? '',
      displayName: identity?.displayName ?? '',
    })
    const metadata = {
      name: profile.name,
      display_name: profile.display_name,
      picture: profile.picture,
    }
    const event = unsignedDemoEvent(
      {
        kind: 0,
        created_at: Math.floor(this.#now() / 1_000),
        tags: DEMO_WOT_EXTRA_TAGS.map((tag) => [...tag]),
        content: JSON.stringify(metadata),
      },
      pubkey,
    )
    await this.#ctx.repository.ingestEvent({
      event,
      state: DEMO_EVENT_STATE,
    })
    return true
  }

  async #reconcileViewerOverlayForMode(): Promise<void> {
    const overlay = this.#overlay
    if (!overlay) return
    const mode = this.#appMode()
    if (mode === 'demo') {
      const derived = demoActorPubkey(overlay.twitterId)
      if (overlay.pubkey !== derived) {
        this.#overlay = { twitterId: overlay.twitterId, pubkey: derived }
        await this.#persistViewerOverlay()
      }
      return
    }
    const identity = await this.#ctx.repository.getXIdentity(overlay.twitterId)
    const pubkey = identity
      ? pubkeyFromNpub(primaryNpubFromRow(identity))
      : undefined
    const derived = demoActorPubkey(overlay.twitterId)
    const hasLiveNpub = Boolean(
      identity && (identity.xNpub || identity.postNpub),
    )
    if (!pubkey || (!hasLiveNpub && pubkey === derived)) {
      await this.#clearViewerOverlay()
      return
    }
    if (overlay.pubkey !== pubkey) {
      this.#overlay = { twitterId: overlay.twitterId, pubkey }
      await this.#persistViewerOverlay()
    }
  }

  #assembleViewerEvent(
    template: Parameters<typeof unsignedDemoEvent>[0],
    viewer: ViewerIdentity,
  ): Event {
    if (viewer.publish === 'local') {
      return unsignedDemoEvent(template, viewer.pubkey)
    }
    const key = this.#viewerSecretKey(viewer)
    try {
      return finalizeEvent(template, key)
    } finally {
      key.fill(0)
    }
  }

  #viewerSecretKey(viewer: ViewerIdentity): Uint8Array {
    if (viewer.origin === 'impersonation' || viewer.publish === 'local') {
      throw new Error(VIEWER_FORBIDDEN_ERROR)
    }
    return this.#operatorSecretKey()
  }

  #operatorSecretKey(): Uint8Array {
    if (vault.isLocked()) {
      throw new Error(VIEWER_UNLOCK_ERROR)
    }
    const key = vault.getPrivkey()
    if (!key) {
      throw new Error(VIEWER_NO_IDENTITY_ERROR)
    }
    return key
  }

  async #commitServerEvent(event: Event): Promise<PublishResult> {
    const url = this.#graphServers().selected
    this.#resolver.setUrl(url)
    const allowed = await this.#resolver.writesAllowed(url)
    if (!allowed) throw new Error(SERVER_READ_ONLY_ERROR)
    await this.#ctx.repository.ingestEvent({ event })
    const heldUntil = outboxHoldUntil(this.#now())
    await this.#rememberServerHold(event.id, heldUntil)
    await this.#scheduleOutboxHoldRelease(heldUntil)
    return {
      eventId: event.id,
      deliveredTo: 0,
      attemptedRelays: 0,
      deliveryStatus: 'pending',
      heldUntil,
    }
  }

  async #commitAddressableEvent(
    event: Event,
    publish: PublishDestination,
  ): Promise<PublishResult> {
    switch (publish) {
      case 'forbidden':
        throw new Error(VIEWER_FORBIDDEN_ERROR)
      case 'server':
        return this.#commitServerEvent(event)
      case 'local': {
        const stored = await this.#ctx.repository.ingestEvent({
          event,
          state: DEMO_EVENT_STATE,
        })
        this.#applyGraphRecord(stored)
        return {
          eventId: event.id,
          deliveredTo: 0,
          attemptedRelays: 0,
          deliveryStatus: 'complete',
          localOnly: true,
        }
      }
      case 'relay': {
        this.#assertActiveNostrBoundToX()
        const now = this.#now()
        const heldUntil = outboxHoldUntil(now)
        await this.#ctx.repository.storeEventAndEnqueue(
          event,
          this.#settings.relays,
          { now },
        )
        const stored = await this.#ctx.repository.getEvent(event.id)
        if (stored) this.#applyGraphRecord(stored)
        await this.#scheduleOutboxHoldRelease(heldUntil)
        this.#logPublishedEvent(event, {
          deliveredTo: 0,
          attemptedRelays: 0,
          deliveryStatus: 'pending',
          queued: true,
        })
        return {
          eventId: event.id,
          deliveredTo: 0,
          attemptedRelays: 0,
          deliveryStatus: 'pending',
          heldUntil,
        }
      }
      default: {
        const _exhaustive: never = publish
        return _exhaustive
      }
    }
  }

  async #subjectHintsForTrust(
    subject: TrustSubject,
    value: TrustValue,
  ): Promise<SubjectHint[]> {
    if (value !== '1' || subject.type !== 'i') return []
    const parsed = parseCanonicalTwitterSubject(subject.value)
    if (parsed?.type !== 'account') return []
    const identity = await this.#ctx.repository.getXIdentity(parsed.twitterId)
    if (!identity) return []
    const npub = primaryNpubFromRow(identity)
    if (!npub) return []
    return [{ kind: 'npub', npub }]
  }

  async #publishTrustStatement(input: {
    subject: TrustSubject
    value: TrustValue
    context?: string
    content?: string
    activationTime?: number
    expirationTime?: number
    hintHandle?: string
  }): Promise<PublishResult> {
    const viewer = this.#viewer()
    if (viewer.publish === 'forbidden') {
      throw new Error(VIEWER_FORBIDDEN_ERROR)
    }
    const local = viewer.publish === 'local'
    if (viewer.publish === 'relay' || viewer.publish === 'server') {
      this.#assertActiveNostrBoundToX()
    }

    if (isPostTrustSubject(input.subject) || input.subject.type === 'e') {
      throw new Error('Posts are rated with kind 32014')
    }
    const context = trustPublishContextForSubject(input.subject)
    const content = sanitizeTrustContent(input.content ?? '')
    const extra = local
      ? { extraTags: DEMO_WOT_EXTRA_TAGS.map((tag) => [...tag]) }
      : {}
    const pubkeyTrust = async (pubkey: string) => {
      const d = await buildKind32009D(pubkey, context)
      const createdAt = await this.#slotCreatedAt(viewer.pubkey, 32009, d, local)
      return buildKind32009Event({
        pubkey,
        value: input.value,
        context,
        delegate: input.value === '1',
        content,
        activationTime: input.activationTime,
        expirationTime: input.expirationTime,
        createdAt,
        ...extra,
      })
    }
    let template
    if (input.subject.type === 'p') {
      template = await pubkeyTrust(input.subject.value)
    } else {
      const parsed = parseCanonicalTwitterSubject(input.subject.value)
      const confirmed =
        parsed?.type === 'account'
          ? await this.#confirmedAvatarPubkey(parsed.twitterId)
          : undefined
      if (confirmed) {
        template = await pubkeyTrust(confirmed)
      } else {
        const d = await buildKind32010D(input.subject.value, X_TRUST_SCOPE, context)
        const createdAt = await this.#slotCreatedAt(viewer.pubkey, 32010, d, local)
        template = await buildKind32010Event({
          subject: input.subject.value,
          scope: X_TRUST_SCOPE,
          value: input.value,
          context,
          delegate: input.value === '1',
          content,
          activationTime: input.activationTime,
          expirationTime: input.expirationTime,
          createdAt,
          ...extra,
        })
      }
    }

    const event = this.#assembleViewerEvent(template, viewer)
    const validation =
      template.kind === 32010
        ? await validateKind32010Event(event, { verifyEvent: !local })
        : await validateKind32009Event(event, { verifyEvent: !local })
    if (!validation.valid) throw new Error(validation.errors.join('; '))

    const result = await this.#commitAddressableEvent(event, viewer.publish)
    if (this.#appMode() === 'production' && input.subject.type === 'i') {
      const parsed = parseCanonicalTwitterSubject(input.subject.value)
      if (parsed?.type === 'account') {
        await this.#projectTrust32009Identity(parsed.twitterId)
      }
    }
    await this.#syncXPostRowAfterTrustPublish(input.subject, input.value)
    this.#publishStateChange('trustGraph')
    return result
  }

  #onResolverGraph(): void {
    this.#trustMemo.clear()
    this.#trustMemoVersion = 0
    this.#publishStateChange('trustGraph')
  }

  #prepareResolver(): void {
    this.#resolver.setUrl(this.#graphServers().selected)
  }

  #graphServers(): GraphServerSelection {
    return parseGraphServerSelection(
      this.#settings.graphServerUrl,
      this.#settings.graphServerCustom,
    )
  }

  #graphServerState(): GraphServerState {
    const selection = this.#graphServers()
    return {
      selected: selection.selected,
      servers: graphServerRows(selection),
    }
  }

  async #storeGraphServers(
    next: GraphServerSelection,
  ): Promise<GraphServerState> {
    const previous = this.#graphServers().selected
    this.#settings.graphServerUrl = next.selected
    this.#settings.graphServerCustom = next.custom
    await this.#persistSettings()
    if (previous !== next.selected) {
      this.#resolver.close()
      this.#trustMemo.clear()
      if (this.#appMode() === 'server') this.#publishStateChange('trustGraph')
    }
    return this.#graphServerState()
  }

  async #selectGraphServer(raw: string): Promise<GraphServerState> {
    const next = selectGraphServer(this.#graphServers(), raw)
    if (!next) throw new Error('Unknown graph server')
    return this.#storeGraphServers(next)
  }

  async #addGraphServer(raw: string): Promise<GraphServerState> {
    const next = addGraphServer(this.#graphServers(), raw)
    if (!next) throw new Error('Invalid graph server URL')
    return this.#storeGraphServers(next)
  }

  async #removeGraphServer(raw: string): Promise<GraphServerState> {
    const next = removeGraphServer(this.#graphServers(), raw)
    if (!next) throw new Error('That server cannot be removed')
    return this.#storeGraphServers(next)
  }

  async #handshakeGraphServer(raw?: string): Promise<GraphServerHandshake> {
    const url =
      raw === undefined
        ? this.#graphServers().selected
        : normalizeGraphServerUrl(raw)
    if (!url) throw new Error('Invalid graph server URL')
    return this.#resolver.handshake(url)
  }

  #resolverDown(error: unknown): boolean {
    return error instanceof ResolverUnavailable
  }

  async #serverSession(
    rootPubkey?: string,
    bounds?: Partial<ResolveBounds>,
  ): Promise<ResolverSessionDefaults | undefined> {
    const explicit = rootPubkey?.trim().toLowerCase()
    const root =
      explicit && /^[0-9a-f]{64}$/.test(explicit)
        ? explicit
        : await this.#readSyncRootPubkey()
    if (!root) return undefined
    const band = this.#followTrustBand()
    return {
      rootPubkey: root,
      followTrustThreshold: band.green,
      followTrustRed: band.red,
      maxDepth:
        bounds?.maxDepth === undefined
          ? this.#wotMaxDegree()
          : clampWotMaxDegree(bounds.maxDepth),
    }
  }

  #emptyTrust(
    subject: TrustSubject,
    context: string,
    now: number | undefined,
    session?: ResolverSessionDefaults,
  ): TrustQueryResult {
    const band = this.#followTrustBand()
    return emptyTrustResult({
      subject,
      context,
      now: now ?? Math.floor(this.#now() / 1000),
      followTrustThreshold: session?.followTrustThreshold ?? band.green,
      followTrustRed: session?.followTrustRed ?? band.red,
    })
  }

  #emptyRating(
    subject: TrustSubject,
    context: string,
    now: number | undefined,
    session?: ResolverSessionDefaults,
  ): RatingQueryResult {
    const band = this.#followTrustBand()
    return emptyRatingResult({
      subject,
      context,
      now: now ?? Math.floor(this.#now() / 1000),
      followTrustThreshold: session?.followTrustThreshold ?? band.green,
      followTrustRed: session?.followTrustRed ?? band.red,
    })
  }

  async #queryTrustFromServer(
    subject: TrustSubject,
    rootPubkey?: string,
    now?: number,
    bounds?: Partial<ResolveBounds>,
    format?: 'default' | 'path',
  ): Promise<TrustQueryResult> {
    const subjectError = getTrustSubjectValidationError(subject)
    if (subjectError) throw new Error(subjectError)
    const context = trustQueryContextForSubject(subject)
    if (!isCanonicalTrustContext(context)) throw new Error('Context is not canonical')
    const session = await this.#serverSession(rootPubkey, bounds)
    if (!session) return this.#emptyTrust(subject, context, now)
    try {
      this.#prepareResolver()
      return await this.#resolver.trustQuery({
        session,
        subject,
        context,
        ...(now !== undefined ? { now } : {}),
        ...(format ? { format } : {}),
      })
    } catch (error) {
      if (!this.#resolverDown(error)) throw error
      return this.#emptyTrust(subject, context, now, session)
    }
  }

  async #queryTrustBatchFromServer(
    items: QueryTrustBatchItem[],
    rootPubkey?: string,
    now?: number,
    bounds?: Partial<ResolveBounds>,
    format?: 'default' | 'path',
  ): Promise<QueryTrustBatchResult> {
    const session = await this.#serverSession(rootPubkey, bounds)
    const results: Record<string, TrustQueryResult> = {}
    const errors: Record<string, string> = {}
    const pending: Array<{ key: string; subject: TrustSubject; context: string }> = []
    const seen = new Set<string>()
    for (const item of items) {
      const key = item?.key
      if (typeof key !== 'string' || key.length === 0 || key.length > 512) {
        throw new Error('Invalid trust batch item key')
      }
      if (seen.has(key)) throw new Error(`Duplicate trust batch key: ${key}`)
      seen.add(key)
      try {
        const subjectError = getTrustSubjectValidationError(item.subject)
        if (subjectError) throw new Error(subjectError)
        const context = trustQueryContextForSubject(item.subject)
        if (!isCanonicalTrustContext(context)) {
          throw new Error('Context is not canonical')
        }
        if (!session) {
          results[key] = this.#emptyTrust(item.subject, context, now)
          continue
        }
        pending.push({ key, subject: item.subject, context })
      } catch (error) {
        errors[key] = error instanceof Error ? error.message : String(error)
      }
    }
    if (session && pending.length > 0) {
      try {
        this.#prepareResolver()
        const remote = await this.#resolver.trustBatch({
          session,
          items: pending,
          ...(now !== undefined ? { now } : {}),
          ...(format ? { format } : {}),
        })
        Object.assign(results, remote.results)
        return {
          graphVersion: remote.graphVersion,
          results,
          ...(Object.keys(errors).length > 0 ? { errors } : {}),
        }
      } catch (error) {
        if (!this.#resolverDown(error)) throw error
        for (const item of pending) {
          results[item.key] = this.#emptyTrust(item.subject, item.context, now, session)
        }
      }
    }
    return {
      graphVersion: 0,
      results,
      ...(Object.keys(errors).length > 0 ? { errors } : {}),
    }
  }

  async #queryRatingFromServer(
    subject: TrustSubject,
    labels: string[] | undefined,
    rootPubkey?: string,
    now?: number,
    bounds?: Partial<ResolveBounds>,
    format?: 'default' | 'path',
  ): Promise<RatingQueryResult> {
    const subjectError = getTrustSubjectValidationError(subject)
    if (subjectError) throw new Error(subjectError)
    const context = ratingQueryContextForSubject(subject)
    if (!isCanonicalTrustContext(context)) throw new Error('Context is not canonical')
    if (labels !== undefined) {
      if (!Array.isArray(labels)) throw new Error('Invalid rating labels')
      for (const label of labels) {
        if (typeof label !== 'string' || !isCanonicalRatingLabel(label)) {
          throw new Error('Invalid rating label')
        }
      }
    }
    const session = await this.#serverSession(rootPubkey, bounds)
    if (!session) return this.#emptyRating(subject, context, now)
    try {
      this.#prepareResolver()
      return await this.#resolver.ratingQuery({
        session,
        subject,
        context,
        ...(labels !== undefined ? { labels } : {}),
        ...(now !== undefined ? { now } : {}),
        ...(format ? { format } : {}),
      })
    } catch (error) {
      if (!this.#resolverDown(error)) throw error
      return this.#emptyRating(subject, context, now, session)
    }
  }

  async #queryRatingBatchFromServer(
    items: QueryRatingBatchItem[],
    rootPubkey?: string,
    now?: number,
    bounds?: Partial<ResolveBounds>,
  ): Promise<QueryRatingBatchResult> {
    const session = await this.#serverSession(rootPubkey, bounds)
    const results: Record<string, RatingQueryResult> = {}
    const errors: Record<string, string> = {}
    const pending: Array<{
      key: string
      subject: TrustSubject
      context: string
      labels?: string[]
    }> = []
    const seen = new Set<string>()
    for (const item of items) {
      const key = item?.key
      if (typeof key !== 'string' || key.length === 0 || key.length > 512) {
        throw new Error('Invalid rating batch item key')
      }
      if (seen.has(key)) throw new Error(`Duplicate rating batch key: ${key}`)
      seen.add(key)
      try {
        const subjectError = getTrustSubjectValidationError(item.subject)
        if (subjectError) throw new Error(subjectError)
        const context = ratingQueryContextForSubject(item.subject)
        if (!isCanonicalTrustContext(context)) {
          throw new Error('Context is not canonical')
        }
        if (item.labels !== undefined) {
          if (!Array.isArray(item.labels)) throw new Error('Invalid rating labels')
          for (const label of item.labels) {
            if (typeof label !== 'string' || !isCanonicalRatingLabel(label)) {
              throw new Error('Invalid rating label')
            }
          }
        }
        if (!session) {
          results[key] = this.#emptyRating(item.subject, context, now)
          continue
        }
        pending.push({
          key,
          subject: item.subject,
          context,
          ...(item.labels !== undefined ? { labels: item.labels } : {}),
        })
      } catch (error) {
        errors[key] = error instanceof Error ? error.message : String(error)
      }
    }
    if (session && pending.length > 0) {
      try {
        this.#prepareResolver()
        const remote = await this.#resolver.ratingBatch({
          session,
          items: pending,
          ...(now !== undefined ? { now } : {}),
        })
        Object.assign(results, remote.results)
        return {
          graphVersion: remote.graphVersion,
          results,
          ...(Object.keys(errors).length > 0 ? { errors } : {}),
        }
      } catch (error) {
        if (!this.#resolverDown(error)) throw error
        for (const item of pending) {
          results[item.key] = this.#emptyRating(
            item.subject,
            item.context,
            now,
            session,
          )
        }
      }
    }
    return {
      graphVersion: 0,
      results,
      ...(Object.keys(errors).length > 0 ? { errors } : {}),
    }
  }

  async #incomingFromServer(
    subject: TrustSubject,
  ): Promise<QueryIncomingTrustResult> {
    const subjectError = getTrustSubjectValidationError(subject)
    if (subjectError) throw new Error(subjectError)
    const empty = {
      subject: { ...subject },
      statements: [],
      truncated: false,
    }
    const session = await this.#serverSession()
    if (!session) return empty
    await this.#ensureGraphReady()
    const keys = await this.#incomingUserLookupKeys(subject)
    const wire: string[] = []
    if (keys.twitterId) wire.push(`i:user:id:${keys.twitterId}`)
    for (const hex of keys.pubkeyHexes) wire.push(`p:${hex.toLowerCase()}`)
    if (wire.length === 0) return empty
    try {
      this.#prepareResolver()
      const page = await this.#resolver.lookupIncoming(session, wire)
      return {
        subject: { ...subject },
        statements: page.statements,
        truncated: page.truncated,
      }
    } catch (error) {
      if (!this.#resolverDown(error)) throw error
      return empty
    }
  }

  async #outgoingFromServer(
    subject: TrustSubject,
  ): Promise<QueryOutgoingTrustResult> {
    const subjectError = getTrustSubjectValidationError(subject)
    if (subjectError) throw new Error(subjectError)
    const parsed =
      subject.type === 'i'
        ? parseCanonicalTwitterSubject(subject.value)
        : undefined
    const authors = new Set<string>()
    if (subject.type === 'p') {
      const hex = subject.value.trim().toLowerCase()
      if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error('Invalid pubkey')
      authors.add(hex)
    } else if (parsed?.type === 'account') {
      await this.#ensureGraphReady()
      const bound = this.#ctx.graphManager.pubkeyForTwitterId(parsed.twitterId)
      if (bound) authors.add(bound)
      const identity = await this.#ctx.repository.getXIdentity(parsed.twitterId)
      for (const hex of identity ? collectXIdentityPubkeyHexes(identity) : []) {
        authors.add(hex)
      }
    } else {
      return { subject: { ...subject }, statements: [], truncated: false }
    }
    if (authors.size === 0) {
      return {
        subject: { ...subject },
        statements: [],
        truncated: false,
        unavailable: parsed?.type === 'account',
      }
    }
    const session = await this.#serverSession()
    if (!session) {
      return { subject: { ...subject }, statements: [], truncated: false }
    }
    try {
      this.#prepareResolver()
      const page = await this.#resolver.lookupOutgoing(
        session,
        [...authors].map((hex) => `p:${hex}`),
      )
      return {
        subject: { ...subject },
        statements: page.statements,
        truncated: page.truncated,
      }
    } catch (error) {
      if (!this.#resolverDown(error)) throw error
      return { subject: { ...subject }, statements: [], truncated: false }
    }
  }

  async #neighborhoodFromServer(options: {
    centerId: number | string
    direction?: GraphNeighborhoodDirection
    valueFilter?: GraphNeighborhoodValueFilter
    limit?: number
  }): Promise<GraphNeighborhood> {
    const centerId =
      typeof options.centerId === 'string'
        ? options.centerId.trim()
        : options.centerId
    if (centerId === '') throw new Error('centerId is required')
    const empty = (): GraphNeighborhood => ({
      generatedAt: this.#now(),
      graphVersion: 0,
      centerId,
      truncated: false,
      nodes: [],
      edges: [],
      identities: {},
      posts: {},
    })
    const session = await this.#serverSession()
    if (!session) return empty()
    try {
      await this.#ensureGraphReady()
      this.#prepareResolver()
      const result = await this.#resolver.neighborhood(session, {
        centerId,
        direction: options.direction ?? 'both',
        valueFilter: options.valueFilter ?? 'both',
        context: CURATE_INFORMATION_CONTEXT,
        limit: options.limit ?? 200,
      })
      const chrome = chromeForNeighborhoodNodes(this.#ctx.graph, result.nodes)
      return {
        generatedAt: this.#now(),
        graphVersion: result.graphVersion,
        centerId: result.centerId,
        truncated: result.truncated,
        nodes: result.nodes,
        edges: result.edges,
        identities: chrome.identities,
        posts: chrome.posts,
      }
    } catch (error) {
      if (!this.#resolverDown(error)) throw error
      return empty()
    }
  }

  #queryTrust(
    subject: TrustSubject,
    rootPubkey?: string,
    now?: number,
    bounds?: Partial<ResolveBounds>,
    format?: 'default' | 'path',
  ): Promise<TrustQueryResult> {
    if (this.#appMode() === 'server') {
      return this.#queryTrustFromServer(subject, rootPubkey, now, bounds, format)
    }
    return this.#ensureGraphReady().then(async () => {
      const root = rootPubkey ?? this.#viewer().pubkey
      const resolvedContext = trustQueryContextForSubject(subject)
      if (!/^[0-9a-f]{64}$/.test(root)) throw new Error('Invalid root pubkey')
      const subjectError = getTrustSubjectValidationError(subject)
      if (subjectError) throw new Error(subjectError)
      if (!isCanonicalTrustContext(resolvedContext)) {
        throw new Error('Context is not canonical')
      }
      const resolved = this.#memoizedTrustQuery({
        rootPubkey: root,
        subject,
        context: resolvedContext,
        now,
        bounds,
        format,
      })
      return this.#withIncomingStatementFallback(resolved)
    })
  }

  /**
   * Resolves many subjects against one warm graph read. Per-item failures are
   * reported in `errors` so a single bad subject cannot fail a whole timeline.
   */
  #queryTrustBatch(
    items: QueryTrustBatchItem[],
    rootPubkey?: string,
    now?: number,
    bounds?: Partial<ResolveBounds>,
    format?: 'default' | 'path',
  ): Promise<QueryTrustBatchResult> {
    if (this.#appMode() === 'server') {
      return this.#queryTrustBatchFromServer(items, rootPubkey, now, bounds, format)
    }
    return this.#ensureGraphReady().then(() => {
      const root = rootPubkey ?? this.#viewer().pubkey
      if (!/^[0-9a-f]{64}$/.test(root)) throw new Error('Invalid root pubkey')

      const results: Record<string, TrustQueryResult> = {}
      const errors: Record<string, string> = {}
      const seen = new Set<string>()
      const misses: Array<{
        key: string
        query: {
          rootPubkey: string
          subject: TrustSubject
          context: string
          now?: number
          bounds?: Partial<ResolveBounds>
          format?: 'default' | 'path'
        }
        slot: { resolved: TrustQuery; memoKey: string | undefined }
      }> = []

      for (const item of items) {
        const key = item?.key
        if (typeof key !== 'string' || key.length === 0 || key.length > 512) {
          throw new Error('Invalid trust batch item key')
        }
        if (seen.has(key)) throw new Error(`Duplicate trust batch key: ${key}`)
        seen.add(key)

        try {
          const subjectError = getTrustSubjectValidationError(item.subject)
          if (subjectError) throw new Error(subjectError)
          const resolvedContext = trustQueryContextForSubject(item.subject)
          if (!isCanonicalTrustContext(resolvedContext)) {
            throw new Error('Context is not canonical')
          }
          const query = {
            rootPubkey: root,
            subject: item.subject,
            context: resolvedContext,
            now,
            bounds,
            format,
          }
          const slot = this.#trustMemoSlot(query)
          if (slot.memoKey) {
            const cached = this.#trustMemo.get(slot.memoKey)
            if (cached) {
              results[key] = cached
              continue
            }
          }
          misses.push({ key, query, slot })
        } catch (error) {
          errors[key] = error instanceof Error ? error.message : String(error)
        }
      }

      if (format === 'path' || misses.length < 2) {
        for (const miss of misses) {
          results[miss.key] = this.#memoizedTrustQuery(miss.query)
        }
      } else {
        const started =
          typeof performance !== 'undefined' &&
          typeof performance.now === 'function'
            ? performance.now()
            : Date.now()
        const resolved = this.#ctx.graphManager.queryBatch(
          misses.map((miss) => miss.slot.resolved),
        )
        const elapsedMs =
          (typeof performance !== 'undefined' &&
          typeof performance.now === 'function'
            ? performance.now()
            : Date.now()) - started
        this.#noteTrustBatchTiming(elapsedMs, resolved)
        for (let index = 0; index < misses.length; index++) {
          const miss = misses[index]!
          const result = resolved[index]
          if (!result) continue
          results[miss.key] = result
          if (miss.slot.memoKey) this.#trustMemo.set(miss.slot.memoKey, result)
        }
      }

      return {
        graphVersion: this.#ctx.graphManager.graphVersion,
        results,
        ...(Object.keys(errors).length > 0 ? { errors } : {}),
      }
    })
  }

  /**
   * QUERY_TRUST.statements stay last-degree WoT witnesses. When resolve is
   * empty, fill from the same Graph.in edges QUERY_INCOMING_TRUST lists so
   * chips can still show network evidence.
   */
  async #withIncomingStatementFallback(
    result: TrustQueryResult,
  ): Promise<TrustQueryResult> {
    if (result.statements.length > 0) return result
    const incoming = await this.#queryIncomingTrust(result.subject)
    if (incoming.statements.length === 0) return result
    return {
      ...result,
      statements: incoming.statements,
      sourceEventIds: [
        ...new Set(incoming.statements.map((row) => row.eventId)),
      ].sort(),
      truncated: result.truncated || incoming.truncated,
    }
  }

  async #incomingUserLookupKeys(subject: TrustSubject): Promise<{
    twitterId?: string
    pubkeyHexes: Set<string>
  }> {
    const keys = incomingSubjectKeys(subject)
    if (!keys.twitterId) return keys
    const bound = this.#ctx.graphManager.pubkeyForTwitterId(keys.twitterId)
    if (bound) keys.pubkeyHexes.add(bound)
    try {
      const identity = await this.#ctx.repository.getXIdentity(keys.twitterId)
      for (const hex of identity ? collectXIdentityPubkeyHexes(identity) : []) {
        keys.pubkeyHexes.add(hex)
      }
    } catch {
      /* identity row optional */
    }
    return keys
  }

  async #queryIncomingTrust(
    subject: TrustSubject,
  ): Promise<QueryIncomingTrustResult> {
    if (this.#appMode() === 'server') return this.#incomingFromServer(subject)
    const subjectError = getTrustSubjectValidationError(subject)
    if (subjectError) throw new Error(subjectError)
    await this.#ctx.graphManager.ensureLoaded()
    const keys = await this.#incomingUserLookupKeys(subject)
    if (!keys.twitterId && keys.pubkeyHexes.size === 0) {
      return { subject: { ...subject }, statements: [], truncated: false }
    }
    const selected = selectIncomingUserStatements(
      this.#ctx.graphManager.incomingUserRecords(keys),
    )
    return {
      subject: { ...subject },
      statements: selected.statements,
      truncated: selected.truncated,
    }
  }

  async #queryOutgoingTrust(
    subject: TrustSubject,
  ): Promise<QueryOutgoingTrustResult> {
    if (this.#appMode() === 'server') return this.#outgoingFromServer(subject)
    const subjectError = getTrustSubjectValidationError(subject)
    if (subjectError) throw new Error(subjectError)
    const parsed =
      subject.type === 'i'
        ? parseCanonicalTwitterSubject(subject.value)
        : undefined
    const authors = new Set<string>()
    if (subject.type === 'p') {
      const hex = subject.value.trim().toLowerCase()
      if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error('Invalid pubkey')
      authors.add(hex)
    } else if (parsed?.type === 'account') {
      const bound = this.#ctx.graphManager.pubkeyForTwitterId(parsed.twitterId)
      if (bound) authors.add(bound)
      const identity = await this.#ctx.repository.getXIdentity(parsed.twitterId)
      for (const hex of identity ? collectXIdentityPubkeyHexes(identity) : []) {
        authors.add(hex)
      }
    } else {
      return { subject: { ...subject }, statements: [], truncated: false }
    }
    if (authors.size === 0 && parsed?.type === 'account') {
      return {
        subject: { ...subject },
        statements: [],
        truncated: false,
        unavailable: true,
      }
    }
    await this.#ctx.graphManager.ensureLoaded()
    const selected = selectOutgoingUserStatements(
      this.#ctx.graphManager.outgoingUserRecords(authors),
      authors,
    )
    return {
      subject: { ...subject },
      statements: selected.statements,
      truncated: selected.truncated,
    }
  }

  async #publishRatingStatement(input: {
    subject: TrustSubject
    score: string
    labels?: string[]
    context?: string
    content?: string
    activationTime?: number
    expirationTime?: number
  }): Promise<PublishResult> {
    const viewer = this.#viewer()
    if (viewer.publish === 'forbidden') {
      throw new Error(VIEWER_FORBIDDEN_ERROR)
    }
    const local = viewer.publish === 'local'
    if (viewer.publish === 'relay' || viewer.publish === 'server') {
      this.#assertActiveNostrBoundToX()
    }

    const subjectError = getTrustSubjectValidationError(input.subject)
    if (subjectError) throw new Error(subjectError)

    const context = ratingPublishContextForSubject(input.subject)
    if (!isCanonicalTrustContext(context)) {
      throw new Error('Context is not canonical')
    }

    const score = canonicalizeRatingScore(input.score)
    if (score === undefined) throw new Error('Invalid rating score')

    const labels = canonicalRatingLabels(input.labels ?? [])
    for (const label of labels) {
      if (!isCanonicalRatingLabel(label)) {
        throw new Error('Invalid rating label')
      }
    }

    const publishTags = defaultTrustPublishTags(input.subject)
    const d = await ratingD(
      input.subject,
      publishTags.scopes[0] ?? '',
      context,
    )
    const addressKey = addressKeyForEvent(
      {
        id: '',
        pubkey: viewer.pubkey,
        created_at: 0,
        kind: RATING_STATEMENT_KIND,
        tags: [['d', d]],
        content: '',
        sig: '',
      },
      local ? { state: DEMO_EVENT_STATE } : {},
    )
    const current = await this.#ctx.repository.getEventByAddressKey(addressKey)
    const createdAt = Math.max(
      Math.floor(this.#now() / 1_000),
      (current?.created_at ?? -1) + 1,
    )
    const template = await buildKind32014Event({
      subject: input.subject,
      score,
      context,
      scopes: publishTags.scopes,
      k: publishTags.k,
      labels,
      content: sanitizeTrustContent(input.content ?? ''),
      activationTime: input.activationTime,
      expirationTime: input.expirationTime,
      createdAt,
      ...(local
        ? { extraTags: DEMO_WOT_EXTRA_TAGS.map((tag) => [...tag]) }
        : {}),
    })
    const event = this.#assembleViewerEvent(template, viewer)
    const validation = await validateKind32014Event(event, {
      verifyEvent: !local,
    })
    if (!validation.valid) throw new Error(validation.errors.join('; '))

    const result = await this.#commitAddressableEvent(event, viewer.publish)
    await this.#syncXPostRowAfterRatingPublish(input.subject, score)
    this.#publishStateChange('trustGraph', {
      scope: 'ratings',
      subject: input.subject,
    })
    return result
  }

  #queryRating(
    subject: TrustSubject,
    labels?: string[],
    rootPubkey?: string,
    now?: number,
    bounds?: Partial<ResolveBounds>,
    format?: 'default' | 'path',
  ): Promise<RatingQueryResult> {
    if (this.#appMode() === 'server') {
      return this.#queryRatingFromServer(
        subject,
        labels,
        rootPubkey,
        now,
        bounds,
        format,
      )
    }
    return this.#ensureGraphReady().then(() => {
      const root = rootPubkey ?? this.#viewer().pubkey
      const resolvedContext = ratingQueryContextForSubject(subject)
      if (!/^[0-9a-f]{64}$/.test(root)) throw new Error('Invalid root pubkey')
      const subjectError = getTrustSubjectValidationError(subject)
      if (subjectError) throw new Error(subjectError)
      if (!isCanonicalTrustContext(resolvedContext)) {
        throw new Error('Context is not canonical')
      }
      if (labels !== undefined) {
        if (!Array.isArray(labels)) throw new Error('Invalid rating labels')
        for (const label of labels) {
          if (typeof label !== 'string' || !isCanonicalRatingLabel(label)) {
            throw new Error('Invalid rating label')
          }
        }
      }
      return this.#withRebuildState(
        subject,
        this.#ctx.graphManager.queryRating({
          rootPubkey: root,
          subject,
          context: resolvedContext,
          ...(labels !== undefined ? { labels } : {}),
          now,
          bounds,
          ...(format ? { format } : {}),
          ...this.#followTrustBandFields(),
        }),
      )
    })
  }

  /**
   * A rating query for a pruned post is its sighting: queue a relay reload
   * and flag the result while it is queued or running. A pruned post in
   * retry backoff is not queued and not flagged, so no spinner sticks.
   * RAM-only (heap chrome + queue set).
   */
  #withRebuildState(
    subject: TrustSubject,
    result: RatingQueryResult,
  ): RatingQueryResult {
    if (subject.type !== 'i') return result
    const parsed = parseCanonicalTwitterSubject(subject.value)
    if (parsed?.type !== 'post') return result
    if (this.#ctx.graphManager.postDisplay(parsed.postId)?.prunedAt !== undefined) {
      this.#postReload.request(parsed.postId)
    }
    return this.#postReload.has(parsed.postId)
      ? { ...result, rebuilding: true }
      : result
  }

  #queryRatingBatch(
    items: QueryRatingBatchItem[],
    rootPubkey?: string,
    now?: number,
    bounds?: Partial<ResolveBounds>,
  ): Promise<QueryRatingBatchResult> {
    if (this.#appMode() === 'server') {
      return this.#queryRatingBatchFromServer(items, rootPubkey, now, bounds)
    }
    return this.#ensureGraphReady().then(() => {
      const root = rootPubkey ?? this.#viewer().pubkey
      if (!/^[0-9a-f]{64}$/.test(root)) throw new Error('Invalid root pubkey')

      const results: Record<string, RatingQueryResult> = {}
      const errors: Record<string, string> = {}
      const seen = new Set<string>()
      const pending: Array<{
        key: string
        subject: TrustSubject
        query: RatingQuery
      }> = []

      for (const item of items) {
        const key = item?.key
        if (typeof key !== 'string' || key.length === 0 || key.length > 512) {
          throw new Error('Invalid rating batch item key')
        }
        if (seen.has(key)) throw new Error(`Duplicate rating batch key: ${key}`)
        seen.add(key)

        try {
          const subjectError = getTrustSubjectValidationError(item.subject)
          if (subjectError) throw new Error(subjectError)
          const resolvedContext = ratingQueryContextForSubject(item.subject)
          if (!isCanonicalTrustContext(resolvedContext)) {
            throw new Error('Context is not canonical')
          }
          if (item.labels !== undefined) {
            if (!Array.isArray(item.labels)) {
              throw new Error('Invalid rating labels')
            }
            for (const label of item.labels) {
              if (typeof label !== 'string' || !isCanonicalRatingLabel(label)) {
                throw new Error('Invalid rating label')
              }
            }
          }
          pending.push({
            key,
            subject: item.subject,
            query: {
              rootPubkey: root,
              subject: item.subject,
              context: resolvedContext,
              ...(item.labels !== undefined ? { labels: item.labels } : {}),
              now,
              bounds,
              ...this.#followTrustBandFields(),
            },
          })
        } catch (error) {
          errors[key] = error instanceof Error ? error.message : String(error)
        }
      }

      if (pending.length > 0) {
        const rated = this.#ctx.graphManager.queryRatingBatch(
          pending.map((item) => item.query),
        )
        for (let index = 0; index < pending.length; index++) {
          const item = pending[index]!
          const result = rated[index]
          if (!result) continue
          results[item.key] = this.#withRebuildState(item.subject, result)
        }
      }

      return {
        graphVersion: this.#ctx.graphManager.graphVersion,
        results,
        ...(Object.keys(errors).length > 0 ? { errors } : {}),
      }
    })
  }

  #trustMemoSlot(query: {
    rootPubkey: string
    subject: TrustSubject
    context: string
    now?: number
    bounds?: Partial<ResolveBounds>
    format?: 'default' | 'path'
    followTrustThreshold?: number
    followTrustRed?: number
  }): { resolved: TrustQuery; memoKey: string | undefined } {
    if (this.#trustMemoVersion !== this.#ctx.graphManager.graphVersion) {
      this.#trustMemo.clear()
      this.#trustMemoVersion = this.#ctx.graphManager.graphVersion
    }

    const settingsMaxDepth = this.#wotMaxDegree()
    const maxDepth =
      query.bounds?.maxDepth !== undefined
        ? Math.min(
            Math.max(WOT_MAX_DEGREE_MIN, query.bounds.maxDepth),
            WOT_MAX_DEGREE_HARD_CAP,
          )
        : settingsMaxDepth
    const storedBand = this.#followTrustBand()
    const followTrustThreshold =
      query.followTrustThreshold !== undefined
        ? clampFollowTrustThreshold(query.followTrustThreshold)
        : storedBand.green
    const followTrustRed =
      query.followTrustRed !== undefined
        ? clampFollowTrustRed(query.followTrustRed, followTrustThreshold)
        : clampFollowTrustRed(storedBand.red, followTrustThreshold)
    const resolved: TrustQuery = {
      ...query,
      bounds: { ...query.bounds, maxDepth },
      followTrustThreshold,
      followTrustRed,
    }
    // Only default-bounded "now" queries are memoized; callers that pass custom
    // bounds, format:path, or a pinned timestamp always get a fresh resolve.
    const canMemo =
      query.bounds === undefined &&
      query.now === undefined &&
      query.format !== 'path'
    return {
      resolved,
      memoKey: canMemo
        ? `${query.rootPubkey}|${query.subject.type}:${query.subject.value}|${query.context}|${maxDepth}|${followTrustRed}|${followTrustThreshold}|${query.format ?? 'default'}`
        : undefined,
    }
  }

  #memoizedTrustQuery(query: {
    rootPubkey: string
    subject: TrustSubject
    context: string
    now?: number
    bounds?: Partial<ResolveBounds>
    format?: 'default' | 'path'
    followTrustThreshold?: number
    followTrustRed?: number
  }): TrustQueryResult {
    const slot = this.#trustMemoSlot(query)
    if (slot.memoKey) {
      const cached = this.#trustMemo.get(slot.memoKey)
      if (cached) return cached
      const result = this.#timedTrustQuery(slot.resolved)
      this.#trustMemo.set(slot.memoKey, result)
      return result
    }
    return this.#timedTrustQuery(slot.resolved)
  }

  #timedTrustQuery(query: TrustQuery): TrustQueryResult {
    const started =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now()
    const result = this.#ctx.graphManager.query(query)
    const elapsedMs =
      (typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now()) - started
    this.#resolveTiming.record(elapsedMs, result)
    if (
      this.#wotAutoLowerEnabled() &&
      elapsedMs > WOT_RESOLVE_AUTO_LOWER_MS &&
      this.#wotMaxDegree() > WOT_MAX_DEGREE_MIN
    ) {
      void this.#setWotMaxDegree(this.#wotMaxDegree() - 1)
    }
    return result
  }

  #noteTrustBatchTiming(
    elapsedMs: number,
    results: readonly TrustQueryResult[],
  ): void {
    if (results.length === 0) return
    let sample = results[0]!
    for (const result of results) {
      if (result.connected && result.degree > sample.degree) sample = result
    }
    this.#resolveTiming.record(elapsedMs, sample)
    if (
      this.#wotAutoLowerEnabled() &&
      elapsedMs > WOT_RESOLVE_AUTO_LOWER_MS &&
      this.#wotMaxDegree() > WOT_MAX_DEGREE_MIN
    ) {
      void this.#setWotMaxDegree(this.#wotMaxDegree() - 1)
    }
  }

  async #getXIdentityDisplays(
    twitterIds: readonly string[],
  ): Promise<Record<string, XIdentityDisplay>> {
    const unique = [
      ...new Set(
        twitterIds.filter(
          (id): id is string =>
            typeof id === 'string' && isTwitterNumericId(id),
        ),
      ),
    ].slice(0, 50)
    const active = await this.#loadActiveXAccount()
    const signedIn = normalizeBoundTwitterId(active?.twitterId)
    const live =
      signedIn && active
        ? xIdentityDisplayFromLiveChrome({
            twitterId: signedIn,
            ...(active.displayName ? { displayName: active.displayName } : {}),
            ...(active.handle ? { handle: active.handle } : {}),
            ...(active.iconPath ? { iconPath: active.iconPath } : {}),
          })
        : undefined
    const displays: Record<string, XIdentityDisplay> = {}
    for (const twitterId of unique) {
      const fromGraph = this.#ctx.graphManager.identityDisplay(twitterId)
      const row = fromGraph
        ? undefined
        : await this.#ctx.repository.getXIdentity(twitterId)
      const fromRow = fromGraph ?? (row ? xIdentityDisplayFromRow(row) : undefined)
      const merged =
        signedIn === twitterId
          ? fillXIdentityDisplayGaps(live, fromRow)
          : fromRow
      if (merged) displays[twitterId] = merged
    }
    return this.#withDemoChainConfirmation(displays)
  }

  async #getXIdentityDisplaysForPubkeys(
    pubkeys: readonly string[],
  ): Promise<Record<string, XIdentityDisplay>> {
    const wanted = new Set<string>()
    for (const raw of pubkeys) {
      if (typeof raw !== 'string') continue
      const hex = raw.trim().toLowerCase()
      if (/^[0-9a-f]{64}$/.test(hex)) wanted.add(hex)
    }
    const displays: Record<string, XIdentityDisplay> = {}
    if (wanted.size === 0) return displays
    await this.#ctx.graphManager.ensureLoaded()
    for (const hex of wanted) {
      const twitterId =
        this.#ctx.graphManager.twitterIdForPubkey(hex) ??
        (await this.#ctx.repository.twitterIdForNpub(hex))
      if (!twitterId) continue
      const fromGraph = this.#ctx.graphManager.identityDisplay(twitterId)
      if (fromGraph) {
        displays[hex] = fromGraph
        continue
      }
      const row = await this.#ctx.repository.getXIdentity(twitterId)
      if (!row) continue
      displays[hex] = xIdentityDisplayFromRow(row)
    }
    const needed = [...wanted].filter(
      (hex) => !xIdentityDisplayHasChrome(displays[hex]),
    )
    if (needed.length > 0 && !vault.isLocked()) {
      const active = await this.#loadActiveXAccount()
      const signedIn = normalizeBoundTwitterId(active?.twitterId)
      for (const acct of vault.listAccounts()) {
        const hex = acct.pubkey.trim().toLowerCase()
        if (!wanted.has(hex) || xIdentityDisplayHasChrome(displays[hex])) {
          continue
        }
        const twitterId = preferredBoundTwitterId(acct, signedIn)
        if (!twitterId) continue
        const bound = await this.#getXIdentityDisplays([twitterId])
        const display = bound[twitterId]
        if (!display) continue
        displays[hex] =
          fillXIdentityDisplayGaps(displays[hex], display) ?? display
      }
    }
    return this.#withDemoChainConfirmation(
      await this.#fillSignedInXDisplayChrome(displays),
    )
  }

  #withDemoChainConfirmation(
    displays: Record<string, XIdentityDisplay>,
  ): Record<string, XIdentityDisplay> {
    if (this.#appMode() !== 'demo') return displays
    for (const [key, display] of Object.entries(displays)) {
      displays[key] = withDemoChainNostrConfirmed(display, true)
    }
    return displays
  }

  async #fillSignedInXDisplayChrome(
    displays: Record<string, XIdentityDisplay>,
  ): Promise<Record<string, XIdentityDisplay>> {
    const active = await this.#loadActiveXAccount()
    const signedIn = normalizeBoundTwitterId(active?.twitterId)
    if (!signedIn || !active) return displays
    const live = xIdentityDisplayFromLiveChrome({
      twitterId: signedIn,
      ...(active.displayName ? { displayName: active.displayName } : {}),
      ...(active.handle ? { handle: active.handle } : {}),
      ...(active.iconPath ? { iconPath: active.iconPath } : {}),
    })
    if (!live) return displays
    for (const hex of Object.keys(displays)) {
      if (displays[hex]?.twitterId !== signedIn) continue
      const merged = fillXIdentityDisplayGaps(live, displays[hex])
      if (merged) displays[hex] = merged
    }
    return displays
  }

  async #getOperatorXBindings(): Promise<OperatorXBindingRow[]> {
    const vaultIds: string[] = []
    const byTwitterAccount = new Map<
      string,
      { accountId: string; pubkey: string }
    >()
    if (!vault.isLocked()) {
      for (const acct of vault.listAccounts()) {
        for (const tid of boundTwitterIdsOf(acct)) {
          vaultIds.push(tid)
          byTwitterAccount.set(tid, { accountId: acct.id, pubkey: acct.pubkey })
        }
      }
    }
    const [syncResult, blobResult, active] = await Promise.all([
      readXNostrBindings().catch(() => undefined),
      readEasyBlobsMap().catch(() => undefined),
      this.#loadActiveXAccount(),
    ])
    const syncIds: string[] = syncResult
      ? Object.keys(syncResult.byTwitterId)
      : []
    const syncPubkeys = new Map<string, string>()
    if (syncResult) {
      for (const [tid, row] of Object.entries(syncResult.byTwitterId)) {
        if (row.pubkey) syncPubkeys.set(tid, row.pubkey)
      }
    }
    const blobIds: string[] = blobResult
      ? Object.entries(blobResult.byTwitterId)
          .filter(([, blob]) => !blob.deleted)
          .map(([tid]) => tid)
      : []
    const signedIn = normalizeBoundTwitterId(active?.twitterId)
    const twitterIds = collectOperatorKnownTwitterIds({
      vaultTwitterIds: vaultIds,
      syncTwitterIds: syncIds,
      blobTwitterIds: blobIds,
      signedInTwitterId: signedIn,
    })
    const identities =
      twitterIds.length > 0
        ? await this.#ctx.repository.getXIdentities(twitterIds)
        : new Map<string, XIdentityRecord>()
    const backupOk = await this.#masterBackupDone()
    const live =
      signedIn && active
        ? xIdentityDisplayFromLiveChrome({
            twitterId: signedIn,
            ...(active.displayName ? { displayName: active.displayName } : {}),
            ...(active.handle ? { handle: active.handle } : {}),
            ...(active.iconPath ? { iconPath: active.iconPath } : {}),
          })
        : undefined
    const rows: OperatorXBindingRow[] = []
    for (const twitterId of twitterIds) {
      const identity = identities.get(twitterId)
      const fromRow = identity ? xIdentityDisplayFromRow(identity) : undefined
      const display =
        signedIn === twitterId
          ? fillXIdentityDisplayGaps(live, fromRow)
          : fromRow
      const bound = byTwitterAccount.get(twitterId)
      const pubkey = bound?.pubkey || syncPubkeys.get(twitterId)
      const handle =
        display?.handle ||
        (signedIn === twitterId ? active?.handle : undefined)
      const displayName =
        display?.displayName ||
        (signedIn === twitterId ? active?.displayName : undefined)
      const iconPath =
        display?.iconPath ||
        (signedIn === twitterId ? active?.iconPath : undefined)
      const completeness = await this.#operatorBindingCompleteness(
        twitterId,
        pubkey,
        identity,
        backupOk,
      )
      rows.push({
        twitterId,
        ...(handle ? { handle } : {}),
        ...(displayName ? { displayName } : {}),
        ...(iconPath ? { iconPath } : {}),
        ...(identity?.bannerPath ? { bannerPath: identity.bannerPath } : {}),
        ...pickXVerifiedChrome(identity ?? display),
        ...(bound
          ? { accountId: bound.accountId, pubkey: bound.pubkey }
          : pubkey
            ? { pubkey }
            : {}),
        ...(signedIn === twitterId ? { signedIn: true } : {}),
        completeness,
      })
    }
    return rows
  }

  async #slotCreatedAt(
    pubkey: string,
    kind: number,
    d: string,
    local: boolean,
  ): Promise<number> {
    const addressKey = addressKeyForEvent(
      {
        id: '',
        pubkey,
        created_at: 0,
        kind,
        tags: [['d', d]],
        content: '',
        sig: '',
      },
      local ? { state: DEMO_EVENT_STATE } : {},
    )
    const current = await this.#ctx.repository.getEventByAddressKey(addressKey)
    return Math.max(
      Math.floor(this.#now() / 1_000),
      (current?.created_at ?? -1) + 1,
    )
  }

  async #hasSelfBind(twitterId: string, pubkey: string): Promise<boolean> {
    const subject = `user:id:${twitterId}`
    const events = await this.#ctx.repository.getEventsByKind(BINDING_STATEMENT_KIND)
    const newest = new Map<string, (typeof events)[number]>()
    for (const event of events) {
      if (event.subject !== subject || event.scope !== 'x.com') continue
      if (event.pubkey !== pubkey) continue
      const current = newest.get(event.addressKey)
      if (!current || event.created_at >= current.created_at) {
        newest.set(event.addressKey, event)
      }
    }
    for (const event of newest.values()) {
      if (event.boundPubkey === pubkey) return true
    }
    return false
  }

  async #confirmedAvatarPubkey(twitterId: string): Promise<string | undefined> {
    const row = await this.#ctx.repository.getXIdentity(twitterId)
    const bio = pubkeyFromNpub(row?.xNpub)
    if (!bio) return undefined
    if (await this.#hasSelfBind(twitterId, bio)) return bio
    return undefined
  }

  async #publishSelfBind(
    twitterId: string,
    pubkey: string,
  ): Promise<void> {
    const viewer = this.#viewer()
    if (viewer.publish === 'forbidden') return
    const subject = `user:id:${twitterId}`
    const d = await buildKind32011D(subject, X_TRUST_SCOPE)
    const addressKey = addressKeyForEvent(
      {
        id: '',
        pubkey: viewer.pubkey,
        created_at: 0,
        kind: BINDING_STATEMENT_KIND,
        tags: [['d', d]],
        content: '',
        sig: '',
      },
      viewer.publish === 'local' ? { state: DEMO_EVENT_STATE } : {},
    )
    const current = await this.#ctx.repository.getEventByAddressKey(addressKey)
    if (current?.boundPubkey === pubkey || (pubkey === '' && current && !current.boundPubkey)) {
      return
    }
    const createdAt = Math.max(
      Math.floor(this.#now() / 1_000),
      (current?.created_at ?? -1) + 1,
    )
    const template = await buildKind32011Event({
      subject,
      scope: X_TRUST_SCOPE,
      pubkey,
      createdAt,
    })
    const event = this.#assembleViewerEvent(template, viewer)
    await this.#commitAddressableEvent(event, viewer.publish)
  }

  async #operatorBindingCompleteness(
    twitterId: string,
    pubkey: string | undefined,
    identity?: XIdentityRecord,
    backupOk?: boolean,
  ): Promise<OperatorBindingCompleteness> {
    if (!pubkey) return UNBOUND_COMPLETENESS
    const boundNpub = npubFromPubkey(pubkey)
    const row = identity ?? (await this.#ctx.repository.getXIdentity(twitterId))
    const backup = backupOk ?? (await this.#masterBackupDone())
    const selfBindOk = await this.#hasSelfBind(twitterId, pubkey)
    return resolveOperatorBindingCompleteness({
      bound: true,
      boundNpub,
      xNpub: row?.xNpub,
      selfBindOk,
      backupOk: backup,
    })
  }

  /**
   * After bind/unbind: drop leftover setup stamps, restamp from the current
   * X ID ↔ bound Nostr pair, and refresh avatar / toolbar / panel session.
   */
  async #refreshOperatorBinding(twitterId: string): Promise<void> {
    const tid = normalizeBoundTwitterId(twitterId)
    if (!tid) return
    const pubkey = this.#boundPubkeyForTwitterId(tid)
    const identity = await this.#ctx.repository.getXIdentity(tid)
    if (pubkey) {
      await this.#alignOperatorBindingStamps(tid, pubkey, identity)
      try {
        await this.#followXBoundNostrAccount(tid)
      } catch {
        /* activation is best-effort; bind already persisted */
      }
    } else {
      await this.#applyModeActionChrome(this.#appMode())
    }
    this.#publishStateChange('identity', {
      twitterId: tid,
      state: identity?.state ?? 'unverified',
      handle: identity?.handle ?? '',
      statusChanged: false,
      ...(identity?.proofSource ? { proofSource: identity.proofSource } : {}),
    })
    requestPanelSessionRecompute()
  }

  #boundPubkeyForTwitterId(twitterId: string): string | undefined {
    if (vault.isLocked()) return undefined
    return findAccountByBoundTwitterId(
      vault.listAccounts().map((account) => toBoundAccountView(account)),
      twitterId,
    )?.pubkey
  }

  async #alignOperatorBindingStamps(
    twitterId: string,
    pubkey: string,
    identity: XIdentityRecord | undefined,
  ): Promise<void> {
    const completeness = await this.#operatorBindingCompleteness(
      twitterId,
      pubkey,
      identity,
    )
    const bioPatch = completeness.bioOk
      ? { bioUpdated: true as const, clearBioMismatch: true as const }
      : completeness.bioMismatch && identity?.xNpub
        ? {
            clearBioUpdated: true as const,
            bioMismatchNpub: identity.xNpub,
          }
        : {
            clearBioUpdated: true as const,
            clearBioMismatch: true as const,
          }
    const nip39Patch = completeness.selfBindOk
      ? { publishedBinding: true as const }
      : { clearPublishedBinding: true as const }
    await this.#markXBindingSetup({
      twitterId,
      pubkey,
      ...bioPatch,
      ...nip39Patch,
    })
  }

  async #masterBackupDone(): Promise<boolean> {
    try {
      const stored = await chrome.storage.local.get(MASTER_BACKUP_DONE_KEY)
      return stored[MASTER_BACKUP_DONE_KEY] === true
    } catch {
      return false
    }
  }

  async #markMasterBackupDone(): Promise<{ ok: true }> {
    await chrome.storage.local.set({ [MASTER_BACKUP_DONE_KEY]: true })
    await this.#applyModeActionChrome(this.#appMode())
    return { ok: true }
  }

  async #getXPostDisplays(
    postIds: readonly string[],
  ): Promise<Record<string, XPostDisplay>> {
    const unique = [
      ...new Set(
        postIds.filter(
          (id): id is string =>
            typeof id === 'string' && isTwitterNumericId(id),
        ),
      ),
    ].slice(0, 50)
    const displays: Record<string, XPostDisplay> = {}
    for (const postId of unique) {
      const fromGraph = this.#ctx.graphManager.postDisplay(postId)
      if (fromGraph) {
        displays[postId] = fromGraph
        continue
      }
      const row = await this.#ctx.repository.getXPost(postId)
      if (!row) continue
      displays[postId] = {
        ...(row.headline ? { headline: row.headline } : {}),
        ...(row.authorHandle ? { authorHandle: row.authorHandle } : {}),
        ...(row.authorTwitterId
          ? { authorTwitterId: row.authorTwitterId }
          : {}),
        ...(row.role ? { role: row.role } : {}),
      }
    }
    return displays
  }

  async #getXIdentity(
    twitterId: string,
  ): Promise<{ identity: XIdentityRecord } | undefined> {
    if (!isTwitterNumericId(twitterId)) {
      throw new Error('Invalid X account ID')
    }
    const identity = await this.#ctx.repository.getXIdentity(twitterId)
    if (!identity) return undefined
    const active = await this.#loadActiveXAccount()
    return {
      identity: overlayLiveXChromeOnIdentity(identity, {
        twitterId: active?.twitterId,
        ...(active?.displayName ? { displayName: active.displayName } : {}),
        ...(active?.handle ? { handle: active.handle } : {}),
        ...(active?.iconPath ? { iconPath: active.iconPath } : {}),
      }),
    }
  }

  async #checkXProof(
    handle: string,
    twitterId: string,
    options: {
      queryRelays: boolean
      forceRescan?: boolean
    },
  ): Promise<XProofCheckResult> {
    const destination = normalizeProofDestination(handle, twitterId)
    let pubkey: string
    let npub: string
    try {
      pubkey = this.#requireLiveOperatorPubkey()
      npub = nip19.npubEncode(pubkey)
    } catch (error) {
      return {
        status: 'missing_account',
        reason:
          error instanceof Error ? error.message : 'Nostr identity unavailable',
      }
    }
    const proofText = generateNip39ProofText(npub)

    // Always refresh derived status from current columns before reading.
    await this.#syncXIdentityStatus(destination.twitterId)

    // 1) xIdentity is the durable Nostr↔X binding lookup.
    const fromIdentity = await this.#verifiedProofFromLocalIdentity(
      pubkey,
      destination,
      npub,
    )
    if (fromIdentity && !options.forceRescan) return fromIdentity

    // 2) Latest kind 10011 for this Nostr key (local, then optional relay refresh)
    //    narrows which X account is currently claimed — it is not the binding store.
    let current = await this.#currentNip39Event(pubkey)
    let decision = await decideAlreadyProven(
      {
        expectedPubkey: pubkey,
        expectedTwitterId: destination.twitterId,
        currentEvent: current,
      },
      this.#proofDependencies(),
    )
    if (
      decision.decision === 'already_proven' &&
      decision.verification.state === 'verified' &&
      current
    ) {
      if (await this.#recordVerifiedIdentity(decision.verification)) {
        return {
          status: 'verified',
          handle: decision.verification.handle,
          twitterId: decision.verification.twitterId,
          ...(decision.verification.proofPostId
            ? { proofPostId: decision.verification.proofPostId }
            : {}),
          npub,
          source: 'local-event',
        }
      }
    }

    if (options.queryRelays) {
      await this.#refreshNip39FromRelays(pubkey)
      current = await this.#currentNip39Event(pubkey)
      decision = await decideAlreadyProven(
        {
          expectedPubkey: pubkey,
          expectedTwitterId: destination.twitterId,
          currentEvent: current,
        },
        this.#proofDependencies(),
      )
      if (
        decision.decision === 'already_proven' &&
        decision.verification.state === 'verified' &&
        current
      ) {
        if (
          await this.#recordVerifiedIdentity(decision.verification)
        ) {
          return {
            status: 'verified',
            handle: decision.verification.handle,
            twitterId: decision.verification.twitterId,
            ...(decision.verification.proofPostId
              ? { proofPostId: decision.verification.proofPostId }
              : {}),
            npub,
            source: 'relay',
          }
        }
      }
    }

    // Latest 10011 no longer claims this X id — drop stale nip39 columns for it.
    if (current && decision.decision === 'needs_proof') {
      await this.#reconcileNip39Winner(pubkey, current)
    }

    const existing = await this.#ctx.repository.getXIdentity(destination.twitterId)
    const missingPostProof = !existing?.postId || !existing.postNpub

    if (
      decision.decision === 'pending' &&
      !options.forceRescan &&
      !missingPostProof
    ) {
      return {
        status: 'pending',
        handle: destination.handle,
        twitterId: destination.twitterId,
        npub,
        proofText,
        reason:
          decision.verification.state === 'pending'
            ? decision.verification.reason
            : 'pending',
      }
    }

    // 3) Durable local X-proof side is self-sufficient — a matching kind 10011
    //    is not required. Post proofs arrive only from passive timeline
    //    observation, never from an extension-started X search.
    if (
      !options.forceRescan &&
      existing?.postId &&
      existing.postNpub?.toLowerCase() === npub.toLowerCase() &&
      isTwitterNumericId(existing.postId)
    ) {
      return {
        status: 'verified',
        handle: destination.handle,
        twitterId: destination.twitterId,
        proofPostId: existing.postId,
        npub,
        source: 'local-identity',
      }
    }

    // Fall back to any durable local X-proof.
    if (
      existing?.postId &&
      existing.postNpub?.toLowerCase() === npub.toLowerCase() &&
      isTwitterNumericId(existing.postId)
    ) {
      return {
        status: 'verified',
        handle: destination.handle,
        twitterId: destination.twitterId,
        proofPostId: existing.postId,
        npub,
        source: 'local-identity',
      }
    }

    if (decision.decision === 'pending') {
      return {
        status: 'pending',
        handle: destination.handle,
        twitterId: destination.twitterId,
        npub,
        proofText,
        reason:
          decision.verification.state === 'pending'
            ? decision.verification.reason
            : 'pending',
      }
    }

    return {
      status: 'not_found',
      handle: destination.handle,
      twitterId: destination.twitterId,
      npub,
      proofText,
    }
  }

  async #verifiedProofFromLocalIdentity(
    pubkey: string,
    destination: { handle: string; twitterId: string },
    npub: string,
  ): Promise<Extract<XProofCheckResult, { status: 'verified' }> | undefined> {
    const identity = await this.#ctx.repository.getXIdentity(destination.twitterId)
    if (
      identity?.state !== 'verified' ||
      typeof identity.postId !== 'string' ||
      !isTwitterNumericId(identity.postId)
    ) {
      return undefined
    }
    const boundPubkey = pubkeyFromNpub(identity.postNpub)
    if (!boundPubkey || boundPubkey !== pubkey.toLowerCase()) {
      return undefined
    }

    return {
      status: 'verified',
      handle: destination.handle,
      twitterId: destination.twitterId,
      proofPostId: identity.postId,
      npub,
      source: 'local-identity',
    }
  }

  async #refreshNip39FromRelays(pubkey: string): Promise<void> {
    if (this.#appMode() !== 'production') return
    const controller = new AbortController()
    const timer = setTimeout(
      () => controller.abort(),
      this.#nip39RelayRefreshMs,
    )
    try {
      const relayEvents = await this.#relay.queryEvents(
        this.#settings.relays,
        {
          kinds: [NIP39_EVENT_KIND],
          authors: [pubkey],
          limit: MAX_NIP39_EVENTS,
        },
        controller.signal,
      )
      for (const relayEvent of relayEvents) {
        await this.#ingestSupportedEvent(relayEvent)
      }
    } catch {
      // SimplePoolAdapter already records socket/query failures in IndexedDB.
    } finally {
      clearTimeout(timer)
    }
  }

  async #readTwidTwitterIdFromCookies(): Promise<string | undefined> {
    try {
      const cookie = await chrome.cookies.get({
        url: 'https://x.com/',
        name: 'twid',
      })
      const fromX = cookie?.value
        ? twitterIdFromTwidCookie(cookie.value)
        : undefined
      if (fromX) return fromX
      const twitter = await chrome.cookies.get({
        url: 'https://twitter.com/',
        name: 'twid',
      })
      return twitter?.value
        ? twitterIdFromTwidCookie(twitter.value)
        : undefined
    } catch {
      return undefined
    }
  }

  async #ensureActiveXAccount(): Promise<
    | { status: 'ready'; account: ActiveXAccountReport }
    | { status: 'missing'; reason: string; handle?: string }
  > {
    const focused = await hydrateFocusedProductTab()
    if (focused.kind !== 'ok' || !focused.isX) {
      return {
        status: 'missing',
        reason: 'Open x.com while signed in so Attention can detect your account',
      }
    }
    const now = this.#now()
    const registry = await loadActiveXTabRegistry(now)
    const captured = observationForTab(registry, focused.tabId)
    const capturedEpoch = captured?.navigationEpoch ?? 0
    const capturedTabId = focused.tabId

    const fromTab = await this.#refreshActiveXAccountFromTab(focused.tabId)
    const live = await loadActiveXTabRegistry(this.#now())
    const liveEpoch = observationForTab(live, capturedTabId)?.navigationEpoch
    if (
      liveEpoch !== undefined &&
      liveEpoch !== capturedEpoch
    ) {
      const current = observationForTab(live, capturedTabId)
      if (current?.status === 'identified' && current.account?.twitterId) {
        return { status: 'ready', account: structuredClone(current.account) }
      }
      // SPA / complete bumps the epoch without identifying — keep resolving
      // from the tab, twid cookie, and xIdentities instead of aborting.
    }

    const stored = await this.#loadActiveXAccount()
    const fromCookie = await this.#readTwidTwitterIdFromCookies()

    let handle = fromTab?.handle ?? stored?.handle
    let twitterId =
      fromTab?.twitterId && isTwitterNumericId(fromTab.twitterId)
        ? fromTab.twitterId
        : fromCookie && isTwitterNumericId(fromCookie)
          ? fromCookie
          : stored?.twitterId &&
              isTwitterNumericId(stored.twitterId) &&
              (!handle || stored.handle === handle)
            ? stored.twitterId
            : undefined

    if (!twitterId) {
      const again = await this.#refreshActiveXAccountFromTab(capturedTabId)
      if (again?.twitterId && isTwitterNumericId(again.twitterId)) {
        twitterId = again.twitterId
        if (!handle && again.handle) handle = again.handle
      }
    }
    if (!twitterId) {
      const cookieAgain = await this.#readTwidTwitterIdFromCookies()
      if (cookieAgain && isTwitterNumericId(cookieAgain)) {
        twitterId = cookieAgain
      }
    }

    if (!handle && twitterId) {
      try {
        const row = await this.#ctx.repository.getXIdentity(twitterId)
        if (typeof row?.handle === 'string' && row.handle.trim()) {
          handle = row.handle.trim().replace(/^@/, '').toLowerCase()
        }
      } catch {
        /* identity row optional */
      }
    }

    if (!twitterId && !handle) {
      return {
        status: 'missing',
        reason: 'Open x.com while signed in so Attention can detect your account',
      }
    }

    if (!twitterId) {
      return {
        status: 'missing',
        reason: 'Waiting for X numeric account ID',
        handle,
      }
    }

    const reported = await this.#reportActiveXAccount(
      {
        handle: handle ?? '',
        twitterId,
        detectedAt: this.#now(),
        ...(fromTab?.displayName ? { displayName: fromTab.displayName } : {}),
        ...(fromTab?.iconPath ? { iconPath: fromTab.iconPath } : {}),
      },
      { tabId: capturedTabId, windowId: focused.windowId },
    )
    const after = await loadActiveXTabRegistry(this.#now())
    if (
      (observationForTab(after, capturedTabId)?.navigationEpoch ?? capturedEpoch) !==
      capturedEpoch
    ) {
      const current = observationForTab(after, capturedTabId)
      if (current?.status === 'identified' && current.account?.twitterId) {
        return { status: 'ready', account: structuredClone(current.account) }
      }
    }
    if (!reported?.twitterId) {
      return {
        status: 'missing',
        reason: 'Waiting for X numeric account ID',
        handle,
      }
    }

    return { status: 'ready', account: reported }
  }

  #isXProductTabUrl(url: string | undefined): boolean {
    if (!url) return false
    try {
      const host = new URL(url).hostname.replace(/^www\./i, '').toLowerCase()
      return host === 'x.com' || host === 'twitter.com'
    } catch {
      return false
    }
  }

  async #openXProfileEdit(
    tabId: unknown,
    handle: string,
  ): Promise<OpenXProfileEditResult> {
    if (typeof tabId !== 'number' || !Number.isInteger(tabId) || tabId <= 0) {
      throw new Error('Invalid tab')
    }
    try {
      const tab = await chrome.tabs.get(tabId)
      if (!this.#isXProductTabUrl(tab.url)) {
        return { status: 'not-found' }
      }
    } catch {
      return { status: 'not-found' }
    }
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const res = (await chrome.tabs.sendMessage(tabId, {
          type: 'OPEN_X_PROFILE_EDIT',
          handle,
        })) as { status?: string } | undefined
        if (
          res?.status === 'opened' ||
          res?.status === 'already-open' ||
          res?.status === 'not-found'
        ) {
          return { status: res.status }
        }
        return { status: 'not-found' }
      } catch {
        if (attempt === 4) return { status: 'not-found' }
        await new Promise((resolve) => {
          setTimeout(resolve, 400)
        })
      }
    }
    return { status: 'not-found' }
  }

  /**
   * User kick: read the saved UserDescription on the focused X tab and ingest
   * it through the same bio-candidate path as the profile observer.
   */
  async #ingestSavedXBio(
    handle: string,
    twitterId: string,
  ): Promise<IngestSavedXBioResult> {
    const destination = normalizeProofDestination(handle, twitterId)
    let tabMatch = false
    try {
      let active = await this.#loadActiveXAccount()
      if (!accountsMatch(active, destination)) {
        active = await this.#refreshActiveXAccountFromTab()
      }
      tabMatch = accountsMatch(active, destination)
    } catch {
      tabMatch = false
    }
    if (!tabMatch) return { bioRead: false, tabMatch: false }

    const tab = await this.#findXProductTab()
    const tabId = tab?.id
    if (typeof tabId !== 'number') return { bioRead: false, tabMatch: true }

    let bio: string | undefined
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const res = (await chrome.tabs.sendMessage(tabId, {
          type: 'READ_ACTIVE_X_BIO',
          savedBioOnly: true,
        })) as { found?: boolean; bio?: string } | undefined
        if (res?.found === true && typeof res.bio === 'string') {
          bio = res.bio
          break
        }
      } catch {
        /* content script may not be ready */
      }
      if (attempt === 4) return { bioRead: false, tabMatch: true }
      await new Promise((resolve) => {
        setTimeout(resolve, 400)
      })
    }
    if (bio === undefined) return { bioRead: false, tabMatch: true }

    const classified = classifyBioNpubs(bio)
    await this.#ingestXBioCandidates([
      {
        twitterId: destination.twitterId,
        handle: destination.handle,
        npubCount: classified.npubCount,
        ...(classified.npub ? { npub: classified.npub } : {}),
        observedAt: this.#now(),
      },
    ])
    return { bioRead: true, tabMatch: true }
  }

  async #findXProductTab(): Promise<chrome.tabs.Tab | undefined> {
    // Prefer lastFocusedWindow: when the popup is open, currentWindow can be the
    // popup itself and miss the user's X tab.
    const focusedActive = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true,
    })
    if (focusedActive[0] && this.#isXProductTabUrl(focusedActive[0].url)) {
      return focusedActive[0]
    }

    const currentActive = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    })
    if (currentActive[0] && this.#isXProductTabUrl(currentActive[0].url)) {
      return currentActive[0]
    }

    const inFocused = await chrome.tabs.query({ lastFocusedWindow: true })
    const focusedLocal = inFocused.find((tab) =>
      this.#isXProductTabUrl(tab.url),
    )
    if (focusedLocal) return focusedLocal

    const inWindow = await chrome.tabs.query({ currentWindow: true })
    const local = inWindow.find((tab) => this.#isXProductTabUrl(tab.url))
    if (local) return local

    const all = await chrome.tabs.query({
      url: [
        'https://x.com/*',
        'https://www.x.com/*',
        'https://twitter.com/*',
        'https://www.twitter.com/*',
      ],
    })
    return all.find((tab) => tab.active) ?? all[0]
  }

  /**
   * Resolve handle + twitterId for proof / suggest RPCs. Prefer the caller
   * handle; otherwise use `xIdentities.handle` for this twitterId.
   */
  async #resolveProofDestination(
    handle: string | undefined,
    twitterId: string,
  ): Promise<{ handle: string; twitterId: string }> {
    const tid = requireString(twitterId, 'X account ID', 24)
    if (!isTwitterNumericId(tid)) throw new Error('Invalid X account ID')
    const fromCaller =
      typeof handle === 'string' ? normalizeObservedHandle(handle) : undefined
    if (fromCaller) {
      return normalizeProofDestination(fromCaller, tid)
    }
    const identity = await this.#ctx.repository.getXIdentity(tid)
    const fromRow =
      typeof identity?.handle === 'string'
        ? normalizeObservedHandle(identity.handle)
        : undefined
    if (fromRow) {
      return normalizeProofDestination(fromRow, tid)
    }
    const active = this.#activeXAccount
    if (
      active?.twitterId === tid &&
      typeof active.handle === 'string'
    ) {
      const fromActive = normalizeObservedHandle(active.handle)
      if (fromActive) return normalizeProofDestination(fromActive, tid)
    }
    throw new Error(
      'X handle unknown for this account. Open that X profile once, then try again.',
    )
  }

  async #prepareXBioEdit(
    handle: string,
    twitterId: string,
    confirmReplace: boolean,
    removeNpub = false,
    savedBioOnly = false,
  ): Promise<XBioEditPreview> {
    const destination = normalizeProofDestination(handle, twitterId)
    let pubkey: string | undefined
    if (!vault.isLocked()) {
      const accounts = vault.listAccounts()
      const acct = accounts.find((a) =>
        accountIsBoundTo(a, destination.twitterId),
      )
      if (acct) pubkey = acct.pubkey
    }
    if (!pubkey) {
      try {
        pubkey = this.#requireLiveOperatorPubkey()
      } catch {
        throw new Error('Unlock the vault to prepare an X bio suggestion')
      }
    }
    const npub = nip19.npubEncode(pubkey)
    const identity = await this.#ctx.repository.getXIdentity(destination.twitterId)
    const storedBioNpub =
      typeof identity?.xNpub === 'string' ? identity.xNpub : undefined

    let tabMatch = false
    try {
      let active = await this.#loadActiveXAccount()
      if (!accountsMatch(active, destination)) {
        active = await this.#refreshActiveXAccountFromTab()
      }
      tabMatch = accountsMatch(active, destination)
    } catch {
      tabMatch = false
    }

    let liveBio: string | undefined
    let bioRead = false
    if (tabMatch) {
      const tab = await this.#findXProductTab()
      if (tab?.id) {
        try {
          const res = (await chrome.tabs.sendMessage(tab.id, {
            type: 'READ_ACTIVE_X_BIO',
            ...(savedBioOnly ? { savedBioOnly: true } : {}),
          })) as { found?: boolean; bio?: string } | undefined
          if (res?.found === true && typeof res.bio === 'string') {
            liveBio = res.bio
            bioRead = true
          }
        } catch {
          /* content script may not be ready */
        }
      }
    }

    let mismatchNpub: string | undefined
    if (!vault.isLocked()) {
      const accounts = vault.listAccounts()
      const acct = accounts.find((a) =>
        accountIsBoundTo(a, destination.twitterId),
      )
      const full = acct ? vault.getAccountById(acct.id) : null
      if (
        typeof full?.bioMismatchNpub === 'string' &&
        full.bioMismatchNpub.startsWith('npub1')
      ) {
        mismatchNpub = full.bioMismatchNpub
      }
    }
    const conflictNpub =
      mismatchNpub ??
      (storedBioNpub && storedBioNpub.toLowerCase() !== npub.toLowerCase()
        ? storedBioNpub
        : undefined)
    const currentBio =
      liveBio !== undefined
        ? liveBio
        : conflictNpub && !removeNpub
          ? conflictNpub
          : ''
    const suggested = buildSuggestedXBio({
      currentBio,
      activeNpub: npub,
      ...(storedBioNpub ? { storedBioNpub } : {}),
      confirmReplace,
      removeNpub,
    })
    return {
      ...suggested,
      handle: destination.handle,
      twitterId: destination.twitterId,
      bioRead,
      tabMatch,
      editProfileUrl: X_EDIT_PROFILE_URL,
    }
  }

  /**
   * Persist Bio-updated / Published Binding flags on vault (local) + Sync.
   * Suggest strip reads these instead of probing X or relays.
   */
  async #markXBindingSetup(input: {
    twitterId: string
    pubkey: string
    bioUpdated?: boolean
    publishedBinding?: boolean
    clearBioUpdated?: boolean
    clearPublishedBinding?: boolean
    bioMismatchNpub?: string | null
    clearBioMismatch?: boolean
  }): Promise<void> {
    const tid = normalizeBoundTwitterId(input.twitterId)
    if (!tid) return
    const pubkey = input.pubkey.toLowerCase()
    if (!/^[0-9a-f]{64}$/.test(pubkey)) return
    const now = this.#now()
    const mismatchValue = input.clearBioMismatch
      ? null
      : input.bioMismatchNpub !== undefined
        ? input.bioMismatchNpub
        : undefined
    if (!vault.isLocked()) {
      const accounts = vault.listAccounts()
      const acct = accounts.find(
        (a) =>
          a.pubkey.toLowerCase() === pubkey &&
          accountIsBoundTo(a, tid),
      )
      if (acct) {
        try {
          const patch: {
            twitterId?: string
            bioUpdatedAt?: number | null
            publishedBindingAt?: number | null
            bioMismatchNpub?: string | null
          } = { twitterId: tid }
          if (input.clearBioUpdated) patch.bioUpdatedAt = null
          else if (input.bioUpdated) {
            patch.bioUpdatedAt = now
            patch.bioMismatchNpub = null
          }
          if (input.clearPublishedBinding) patch.publishedBindingAt = null
          else if (input.publishedBinding) patch.publishedBindingAt = now
          if (mismatchValue !== undefined) {
            patch.bioMismatchNpub = mismatchValue
          }
          if (Object.keys(patch).length > 0) {
            await vault.setAccountBindingSetup(acct.id, patch)
          }
        } catch {
          /* locked race */
        }
      }
    }
    try {
      await patchXNostrBindingSetup({
        twitterId: tid,
        pubkey,
        ...(input.clearBioUpdated
          ? { bioUpdatedAt: null }
          : input.bioUpdated
            ? { bioUpdatedAt: now }
            : {}),
        ...(input.clearPublishedBinding
          ? { publishedBindingAt: null }
          : input.publishedBinding
            ? { publishedBindingAt: now }
            : {}),
        ...(mismatchValue !== undefined
          ? { bioMismatchNpub: mismatchValue }
          : input.bioUpdated
            ? { bioMismatchNpub: null }
            : {}),
      })
    } catch {
      /* Sync optional */
    }
    await this.#applyModeActionChrome(this.#appMode())
  }

  async #getXIdentitySuggestFlags(
    handle: string | undefined,
    twitterId: string,
  ): Promise<XIdentitySuggestFlags> {
    const tid = requireString(twitterId, 'X account ID', 24)
    if (!isTwitterNumericId(tid)) throw new Error('Invalid X account ID')

    let resolvedHandle: string | undefined
    try {
      const destination = await this.#resolveProofDestination(handle, twitterId)
      resolvedHandle = destination.handle
    } catch {
      /* Handle may be unknown until the profile is observed once. */
    }

    let pubkey: string | undefined

    // Prefer the vault account bound to this twitterId.
    if (!vault.isLocked()) {
      const accounts = vault.listAccounts()
      const acct = accounts.find((a) => accountIsBoundTo(a, tid))
      if (acct) pubkey = acct.pubkey
    }

    if (!pubkey) {
      try {
        const activePubkey = this.#requireLiveOperatorPubkey()
        if (!vault.isLocked()) {
          const accounts = vault.listAccounts()
          const activeBound = accounts.find(
            (a) =>
              a.pubkey.toLowerCase() === activePubkey.toLowerCase() &&
              accountIsBoundTo(a, tid),
          )
          if (activeBound) pubkey = activePubkey
        } else {
          pubkey = activePubkey
        }
      } catch {
        /* Vault locked / no active signer */
      }
    }

    try {
      const sync = await readXNostrBindings()
      const row = sync.byTwitterId[tid]
      if (row && !pubkey) pubkey = row.pubkey
    } catch {
      /* Sync optional */
    }

    if (!pubkey) {
      return {
        hasBioNpubForActive: false,
        hasMatching10011ForActive: false,
        bioNpubMismatch: false,
        ...(resolvedHandle ? { resolvedHandle } : {}),
      }
    }

    const completeness = await this.#operatorBindingCompleteness(tid, pubkey)
    const identity = await this.#ctx.repository.getXIdentity(tid)
    const otherBioNpub =
      completeness.bioMismatch && identity?.xNpub
        ? identity.xNpub
        : undefined
    if (completeness.selfBindOk) {
      void this.#markXBindingSetup({
        twitterId: tid,
        pubkey,
        publishedBinding: true,
      })
    }
    return {
      hasBioNpubForActive: completeness.bioOk,
      hasMatching10011ForActive: completeness.selfBindOk,
      bioNpubMismatch: completeness.bioMismatch,
      ...(otherBioNpub ? { otherBioNpub } : {}),
      ...(resolvedHandle ? { resolvedHandle } : {}),
    }
  }

  /**
   * Publish kind 10011 claiming this X account from the bound Nostr key.
   * Bio is independent (a public npub hint, not proof) and is not required.
   * This flow never needs or creates an X post.
   */
  async #publishXBinding(
    handle: string | undefined,
    twitterId: string,
    force = false,
  ): Promise<XBindingPublishResult> {
    const destination = await this.#resolveProofDestination(handle, twitterId)
    await this.#requireMatchingActiveAccount(destination)
    this.#assertActiveNostrBoundToX()

    const pubkey = this.#requireLiveOperatorPubkey()
    const npub = nip19.npubEncode(pubkey)

    // Local 10011 slot only — do not relay-first for Published Binding state.
    const current = await this.#currentNip39Event(pubkey)
    const existingClaim = current
      ? inspectExistingTwitterTags(current.tags).claim
      : undefined
    if (
      !force &&
      existingClaim?.twitterId === destination.twitterId
    ) {
      await this.#markXBindingSetup({
        twitterId: destination.twitterId,
        pubkey,
        publishedBinding: true,
      })
      return {
        status: 'already_published',
        ...(existingClaim.proofPostId
          ? { proofPostId: existingClaim.proofPostId }
          : {}),
        npub,
        handle: destination.handle,
        twitterId: destination.twitterId,
      }
    }

    const existing = await this.#currentNip39Event(pubkey)
    const published = await this.#signPersistAndPublishXIdentity({
      handle: destination.handle,
      twitterId: destination.twitterId,
      existing,
      flush: true,
      npub,
      verifyProofPost: false,
    })

    return {
      status: 'published',
      eventId: published.eventId,
      npub,
      handle: destination.handle,
      twitterId: destination.twitterId,
      ...(published.deliveryStatus
        ? { deliveryStatus: published.deliveryStatus }
        : {}),
    }
  }

  async #clearXIdentitySides(
    twitterId: string,
    sides: { bio: boolean; post: boolean; selfBind: boolean },
  ): Promise<{ cleared: { bio: boolean; post: boolean; selfBind: boolean } }> {
    const tid = requireString(twitterId, 'X account ID', 24)
    if (!isTwitterNumericId(tid)) throw new Error('Invalid X account ID')
    const now = this.#now()
    let bio = false
    let post = false
    let selfBind = false
    if (sides.bio) {
      bio = await this.#ctx.repository.clearBioSide(tid, now)
      try {
        const pubkey = this.#requireLiveOperatorPubkey()
        await this.#markXBindingSetup({
          twitterId: tid,
          pubkey,
          clearBioUpdated: true,
          clearBioMismatch: true,
        })
      } catch {
        /* vault locked / unbound */
      }
    }
    if (sides.post) {
      post = await this.#ctx.repository.clearPostSide(tid, now)
    }
    if (sides.selfBind) {
      try {
        await this.#publishSelfBind(tid, '')
        selfBind = true
      } catch {
        selfBind = false
      }
    }
    await this.#syncXIdentityStatus(tid)
    return { cleared: { bio, post, selfBind } }
  }

  async #onActiveXTabRemoved(tabId: number): Promise<void> {
    const now = this.#now()
    const registry = await loadActiveXTabRegistry(now)
    const next = removeActiveXTabObservation(registry, tabId)
    await saveActiveXTabRegistry(next)
    const focused = getCachedFocusedProductTab()
    if (focused?.kind === 'ok' && focused.tabId === tabId) {
      this.#activeXAccount = undefined
      void chrome.storage.session
        .remove(ACTIVE_X_ACCOUNT_SESSION_KEY)
        .catch(() => undefined)
    }
  }

  async #resolveReportTab(source?: {
    tabId?: number
    windowId?: number
  }): Promise<{ tabId: number; windowId: number } | null> {
    if (typeof source?.tabId === 'number') {
      return {
        tabId: source.tabId,
        windowId:
          typeof source.windowId === 'number' ? source.windowId : 0,
      }
    }
    const focused = await hydrateFocusedProductTab()
    if (focused.kind !== 'ok' || !focused.isX) return null
    return { tabId: focused.tabId, windowId: focused.windowId }
  }

  #isFocusedXTab(tabId: number): boolean {
    const focused = getCachedFocusedProductTab()
    return focused?.kind === 'ok' && focused.isX && focused.tabId === tabId
  }

  async #projectFocusedActiveXAccount(
    now: number,
  ): Promise<ActiveXAccountReport | undefined> {
    const focused = getCachedFocusedProductTab() ?? (await hydrateFocusedProductTab())
    if (focused.kind === 'ok' && !focused.isX) {
      this.#activeXAccount = undefined
      void chrome.storage.session
        .remove(ACTIVE_X_ACCOUNT_SESSION_KEY)
        .catch(() => undefined)
      return undefined
    }
    if (focused.kind !== 'ok' || !focused.isX) {
      return this.#activeXAccount
        ? structuredClone(this.#activeXAccount)
        : undefined
    }
    const registry = await loadActiveXTabRegistry(now)
    const observation = observationForTab(registry, focused.tabId)
    if (observation?.status === 'identified' && observation.account?.twitterId) {
      this.#activeXAccount = structuredClone(observation.account)
      void chrome.storage.session
        .set({ [ACTIVE_X_ACCOUNT_SESSION_KEY]: this.#activeXAccount })
        .catch(() => undefined)
      return structuredClone(this.#activeXAccount)
    }
    if (observation?.status === 'loggedOut') {
      this.#activeXAccount = undefined
      void chrome.storage.session
        .remove(ACTIVE_X_ACCOUNT_SESSION_KEY)
        .catch(() => undefined)
      return undefined
    }
    return this.#activeXAccount
      ? structuredClone(this.#activeXAccount)
      : undefined
  }

  async #reportActiveXAccount(
    account: ActiveXAccountReport | null,
    source?: { tabId?: number; windowId?: number },
  ): Promise<ActiveXAccountReport | null> {
    const tab = await this.#resolveReportTab(source)
    if (!tab) {
      if (account === null) return null
      return (await this.#projectFocusedActiveXAccount(this.#now())) ?? null
    }
    const now = this.#now()
    let registry = await loadActiveXTabRegistry(now)
    const previous = observationForTab(registry, tab.tabId)

    if (account === null) {
      const observation: ActiveXTabObservation = {
        tabId: tab.tabId,
        windowId: tab.windowId,
        status: 'loggedOut',
        observedAt: now,
        navigationEpoch: previous?.navigationEpoch ?? 0,
      }
      registry = upsertActiveXTabObservation(registry, observation, now)
      await saveActiveXTabRegistry(registry)
      if (this.#isFocusedXTab(tab.tabId)) {
        this.#activeXAccount = undefined
        void chrome.storage.session
          .remove(ACTIVE_X_ACCOUNT_SESSION_KEY)
          .catch(() => undefined)
      }
      return null
    }
    const rawHandle =
      typeof account.handle === 'string'
        ? account.handle.trim().replace(/^@/, '').toLowerCase()
        : ''
    if (rawHandle && !/^[a-z0-9_]{1,15}$/.test(rawHandle)) {
      throw new Error('Invalid active X handle')
    }
    const handle = rawHandle
    const incomingId =
      account.twitterId === undefined
        ? undefined
        : requireString(account.twitterId, 'X account ID', 24)
    if (incomingId !== undefined && !isTwitterNumericId(incomingId)) {
      throw new Error('Invalid active X account ID')
    }
    const previousAccount = previous?.account
    const twitterId =
      incomingId ??
      (previousAccount?.handle === handle &&
      previousAccount.twitterId &&
      isTwitterNumericId(previousAccount.twitterId)
        ? previousAccount.twitterId
        : undefined)

    const incomingDisplay =
      typeof account.displayName === 'string'
        ? normalizeXDisplayName(account.displayName)
        : undefined
    const incomingIcon =
      typeof account.iconPath === 'string'
        ? isXProfileIconPath(account.iconPath)
          ? account.iconPath
          : normalizeXProfileIconPath(account.iconPath)
        : undefined
    const displayName =
      incomingDisplay ??
      (previousAccount?.handle === handle
        ? previousAccount.displayName
        : undefined)
    const iconPath =
      incomingIcon ??
      (previousAccount?.handle === handle ? previousAccount.iconPath : undefined)

    const detectedAt = now
    const merged: ActiveXAccountReport = {
      handle,
      detectedAt,
      ...(twitterId ? { twitterId } : {}),
      ...(displayName ? { displayName } : {}),
      ...(iconPath ? { iconPath } : {}),
    }
    const observation: ActiveXTabObservation = {
      tabId: tab.tabId,
      windowId: tab.windowId,
      status: twitterId ? 'identified' : 'unknown',
      observedAt: now,
      navigationEpoch: previous?.navigationEpoch ?? 0,
      account: merged,
    }
    registry = upsertActiveXTabObservation(registry, observation, now)
    await saveActiveXTabRegistry(registry)

    const focused = this.#isFocusedXTab(tab.tabId)
    if (focused) {
      this.#activeXAccount = structuredClone(merged)
      void chrome.storage.session
        .set({ [ACTIVE_X_ACCOUNT_SESSION_KEY]: this.#activeXAccount })
        .catch(() => undefined)
    }

    if (twitterId && focused) {
      const existing = await this.#ctx.repository.getXIdentity(twitterId)
      const { record, dataChanged } = buildXIdentityFromObservation(existing, {
        twitterId,
        handle,
        observedAt: detectedAt,
        sourceOperation: 'active-account',
        ...(displayName ? { displayName } : {}),
        ...(iconPath ? { iconPath } : {}),
      })
      await this.#putXIdentity(record)
      if (existing === undefined) this.#enqueueDemoGrow(twitterId)
      if (dataChanged) {
        await this.#syncXIdentityStatus(twitterId)
        const latest =
          (await this.#ctx.repository.getXIdentity(twitterId)) ?? record
        this.#publishStateChange('identity', {
          twitterId: latest.twitterId,
          state: latest.state,
          handle: latest.handle,
          statusChanged: false,
          ...(latest.proofSource ? { proofSource: latest.proofSource } : {}),
        })
      }
      await this.#followXBoundNostrAccount(twitterId)
      await this.#adoptDemoRootTwitterId(twitterId)
    }

    return focused ? structuredClone(merged) : structuredClone(merged)
  }

  /**
   * Auto-select the vault Nostr account bound to this X id.
   * Does not silent auto-bind leftovers — UI shows needsNostrForX instead.
   */
  async #followXBoundNostrAccount(twitterId: string): Promise<void> {
    const tid = normalizeBoundTwitterId(twitterId)
    if (!tid) return
    if (vault.isLocked() || !(await vault.exists())) return

    const bound = findAccountByBoundTwitterId(
      vault.listAccounts().map((a) => toBoundAccountView(a)),
      tid,
    )
    if (!bound) return
    const currentId = vault.getActiveAccountId()
    if (currentId === bound.id) return

    await vault.setActiveAccount(bound.id)
    await chrome.storage.local.set({ activeAccountId: bound.id })
    if (bound.pubkey) {
      config.myPubkey = bound.pubkey
      await chrome.storage.sync.set({ myPubkey: bound.pubkey })
    }
    await this.#recomputeViewer()
    if (this.#appMode() !== 'demo') {
      await this.#projectTrust32009Identity()
    }
  }

  /** Require active Nostr to be bound to the signed-in X before X publishes. */
  #assertActiveNostrBoundToX(): void {
    const twitterId = normalizeBoundTwitterId(this.#activeXAccount?.twitterId)
    // No signed-in X session yet (tests / non-X): do not gate here.
    if (!twitterId) return
    const active = vault.getActiveAccount()
    if (!active) throw new Error('No active Nostr account')
    if (active.readOnly) {
      throw new Error(VIEWER_FORBIDDEN_ERROR)
    }
    if (!accountIsBoundTo(active, twitterId)) {
      throw new Error(
        'Active Nostr account is not bound to the signed-in X user',
      )
    }
  }

  async #loadActiveXAccount(): Promise<ActiveXAccountReport | undefined> {
    const projected = await this.#projectFocusedActiveXAccount(this.#now())
    if (projected) return projected

    const fromMemory = this.#activeXAccountFromCandidate(this.#activeXAccount)
    if (fromMemory) return structuredClone(fromMemory)

    try {
      const stored = await chrome.storage.session.get(
        ACTIVE_X_ACCOUNT_SESSION_KEY,
      )
      const candidate = stored[ACTIVE_X_ACCOUNT_SESSION_KEY]
      const restored = this.#activeXAccountFromCandidate(candidate)
      if (restored) {
        this.#activeXAccount = restored
        return structuredClone(restored)
      }
    } catch {
      /* session storage unavailable */
    }
    return undefined
  }

  #activeXAccountFromCandidate(
    value: unknown,
  ): ActiveXAccountReport | undefined {
    if (!value || typeof value !== 'object') return undefined
    const record = value as Partial<ActiveXAccountReport>
    if (typeof record.detectedAt !== 'number') {
      return undefined
    }
    if (this.#now() - record.detectedAt > ACTIVE_ACCOUNT_TTL_MS) {
      this.#activeXAccount = undefined
      void chrome.storage.session
        .remove(ACTIVE_X_ACCOUNT_SESSION_KEY)
        .catch(() => undefined)
      return undefined
    }
    const handle =
      typeof record.handle === 'string'
        ? normalizeObservedHandle(record.handle)
        : undefined
    const twitterId =
      typeof record.twitterId === 'string' && isTwitterNumericId(record.twitterId)
        ? record.twitterId
        : undefined
    if (!handle && !twitterId) return undefined
    const displayName =
      typeof record.displayName === 'string'
        ? normalizeXDisplayName(record.displayName)
        : undefined
    const iconPath =
      typeof record.iconPath === 'string'
        ? isXProfileIconPath(record.iconPath)
          ? record.iconPath
          : normalizeXProfileIconPath(record.iconPath)
        : undefined
    return {
      handle: handle ?? '',
      detectedAt: record.detectedAt,
      ...(twitterId ? { twitterId } : {}),
      ...(displayName ? { displayName } : {}),
      ...(iconPath ? { iconPath } : {}),
    }
  }

  async #refreshActiveXAccountFromTab(
    tabId?: number,
  ): Promise<ActiveXAccountReport | undefined> {
    try {
      const targetId =
        tabId ??
        (await (async () => {
          const focused = await hydrateFocusedProductTab()
          return focused.kind === 'ok' && focused.isX ? focused.tabId : undefined
        })())
      if (typeof targetId !== 'number') return undefined
      const tab = await chrome.tabs.get(targetId).catch(() => undefined)
      const response = (await chrome.tabs.sendMessage(targetId, {
        type: 'GET_ACTIVE_X_ACCOUNT',
      })) as { account?: ActiveXAccountReport | null } | undefined
      if (!response?.account?.handle) return undefined
      let account = response.account
      if (!account.twitterId || !isTwitterNumericId(account.twitterId)) {
        const fromCookie = await this.#readTwidTwitterIdFromCookies()
        if (fromCookie) {
          account = { ...account, twitterId: fromCookie }
        }
      }
      return (
        (await this.#reportActiveXAccount(account, {
          tabId: targetId,
          windowId: tab?.windowId,
        })) ?? undefined
      )
    } catch {
      return undefined
    }
  }

  async #requireMatchingActiveAccount(
    destination: ProofDestinationAccount,
  ): Promise<void> {
    let active = await this.#loadActiveXAccount()
    if (accountsMatch(active, destination)) return

    active = await this.#refreshActiveXAccountFromTab()
    if (accountsMatch(active, destination)) return

    throw new Error(
      'Active X account must match the destination handle and numeric ID before linking',
    )
  }

  async #verifyXProof(event: Event): Promise<ProofVerificationResult> {
    const validation = validateKind10011TwitterIdentity(event)
    if (!validation.valid) {
      return { state: 'invalid', reason: validation.errors.join('; ') }
    }
    await this.#ingestSupportedEvent(event)
    const verification = await verifyNip39Proof(
      event,
      this.#proofDependencies(),
    )
    const current = await this.#currentNip39Event(event.pubkey)
    if (current?.id !== event.id) return verification

    if (verification.state === 'verified') {
      await this.#recordVerifiedIdentity(verification)
    } else {
      await this.#recordNip39Side(event)
    }
    return verification
  }


  async #prepareXIdentityClear(
    handle: string,
    twitterId: string,
  ): Promise<XIdentityClearPreview | { status: 'nothing-to-clear'; reason: string }> {
    const destination = normalizeProofDestination(handle, twitterId)
    await this.#requireMatchingActiveAccount(destination)
    this.#assertActiveNostrBoundToX()
    const pubkey = this.#requireLiveOperatorPubkey()
    const npub = nip19.npubEncode(pubkey)
    try {
      await this.#refreshNip39FromRelays(pubkey)
    } catch {
      /* use cached */
    }
    const existing = await this.#currentNip39Event(pubkey)
    const inspected = existing
      ? inspectExistingTwitterTags(existing.tags)
      : { rawTwitterTags: [], hasTwitterTags: false }
    if (!inspected.hasTwitterTags) {
      return {
        status: 'nothing-to-clear',
        reason: 'No Twitter claim on your current kind 10011 to remove.',
      }
    }
    return this.#buildXIdentityClearPreview({
      handle: destination.handle,
      twitterId: destination.twitterId,
      npub,
      existing,
    })
  }

  #buildXIdentityClearPreview(input: {
    handle: string
    twitterId: string
    npub: string
    existing: Event | undefined
  }): XIdentityClearPreview {
    const inspected = input.existing
      ? inspectExistingTwitterTags(input.existing.tags)
      : { rawTwitterTags: [], hasTwitterTags: false }
    const createdAt = Math.max(
      Math.floor(this.#now() / 1_000),
      (input.existing?.created_at ?? -1) + 1,
    )
    const template = buildKind10011ClearEvent({
      createdAt,
      existingEvent: input.existing,
    })
    const preservedTagCount = countPreservedKind10011Tags(
      input.existing?.tags ?? [],
    )
    return {
      handle: input.handle,
      twitterId: input.twitterId,
      npub: input.npub,
      existingEventId: input.existing?.id ?? null,
      change: 'clear',
      ...(inspected.claim
        ? {
            existingTwitter: {
              handle: inspected.claim.handle,
              twitterId: inspected.claim.twitterId,
              ...(inspected.claim.proofPostId
                ? { proofPostId: inspected.claim.proofPostId }
                : {}),
            },
          }
        : {}),
      ...(inspected.hasTwitterTags && !inspected.claim
        ? { existingTwitterTags: inspected.rawTwitterTags }
        : {}),
      preservedTagCount,
      preservesContent: Boolean(input.existing?.content),
      eventPreview: {
        kind: 10011,
        created_at: template.created_at,
        content: template.content,
        tags: template.tags.map((tag) => [...tag]),
      },
    }
  }

  async #confirmXIdentityClear(input: {
    handle: string
    twitterId: string
    existingEventId: string | null
  }): Promise<XIdentityClearResult> {
    const destination = normalizeProofDestination(input.handle, input.twitterId)
    await this.#requireMatchingActiveAccount(destination)
    this.#assertActiveNostrBoundToX()

    const pubkey = this.#requireLiveOperatorPubkey()
    const npub = nip19.npubEncode(pubkey)
    try {
      await this.#refreshNip39FromRelays(pubkey)
    } catch {
      /* use cached */
    }
    const existing = await this.#currentNip39Event(pubkey)
    const currentId = existing?.id ?? null
    if (currentId !== input.existingEventId) {
      const inspected = existing
        ? inspectExistingTwitterTags(existing.tags)
        : { hasTwitterTags: false }
      if (!inspected.hasTwitterTags) {
        return {
          status: 'nothing-to-clear',
          reason: 'No Twitter claim on your current kind 10011 to remove.',
        }
      }
      return {
        status: 'stale-preview',
        reason:
          'Your kind 10011 changed since the preview. Review the updated clear event before publishing.',
        preview: this.#buildXIdentityClearPreview({
          handle: destination.handle,
          twitterId: destination.twitterId,
          npub,
          existing,
        }),
      }
    }

    const inspected = existing
      ? inspectExistingTwitterTags(existing.tags)
      : { hasTwitterTags: false }
    if (!inspected.hasTwitterTags) {
      return {
        status: 'nothing-to-clear',
        reason: 'No Twitter claim on your current kind 10011 to remove.',
      }
    }

    const template = buildKind10011ClearEvent({
      createdAt: Math.max(
        Math.floor(this.#now() / 1_000),
        (existing?.created_at ?? -1) + 1,
      ),
      existingEvent: existing,
    })
    const proofKey = this.#operatorSecretKey()
    let event: Event
    try {
      event = finalizeEvent(template, proofKey)
    } finally {
      proofKey.fill(0)
    }
    const signed = validateSignedKind10011Event(event)
    if (!signed.valid) {
      throw new Error(signed.errors.join('; '))
    }

    await this.#ctx.repository.storeEventAndEnqueue(event, this.#settings.relays, {
      now: this.#now(),
    })
    await this.#reconcileNip39Winner(event.pubkey, event)
    await this.#markXBindingSetup({
      twitterId: destination.twitterId,
      pubkey,
      clearPublishedBinding: true,
    })

    const heldUntil = outboxHoldUntil(this.#now())
    const delivery: PublishResult = {
      eventId: event.id,
      deliveredTo: 0,
      attemptedRelays: 0,
      deliveryStatus: 'pending',
      heldUntil,
    }
    await this.#scheduleOutboxHoldRelease(heldUntil)
    this.#logPublishedEvent(event, delivery)

    return {
      status: 'published',
      eventId: delivery.eventId,
      deliveredTo: delivery.deliveredTo,
      attemptedRelays: delivery.attemptedRelays,
      deliveryStatus: delivery.deliveryStatus,
      heldUntil,
      handle: destination.handle,
      twitterId: destination.twitterId,
      npub,
    }
  }

  async #signPersistAndPublishXIdentity(input: {
    handle: string
    twitterId: string
    proofPostId?: string
    existing: Event | undefined
    flush: boolean
    npub: string
    verifyProofPost?: boolean
  }): Promise<Extract<XIdentityPublishResult, { status: 'published' }>> {
    const proofKey = this.#operatorSecretKey()
    const selfPubkey = getPublicKey(proofKey)
    const template = await buildKind32011Event({
      subject: `user:id:${input.twitterId}`,
      scope: X_TRUST_SCOPE,
      pubkey: selfPubkey,
      createdAt: Math.max(
        Math.floor(this.#now() / 1_000),
        (input.existing?.created_at ?? -1) + 1,
      ),
    })
    let event: Event
    try {
      event = finalizeEvent(template, proofKey)
    } finally {
      proofKey.fill(0)
    }

    const signed = await validateKind32011Event(event)
    if (!signed.valid) {
      throw new Error(signed.errors.join('; '))
    }

    // Persist locally first so the self-bind is stored before relay delivery.
    if (input.flush) {
      await this.#ctx.repository.storeEventAndEnqueue(event, this.#settings.relays, {
        now: this.#now(),
      })
    } else {
      await this.#ctx.repository.ingestEvent({
        event,
        observedAt: this.#now(),
      })
    }
    await this.#reconcileNip39Winner(
      event.pubkey,
      event,
      input.verifyProofPost === false
        ? { selfClaimedTwitterId: input.twitterId }
        : undefined,
    )

    if (input.verifyProofPost !== false) {
      const verification = await verifyNip39Proof(
        event,
        this.#proofDependencies(),
      )
      if (
        verification.state === 'verified' &&
        verification.twitterId === input.twitterId
      ) {
        // May stay unverified if X-proof side was never discovered independently.
        await this.#recordVerifiedIdentity(verification)
      } else {
        await this.#recordNip39Side(event)
      }
    }
    const row = await this.#ctx.repository.getXIdentity(input.twitterId)
    const identityState: 'verified' | 'pending' | 'unverified' =
      row?.state === 'verified' ? 'verified' : 'unverified'
    const proofSource: XIdentityProofSource | undefined = row?.proofSource

    let delivery: PublishResult = {
      eventId: event.id,
      deliveredTo: 0,
      attemptedRelays: 0,
      deliveryStatus: 'pending',
    }
    if (input.flush) {
      const heldUntil = outboxHoldUntil(this.#now())
      delivery = {
        eventId: event.id,
        deliveredTo: 0,
        attemptedRelays: 0,
        deliveryStatus: 'pending',
        heldUntil,
      }
      await this.#scheduleOutboxHoldRelease(heldUntil)
    }
    this.#logPublishedEvent(event, {
      ...delivery,
      ...(input.flush ? {} : { queued: true }),
    })

    await this.#markXBindingSetup({
      twitterId: input.twitterId,
      pubkey: event.pubkey,
      publishedBinding: true,
    })

    return {
      status: 'published',
      eventId: delivery.eventId,
      deliveredTo: delivery.deliveredTo,
      attemptedRelays: delivery.attemptedRelays,
      deliveryStatus: delivery.deliveryStatus,
      ...(delivery.heldUntil !== undefined
        ? { heldUntil: delivery.heldUntil }
        : {}),
      identityState,
      ...(proofSource ? { proofSource } : {}),
      handle: input.handle,
      twitterId: input.twitterId,
      ...(input.proofPostId ? { proofPostId: input.proofPostId } : {}),
      npub: input.npub,
    }
  }

  #logExtensionActivity(entry: {
    method: string
    decision: string
    kind?: number
    domain?: string
    eventId?: string
    reason?: string
    pubkey?: string
  }): void {
    void logActivity({
      domain: entry.domain ?? 'attentionx',
      method: entry.method,
      decision: entry.decision,
      ...(entry.kind !== undefined ? { kind: entry.kind } : {}),
      ...(entry.eventId ? { eventId: entry.eventId } : {}),
      ...(entry.reason ? { reason: entry.reason } : {}),
      ...(entry.pubkey ? { pubkey: entry.pubkey } : {}),
    })
  }

  #logPublishedEvent(
    event: Event,
    delivery: Pick<
      PublishResult,
      'deliveryStatus' | 'deliveredTo' | 'attemptedRelays'
    > & { queued?: boolean },
  ): void {
    const decision = delivery.queued
      ? 'pending'
      : delivery.deliveryStatus === 'complete' ||
          delivery.deliveryStatus === 'partial'
        ? 'approved'
        : delivery.deliveryStatus === 'failed'
          ? 'rejected'
          : 'pending'
    this.#logExtensionActivity({
      method: 'signEvent',
      decision,
      kind: event.kind,
      pubkey: event.pubkey,
      eventId: event.id,
      ...(decision === 'rejected'
        ? { reason: delivery.deliveryStatus || 'publish_failed' }
        : {}),
    })
    this.#publishStateChange('activity')
  }

  #proofDependencies() {
    return {
      verifyEvent: (event: Event) => verifyEvent(event),
      toNpub: (pubkey: string) => nip19.npubEncode(pubkey),
    }
  }

  /**
   * Recompute `state` / `proofSource` from the current xNpub/postNpub/
   * nip39Npub/eventNpub columns after any xIdentities write. Any source may
   * arrive first; sync runs on every update. Kind 10011 confirms a matching
   * bio npub and does not open a hop by itself.
   */
  async #syncXIdentityStatus(
    twitterId: string,
  ): Promise<XIdentityRecord | undefined> {
    if (!isTwitterNumericId(twitterId)) return undefined
    const row = await this.#ctx.repository.getXIdentity(twitterId)
    if (!row) return undefined

    const previousState = row.state
    const previousProofSource = row.proofSource
    const now = this.#now()
    const evaluation = evaluateXIdentityRow(row)

    const next: XIdentityRecord = {
      ...row,
      state: evaluation.state,
      updatedAt: now,
    }
    if (evaluation.proofSource) {
      next.proofSource = evaluation.proofSource
    } else {
      delete next.proofSource
    }
    if (evaluation.state === 'verified') {
      next.verifiedAt = row.verifiedAt ?? now
    } else {
      delete next.verifiedAt
    }

    const statusChanged =
      next.state !== previousState || next.proofSource !== previousProofSource
    await this.#putXIdentity(next)
    if (statusChanged) {
      this.#markGraphDirtyOnVerifiedChange(previousState, next.state)
      this.#publishStateChange('identity', {
        twitterId: next.twitterId,
        state: next.state,
        handle: next.handle,
        statusChanged: true,
        ...(next.proofSource ? { proofSource: next.proofSource } : {}),
      })
    }
    return next
  }

  async #syncXIdentityStatusForUi(
    twitterId: string,
  ): Promise<XIdentityStatusSyncResult> {
    if (!isTwitterNumericId(twitterId)) {
      throw new Error('Invalid X account ID')
    }
    const before = await this.#ctx.repository.getXIdentity(twitterId)
    if (!before) {
      throw new Error('No xIdentities record for this X account')
    }
    const previousState = before.state
    const previousProofSource = before.proofSource
    const synced = await this.#syncXIdentityStatus(twitterId)
    const identity = synced ?? before
    const changed =
      identity.state !== previousState ||
      identity.proofSource !== previousProofSource
    return {
      twitterId,
      previousState,
      ...(previousProofSource ? { previousProofSource } : {}),
      state: identity.state,
      ...(identity.proofSource ? { proofSource: identity.proofSource } : {}),
      changed,
      identity: this.#toXIdentityListRow(identity),
    }
  }

  /**
   * After live `verifyNip39Proof` succeeded, write nip39 columns and sync.
   */
  async #recordVerifiedIdentity(
    verification: Extract<ProofVerificationResult, { state: 'verified' }>,
  ): Promise<boolean> {
    const npub = npubFromPubkey(verification.nostrPubkey)
    if (!npub) return false
    const existing = await this.#ctx.repository.getXIdentity(verification.twitterId)
    const bio = existing?.xNpub?.trim().toLowerCase()
    if (!existing || !bio || bio !== npub) return false
    return true
  }

  /**
   * Record the post-proof side from a found linking post (GraphQL / page
   * scan). Authoritative for `post*` columns only — precedence against
   * Bio and kind 32009 is resolved by `evaluateXIdentityRow` at sync time.
   * Newer proof posts win via `isNewerSourceDate` on `postDate`; older
   * candidates for a different post are skipped. Always re-runs status
   * sync afterward when columns change.
   */
  async #recordPostSide(input: {
    handle: string
    twitterId: string
    postId: string
    npub: string
    /** Proof post creation ms from GraphQL `legacy.created_at`. */
    postedAt?: number
  }): Promise<'written' | 'refreshed' | 'skipped-older' | 'ignored'> {
    const now = this.#now()
    const npub = input.npub.trim().toLowerCase()
    if (!npub.startsWith('npub1')) return 'ignored'
    try {
      npubDecode(npub)
    } catch {
      return 'ignored'
    }
    const handle =
      normalizeObservedHandle(input.handle) ?? input.handle.toLowerCase()
    const postedAt =
      typeof input.postedAt === 'number' &&
      Number.isSafeInteger(input.postedAt) &&
      input.postedAt > 0
        ? input.postedAt
        : undefined

    const existing = await this.#ctx.repository.getXIdentity(input.twitterId)

    if (existing?.postId === input.postId) {
      const npubChanged = existing.postNpub?.toLowerCase() !== npub
      await this.#putXIdentity({
        twitterId: input.twitterId,
        handle: existing.handle || handle,
        ...preserveXIdentityProofFields(existing),
        postNpub: npub,
        postId: input.postId,
        postHandle: handle,
        ...(existing.postDate !== undefined
          ? { postDate: existing.postDate }
          : postedAt !== undefined
            ? { postDate: postedAt }
            : {}),
        postObservedAt: now,
        createdAt: existing.createdAt,
        updatedAt: now,
        lastSeen: existing.lastSeen,
      })
      if (npubChanged) {
        await this.#syncXIdentityStatus(input.twitterId)
      }
      return 'refreshed'
    }

    if (existing?.postId && !isNewerSourceDate(postedAt, existing.postDate)) {
      return 'skipped-older'
    }

    await this.#putXIdentity({
      twitterId: input.twitterId,
      handle,
      ...preserveXIdentityProofFields(existing),
      postNpub: npub,
      postId: input.postId,
      postHandle: handle,
      ...(postedAt !== undefined ? { postDate: postedAt } : {}),
      postObservedAt: now,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      lastSeen: existing?.lastSeen ?? now,
    })
    await this.#syncXIdentityStatus(input.twitterId)
    return 'written'
  }

  async #recordXProofPostChrome(input: {
    postId: string
    twitterId: string
    handle: string
    observedAt: number
  }): Promise<void> {
    await this.#writeXPostChrome(
      {
        postId: input.postId,
        authorTwitterId: input.twitterId,
        authorHandle: input.handle,
      },
      input.observedAt,
    )
  }

  /**
   * Passive GraphQL proof candidates already present in a loaded timeline or
   * detail response. Newer-wins write. No request back to X.
   */
  async #ingestXProofCandidates(
    rawCandidates: unknown[],
  ): Promise<{ recorded: number; skipped: number }> {
    let recorded = 0
    let skipped = 0

    for (const raw of rawCandidates) {
      const candidate = sanitizeObservedXProofCandidate(raw)
      if (!candidate) {
        skipped += 1
        continue
      }
      try {
        npubDecode(candidate.npub)
      } catch {
        skipped += 1
        continue
      }

      const existing = await this.#ctx.repository.getXIdentity(candidate.twitterId)
      if (
        existing?.postId &&
        existing.postId !== candidate.postId &&
        !isNewerSourceDate(candidate.postedAt, existing.postDate)
      ) {
        skipped += 1
        continue
      }

      const outcome = await this.#recordPostSide({
        handle: candidate.handle,
        twitterId: candidate.twitterId,
        postId: candidate.postId,
        npub: candidate.npub,
        ...(candidate.postedAt !== undefined
          ? { postedAt: candidate.postedAt }
          : {}),
      })
      if (outcome === 'skipped-older' || outcome === 'ignored') {
        skipped += 1
        continue
      }
      await this.#recordXProofPostChrome({
        postId: candidate.postId,
        twitterId: candidate.twitterId,
        handle: candidate.handle,
        observedAt: candidate.observedAt,
      })
      recorded += 1
      if (
        existing?.postId !== candidate.postId ||
        existing.postNpub?.toLowerCase() !== candidate.npub
      ) {
        this.#logExtensionActivity({
          method: 'xProofFound',
          decision: 'found',
          domain: 'x.com',
        })
      }
    }
    return { recorded, skipped }
  }

  /** Passive GraphQL bio candidates: newer-wins write, no oEmbed round trip. */
  async #ingestXBioCandidates(
    rawCandidates: unknown[],
  ): Promise<{ recorded: number; skipped: number }> {
    let recorded = 0
    let skipped = 0
    for (const raw of rawCandidates) {
      const candidate = sanitizeObservedXBioCandidate(raw)
      if (!candidate) {
        skipped += 1
        continue
      }
      // A regex-shaped npub with a bad checksum is not a key. Treat it as
      // "no npub" so a stale matching xNpub cannot stay bio-ok.
      const accepted = acceptBioCandidateNpub(candidate)
      await this.#reconcileOwnBioFromPassive(accepted)
      if (accepted.npubCount === 1 && accepted.npub) {
        // A profile-page sighting has no carrier post. Its observedAt is the
        // current bio, so it can replace a stored xNpub. Tweet carriers keep
        // their post time and still lose to anything newer.
        const postCreatedAt =
          accepted.postCreatedAt ??
          (accepted.postId ? undefined : accepted.observedAt)
        const outcome = await this.#recordBioSide({
          twitterId: accepted.twitterId,
          handle: accepted.handle,
          npub: accepted.npub,
          ...(accepted.postId ? { postId: accepted.postId } : {}),
          ...(postCreatedAt !== undefined ? { postCreatedAt } : {}),
        })
        if (outcome === 'written') {
          recorded += 1
        } else {
          skipped += 1
        }
      } else if (accepted.npubCount === 0) {
        // Current profile (no carrier post) or a newer tweet whose author
        // bio has no npub. Older carriers must not wipe a newer xNpub.
        const asOf =
          accepted.postCreatedAt ??
          (accepted.postId ? undefined : accepted.observedAt)
        const outcome =
          asOf === undefined
            ? 'skipped'
            : await this.#clearObservedBioIfNewer(accepted.twitterId, asOf)
        if (outcome === 'cleared') recorded += 1
        else skipped += 1
      } else {
        skipped += 1
      }
    }
    return { recorded, skipped }
  }

  /**
   * When a passive bio observation is for a vault-bound X id, update
   * bioUpdatedAt / bioMismatchNpub. No-ops when state is unchanged.
   */
  async #reconcileOwnBioFromPassive(
    candidate: ObservedXBioCandidate,
  ): Promise<void> {
    if (vault.isLocked()) return
    const tid = normalizeBoundTwitterId(candidate.twitterId)
    if (!tid) return
    const accounts = vault.listAccounts()
    const bound = accounts.find((a) => accountIsBoundTo(a, tid))
    if (!bound?.pubkey) return

    const full = vault.getAccountById(bound.id)
    let activeNpub: string
    try {
      activeNpub = nip19.npubEncode(bound.pubkey)
    } catch {
      return
    }

    type Next = 'match' | 'mismatch' | 'missing'
    let next: Next
    let otherNpub: string | undefined
    if (candidate.npubCount === 1 && candidate.npub) {
      if (candidate.npub.toLowerCase() === activeNpub.toLowerCase()) {
        next = 'match'
      } else {
        next = 'mismatch'
        otherNpub = candidate.npub.toLowerCase()
      }
    } else {
      next = 'missing'
    }

    const hadUpdated = typeof full?.bioUpdatedAt === 'number'
    const prevMismatch =
      typeof full?.bioMismatchNpub === 'string'
        ? full.bioMismatchNpub.toLowerCase()
        : undefined

    if (next === 'match') {
      if (hadUpdated && !prevMismatch) return
      await this.#markXBindingSetup({
        twitterId: tid,
        pubkey: bound.pubkey,
        bioUpdated: true,
        clearBioMismatch: true,
      })
      return
    }
    if (next === 'mismatch' && otherNpub) {
      if (!hadUpdated && prevMismatch === otherNpub) return
      await this.#markXBindingSetup({
        twitterId: tid,
        pubkey: bound.pubkey,
        clearBioUpdated: true,
        bioMismatchNpub: otherNpub,
      })
      return
    }
    // missing / ambiguous
    if (!hadUpdated && !prevMismatch) return
    await this.#markXBindingSetup({
      twitterId: tid,
      pubkey: bound.pubkey,
      clearBioUpdated: true,
      clearBioMismatch: true,
    })
  }

  /**
   * Drop `xNpub` when a newer passive sighting shows the bio has no npub.
   * Same newer-wins rule as `#recordBioSide`. Binding chip, avatar warning,
   * and the bio wizard all read this column.
   */
  async #clearObservedBioIfNewer(
    twitterId: string,
    asOf: number,
  ): Promise<'cleared' | 'skipped'> {
    const existing = await this.#ctx.repository.getXIdentity(twitterId)
    if (!existing?.xNpub) return 'skipped'
    if (!isNewerSourceDate(asOf, existing.xDate)) return 'skipped'
    const cleared = await this.#ctx.repository.clearBioSide(
      twitterId,
      this.#now(),
    )
    if (!cleared) return 'skipped'
    const synced = await this.#syncXIdentityStatus(twitterId)
    const statusChanged =
      synced?.state !== existing.state ||
      synced?.proofSource !== existing.proofSource
    if (!statusChanged) {
      this.#publishStateChange('identity', {
        twitterId,
        state: synced?.state ?? existing.state,
        handle: synced?.handle || existing.handle,
        statusChanged: false,
        ...(synced?.proofSource ? { proofSource: synced.proofSource } : {}),
      })
    }
    return 'cleared'
  }

  /**
   * Record the Bio (primary X) side of an identity row. Writes `xNpub` /
   * `xDate` / `xObservedAt` only when the carrier post is newer than the
   * stored `xDate`, or ties on the same npub (observation-only refresh).
   * The hop is this bio npub. A stored or fetched kind 10011 confirms it
   * only when that key claims this X id.
   */
  async #recordBioSide(input: {
    twitterId: string
    handle?: string
    npub: string
    postId?: string
    postCreatedAt?: number
  }): Promise<'written' | 'skipped'> {
    const npub = input.npub.trim().toLowerCase()
    if (!npub.startsWith('npub1')) return 'skipped'
    try {
      npubDecode(npub)
    } catch {
      return 'skipped'
    }

    const existing = await this.#ctx.repository.getXIdentity(input.twitterId)
    const previousNpub = existing?.xNpub?.toLowerCase()
    const sameNpub = previousNpub === npub
    const newer = isNewerSourceDate(input.postCreatedAt, existing?.xDate)
    const tie =
      sameNpub &&
      typeof input.postCreatedAt === 'number' &&
      input.postCreatedAt === existing?.xDate
    // First bio for this row may write without a carrier post date; later
    // overwrites require a strictly newer `postCreatedAt` (or same-date refresh).
    if (existing?.xNpub && !newer && !tie) return 'skipped'

    const now = this.#now()
    const handle =
      (input.handle ? normalizeObservedHandle(input.handle) : undefined) ??
      existing?.handle ??
      ''
    await this.#putXIdentity({
      twitterId: input.twitterId,
      handle,
      ...preserveXIdentityProofFields(existing),
      xNpub: npub,
      ...(newer && typeof input.postCreatedAt === 'number'
        ? { xDate: input.postCreatedAt }
        : existing?.xDate !== undefined
          ? { xDate: existing.xDate }
          : {}),
      xObservedAt: now,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      lastSeen: existing?.lastSeen ?? now,
    })
    const synced = await this.#syncXIdentityStatus(input.twitterId)
    const statusChanged =
      synced?.state !== existing?.state ||
      synced?.proofSource !== existing?.proofSource
    if (!statusChanged && previousNpub !== npub) {
      this.#publishStateChange('identity', {
        twitterId: input.twitterId,
        state: synced?.state ?? existing?.state ?? 'unverified',
        handle: synced?.handle || handle,
        statusChanged: false,
        ...(synced?.proofSource ? { proofSource: synced.proofSource } : {}),
      })
    }
    await this.#confirmBioWithKind10011(input.twitterId, npub)
    return 'written'
  }

  /**
   * Write `nip39*` only when this X id already has a bio npub for the same
   * key. A kind 10011 never creates a row and never replaces a different bio.
   * The event itself stays in the events table.
   */
  async #recordNip39Side(_event: Event): Promise<void> {
    return
  }

  /**
   * After a bio npub is saved, attach that key's kind 10011 when it names
   * this X id. One author filter, not a search by twitter id.
   */
  async #confirmBioWithKind10011(
    twitterId: string,
    npub: string,
  ): Promise<void> {
    const pubkey = pubkeyFromNpub(npub)
    if (!pubkey || this.#appMode() === 'demo') return
    let viewer
    try {
      viewer = this.#viewer()
    } catch {
      return
    }
    if (viewer.publish === 'forbidden' || viewer.pubkey !== pubkey) return
    if (this.#settings.autoSelfBind === false) return
    await this.#publishSelfBind(twitterId, pubkey)
  }

  async #fetchKind10011ForBio(pubkey: string): Promise<void> {
    if (this.#appMode() !== 'production') return
    const controller = new AbortController()
    const timer = setTimeout(
      () => controller.abort(),
      this.#nip39RelayRefreshMs,
    )
    try {
      const relayEvents = await this.#relay.queryEvents(
        this.#settings.relays,
        {
          kinds: [NIP39_EVENT_KIND],
          authors: [pubkey],
          limit: 1,
        },
        controller.signal,
      )
      for (const relayEvent of relayEvents) {
        if (relayEvent.pubkey.toLowerCase() !== pubkey) continue
        if (relayEvent.kind !== NIP39_EVENT_KIND) continue
        await this.#ingestSupportedEvent(relayEvent)
      }
    } finally {
      clearTimeout(timer)
    }
  }

  async #retryPendingIdentityProofs(): Promise<void> {
    const identities = await this.#ctx.repository.getAllXIdentities()
    const candidates = identities
      .filter(
        (row) =>
          row.state === 'unverified' &&
          Boolean(row.postNpub && row.postId),
      )
      .slice(0, 10)

    for (const row of candidates) {
      await this.#syncXIdentityStatus(row.twitterId)
    }
  }

  #markGraphDirtyOnVerifiedChange(
    previous: XIdentityRecord['state'] | undefined,
    next: XIdentityRecord['state'],
  ): void {
    const wasVerified = previous === 'verified'
    const isVerified = next === 'verified'
    if (wasVerified !== isVerified) {
      this.#ctx.graphManager.invalidate()
    }
  }

  async #ensureGraphReady(): Promise<void> {
    await this.#loadActiveXAccount()
    this.#ctx.appMode = this.#appMode()
    this.#syncDemoRootTwitterId()
    const loadedNow = await this.#ctx.graphManager.ensureLoaded()
    await this.#bindOperatorHeapIdentities()
    if (loadedNow && this.#ctx.appMode === 'production') {
      await this.#projectTrust32009Identity()
    }
    this.#scheduleDemoGrowCatchUp()
  }

  async #currentNip39Event(pubkey: string): Promise<Event | undefined> {
    const winner = await this.#ctx.repository.getEventByAddressKey(
      eventAddress(NIP39_EVENT_KIND, pubkey, ''),
    )
    if (winner) return winner
    return (await this.#ctx.repository.getEventsByPubkey(pubkey))
      .filter((event) => validateSignedKind10011Event(event).valid)
      .sort(
        (left, right) =>
          right.created_at - left.created_at ||
          left.id.localeCompare(right.id),
      )[0]
  }

  async #ingestSupportedEvent(event: Event): Promise<boolean> {
    if (event.kind === 32009 || event.kind === 32014) {
      // Demo mode never stores live kind 32009/32014 from relays / legacy import paths.
      if (this.#appMode() !== 'production') return false
      return (await this.#syncRepository.ingestEvent(event)) !== 'rejected'
    }
    if (event.kind !== NIP39_EVENT_KIND) return false
    const validation = validateSignedKind10011Event(event)
    if (!validation.valid) return false

    const stored = await this.#ctx.repository.ingestEvent({
      event,
      observedAt: this.#now(),
    })
    if (stored.id === event.id) {
      await this.#reconcileNip39Winner(event.pubkey, event)
    }
    return true
  }

  async #rebuildNip39Winners(): Promise<void> {
    const events = (await this.#ctx.repository.getEventsByKind(NIP39_EVENT_KIND))
      .filter((event) => validateSignedKind10011Event(event).valid)
    const winners = new Map<string, Event>()
    for (const event of events) {
      const current = winners.get(event.pubkey)
      if (
        !current ||
        event.created_at > current.created_at ||
        (event.created_at === current.created_at && event.id < current.id)
      ) {
        winners.set(event.pubkey, event)
      }
    }

    const identities = await this.#ctx.repository.getAllXIdentities()
    const authors = new Set([
      ...winners.keys(),
      ...identities.flatMap((identity) => {
        const keys: string[] = []
        const fromPost = pubkeyFromNpub(identity.postNpub)
        if (fromPost) keys.push(fromPost)
        return keys
      }),
    ])
    for (const pubkey of authors) {
      await this.#reconcileNip39Winner(pubkey, winners.get(pubkey))
    }
  }

  async #reconcileNip39Winner(
    pubkey: string,
    winner: Event | undefined,
    options?: { selfClaimedTwitterId: string },
  ): Promise<void> {
    const npub = npubFromPubkey(pubkey)
    if (!npub) return

    const twitter = winner
      ? validateKind10011TwitterIdentity(winner)
      : undefined
    const claimedTwitterId =
      twitter?.valid === true ? twitter.identity.twitterId : undefined

    const bound: XIdentityRecord[] = []

    if (!claimedTwitterId || !winner) {
      if (bound.length === 0) return
      for (const row of bound) {
        await this.#syncXIdentityStatus(row.twitterId)
      }
      return
    }

    // Drop this key's claim from any other X id before recording the winner.
    if (bound.some((row) => row.twitterId !== claimedTwitterId)) {
      const stale = bound.filter((row) => row.twitterId !== claimedTwitterId)
      for (const row of stale) {
        await this.#syncXIdentityStatus(row.twitterId)
      }
    }

    if (options?.selfClaimedTwitterId !== claimedTwitterId) {
      const verification = await verifyNip39Proof(
        winner,
        this.#proofDependencies(),
      )
      if (
        verification.state === 'verified' &&
        verification.twitterId === claimedTwitterId
      ) {
        await this.#recordVerifiedIdentity(verification)
        return
      }
    }

    await this.#recordNip39Side(winner)
  }

  #applyGraphRecord(record: EventRecord): void {
    if (!this.#ctx.graphManager.applyRecord(record)) return
    this.#trustMemo.clear()
    this.#trustMemoVersion = this.#ctx.graphManager.graphVersion
    if (record.kind === 32009 && record.nValue === 1) {
      this.#notifyLiveFrontier()
    }
  }

  /**
   * Reload the in-memory heap from IndexedDB winners.
   * Demo: `state === 'demo'` kind 32009/32014. Live: kind 32009/32014 except demo.
   * Kind 32014 claims are indexed separately and never become hops.
   * Full scan only on cold start, mode flip, wipe, or empty-graph catch-up.
   */
  async #reloadGraph(): Promise<void> {
    this.#ctx.appMode = this.#appMode()
    this.#syncDemoRootTwitterId()
    await this.#pruneIneligibleRatingEvents()
    await this.#ctx.graphManager.load()
    await this.#bindOperatorHeapIdentities()
    this.#trustMemo.clear()
    this.#trustMemoVersion = this.#ctx.graphManager.graphVersion
    if (this.#ctx.appMode === 'production') {
      await this.#projectTrust32009Identity()
    }
  }

  /**
   * Project a WoT-gated bare-npub identity hint from kind 32009 `i=user:id`
   * statements (`s=x.com`) into `xIdentities.eventNpub` — lowest precedence,
   * only when the row has no Bio/post/10011 npub yet. Eligible issuers are
   * the local root, or any pubkey the root trusts at or above the green
   * follow-trust knob. Ranking
   * prefers the root's own statements, then lower degree, then higher trust
   * count, then newer `created_at`, then pubkey order.
   */
  async #projectTrust32009Identity(onlyTwitterId?: string): Promise<void> {
    const root = this.#operator().pubkey
    if (!root) return

    const events = (await this.#ctx.repository.getEventsByKind(32009)).filter(
      (event) => !isDemoWotEvent(event),
    )
    if (events.length === 0) return
    const reduced = await reduceKind32009Events(selectXEligibleTrustEvents(events))
    const now = Math.floor(this.#now() / 1_000)

    interface Candidate {
      twitterId: string
      npub: string
      issuer: string
      createdAt: number
      eventId: string
      ownIssuer: boolean
      degree: number
      trust: number
    }
    const candidatesByTwitterId = new Map<string, Candidate[]>()

    for (const statement of reduced.statements) {
      if (statement.value !== '1') continue
      if (!isTrustStatementActive(statement, now)) continue
      const parsed = parseCanonicalTwitterSubject(statement.subject.value)
      if (parsed?.type !== 'account') continue
      if (onlyTwitterId && parsed.twitterId !== onlyTwitterId) continue
      const npub = undefined as string | undefined
      if (!npub || !canonicalizeNpubHint(npub)) continue

      const issuer = statement.event.pubkey.toLowerCase()
      const ownIssuer = issuer === root
      let degree = 0
      let trust = Number.POSITIVE_INFINITY
      if (!ownIssuer) {
        const band = this.#followTrustBand()
        const issuerTrust = this.#ctx.graphManager.query({
          rootPubkey: root,
          subject: { type: 'p', value: issuer },
          context: CURATE_INFORMATION_CONTEXT,
          followTrustThreshold: band.green,
          followTrustRed: band.red,
        })
        if (
          !meetsFollowTrustGreen(
            issuerTrust.trust,
            issuerTrust.distrust,
            band.green,
          )
        ) {
          continue
        }
        degree = issuerTrust.degree
        trust = issuerTrust.trust
      }

      const list = candidatesByTwitterId.get(parsed.twitterId) ?? []
      list.push({
        twitterId: parsed.twitterId,
        npub,
        issuer,
        createdAt: statement.event.created_at,
        eventId: statement.event.id,
        ownIssuer,
        degree,
        trust,
      })
      candidatesByTwitterId.set(parsed.twitterId, list)
    }

    const compareCandidates = (a: Candidate, b: Candidate): number => {
      if (a.ownIssuer !== b.ownIssuer) return a.ownIssuer ? -1 : 1
      if (a.degree !== b.degree) return a.degree - b.degree
      if (a.trust !== b.trust) return b.trust - a.trust
      if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt
      return a.issuer.localeCompare(b.issuer)
    }

    for (const [twitterId, candidates] of candidatesByTwitterId) {
      const existing = await this.#ctx.repository.getXIdentity(twitterId)
      if (existing?.xNpub || existing?.postNpub) {
        continue
      }
      candidates.sort(compareCandidates)
      const winner = candidates[0]
      if (!winner) continue
      if (
        existing?.eventNpub === winner.npub &&
        existing?.eventId === winner.eventId
      ) {
        continue
      }
      const now2 = this.#now()
      await this.#putXIdentity({
        twitterId,
        handle: existing?.handle ?? '',
        ...preserveXIdentityProofFields(existing),
        eventNpub: winner.npub,
        eventDate: winner.createdAt * 1_000,
        eventId: winner.eventId,
        eventIssuer: winner.issuer,
        createdAt: existing?.createdAt ?? now2,
        updatedAt: now2,
        lastSeen: existing?.lastSeen ?? now2,
      })
      await this.#syncXIdentityStatus(twitterId)
    }
  }

  #startSync(
    overlapSeconds = WOT_OVERLAP_SECONDS,
    bounds?: Partial<GraphBounds>,
  ): WotSyncStatus {
    // Demo evidence is local. Server mode scores from the resolver, not relays.
    if (this.#appMode() !== 'production') {
      return { state: 'idle' }
    }
    if (this.#isSyncBusy()) {
      return structuredClone(this.#syncStatus)
    }
    if (!Number.isFinite(overlapSeconds) || overlapSeconds < 0) {
      throw new Error('overlapSeconds must be non-negative')
    }
    const strategy = this.#syncStrategy()
    const limits = syncLimits({
      maxDepth: this.#wotMaxDegree(),
      ...bounds,
    })
    const controller = new AbortController()
    const startedAt = this.#now()
    this.#syncController = controller
    this.#syncStatus = {
      state: strategy === 'frontier-interval' ? 'running' : 'connecting',
      startedAt,
      strategy,
    }
    void this.#runSync(controller, startedAt, overlapSeconds, limits, strategy)
    void this.reconcileMaintenanceAlarm()
    return structuredClone(this.#syncStatus)
  }

  async #runSync(
    controller: AbortController,
    startedAt: number,
    overlapSeconds: number,
    limits: GraphSyncLimits,
    strategy: SyncStrategy,
  ): Promise<void> {
    try {
      const rootPubkey = await this.#syncRootPubkey()
      if (strategy === 'frontier-interval') {
        await this.#runIntervalSync(
          controller,
          startedAt,
          overlapSeconds,
          limits,
          rootPubkey,
          strategy,
        )
        return
      }
      await this.#runLiveSync(
        controller,
        startedAt,
        overlapSeconds,
        limits,
        rootPubkey,
        strategy,
      )
    } catch (error: unknown) {
      if (this.#syncController !== controller) return
      this.#liveSupervisor?.stop()
      this.#liveSupervisor = undefined
      this.#syncStatus = controller.signal.aborted
        ? { state: 'stopped', startedAt, finishedAt: this.#now() }
        : {
            state: 'error',
            startedAt,
            finishedAt: this.#now(),
            error: errorMessage(error),
          }
      if (this.#syncController === controller) this.#syncController = undefined
    }
  }

  async #runIntervalSync(
    controller: AbortController,
    startedAt: number,
    overlapSeconds: number,
    limits: GraphSyncLimits,
    rootPubkey: string,
    strategy: SyncStrategy,
  ): Promise<void> {
    try {
      const xUserIds = await this.#xDiscoveryTargets()
      const result = await this.#synchronizer.synchronize({
        relayUrls: this.#settings.relays,
        rootPubkeys: [rootPubkey],
        scope: WOT_SCOPE,
        overlapSeconds,
        xUserIds,
        limits,
        signal: controller.signal,
      })
      if (this.#appMode() !== 'demo') {
        await this.#projectTrust32009Identity()
      }
      this.#trustMemo.clear()
      this.#trustMemoVersion = this.#ctx.graphManager.graphVersion
      if (this.#syncController !== controller) return
      if (result.eventsStored > 0 && !controller.signal.aborted) {
        this.#publishStateChange('trustGraph')
      }
      if (controller.signal.aborted) {
        this.#syncStatus = {
          state: 'stopped',
          startedAt,
          finishedAt: this.#now(),
        }
      } else {
        this.#syncStatus = {
          state: result.complete ? 'complete' : 'partial',
          startedAt,
          finishedAt: this.#now(),
          result,
          strategy,
        }
      }
    } catch (error: unknown) {
      if (this.#syncController !== controller) return
      this.#syncStatus = controller.signal.aborted
        ? { state: 'stopped', startedAt, finishedAt: this.#now() }
        : {
            state: 'error',
            startedAt,
            finishedAt: this.#now(),
            error: errorMessage(error),
          }
    } finally {
      if (this.#syncController === controller) this.#syncController = undefined
    }
  }

  async #runLiveSync(
    controller: AbortController,
    startedAt: number,
    overlapSeconds: number,
    limits: GraphSyncLimits,
    rootPubkey: string,
    strategy: SyncStrategy,
  ): Promise<void> {
    this.#liveSupervisor?.stop()
    const supervisor = new LiveSyncSupervisor({
      client: this.#relay,
      cursors: this.#syncRepository,
      ingest: (event) => this.#ingestLiveEvent(event),
      onProvenance: async (observation) => {
        if (observation.ingestResult === 'rejected') return
        const event = await this.#ctx.repository.getEvent(observation.eventId)
        if (event) {
          await this.#ctx.repository.ingestEvent({
            event,
            relayUrl: observation.relayUrl,
            observedAt: observation.observedAt,
          })
        }
      },
      onStatus: (state: LiveSyncStatus) => {
        if (this.#syncController !== controller || !this.#isSyncBusy()) {
          if (state === 'stopped' && this.#syncController === controller) {
            this.#syncStatus = {
              state: 'stopped',
              startedAt,
              finishedAt: this.#now(),
            }
          }
          return
        }
        if (state === 'stopped') return
        this.#syncStatus = {
          state,
          startedAt,
          strategy,
          kinds: supervisor.kindStats,
        }
      },
    })
    this.#liveSupervisor = supervisor
    const authors =
      strategy === 'global-continuous'
        ? []
        : this.#ctx.graphManager.positiveAuthorFrontier(
            [rootPubkey],
            {
              maxDepth: limits.maxDepth,
              maxAuthorsPerLevel: limits.maxAuthorsPerLevel,
              maxTotalAuthors: limits.maxTotalAuthors,
            },
          ).authors
    await supervisor.start({
      relayUrls: this.#settings.relays,
      mode: strategy === 'global-continuous' ? 'global' : 'frontier',
      authors,
      scope: WOT_SCOPE,
      overlapSeconds,
      signal: controller.signal,
    })
    if (this.#syncController !== controller) {
      supervisor.stop()
      return
    }
    if (!this.#isSyncBusy()) return
    this.#syncStatus = {
      state: this.#syncStatus.state === 'partial' ? 'partial' : 'live',
      startedAt,
      strategy,
      kinds: supervisor.kindStats,
    }
  }

  async #ingestLiveEvent(event: Event): Promise<EventIngestResult> {
    if (this.#appMode() !== 'production') return 'rejected'
    if (event.kind === 32009 || event.kind === 32014) {
      const result = await this.#syncRepository.ingestEvent(event)
      if (result === 'stored') {
        this.#publishStateChange(
          'trustGraph',
          event.kind === 32014 ? { scope: 'ratings' } : undefined,
        )
      }
      return result
    }
    if (event.kind === NIP39_EVENT_KIND) {
      const ok = await this.#ingestSupportedEvent(event)
      return ok ? 'stored' : 'rejected'
    }
    return 'rejected'
  }

  #stopSync(): WotSyncStatus {
    this.#liveSupervisor?.stop()
    this.#liveSupervisor = undefined
    this.#syncController?.abort()
    if (this.#isSyncBusy()) {
      this.#syncStatus = {
        state: 'stopped',
        startedAt:
          'startedAt' in this.#syncStatus
            ? this.#syncStatus.startedAt
            : this.#now(),
        finishedAt: this.#now(),
      }
    }
    this.#syncController = undefined
    return structuredClone(this.#syncStatus)
  }

  #isSyncBusy(): boolean {
    const status = this.#syncStatus
    if (status.state === 'partial') return !('result' in status)
    return (
      status.state === 'running' ||
      status.state === 'connecting' ||
      status.state === 'live' ||
      status.state === 'reconnecting'
    )
  }

  #syncStrategy(): SyncStrategy {
    return normalizeSyncStrategy(this.#settings.syncStrategy)
  }

  #externalProfilesEnabled(): boolean {
    return normalizeExternalProfilesEnabled(
      this.#settings.externalProfilesEnabled,
    )
  }

  async #readSyncRootPubkey(): Promise<string | undefined> {
    const fromVault = this.#liveVaultPubkey()
    if (fromVault) return fromVault
    try {
      const { accounts, activeAccountId } = await readLocalAccounts()
      const active =
        accounts.find((account) => account.id === activeAccountId) ??
        accounts[0]
      const pubkey = active?.pubkey?.trim().toLowerCase()
      if (pubkey && /^[0-9a-f]{64}$/.test(pubkey)) return pubkey
    } catch {
      /* ignore */
    }
    return undefined
  }

  async #syncRootPubkey(): Promise<string> {
    const pubkey = await this.#readSyncRootPubkey()
    if (pubkey) return pubkey
    if (vault.isLocked()) throw new Error(VIEWER_UNLOCK_ERROR)
    throw new Error(VIEWER_NO_IDENTITY_ERROR)
  }

  async #setSyncStrategy(value: unknown): Promise<SyncStrategy> {
    if (!isSyncStrategy(value)) {
      throw new Error('Invalid synchronization strategy')
    }
    const previous = this.#syncStrategy()
    if (value !== previous) {
      this.#stopSync()
      this.#settings.syncStrategy = value
      await this.#persistSettings()
    }
    if (
      isContinuousSyncStrategy(value) &&
      this.#appMode() === 'production' &&
      !this.#isSyncBusy()
    ) {
      this.#startSync()
    }
    await this.reconcileMaintenanceAlarm()
    return value
  }

  async #setExternalProfilesEnabled(value: unknown): Promise<boolean> {
    if (typeof value !== 'boolean') {
      throw new Error('enabled must be a boolean')
    }
    if (value !== this.#externalProfilesEnabled()) {
      this.#settings.externalProfilesEnabled = value
      await this.#persistSettings()
    }
    return value
  }

  async #setAutoSelfBind(value: unknown): Promise<boolean> {
    if (typeof value !== 'boolean') {
      throw new Error('enabled must be a boolean')
    }
    if (value !== (this.#settings.autoSelfBind !== false)) {
      this.#settings.autoSelfBind = value
      await this.#persistSettings()
    }
    return value
  }

  #storageRetention(): StorageRetentionSettings {
    return normalizeStorageRetention(this.#settings.storageRetention)
  }

  async #setStorageRetention(value: unknown): Promise<StorageRetentionState> {
    if (typeof value !== 'object' || value === null) {
      throw new Error('Invalid storage retention settings')
    }
    this.#settings.storageRetention = normalizeStorageRetention({
      ...this.#storageRetention(),
      ...value,
    })
    await this.#persistSettings()
    await this.reconcileStoragePruneAlarm()
    return this.#getStorageRetentionState()
  }

  /** One throttled prune slice (alarm tick). */
  runStoragePrune(): Promise<StoragePruneStatus> {
    return this.#pruner.tick()
  }

  /** Keep the prune alarm only while a prune toggle is on. */
  async reconcileStoragePruneAlarm(): Promise<void> {
    if (typeof chrome === 'undefined' || !chrome.alarms?.create) return
    try {
      if (!isStoragePruningEnabled(this.#storageRetention())) {
        await chrome.alarms.clear(STORAGE_PRUNE_ALARM)
        return
      }
      const existing = await chrome.alarms.get(STORAGE_PRUNE_ALARM)
      if (existing?.periodInMinutes === STORAGE_PRUNE_PERIOD_MIN) return
      await chrome.alarms.create(STORAGE_PRUNE_ALARM, {
        periodInMinutes: STORAGE_PRUNE_PERIOD_MIN,
      })
    } catch {
      /* alarms unavailable in this runtime */
    }
  }

  async #getStorageRetentionState(): Promise<StorageRetentionState> {
    const storage = await this.#ctx.repository.getStorageStats(this.#now())
    return this.#storageRetentionState(storage)
  }

  /** On-demand (popup section / cockpit); never on the timeline path. */
  async #storageRetentionState(storage: {
    stores: Record<string, number>
    avgEventBytes: number
  }): Promise<StorageRetentionState> {
    const settings = this.#storageRetention()
    const now = this.#now()
    await this.#ensureGraphReady()
    const [usage, persisted, ownAuthors, idlePosts] = await Promise.all([
      this.#estimateStorageUsage(),
      this.#storageManager?.persisted().catch(() => undefined),
      this.#ownAuthorPubkeys(),
      this.#ctx.repository.scanIdleXPosts(now - settings.postIdleDays * DAY_MS),
    ])
    const avgEventBytes = storage.avgEventBytes
    const eventCount = storage.stores.events ?? 0
    const postCandidates = (scan: IdleSubjectScan): StorageIdleCandidates => {
      const events = this.#ctx.graphManager
        .incomingRecords(scan.ids.map((id) => `post:id:${id}`))
        .filter((record) => !ownAuthors.has(record.pubkey.toLowerCase()))
        .length
      return {
        rows: scan.ids.length,
        seenOnce: scan.seenOnce,
        events,
        estimatedBytes: events * avgEventBytes,
      }
    }
    return {
      settings,
      stats: {
        generatedAt: now,
        ...usage,
        ...(persisted !== undefined ? { persisted } : {}),
        budgetStatus: storageBudgetStatus(usage.usageBytes, settings),
        eventCount,
        avgEventBytes,
        estimatedEventBytes: eventCount * avgEventBytes,
        idlePosts: postCandidates(idlePosts),
        outsideWot: this.#outsideWotCandidates(ownAuthors, now, avgEventBytes),
        prune: this.#pruner.status(),
      },
    }
  }

  /** Same rule as the pruner: no local keys means nothing is outside. */
  #outsideWotCandidates(
    roots: ReadonlySet<string>,
    now: number,
    avgEventBytes: number,
  ): StorageOutsideWotCandidates {
    if (roots.size === 0) return { authors: 0, events: 0, estimatedBytes: 0 }
    const graph = this.#ctx.graphManager
    const reachable = graph.reachableAuthors(
      [...roots],
      this.#wotMaxDegree(),
      Math.floor(now / 1_000),
    )
    const heldBefore = now - USER_EVENT_PRUNE_MIN_HELD_DAYS * DAY_MS
    const authors = new Set<string>()
    let events = 0
    const { records } = graph.storedRecordsFrom(0, Number.POSITIVE_INFINITY)
    for (const record of records) {
      if (!isOutsideWotPrunable(record, reachable, heldBefore)) continue
      events += 1
      authors.add(record.pubkey.toLowerCase())
    }
    return {
      authors: authors.size,
      events,
      estimatedBytes: events * avgEventBytes,
    }
  }

  async #ownAuthorPubkeys(): Promise<Set<string>> {
    const own = new Set(await this.#operatorMetadataAuthors())
    const operator = this.#operator().pubkey
    if (operator) own.add(operator.toLowerCase())
    return own
  }

  async #estimateStorageUsage(): Promise<
    Pick<StorageRetentionStats, 'usageBytes' | 'quotaBytes' | 'indexedDbBytes'>
  > {
    try {
      const estimate = (await this.#storageManager?.estimate()) as
        | (StorageEstimate & { usageDetails?: { indexedDB?: number } })
        | undefined
      if (!estimate) return {}
      const indexedDb = estimate.usageDetails?.indexedDB
      return {
        ...(estimate.usage !== undefined ? { usageBytes: estimate.usage } : {}),
        ...(estimate.quota !== undefined ? { quotaBytes: estimate.quota } : {}),
        ...(indexedDb !== undefined ? { indexedDbBytes: indexedDb } : {}),
      }
    } catch {
      return {}
    }
  }

  /** Ask once per worker start; Chrome grants or denies without a prompt. */
  async #ensurePersistentStorage(): Promise<void> {
    const manager = this.#storageManager
    if (!manager) return
    try {
      if (await manager.persisted()) return
      await manager.persist()
    } catch {
      /* unsupported in this runtime */
    }
  }

  async #xDiscoveryTargets(): Promise<string[]> {
    const cap = 80
    const ordered: string[] = []
    const seen = new Set<string>()
    const push = (id: string | undefined) => {
      const twitterId = normalizeBoundTwitterId(id)
      if (!twitterId || seen.has(twitterId)) return
      seen.add(twitterId)
      ordered.push(twitterId)
    }
    push(this.#operatorTwitterId())
    push(this.#activeXAccount?.twitterId)
    try {
      const selected = (await getPanelSessionSnapshot()).intent.selected?.subject
      if (
        selected?.type === 'i' &&
        selected.value.startsWith('user:id:')
      ) {
        push(selected.value.slice('user:id:'.length))
      }
    } catch {
      /* snapshot optional */
    }
    const identities = await this.#ctx.repository.getAllXIdentities()
    for (const row of identities) {
      if (
        row.state === 'verified' ||
        row.xNpub ||
        row.postNpub
      ) {
        push(row.twitterId)
      }
    }
    for (const twitterId of this.#ctx.graphManager.referencedTwitterIds()) {
      push(twitterId)
    }
    const recent = [...identities].sort((left, right) => right.lastSeen - left.lastSeen)
    for (const row of recent) push(row.twitterId)
    return ordered.slice(0, cap)
  }

  async #getKind0Profiles(
    pubkeys: readonly string[],
  ): Promise<Record<string, Record<string, unknown> | null>> {
    const unique = [
      ...new Set(
        pubkeys
          .map((pubkey) => pubkey.trim().toLowerCase())
          .filter((pubkey) => /^[0-9a-f]{64}$/.test(pubkey)),
      ),
    ]
    const results: Record<string, Record<string, unknown> | null> = {}
    if (unique.length === 0) return results
    const operatorPubkeys = new Set<string>()
    try {
      const { accounts } = await readLocalAccounts()
      for (const account of accounts) {
        const hex = account.pubkey.trim().toLowerCase()
        if (/^[0-9a-f]{64}$/.test(hex)) operatorPubkeys.add(hex)
      }
    } catch {
      /* ignore */
    }
    const fromVault = this.#liveVaultPubkey()
    if (fromVault) operatorPubkeys.add(fromVault)
    const missing: string[] = []
    for (const pubkey of unique) {
      const cached = await peekProfileMetadata(pubkey)
      if (cached) {
        results[pubkey] = operatorPubkeys.has(pubkey)
          ? cached
          : externalKind0Display(cached)
        continue
      }
      if (!operatorPubkeys.has(pubkey) && !this.#externalProfilesEnabled()) {
        results[pubkey] = null
        continue
      }
      missing.push(pubkey)
    }
    if (missing.length === 0) return results
    if (this.#appMode() === 'server') {
      for (const pubkey of missing) results[pubkey] = null
      return results
    }
    const winners = await fetchKind0Batch({
      pubkeys: missing,
      relayUrls: this.#settings.relays,
    })
    for (const pubkey of missing) {
      const winner = winners.get(pubkey)
      if (!winner) {
        results[pubkey] = null
        continue
      }
      const metadata = await saveKind0Event(winner.event)
      if (!metadata) {
        results[pubkey] = null
        continue
      }
      results[pubkey] = operatorPubkeys.has(pubkey)
        ? metadata
        : externalKind0Display(metadata)
    }
    return results
  }

  #notifyLiveFrontier(): void {
    if (
      !this.#liveSupervisor?.running ||
      this.#syncStrategy() !== 'frontier-continuous'
    ) {
      return
    }
    void this.#readSyncRootPubkey().then((root) => {
      if (!root || !this.#liveSupervisor?.running) return
      const frontier = this.#ctx.graphManager.positiveAuthorFrontier(
        [root],
        {
          maxDepth: this.#wotMaxDegree(),
          maxAuthorsPerLevel: DEFAULT_GRAPH_SYNC_LIMITS.maxAuthorsPerLevel,
          maxTotalAuthors: DEFAULT_GRAPH_SYNC_LIMITS.maxTotalAuthors,
        },
      )
      this.#liveSupervisor.replaceAuthors(frontier.authors)
    })
  }

  async #getDemoWotStatus(): Promise<DemoWotStatus> {
    const ids = await this.#ctx.repository.getEventIdsByState(DEMO_EVENT_STATE)
    return { eventCount: ids.length }
  }

  #appMode(): AppMode {
    return this.#settings.mode ?? DEFAULT_APP_MODE
  }

  #wotMaxDegree(): number {
    return clampWotMaxDegree(this.#settings.wotMaxDegree)
  }

  #syncIntervalMinutes(): number {
    return normalizeSyncIntervalMinutes(this.#settings.syncIntervalMinutes)
  }

  #wotAutoLowerEnabled(): boolean {
    return this.#settings.wotAutoLower !== false
  }

  /**
   * Reconcile periodic maintenance and live-sync keep-warm alarms.
   * Continuous modes keep a 30s alarm so Chrome does not idle-kill the
   * worker (and dehydrate the heap) while relay subscriptions are open.
   */
  async reconcileMaintenanceAlarm(): Promise<void> {
    if (typeof chrome === 'undefined' || !chrome.alarms?.create) return
    try {
      const continuous = isContinuousSyncStrategy(this.#syncStrategy())
      const wantKeepAlive =
        continuous &&
        this.#appMode() === 'production' &&
        this.#syncStatus.state !== 'stopped'
      if (wantKeepAlive) {
        await chrome.alarms.create(LIVE_SYNC_KEEPALIVE_ALARM, {
          periodInMinutes: LIVE_SYNC_KEEPALIVE_PERIOD_MIN,
        })
      } else {
        await chrome.alarms.clear(LIVE_SYNC_KEEPALIVE_ALARM)
      }
      if (continuous) {
        await chrome.alarms.create(MAINTENANCE_ALARM, {
          periodInMinutes: WOT_SYNC_INTERVAL_DEFAULT_MINUTES,
        })
        return
      }
      const interval = this.#syncIntervalMinutes()
      if (interval === WOT_SYNC_INTERVAL_PAUSED_MINUTES) {
        await chrome.alarms.clear(MAINTENANCE_ALARM)
        return
      }
      await chrome.alarms.create(MAINTENANCE_ALARM, {
        periodInMinutes: interval,
      })
    } catch {
      // Alarms unavailable in some test environments.
    }
  }

  /**
   * Cheap wake used by the live-sync keepalive alarm. Resets Chrome's idle
   * timer while subscriptions are open; after a worker restart (status idle)
   * reconnects from durable cursors. Honors an explicit Stop.
   */
  async keepLiveSyncWarm(): Promise<void> {
    if (
      !isContinuousSyncStrategy(this.#syncStrategy()) ||
      this.#appMode() !== 'production'
    ) {
      await this.reconcileMaintenanceAlarm()
      return
    }
    if (this.#syncStatus.state === 'stopped') {
      await this.reconcileMaintenanceAlarm()
      return
    }
    if (typeof chrome !== 'undefined' && chrome.storage?.local?.get) {
      await chrome.storage.local.get(STORAGE_KEY)
    }
    if (this.#isSyncBusy()) return
    if (await this.#readSyncRootPubkey()) {
      this.#startSync()
    }
  }

  #timelineRefreshSeconds(): number {
    return normalizeTimelineRefreshSeconds(this.#settings.timelineRefreshSeconds)
  }

  async #setTimelineRefreshSeconds(value: unknown): Promise<number> {
    const next = normalizeTimelineRefreshSeconds(value)
    if (next !== this.#timelineRefreshSeconds()) {
      this.#settings.timelineRefreshSeconds = next
      await this.#persistSettings()
    }
    return next
  }

  async #setSyncIntervalMinutes(value: unknown): Promise<number> {
    const next = normalizeSyncIntervalMinutes(value)
    if (next !== this.#syncIntervalMinutes()) {
      this.#settings.syncIntervalMinutes = next
      await this.#persistSettings()
    }
    await this.reconcileMaintenanceAlarm()
    return next
  }

  async #setWotAutoLower(value: unknown): Promise<boolean> {
    if (typeof value !== 'boolean') {
      throw new Error('enabled must be a boolean')
    }
    if (value !== this.#wotAutoLowerEnabled()) {
      this.#settings.wotAutoLower = value
      await this.#persistSettings()
    }
    return value
  }

  async #setWotMaxDegree(degree: unknown): Promise<number> {
    const next = clampWotMaxDegree(degree)
    const run = async (): Promise<number> => {
      const previous = this.#wotMaxDegree()
      if (next === previous) return next
      this.#settings.wotMaxDegree = next
      await this.#persistSettings()
      this.#trustMemo.clear()
      this.#trustMemoVersion = 0
      this.#publishStateChange('wotMaxDegree', { degree: next })
      this.#publishStateChange('trustGraph')
      return next
    }
    const pending = this.#wotMaxDegreeWrite
      ? this.#wotMaxDegreeWrite.then(run, run)
      : run()
    this.#wotMaxDegreeWrite = pending
    try {
      return await pending
    } finally {
      if (this.#wotMaxDegreeWrite === pending) {
        this.#wotMaxDegreeWrite = undefined
      }
    }
  }

  #followTrustBand(): FollowTrustBand {
    return clampFollowTrustBand(
      this.#settings.followTrustRed,
      this.#settings.followTrustGreen,
    )
  }

  #followTrustBandFields(): {
    followTrustRed: number
    followTrustThreshold: number
  } {
    const band = this.#followTrustBand()
    return { followTrustRed: band.red, followTrustThreshold: band.green }
  }

  async #setWotFollowTrustBand(
    red: unknown,
    green: unknown,
  ): Promise<FollowTrustBand> {
    const next = clampFollowTrustBand(red, green)
    const run = async (): Promise<FollowTrustBand> => {
      const previous = this.#followTrustBand()
      if (sameFollowTrustBand(next, previous)) return next
      this.#settings.followTrustRed = next.red
      this.#settings.followTrustGreen = next.green
      await this.#persistSettings()
      this.#trustMemo.clear()
      this.#trustMemoVersion = 0
      this.#publishStateChange('followTrustThreshold', next)
      this.#publishStateChange('trustGraph')
      return next
    }
    const pending = this.#followTrustBandWrite
      ? this.#followTrustBandWrite.then(run, run)
      : run()
    this.#followTrustBandWrite = pending
    try {
      return await pending
    } finally {
      if (this.#followTrustBandWrite === pending) {
        this.#followTrustBandWrite = undefined
      }
    }
  }

  async #setAppMode(mode: unknown): Promise<{ mode: AppMode; seeded: boolean }> {
    const next = parseAppMode(mode)
    const previous = this.#appMode()
    let seeded = false
    try {
      await chrome.storage.session.remove([
        JUST_WORKS_DEMO_PENDING_KEY,
        JUST_WORKS_FAILED_KEY,
      ])
    } catch {
      /* session unavailable */
    }

    if (next === 'server') {
      this.#stopSync()
      this.#settings.mode = 'server'
      await this.#persistSettings()
      await this.#mirrorAppMode('server')
      await this.#flushModeCaches()
      await this.#applyModeActionChrome('server')
      await this.reconcileMaintenanceAlarm()
      if (previous !== 'server') {
        this.#publishStateChange('appMode', { mode: 'server' })
      }
      await this.#reconcileViewerOverlayForMode()
      await this.#recomputeViewer()
      this.#publishStateChange('trustGraph')
      return { mode: 'server', seeded: false }
    }

    if (previous === 'server') this.#resolver.close()

    if (next === 'demo') {
      this.#settings.mode = 'demo'
      try {
        const existing = await this.#ctx.repository.getEventIdsByState(DEMO_EVENT_STATE)
        if (existing.length === 0) {
          await this.#seedDemoWot()
          seeded = true
        }
      } catch (error) {
        this.#settings.mode = previous
        throw error
      }
      await this.#persistSettings()
      await this.#mirrorAppMode('demo')
      await this.#flushModeCaches()
      await this.#applyModeActionChrome('demo')
      if (previous !== 'demo') {
        this.#publishStateChange('appMode', { mode: 'demo' })
      }
      await this.#reconcileViewerOverlayForMode()
      await this.#recomputeViewer()
      this.#publishStateChange('trustGraph')
      return { mode: 'demo', seeded }
    }

    if (!(await this.#hasRealWritableAccount())) {
      throw new Error(VIEWER_NO_IDENTITY_ERROR)
    }

    // Enter production: wipe all demo data; production rows stay.
    await this.#clearDemoWot()
    this.#settings.mode = 'production'
    await this.#persistSettings()
    await this.#mirrorAppMode('production')
    await this.#flushModeCaches()
    await this.#applyModeActionChrome('production')
    if (previous !== 'production') {
      this.#publishStateChange('appMode', { mode: 'production' })
    }
    await this.#reconcileViewerOverlayForMode()
    await this.#recomputeViewer()
    this.#publishStateChange('trustGraph')
    if (previous === 'server') {
      await this.reconcileMaintenanceAlarm()
      const continuous = isContinuousSyncStrategy(this.#syncStrategy())
      const syncEnabled =
        continuous ||
        this.#syncIntervalMinutes() > WOT_SYNC_INTERVAL_PAUSED_MINUTES
      if (syncEnabled && (await this.#readSyncRootPubkey())) {
        this.#startSync()
      }
    }
    return { mode: 'production', seeded: false }
  }

  /** Drop in-memory trust caches and rebuild the graph for the active mode. */
  async #flushModeCaches(): Promise<void> {
    this.#trustMemo.clear()
    this.#trustMemoVersion = 0
    await this.#reloadGraph()
  }

  #liveVaultPubkey(): string | undefined {
    const active = vault.getActiveAccount()
    if (active?.pubkey) return active.pubkey.toLowerCase()
    if (!vault.isLocked()) {
      const pubkey = vault.getActivePubkey()
      if (pubkey) return pubkey.toLowerCase()
    }
    return undefined
  }

  async #hasRealWritableAccount(): Promise<boolean> {
    if (!(await vault.exists())) return false
    if (vault.isLocked()) {
      const unlocked = await vault.unlock('')
      if (!unlocked) return true
    }
    return vault.listAccounts().some((row) => isWritableNostrAccount(row))
  }

  async #mirrorAppMode(mode: AppMode): Promise<void> {
    await chrome.storage.local.set({ [APP_MODE_STORAGE_KEY]: mode })
  }

  async #applyModeActionChrome(mode: AppMode): Promise<void> {
    try {
      if (mode === 'server') {
        await chrome.action.setBadgeText({ text: 'SRV' })
        await chrome.action.setBadgeBackgroundColor({ color: '#d97706' })
        await chrome.action.setTitle({ title: 'Attention (Server)' })
        return
      }
      if (mode === 'demo') {
        await chrome.action.setBadgeText({ text: 'DEMO' })
        await chrome.action.setBadgeBackgroundColor({ color: '#0ea5e9' })
        await chrome.action.setTitle({ title: 'Attention (Demo)' })
        return
      }
      const incomplete = await this.#liveSetupIncomplete()
      if (incomplete) {
        await chrome.action.setBadgeText({ text: '!' })
        await chrome.action.setBadgeBackgroundColor({ color: '#f59e0b' })
        await chrome.action.setTitle({
          title: 'Attention — finish Nostr setup',
        })
        return
      }
      await chrome.action.setBadgeText({ text: '' })
      await chrome.action.setTitle({ title: 'Attention' })
    } catch {
      /* action APIs unavailable in some test harnesses */
    }
  }

  async #liveSetupIncomplete(): Promise<boolean> {
    try {
      const report = await this.#loadActiveXAccount()
      const twitterId = normalizeBoundTwitterId(report?.twitterId)
      if (!twitterId) return false
      const pubkey = this.#operator().pubkey
      const { accounts } = await readLocalAccounts()
      const bound = findAccountByBoundTwitterId(
        listLocalBoundAccountViews(accounts),
        twitterId,
      )
      if (!bound) return true
      const completeness = await this.#operatorBindingCompleteness(
        twitterId,
        bound.pubkey ?? pubkey,
      )
      return liveSetupIssues(completeness).length > 0
    } catch {
      return false
    }
  }

  async #clearDemoWot(
    options: { clearOverlay?: boolean } = {},
  ): Promise<DemoWotClearResult> {
    await this.#demoGrow?.abort()
    this.#demoGrowCatchUpDone = false
    const demoKind0 = (await this.#ctx.repository.getEventsByKind(0)).filter(
      (event) =>
        event.state === DEMO_EVENT_STATE || isDemoWotEvent(event),
    )
    await forgetProfileMetadata(demoKind0.map((event) => event.pubkey))

    const ids = await this.#ctx.repository.getEventIdsByState(DEMO_EVENT_STATE)
    let deleted = 0
    for (const eventId of ids) {
      if (await this.#ctx.repository.deleteEvent(eventId)) deleted += 1
    }
    await this.#reloadGraph()
    if (options.clearOverlay) {
      await this.#clearViewerOverlay()
      await this.#recomputeViewer()
    } else {
      this.#publishStateChange('trustGraph')
    }
    return { deleted, eventCount: 0 }
  }

  async #ensureDemoWotChainIdentities(): Promise<void> {
    const identities = await this.#ctx.repository.getAllXIdentities()
    const missing = demoWotMissingChainMembers(
      identities.map((row) => ({
        twitterId: row.twitterId,
        handle: row.handle,
        lastSeen: row.lastSeen,
      })),
    )
    if (missing.length === 0) return
    const now = this.#now()
    for (const member of missing) {
      const record: XIdentityRecord = {
        twitterId: member.twitterId,
        handle: member.handle,
        displayName: member.displayName,
        ...(member.verifiedType ? { verifiedType: member.verifiedType } : {}),
        ...(member.affiliationBadgePath
          ? { affiliationBadgePath: member.affiliationBadgePath }
          : {}),
        ...(member.affiliationLabel
          ? { affiliationLabel: member.affiliationLabel }
          : {}),
        state: 'unverified',
        createdAt: now,
        updatedAt: now,
        lastSeen: now,
      }
      await this.#putXIdentity(record)
      await this.#syncXIdentityStatus(member.twitterId)
      const latest =
        (await this.#ctx.repository.getXIdentity(member.twitterId)) ?? record
      this.#publishStateChange('identity', {
        twitterId: latest.twitterId,
        state: latest.state,
        handle: latest.handle,
        statusChanged: true,
        ...(latest.proofSource ? { proofSource: latest.proofSource } : {}),
      })
    }
  }

  async #demoWotExcludedTwitterIds(): Promise<string[]> {
    const ids = new Set<string>()
    const activeAccount = vault.getActiveAccount()
    if (activeAccount) {
      for (const id of boundTwitterIdsOf(activeAccount)) ids.add(id)
    }
    const activeX = await this.#loadActiveXAccount()
    const fromX = normalizeBoundTwitterId(activeX?.twitterId)
    if (fromX) ids.add(fromX)
    return [...ids]
  }

  /** Alias the current signed-in X onto the vault person node (same heap index). */
  async #bindOperatorHeapIdentities(): Promise<void> {
    if (this.#appMode() === 'demo') return
    const ids = await this.#demoWotExcludedTwitterIds()
    const vaultPubkey = this.#operator().pubkey
    for (const twitterId of ids) {
      if (!vaultPubkey) continue
      this.#ctx.graphManager.bindTwitterIdentity(twitterId, vaultPubkey)
    }
  }

  #syncDemoRootTwitterId(): void {
    if (this.#appMode() !== 'demo') {
      this.#ctx.demoRootTwitterId = undefined
      return
    }
    this.#ctx.demoRootTwitterId = this.#operatorTwitterId()
  }

  /**
   * Drop leftover demo-actor `eventNpub` so production never treats a
   * derived placeholder as a 32009 projection.
   */
  async #stripDemoActorEventNpub(): Promise<void> {
    const now = this.#now()
    const identities = await this.#ctx.repository.getAllXIdentities()
    for (const existing of identities) {
      if (!isDemoActorNpub(existing.twitterId, existing.eventNpub)) continue
      const next = { ...existing, updatedAt: now }
      delete next.eventNpub
      delete next.eventDate
      delete next.eventId
      delete next.eventIssuer
      await this.#putXIdentity(next)
      await this.#syncXIdentityStatus(existing.twitterId)
    }
  }

  /**
   * Point Graph You at demoActorPubkey(signed-in X). Does not re-seed,
   * reload the heap, or delete anyone's demo events.
   */
  async #adoptDemoRootTwitterId(twitterId: string): Promise<void> {
    if (this.#appMode() !== 'demo') return
    const tid = normalizeBoundTwitterId(twitterId)
    if (!tid) return
    if (this.#demoWotAdoptInFlight) {
      await this.#demoWotAdoptInFlight
      return this.#adoptDemoRootTwitterId(twitterId)
    }
    const run = (async () => {
      if (this.#ctx.demoRootTwitterId === tid) return
      const previous = this.#ctx.demoRootTwitterId
      this.#ctx.demoRootTwitterId = tid
      await this.#recomputeViewer()
      if (previous) this.#enqueueDemoGrow(previous)
    })()
    this.#demoWotAdoptInFlight = run.finally(() => {
      this.#demoWotAdoptInFlight = undefined
    })
    await this.#demoWotAdoptInFlight
  }

  /**
   * Local-only demo graph. Kind 32009 rows include a short `content` quote
   * for StatementScan. Demo authors also get local kind-0 + profile-cache
   * chrome (name + HTTPS picture). Chain accounts are seeded into
   * `xIdentities` first so Panel and Graph can resolve chrome; post subjects
   * come from observed `xPosts` only — demo never synthesizes posts.
   * Graph You / root is `demoActorPubkey(signed-in X)`, or the sentinel
   * (`demoOperatorPubkey`) when nobody is signed in.
   * Existing demo graphs keep truncated npubs until re-seed: send
   * `SEED_DEMO_WOT` (clears, then ingests), or leave Demo and re-enter
   * (`SET_APP_MODE` production clears; demo seeds when the demo store is empty).
   */
  async #seedDemoWot(): Promise<DemoWotSeedResult> {
    // Demo operator sentinel (in-code) — no vault key required.
    const rootPubkey = this.#requireOperatorPubkey()
    const cleared = await this.#clearDemoWot()
    await this.#ensureDemoWotChainIdentities()
    this.#syncDemoRootTwitterId()

    const identities = await this.#ctx.repository.getAllXIdentities()
    const posts = await this.#ctx.repository.getAllXPosts()
    const excludeTwitterIds = await this.#demoWotExcludedTwitterIds()
    const plan = planDemoWotNetwork({
      users: identities.map((row) => ({
        twitterId: row.twitterId,
        handle: row.handle,
        lastSeen: row.lastSeen,
        ...(row.displayName ? { displayName: row.displayName } : {}),
      })),
      posts: posts.map((row) => ({
        postId: row.postId,
        lastSeen: row.lastSeen,
        ...(row.authorTwitterId ? { authorTwitterId: row.authorTwitterId } : {}),
        createdAt: row.createdAt,
      })),
      ...(excludeTwitterIds.length > 0 ? { excludeTwitterIds } : {}),
    })

    const rootTwitterId = this.#operatorTwitterId()
    const fakePubkeys: string[] = []
    let created = 0
    for (let i = 0; i < plan.fakeAuthorCount; i += 1) {
      const slot = plan.authors[i]
      if (!slot) {
        throw new Error(`Missing demo author slot at ${i}`)
      }
      fakePubkeys.push(demoActorPubkey(slot.twitterId))
    }

    await this.#stripDemoActorEventNpub()

    const baseCreatedAt = Math.floor(this.#now() / 1_000)

    for (let i = 0; i < plan.fakeAuthorCount; i += 1) {
      const pubkey = fakePubkeys[i]
      if (!pubkey) {
        throw new Error(`Missing demo author pubkey at ${i}`)
      }
      const profile = demoWotAuthorProfile(i, plan.authors[i])
      const metadata = {
        name: profile.name,
        display_name: profile.display_name,
        picture: profile.picture,
      }
      const event = unsignedDemoEvent(
        {
          kind: 0,
          created_at: baseCreatedAt,
          tags: DEMO_WOT_EXTRA_TAGS.map((tag) => [...tag]),
          content: JSON.stringify(metadata),
        },
        pubkey,
      )
      await this.#ctx.repository.ingestEvent({
        event,
        state: DEMO_EVENT_STATE,
      })
      created += 1
    }

    if (rootTwitterId) {
      if (await this.#ensureDemoActorKind0(rootTwitterId, rootPubkey)) {
        created += 1
      }
    }

    for (let i = 0; i < plan.statements.length; i += 1) {
      if (i > 0 && i % 32 === 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
      }
      const row = plan.statements[i]!
      const authorPubkey =
        row.authorIndex === -1 ? rootPubkey : fakePubkeys[row.authorIndex]
      if (!authorPubkey) continue
      let subject = materializeDemoSubject(row.subject, fakePubkeys)
      if (
        row.subject.type === 'user' &&
        isDemoWotChainTwitterId(row.subject.twitterId)
      ) {
        subject = {
          type: 'p',
          value: demoActorPubkey(row.subject.twitterId),
        }
      }
      await this.#ingestUnsignedDemo32009({
        authorPubkey,
        subject,
        value: row.value,
        content: row.content,
        createdAt: baseCreatedAt + i,
        validate: i === 0,
      })
      created += 1
    }

    for (let i = 0; i < plan.ratings.length; i += 1) {
      if (i % 32 === 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
      }
      const row = plan.ratings[i]!
      const authorPubkey =
        row.authorIndex === -1 ? rootPubkey : fakePubkeys[row.authorIndex]
      if (!authorPubkey) continue
      const subject = materializeDemoSubject(row.subject, fakePubkeys)
      const publishTags = defaultTrustPublishTags(subject)
      const template = await buildKind32014Event({
        subject,
        score: row.score,
        context: ratingPublishContextForSubject(subject),
        scopes: publishTags.scopes,
        k: publishTags.k,
        labels: row.labels,
        content: '',
        createdAt: baseCreatedAt + plan.statements.length + i,
        extraTags: DEMO_WOT_EXTRA_TAGS.map((tag) => [...tag]),
      })
      const event = unsignedDemoEvent(template, authorPubkey)
      if (i === 0) {
        const validation = await validateKind32014Event(event, {
          verifyEvent: false,
        })
        if (!validation.valid) {
          throw new Error(validation.errors.join('; '))
        }
      }
      await this.#ctx.repository.ingestEvent({
        event,
        state: DEMO_EVENT_STATE,
      })
      created += 1
    }

    await this.#reloadGraph()
    await this.#pruneOrphanXPosts()
    this.#publishStateChange('trustGraph')

    // Guardrail: demo ids must never sit in the outbox.
    const demoIds = await this.#ctx.repository.getEventIdsByState(DEMO_EVENT_STATE)
    for (const eventId of demoIds) {
      const outbox = await this.#ctx.repository.getOutbox(eventId)
      if (outbox) {
        await this.#ctx.repository.deleteOutbox(eventId)
        throw new Error('Demo WoT event was incorrectly enqueued for publish')
      }
    }

    this.#demoGrowCatchUpDone = true
    void this.#catchUpDemoGrowth().catch(() => undefined)

    return {
      eventCount: created,
      fakeAuthors: plan.fakeAuthorCount,
      maxDepth: plan.maxDepth,
      statements: created,
      identitySubjects: plan.userSubjects,
      postSubjects: plan.postSubjects,
      clearedBeforeSeed: cleared.deleted,
    }
  }

  async #ingestUnsignedDemo32009(input: {
    authorPubkey: string
    subject: TrustSubject
    value: TrustValue
    content: string
    createdAt: number
    validate?: boolean
  }): Promise<EventRecord> {
    const context = trustPublishContextForSubject(input.subject)
    const extraTags = DEMO_WOT_EXTRA_TAGS.map((tag) => [...tag])
    const content = sanitizeTrustContent(input.content)
    const template =
      input.subject.type === 'p'
        ? await buildKind32009Event({
            pubkey: input.subject.value,
            value: input.value,
            context,
            delegate: input.value === '1',
            content,
            createdAt: input.createdAt,
            extraTags,
          })
        : input.subject.value.startsWith('post:id:')
          ? await buildKind32014Event({
              subject: input.subject,
              score:
                input.value === ''
                  ? ''
                  : input.value === '1'
                    ? '80'
                    : input.value === '-1'
                      ? '20'
                      : '0',
              scopes: [X_TRUST_SCOPE],
              content,
              createdAt: input.createdAt,
              extraTags,
            })
          : await buildKind32010Event({
              subject: input.subject.value,
              scope: X_TRUST_SCOPE,
              value: input.value,
              context,
              delegate: input.value === '1',
              content,
              createdAt: input.createdAt,
              extraTags,
            })
    const event = unsignedDemoEvent(template, input.authorPubkey)
    if (input.validate) {
      const validation =
        template.kind === 32010
          ? await validateKind32010Event(event, { verifyEvent: false })
          : template.kind === 32014
            ? await validateKind32014Event(event, { verifyEvent: false })
            : await validateKind32009Event(event, { verifyEvent: false })
      if (!validation.valid) {
        throw new Error(validation.errors.join('; '))
      }
    }
    return this.#ctx.repository.ingestEvent({
      event,
      state: DEMO_EVENT_STATE,
    })
  }

  /** Wait until the demo grower is idle. Tests and shutdown use this. */
  settleDemoGrowth(): Promise<void> {
    return this.#demoGrow?.settle() ?? Promise.resolve()
  }

  #demoGrower(): DemoWotGrower {
    if (!this.#demoGrow) {
      this.#demoGrow = createDemoWotGrower({
        isDemo: () => this.#appMode() === 'demo',
        currentPubkey: () => this.#operator().pubkey ?? '',
        currentTwitterId: () => this.#operatorTwitterId(),
        statementCount: () => this.#ctx.graphManager.listStatements().length,
        isWoven: (twitterId) => this.#demoSubjectWoven(twitterId),
        pairExists: (authorPubkey, subjectTwitterId) =>
          this.#demoPairExists(authorPubkey, subjectTwitterId),
        peerTwitterIds: () => this.#demoWovenUserIds(),
        prepare: async () => {
          await this.#ctx.graphManager.ensureLoaded()
        },
        ensureAuthorKind0: async (twitterId) => {
          await this.#ensureDemoActorKind0(twitterId, demoActorPubkey(twitterId))
        },
        ingestUserTrust: async (row) => {
          const stored = await this.#ingestUnsignedDemo32009({
            authorPubkey: row.authorPubkey,
            subject: {
              type: 'i',
              value: `user:id:${row.subjectTwitterId}`,
            },
            value: row.value,
            content: row.content,
            createdAt: Math.floor(this.#now() / 1_000),
            validate: true,
          })
          this.#ctx.graphManager.applyRecord(stored)
        },
        publishTrustGraph: () => {
          this.#trustMemo.clear()
          this.#trustMemoVersion = this.#ctx.graphManager.graphVersion
          this.#publishStateChange('trustGraph')
        },
      })
    }
    return this.#demoGrow
  }

  #enqueueDemoGrow(twitterId: string): void {
    if (this.#appMode() !== 'demo') return
    this.#demoGrower().enqueue(twitterId)
  }

  #scheduleDemoGrowCatchUp(): void {
    if (this.#appMode() !== 'demo' || this.#demoGrowCatchUpDone) return
    this.#demoGrowCatchUpDone = true
    void this.#catchUpDemoGrowth().catch(() => undefined)
  }

  async #catchUpDemoGrowth(): Promise<void> {
    if (this.#appMode() !== 'demo') return
    const existing = await this.#ctx.repository.getEventIdsByState(DEMO_EVENT_STATE)
    if (existing.length === 0) return
    await this.#ctx.graphManager.ensureLoaded()
    const identities = await this.#ctx.repository.getAllXIdentities()
    for (const row of identities) {
      if (isDemoWotChainTwitterId(row.twitterId)) continue
      if (this.#demoSubjectWoven(row.twitterId)) continue
      this.#enqueueDemoGrow(row.twitterId)
    }
  }

  #demoStatements(): EventRecord[] {
    return this.#ctx.graphManager.listStatements()
  }

  #demoSubjectWoven(twitterId: string): boolean {
    const userSubject = `user:id:${twitterId}`
    const pubkey = demoActorPubkey(twitterId)
    for (const edge of this.#demoStatements()) {
      if (edge.subjectType === 'i' && edge.subject === userSubject) return true
      if (edge.subjectType === 'p' && edge.subject?.toLowerCase() === pubkey) {
        return true
      }
    }
    return false
  }

  #demoPairExists(authorPubkey: string, subjectTwitterId: string): boolean {
    const author = authorPubkey.trim().toLowerCase()
    const userSubject = `user:id:${subjectTwitterId}`
    const person = demoActorPubkey(subjectTwitterId)
    for (const edge of this.#demoStatements()) {
      if (edge.pubkey !== author) continue
      if (edge.subjectType === 'i' && edge.subject === userSubject) return true
      if (edge.subjectType === 'p' && edge.subject?.toLowerCase() === person) {
        return true
      }
    }
    return false
  }

  #demoWovenUserIds(): string[] {
    const ids = new Set<string>()
    for (const edge of this.#demoStatements()) {
      if (edge.subjectType !== 'i' || !edge.subject?.startsWith('user:id:')) {
        continue
      }
      const id = edge.subject.slice('user:id:'.length)
      if (/^\d+$/.test(id)) ids.add(id)
    }
    return [...ids]
  }

  async #deleteUserData(mode: unknown): Promise<DeleteUserDataResult> {
    if (mode !== 'all' && mode !== 'keys' && mode !== 'cache') {
      throw new Error('Invalid delete mode')
    }
    const deleteMode = mode as DeleteUserDataMode
    await this.#clearViewerOverlay()
    this.#publishStateChange('viewer', this.#viewerState())

    if (deleteMode === 'cache' || deleteMode === 'all') {
      await this.#clearCachedData()
    }
    if (deleteMode === 'keys' || deleteMode === 'all') {
      await this.#destroyKeysAndLogout()
    }
    if (deleteMode === 'all') {
      await this.#clearExtensionLocalState()
    }
    if (deleteMode === 'keys' || deleteMode === 'all') {
      resetJustWorksProvisionKick()
      try {
        await chrome.storage.session.remove([
          JUST_WORKS_DEMO_PENDING_KEY,
          JUST_WORKS_FAILED_KEY,
          VIEWER_OVERLAY_SESSION_KEY,
        ])
      } catch {
        /* session unavailable */
      }
      requestPanelSessionRecompute()
    }

    return { mode: deleteMode }
  }

  async #clearSyncData(): Promise<{
    events: number
    cursors: number
    observations: number
  }> {
    const account = await this.#loadActiveXAccount()
    assertAdminKeyScenarioOperator(account?.handle)
    const previous = this.#syncController
    this.#syncController = undefined
    this.#liveSupervisor?.stop()
    this.#liveSupervisor = undefined
    previous?.abort()
    this.#syncStatus = { state: 'idle' }
    this.#trustMemo.clear()
    this.#trustMemoVersion = 0
    const counts = await this.#ctx.repository.clearSyncData()
    await this.#ctx.graphManager.load()
    this.#publishStateChange('trustGraph')
    if (
      this.#appMode() === 'production' &&
      isContinuousSyncStrategy(this.#syncStrategy())
    ) {
      this.#startSync()
    }
    return counts
  }

  async #clearCachedData(): Promise<void> {
    this.#liveSupervisor?.stop()
    this.#liveSupervisor = undefined
    this.#syncController?.abort()
    this.#syncController = undefined
    this.#syncStatus = { state: 'idle' }
    this.#activeXAccount = undefined
    this.#trustMemo.clear()
    this.#trustMemoVersion = 0
    await this.#ctx.repository.clearAllStores()
    await dropObsoleteKind0StorageKeys().catch(() => undefined)
    this.#ctx.graphManager.clear()
    void chrome.storage.session
      .remove([ACTIVE_X_ACCOUNT_SESSION_KEY, VIEWER_OVERLAY_SESSION_KEY])
      .catch(() => undefined)
    this.#publishStateChange('trustGraph')
  }

  async #destroyKeysAndLogout(): Promise<void> {
    await vault.destroy()
    await clearLocalAccounts({
      reason: 'destroy',
      extraRemove: ['autoLockMs', 'vaultUnlockGuard'],
    })
    await chrome.storage.sync.remove('myPubkey')
    config.myPubkey = ''
  }

  async #clearExtensionLocalState(): Promise<void> {
    this.#settings = {
      relays: [...DEFAULT_RELAYS],
      mode: DEFAULT_APP_MODE,
      wotMaxDegree: WOT_MAX_DEGREE_DEFAULT,
      followTrustRed: FOLLOW_TRUST_RED_DEFAULT,
      followTrustGreen: FOLLOW_TRUST_GREEN_DEFAULT,
      syncIntervalMinutes: WOT_SYNC_INTERVAL_DEFAULT_MINUTES,
      timelineRefreshSeconds: TIMELINE_REFRESH_DEFAULT_SECONDS,
      wotAutoLower: true,
      syncStrategy: DEFAULT_SYNC_STRATEGY,
      externalProfilesEnabled: EXTERNAL_PROFILES_DEFAULT,
      autoSelfBind: true,
    }
    await chrome.storage.session.remove(RESOLVE_TIMING_STORAGE_KEY).catch(() => undefined)
    await chrome.storage.local.remove([
      STORAGE_KEY,
      APP_MODE_STORAGE_KEY,
      RESOLVE_TIMING_STORAGE_KEY,
      'activityLog',
      'allowedDomains',
      'dismissedDomains',
      'weblnAllowedDomains',
      'identityDisabledSites',
      'dismissedRelays',
      'relayFlags',
    ])
    await removeOperatorLifecycle()
    await this.#settingsStore.write({
      relays: [...DEFAULT_RELAYS],
      mode: DEFAULT_APP_MODE,
      wotMaxDegree: WOT_MAX_DEGREE_DEFAULT,
      followTrustRed: FOLLOW_TRUST_RED_DEFAULT,
      followTrustGreen: FOLLOW_TRUST_GREEN_DEFAULT,
      syncIntervalMinutes: WOT_SYNC_INTERVAL_DEFAULT_MINUTES,
      timelineRefreshSeconds: TIMELINE_REFRESH_DEFAULT_SECONDS,
      wotAutoLower: true,
      syncStrategy: DEFAULT_SYNC_STRATEGY,
      externalProfilesEnabled: EXTERNAL_PROFILES_DEFAULT,
      autoSelfBind: true,
    })
    await this.reconcileMaintenanceAlarm()
    await this.reconcileStoragePruneAlarm()
    await this.#applyModeActionChrome(DEFAULT_APP_MODE)
    const local = (await chrome.storage.local.get(null)) as Record<
      string,
      unknown
    >
    const profileKeys = Object.keys(local).filter((key) =>
      key.startsWith('profile_'),
    )
    if (profileKeys.length > 0) {
      await chrome.storage.local.remove(profileKeys)
    }
  }

  #publishStateChange<T extends StateTopic>(
    topic: T,
    payload?: StateTopicPayloads[T],
  ): void {
    const message = stateTopicMessage(topic, payload)
    try {
      void chrome.runtime.sendMessage(message).catch(() => undefined)
    } catch {
      /* no extension page listening */
    }
    if (!STATE_TOPICS[topic].tabs) return
    if (topic === 'trustGraph') {
      this.#scheduleTrustGraphTab(
        payload as StateTopicPayloads['trustGraph'] | undefined,
      )
      return
    }
    this.#sendToXTabs(message)
  }

  /**
   * One x.com refresh per burst. Each stored event used to message the tab,
   * and the content script redrew every visible post for each one.
   */
  #scheduleTrustGraphTab(payload: StateTopicPayloads['trustGraph'] | undefined): void {
    if (payload?.scope === 'ratings') this.#trustGraphTabRatings = true
    else this.#trustGraphTabFull = true
    if (this.#trustGraphTabTimer !== undefined) return
    this.#trustGraphTabTimer = setTimeout(() => {
      this.#trustGraphTabTimer = undefined
      const full = this.#trustGraphTabFull
      const ratings = this.#trustGraphTabRatings
      this.#trustGraphTabFull = false
      this.#trustGraphTabRatings = false
      if (!full && !ratings) return
      this.#sendToXTabs({
        ...stateTopicMessage(
          'trustGraph',
          full ? undefined : { scope: 'ratings' },
        ),
        forPage: true,
      })
    }, this.#timelineRefreshSeconds() * 1000)
  }

  #sendToXTabs(message: unknown): void {
    void chrome.tabs
      .query({
        url: [
          'https://x.com/*',
          'https://www.x.com/*',
          'https://twitter.com/*',
          'https://www.twitter.com/*',
        ],
      })
      .then((tabs) => {
        for (const tab of tabs) {
          if (tab.id === undefined) continue
          void chrome.tabs.sendMessage(tab.id, message).catch(() => undefined)
        }
      })
      .catch(() => undefined)
  }


  async #putXIdentity(identity: XIdentityRecord): Promise<void> {
    const next = this.#withoutDemoActorEventNpub(identity)
    await this.#ctx.repository.putXIdentity(next)
    this.#ctx.graphManager.putIdentityChrome(next)
  }

  #withoutDemoActorEventNpub(identity: XIdentityRecord): XIdentityRecord {
    if (!isDemoActorNpub(identity.twitterId, identity.eventNpub)) return identity
    const next = { ...identity }
    delete next.eventNpub
    delete next.eventDate
    delete next.eventId
    delete next.eventIssuer
    return next
  }

  async #writeXPostChrome(
    input: {
      postId: string
      authorTwitterId?: string
      authorHandle?: string
      headline?: string
      role?: XPostRecord['role']
      parentPostId?: string
    },
    observedAt?: number,
  ): Promise<XPostRecord> {
    const row =
      observedAt === undefined
        ? await this.#ctx.repository.upsertXPostChrome(input)
        : await this.#ctx.repository.upsertXPostChrome(input, observedAt)
    this.#ctx.graphManager.putPostChrome(row)
    return row
  }

  async #twitterIdForNpub(npubOrHex: string): Promise<string | undefined> {
    const wanted = normalizeNpubOrHex(npubOrHex)
    if (wanted.hex) {
      await this.#ctx.graphManager.ensureLoaded()
      const hit = this.#ctx.graphManager.twitterIdForPubkey(wanted.hex)
      if (hit) return hit
    }
    return this.#ctx.repository.twitterIdForNpub(npubOrHex)
  }

  async #normalizeSelectedSubject(
    selected: SelectedSubject,
  ): Promise<SelectedSubject> {
    if (selected.subject.type !== 'p') return selected
    const twitterId = await this.#twitterIdForNpub(selected.subject.value)
    if (!twitterId) return selected
    return {
      ...selected,
      subject: { type: 'i', value: `user:id:${twitterId}` },
    }
  }

  async #pruneIneligibleRatingEvents(): Promise<void> {
    const events = await this.#ctx.repository.getEventsByKind(RATING_STATEMENT_KIND)
    for (const event of events) {
      if (isEligibleXRatingScope(scopesFromEventTags(event.tags))) continue
      await this.#ctx.repository.deleteEvent(event.id)
    }
  }

  async #openSidePanel(
    subject: TrustSubject,
    context: string | undefined,
    tabId: number | undefined,
    postChrome?: {
      headline?: string
      authorTwitterId?: string
      authorHandle?: string
    },
  ): Promise<{ opened: boolean; subject: TrustSubject }> {
    const selected = this.#selectedSubjectFromRequest(subject, context)

    // Never call chrome.sidePanel.open here. This handler runs after
    // `backendPromise`, which drops the user gesture Chrome requires.
    // The SW message listener opens the panel in the same turn as the click.
    try {
      await chrome.storage.session.set({ [OPEN_NOTES_ON_LAUNCH_KEY]: true })
    } catch {
      /* session storage unavailable */
    }
    const normalized = await this.#normalizeSelectedSubject(selected)
    await this.#commitSelectedSubject(normalized)
    await this.#rememberOpenedPost(normalized.subject, postChrome)
    return { opened: typeof tabId === 'number', subject: normalized.subject }
  }

  /**
   * Notes opened on a visible post. Store its on-screen chrome even when
   * there is no trust or rating yet. The pruner keeps the selected post and
   * drops the row later if it is left without evidence.
   */
  async #rememberOpenedPost(
    subject: TrustSubject,
    postChrome?: {
      headline?: string
      authorTwitterId?: string
      authorHandle?: string
    },
  ): Promise<void> {
    if (subject.type !== 'i') return
    const parsed = parseCanonicalTwitterSubject(subject.value)
    if (parsed?.type !== 'post') return
    const chrome = sanitizeXPostChromeInput({
      ...postChrome,
      postId: parsed.postId,
    })
    if (!chrome) return
    await this.#writeXPostChrome(
      {
        postId: chrome.postId,
        ...(chrome.authorTwitterId
          ? { authorTwitterId: chrome.authorTwitterId }
          : {}),
        ...(chrome.authorHandle ? { authorHandle: chrome.authorHandle } : {}),
        ...(chrome.headline ? { headline: chrome.headline } : {}),
      },
      this.#now(),
    )
  }

  async #selectSubject(
    subject: TrustSubject,
    context: string | undefined,
  ): Promise<{ subject: TrustSubject }> {
    const selected = this.#selectedSubjectFromRequest(subject, context)
    try {
      await chrome.storage.session.set({ [OPEN_NOTES_ON_LAUNCH_KEY]: true })
    } catch {
      /* session storage unavailable */
    }
    const normalized = await this.#normalizeSelectedSubject(selected)
    await this.#commitSelectedSubject(normalized)
    return { subject: normalized.subject }
  }

  #selectedSubjectFromRequest(
    subject: TrustSubject,
    context: string | undefined,
  ): SelectedSubject {
    const subjectError = getTrustSubjectValidationError(subject)
    if (subjectError) throw new Error(subjectError)
    const resolvedContext = context ?? ''
    if (!isCanonicalTrustContext(resolvedContext)) {
      throw new Error('Context is not canonical')
    }
    return {
      subject: { ...subject },
      ...(resolvedContext !== '' ? { context: resolvedContext } : {}),
    }
  }

  async #getSelectedSubjectSnapshot(): Promise<SelectedSubjectSnapshot> {
    const selected = await this.#readSelectedSubject()
    const history = await this.#readSelectedSubjectHistory()
    return { selected, ...selectedSubjectHistoryFlags(history) }
  }

  async #moveSelectedSubjectHistory(
    direction: SelectedSubjectHistoryDirection,
  ): Promise<SelectedSubjectSnapshot> {
    const history = await this.#readSelectedSubjectHistory()
    const moved = moveSelectedSubjectHistory(history, direction)
    if (!moved) return this.#getSelectedSubjectSnapshot()
    const selected = moved.entries[moved.index]
    if (!selected) return this.#getSelectedSubjectSnapshot()
    await this.#persistSelectedSubject(selected, moved)
    this.#publishStateChange('selectedSubject', selected)
    return { selected, ...selectedSubjectHistoryFlags(moved) }
  }

  async #commitSelectedSubject(selected: SelectedSubject): Promise<void> {
    const current = await this.#readSelectedSubject()
    let history = await this.#readSelectedSubjectHistory()
    if (
      history.entries.length === 0 &&
      current &&
      selectedSubjectIdentity(current) !== selectedSubjectIdentity(selected)
    ) {
      history = pushSelectedSubjectHistory(history, current)
    }
    history = pushSelectedSubjectHistory(history, selected)
    await this.#persistSelectedSubject(selected, history)
    this.#publishStateChange('selectedSubject', selected)
  }

  async #persistSelectedSubject(
    selected: SelectedSubject,
    history: SelectedSubjectHistory,
  ): Promise<void> {
    try {
      await chrome.storage.session.set({
        [SELECTED_SUBJECT_STORAGE_KEY]: selected,
        [SELECTED_SUBJECT_HISTORY_STORAGE_KEY]: history,
      })
    } catch {
      /* session storage unavailable */
    }
  }

  async #readSelectedSubject(): Promise<SelectedSubject | null> {
    try {
      const stored = await chrome.storage.session.get(
        SELECTED_SUBJECT_STORAGE_KEY,
      )
      const value = stored[SELECTED_SUBJECT_STORAGE_KEY]
      return isSelectedSubject(value) ? value : null
    } catch {
      return null
    }
  }

  async #readSelectedSubjectHistory(): Promise<SelectedSubjectHistory> {
    try {
      const stored = await chrome.storage.session.get(
        SELECTED_SUBJECT_HISTORY_STORAGE_KEY,
      )
      const value = stored[SELECTED_SUBJECT_HISTORY_STORAGE_KEY]
      return isSelectedSubjectHistory(value)
        ? value
        : emptySelectedSubjectHistory()
    } catch {
      return emptySelectedSubjectHistory()
    }
  }
}
