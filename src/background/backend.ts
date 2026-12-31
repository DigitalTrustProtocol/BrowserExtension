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
import { AsyncLock } from '../vault/utils/async-lock.ts'
import { DATA_CONSENT_KEY } from '../shared/data-consent.ts'
import {
  closeModeQuestion,
  isModeQuestionOpen,
  MODE_QUESTION_KEY,
} from '../shared/mode-question.ts'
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
import { clearAllRoamingSyncData } from '../vault/browser-key-roaming.ts'
import { readEasyBlobsMap } from '../vault/easy-roaming.ts'
import { isRecoverableKey } from '../accounts/unsaved-key.ts'
import { markKeysSaved, readSavedKeys } from '../accounts/saved-keys.ts'
import {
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
  buildAvatarFromObservation,
  nextIdentityLink,
  npubFromPubkey,
  preserveAvatarFields,
  pubkeyFromNpub,
} from '../identity/x-identity-row'
import { parseHeapIndexId, parseWireCenterId } from '../graph/adapter'
import {
  incomingSubjectKeys,
  isArtifactSubject,
  selectIncomingUserStatements,
  selectOutgoingUserStatements,
  type GraphBounds,
  type OthersResult,
  type RatingQuery,
  type RatingQueryResult,
  type ResolveBounds,
  type BindingQueryResult,
  type SignerBindingsQueryResult,
  type TrustQuery,
  type TrustQueryResult,
  type TrustSubject,
} from '../graph'
import {
  DEFAULT_GRAPH_SYNC_LIMITS,
  DurableOutboxPublisher,
  LiveSyncSupervisor,
  OUTBOX_HOLD_ALARM,
  OUTBOX_ALARM_MIN_MS,
  OUTBOX_HOLD_MAX_MS,
  RelaySynchronizer,
  awaitedKeys,
  systemClock,
  type EventIngestResult,
  type GraphSyncLimits,
  type LiveSyncStatus,
  type OutboxPublishResult,
  type RelayPublishClient,
  type RelayQueryClient,
  type RelaySubscribeClient,
  type SynchronizeResult,
  type TrustNetworkLimits,
} from '../relay'
import {
  AttentionXRepository,
  DEMO_EVENT_STATE,
  addressKeyForEvent,
  eventAddress,
  type EventRecord,
  type IdleSubjectScan,
  type AvatarRecord,
  type PostRecord,
} from '../storage'
import {
  exportChromeStorageAreas,
  type ChromeStorageExport,
} from '../shared/chrome-storage-export.ts'
import { normalizeRelayUrl } from '../shared/url.ts'
import { isFutureDated } from '../lib/nostr/addressable-tags'
import { STATEMENT_KINDS } from '../lib/nostr/statement-kinds'
import {
  BACKGROUND_API_VERSION,
  DEFAULT_RELAYS,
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
  type UnboundSignerRow,
  type XIdentitiesState,
  type XIdentityListRow,
  type XBindingPublishResult,
  type XIdentitySortDir,
  type XIdentitySortField,
  type XPostListRow,
  type XPostDisplay,
  type XPostsState,
  type XPostSortDir,
  type XPostSortField,
  type QueryTrustBatchItem,
  type QueryTrustBatchResult,
  type QueryOutgoingTrustResult,
  type QueryIncomingTrustResult,
  type QueryRatingBatchItem,
  type QueryRatingBatchResult,
  MAX_SIGNER_AVATAR_PUBKEYS,
  MAX_TRUST_BATCH_ITEMS,
  MAX_OTHERS,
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
  type XPostChromeInput,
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
  DEMO_WOT_MAX_STATEMENTS,
  demoWotAuthorProfile,
  demoWotMissingChainMembers,
  DEMO_TALLY_WITNESS_IDS,
  isDemoWotChainTwitterId,
  isDemoWotEvent,
  materializeDemoSubject,
  planDemoAuthorBindings,
  planDemoIdentity,
  planDemoWotNetwork,
} from '../shared/demo-wot'
import {
  NOSTR_USER_HITS_MAX,
  nostrUserRanker,
  type NostrUserHit,
} from '../shared/nostr-user-search'
import { DemoEdges } from './demo-edges'
import {
  createDemoWotGrower,
  isDemoWotFull,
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
  PANEL_POST_MESSAGE,
  type PanelPostMessage,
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
import { isXShowing } from './x-showing.ts'
import { truncateNpub } from '../shared/format/text.ts'
import { normalizePublishDelaySeconds } from '../shared/publish-delay.ts'
import {
  asksAboutVolume,
  claimVolume,
  normalizeSignerVolumeChoices,
  type SignerVolume,
  type SignerVolumeChoices,
  type SignerVolumeKeep,
} from '../shared/signer-volume.ts'
import {
  normalizeNetworkSize,
  type NetworkSize,
  type NetworkSizeState,
} from '../shared/network-size.ts'
import {
  OPERATOR_LIFECYCLE_KEY,
  operatorLifecycleFromUnknown,
} from '../shared/operator-lifecycle.ts'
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
import {
  chromeForNeighborhoodNodes,
  twitterIdFromISubject,
} from '../graph/chrome'
import { ProblemReports } from './problem-reports'
import { BUILD_LABEL } from '../shared/build-info'
import {
  PAGE_FAULT_KEY,
  isPageFault,
  nextPageFaultRecord,
  readPageFaultRecord,
  shownPageFault,
  type PageFault,
  type PageFaultRecord,
  type PageFaultState,
} from '../shared/page-fault'
import {
  PROBLEM_FROM,
  PROBLEM_SHOW,
  PROBLEM_TEXT_MAX,
  REPORT_RELAY,
  type ProblemPeople,
} from '../shared/problem-reports'
import { LIVE_BUILD } from '../shared/build'
import { removeLocalTestRelay } from './local-test-relay'
import { listRelayHealth } from '../storage/relay-health-log'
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
import {
  demoActorPubkey,
  demoOperatorPubkey,
  isDemoActorPubkey,
} from '../shared/demo-actor-key.ts'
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
  WOT_MAX_DEGREE_MIN,
  WOT_RESOLVE_AUTO_LOWER_MS,
  WOT_RESOLVE_SOFT_HINT_MS,
  clampWotMaxDegree,
  networkDepth,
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
import {
  BINDING_FOLLOW_DEFAULT,
  normalizeBindingFollow,
  type BindingFollow,
} from '../shared/wot-binding-follow'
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
  LIVE_AFTER_X_MS,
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
  normalizeXAccount,
  type XAccount,
} from '../shared/x-account'
import {
  MAX_X_BIO_CANDIDATES_PER_MESSAGE,
  bioCandidateNpubs,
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
  buildKind37909D,
  buildKind37909Event,
  isCanonicalTrustContext,
  validateKind37909Event,
  type TrustValue,
} from '../lib/nostr/kind-37909'
import {
  buildKind37910D,
  buildKind37910Event,
  validateKind37910Event,
} from '../lib/nostr/kind-37910'
import { eventRecordSubject } from '../lib/nostr/nip37909'
import { ratingD } from '../lib/nostr/addressable-tags'
import { getXSubjectValidationError } from '../lib/nostr/x-domain'
import {
  BINDING_STATEMENT_KIND,
  buildKind37911D,
  buildKind37911Event,
  NO_BINDING_VALUE,
  isBindingPubkey,
  validateKind37911Event,
} from '../lib/nostr/kind-37911'
import {
  RATING_STATEMENT_KIND,
  buildKind37914Event,
  canonicalizeRatingScore,
  canonicalRatingLabels,
  isCanonicalRatingLabel,
  validateKind37914Event,
} from '../lib/nostr/kind-37914'
import { sanitizeTrustContent } from '../shared/trust-content'
import {
  MAX_OBSERVATIONS_PER_MESSAGE,
  normalizeObservedHandle,
  sanitizeObservedXIdentity,
} from '../shared/observed-x-identity'
import {
  isXProfileIconPath,
  normalizeXDisplayName,
  normalizeXProfileIconPath,
  buildXProfileIconUrl,
} from '../shared/x-profile-display'
import { pickXVerifiedChrome } from '../shared/x-verified'
import {
  liveSetupIssues,
  SAVED_KEYS_KEY,
  resolveOperatorBindingCompleteness,
  UNBOUND_COMPLETENESS,
  type OperatorBindingCompleteness,
} from '../shared/operator-binding-status.ts'
import {
  canonicalTwitterAccountClass,
  canonicalTwitterAccountSubject,
  canonicalTwitterPostClass,
  xAccountTrustSubject,
  isEligibleXRatingScope,
  isTwitterNumericId,
  parseCanonicalTwitterSubject,
  scopesFromEventTags,
  statementScopeForSubject,
  X_TRUST_SCOPE,
} from '../shared/x-identity'
import {
  RATE_INFORMATION_CONTEXT,
  isPostTrustSubject,
  ratingPublishContextForSubject,
  ratingQueryContextForSubject,
  trustPublishContextForSubject,
  trustQueryContextForSubject,
  trustStatementDelegates,
} from '../shared/trust-context'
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
/**
 * A statement leaves its author's browser at least one hold after its date,
 * and the author sets how long that is.
 * Sync asks again for that window, plus time for retries.
 */
const WOT_OVERLAP_SECONDS = OUTBOX_HOLD_MAX_MS / 1_000 + 10 * 60
const MAX_OPERATOR_METADATA_EVENTS = 100
/** Fail fast on silent relays so CHECK can finish from local data. */
const DEFAULT_OPERATOR_METADATA_TIMEOUT_MS = 1_500
const MAX_RELAYS = 20
/** A pull that no relay answered is not repeated sooner while connected. */
const PULL_RETRY_MS = 5 * 60_000
/** How long an answer is kept when statements with a start or end date exist. */
const TIMED_MEMO_MS = 60_000
/** An aborted relay read ends almost at once. Never wait longer than this. */
const SYNC_END_WAIT_MS = 5_000
/** One question to the relay for so many names. */
const PROFILE_BATCH = 20
/** Wait for more clicks before asking for the history of new authors. */
const BACKFILL_DEBOUNCE_MS = 1_000
/** A key asked only for its claim on an account, apart from people read in full. */
const awaitedKey = (pubkey: string) => `claim:${pubkey}`

function relayHost(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return 'unknown'
  }
}
/** Start time and root of the last interval sync that reached a relay. */
const LAST_SYNC_KEY = 'attentionxLastSync'
/** The maintenance alarm may ring a little early. */
const SYNC_ALARM_TOLERANCE_MS = 30_000
/** Statements held for the graph server. Local, so a browser restart keeps them. */
const SERVER_HOLD_KEY = 'attentionxServerHold'
export const OUTBOX_LIVE_ONLY_ERROR =
  'Statements are sent to relays only in Live mode. This one waits until then.'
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
  /** Weakest evidence that lets an X account lead to its key. Default `network`. */
  bindingFollow?: BindingFollow
  /** @deprecated Migrated to followTrustGreen. */
  followTrustThreshold?: number
  /** Periodic network refresh interval in minutes; 0 = paused (manual). */
  syncIntervalMinutes?: number
  /** How often x.com trust labels refresh while events arrive. Seconds. */
  timelineRefreshSeconds?: number
  /** Seconds a new statement waits before relays get it. */
  publishDelaySeconds?: number
  /** How many people and claims relay sync keeps. */
  networkSize?: NetworkSize
  /** What to keep from people who publish unusually much, by pubkey. */
  signerVolume?: SignerVolumeChoices
  /** Auto-lower max degree when a cold resolve is slow. Default true. */
  wotAutoLower?: boolean
  /** Relay sync strategy. Missing values migrate to interval frontier. */
  syncStrategy?: SyncStrategy
  /** Demand-driven external kind 0 hydration. Default true. */
  externalProfilesEnabled?: boolean
  /** When false, a confirmed bio does not auto-publish a kind 37911 self-bind. */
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
  /** Override the time budget for the user's own profiles (tests / tuning). */
  operatorMetadataTimeoutMs?: number
  /** Defaults to `navigator.storage` when available. */
  storageManager?: BackendStorageManager
  /** Override pruned-post reload timing (tests). */
  postReloadLimits?: Partial<PostReloadLimits>
  /** Resolver socket. Tests inject a double; production uses the Chrome transport. */
  resolver?: GraphResolver
  /** Whether relays may be asked now. Always, when missing (tests). */
  mayAskRelays?: () => Promise<boolean>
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
      bindingFollow: BINDING_FOLLOW_DEFAULT,
      syncIntervalMinutes: WOT_SYNC_INTERVAL_DEFAULT_MINUTES,
      timelineRefreshSeconds: TIMELINE_REFRESH_DEFAULT_SECONDS,
      wotAutoLower: true,
      syncStrategy: DEFAULT_SYNC_STRATEGY,
      externalProfilesEnabled: EXTERNAL_PROFILES_DEFAULT,
      autoSelfBind: false,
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
    bindingFollow: normalizeBindingFollow(stored.bindingFollow),
    syncIntervalMinutes: normalizeSyncIntervalMinutes(
      stored.syncIntervalMinutes,
    ),
    timelineRefreshSeconds: normalizeTimelineRefreshSeconds(
      stored.timelineRefreshSeconds,
    ),
    publishDelaySeconds: normalizePublishDelaySeconds(
      stored.publishDelaySeconds,
    ),
    networkSize: normalizeNetworkSize(stored.networkSize),
    signerVolume: normalizeSignerVolumeChoices(stored.signerVolume),
    wotAutoLower: stored.wotAutoLower !== false,
    graphServerUrl: graphServers.selected,
    graphServerCustom: graphServers.custom,
    syncStrategy: normalizeSyncStrategy(stored.syncStrategy),
    externalProfilesEnabled: normalizeExternalProfilesEnabled(
      stored.externalProfilesEnabled,
    ),
    autoSelfBind: stored.autoSelfBind === true,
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

function syncLimits(bounds?: Partial<GraphBounds>): GraphSyncLimits {
  const limits = { ...DEFAULT_GRAPH_SYNC_LIMITS, ...bounds }
  for (const [name, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(`${name} must be a non-negative safe integer`)
    }
  }
    if (
      limits.maxTotalAuthors < 1 ||
      limits.maxEvents < 1
    ) {
      throw new Error('WoT synchronization bounds must be positive')
    }
  return limits
}

function withoutIdentityLink(row: AvatarRecord, now: number): AvatarRecord {
  const next: AvatarRecord = {
    ...row,
    identityLink: '',
    updatedAt: Math.max(row.updatedAt, now),
  }
  delete next.identityLinkAt
  return next
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected Attention error'
}

function assertVersion(request: { version?: unknown }): void {
  if (request.version !== BACKGROUND_API_VERSION) {
    throw new Error(`Unsupported background API version: ${String(request.version)}`)
  }
}

/** Live sync: how often relay lists and other people's relays are read. */
const AUTHOR_SOURCES_INTERVAL_MS = 15 * 60 * 1_000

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

function requireOneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  name: string,
): T {
  const found = allowed.find((option) => option === value)
  if (found === undefined) throw new Error(`Invalid ${name}`)
  return found
}

function requireOffset(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Error('Invalid offset')
  return value as number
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
  'identityLink',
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

/** What a stored trust, bind, or rating row says, for the outbox and event lists. */
function describeStatement(event: EventRecord): {
  subject?: TrustSubject
  trustValue?: string
  bindPubkey?: string
  ratingScore?: string
  ratingLabels?: string[]
} {
  const subject = eventRecordSubject(event)
  if (!subject) return {}
  switch (event.kind) {
    case 37909:
    case 37910:
      return { subject, trustValue: event.v }
    case BINDING_STATEMENT_KIND:
      return { subject, bindPubkey: event.p }
    case RATING_STATEMENT_KIND:
      return {
        subject,
        ratingScore: event.score,
        ...(event.l.length > 0 ? { ratingLabels: [...event.l] } : {}),
      }
    default:
      return {}
  }
}

function enrichEventSubject(
  event: EventRecord,
  identityByTwitterId?: Map<string, AvatarRecord>,
  postById?: Map<string, PostRecord>,
): Partial<EventListRow> {
  const { subject, ...statement } = describeStatement(event)
  if (!subject) return {}
  const { type: subjectType, value: subjectValue } = subject
  const base: Partial<EventListRow> = {
    ...statement,
    subjectId: `${subjectType}:${subjectValue}`,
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
  return npubFromPubkey(row.identityLink) ?? ''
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
    case 'identityLink':
      result = Number(a.identityLink !== '') - Number(b.identityLink !== '')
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
  readonly #mayAskRelays: () => Promise<boolean>
  readonly #now: () => number
  readonly #operatorMetadataTimeoutMs: number
  readonly #problemReports: ProblemReports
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
    bindingFollow: BINDING_FOLLOW_DEFAULT,
    syncIntervalMinutes: WOT_SYNC_INTERVAL_DEFAULT_MINUTES,
    timelineRefreshSeconds: TIMELINE_REFRESH_DEFAULT_SECONDS,
    wotAutoLower: true,
    syncStrategy: DEFAULT_SYNC_STRATEGY,
    externalProfilesEnabled: EXTERNAL_PROFILES_DEFAULT,
  }
  #syncStatus: WotSyncStatus = { state: 'idle' }
  #syncController?: AbortController
  #authorSourcesRunning = false
  #authorSourcesAt = Number.NEGATIVE_INFINITY
  #outboxTimer?: ReturnType<typeof setTimeout>
  /** Relay lists this worker wrote to `storage.sync`, until their change event. */
  readonly #ownRelayWrites = new Set<string>()
  /** When X was last seen on screen. */
  #xShownAt = Number.NEGATIVE_INFINITY
  /** The user pressed Stop: do not connect again by ourselves. */
  #liveHeld = false
  #lastPull?: { root: string; at: number }
  #lastPullStatus?: WotSyncStatus
  /** Authors whose earlier statements were asked for. */
  #pulledAuthors?: Set<string>
  #backfillTimer?: ReturnType<typeof setTimeout>
  #backfillRunning = false
  /** New people are being read, so trust results may still change. */
  #networkSettling = false
  #maintenance?: Promise<WotSyncStatus>
  #activeXAccount?: ActiveXAccountReport
  /** Impersonation overlay; pubkey is a SET_VIEWER snapshot. */
  #overlay: ViewerOverlay | null = null
  /** Per-subject trust query memo, invalidated when graphVersion advances. */
  readonly #trustMemo = new Map<string, TrustQueryResult>()
  #trustMemoVersion = 0
  #trustMemoAt = 0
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
  /** The demo rows are being deleted, so nothing may add new ones. */
  #leavingDemo = false
  /** Mode switches, filling Demo, and deleting data wait for each other. */
  readonly #modeLock = new AsyncLock()
  /** The active public key, for reading trust while the vault is locked. */
  #publicOperator?: { pubkey: string; accountId: string }
  /** One own statement at a time, so the last click also has the last date. */
  readonly #statementLock = new AsyncLock()
  readonly #pageFaultLock = new AsyncLock()
  /** Relay reads that are still running. An aborted one may still write. */
  readonly #syncRuns = new Set<Promise<unknown>>()
  #demoGrowCatchUpDone = false
  readonly #demoEdges = new DemoEdges(() => this.#ctx.graph)
  /** Operator kind 0 pubkeys already requested this SW session. */
  readonly #operatorMetadataSynced = new Set<string>()

  private constructor(
    ctx: RuntimeContext,
    dependencies: AttentionXBackendDependencies,
  ) {
    this.#ctx = ctx
    this.#settingsStore = dependencies.settingsStore
    this.#relay = dependencies.relay
    this.#mayAskRelays = dependencies.mayAskRelays ?? (async () => true)
    this.#resolver =
      dependencies.resolver ??
      new ResolverClient({
        transport: chromeResolverTransport(),
        onGraphPush: () => this.#onResolverGraph(),
      })
    this.#now = dependencies.now ?? Date.now
    this.#operatorMetadataTimeoutMs =
      dependencies.operatorMetadataTimeoutMs ?? DEFAULT_OPERATOR_METADATA_TIMEOUT_MS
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
          const row = await this.#ctx.repository.getPost(postId)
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
          const row = await this.#ctx.repository.getPost(postId)
          if (row?.prunedAt === undefined) continue
          // The upsert rewrites the row without `prunedAt` and counts the sighting.
          await this.#writeXPostChrome({ postId }, this.#now())
        }
      },
      rollback: async (postIds) => {
        for (const postId of postIds) {
          const row = await this.#ctx.repository.getPost(postId)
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
      now: () => this.#now(),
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
      clock: { ...systemClock, now: () => this.#now() },
    })
    setKind0QueryEvents((relayUrls, filter, signal) =>
      this.#relay.queryEvents(relayUrls, filter, signal),
    )
    this.#ctx.bindingFollow = () => this.#bindingFollow()
    this.#problemReports = new ProblemReports({
      relay: this.#relay,
      reportRelay: REPORT_RELAY,
      now: () => this.#now(),
      secretKey: () =>
        vault.isLocked() ? undefined : (vault.getPrivkey() ?? undefined),
      reader: () => this.#problemReader(),
      people: (pubkeys) => this.#problemPeople(pubkeys),
      distrusted: (pubkeys) => this.#problemDistrusted(pubkeys),
      names: (pubkeys) => this.#problemNames(pubkeys),
      details: () => this.#problemDetails(),
    })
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
    const savedRelays =
      syncRelays && syncRelays.length > 0 ? syncRelays : legacy.relays
    this.#settings = {
      relays: LIVE_BUILD ? savedRelays : await removeLocalTestRelay(savedRelays),
      mode: legacy.mode ?? DEFAULT_APP_MODE,
      wotMaxDegree: clampWotMaxDegree(legacy.wotMaxDegree),
      followTrustRed: band.red,
      followTrustGreen: band.green,
      bindingFollow: normalizeBindingFollow(legacy.bindingFollow),
      syncIntervalMinutes: normalizeSyncIntervalMinutes(
        legacy.syncIntervalMinutes,
      ),
      timelineRefreshSeconds: normalizeTimelineRefreshSeconds(
        legacy.timelineRefreshSeconds,
      ),
      publishDelaySeconds: normalizePublishDelaySeconds(
        legacy.publishDelaySeconds,
      ),
      networkSize: normalizeNetworkSize(legacy.networkSize),
      signerVolume: normalizeSignerVolumeChoices(legacy.signerVolume),
      wotAutoLower: legacy.wotAutoLower !== false,
      graphServerUrl: legacy.graphServerUrl,
      graphServerCustom: legacy.graphServerCustom,
      syncStrategy: normalizeSyncStrategy(legacy.syncStrategy),
      externalProfilesEnabled: normalizeExternalProfilesEnabled(
        legacy.externalProfilesEnabled,
      ),
      autoSelfBind: legacy.autoSelfBind === true,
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
    if (syncArea.relays !== syncCsv) await this.#writeStoredRelays(syncCsv)
    await this.#ctx.repository.retargetOutbox(
      this.#settings.relays,
      this.#now(),
      this.#outboxHoldMs(),
    )
    await this.#ctx.repository.ensureDemoAddressKeysNamespaced()
    await this.#resolveTiming.load()
    await this.#restoreViewerOverlay()
    await this.#readPublicOperator()
    await this.#loadActiveXAccount()
    this.#syncDemoRootTwitterId()
    await this.#reloadGraph()
    await this.reconcileMaintenanceAlarm()
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return
      // Signing out in Demo leads to the start screen, not back to Demo.
      if (
        this.#appMode() === 'demo' &&
        operatorLifecycleFromUnknown(changes[OPERATOR_LIFECYCLE_KEY]?.newValue)
          ?.restoreSuppressed
      ) {
        void this.#modeLock
          .run(async () => {
            if (this.#appMode() === 'demo') await this.#enterProduction('demo')
          })
          .catch((error: unknown) => {
            console.info('Attention could not leave Demo', error)
          })
      }
      if (changes.accounts || changes.activeAccountId) void this.#readPublicOperator()
      if (!changes.accounts) return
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
   * Fire-and-forget operator kind 0 pull. Never awaited by UI RPCs.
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
      this.#operatorMetadataTimeoutMs,
    )
    try {
      const relayEvents = await this.#relay.queryEvents(
        this.#settings.relays,
        {
          kinds: [0],
          authors: needed,
          limit: Math.min(MAX_OPERATOR_METADATA_EVENTS, Math.max(needed.length * 4, 4)),
        },
        controller.signal,
      )
      const allowed = new Set(needed)
      for (const relayEvent of relayEvents) {
        if (relayEvent.kind === 0) {
          await this.#ingestOperatorKind0(relayEvent, allowed)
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
    if (isFutureDated(event.created_at, Math.floor(this.#now() / 1_000))) {
      return false
    }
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
      keepMode: true,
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
        this.#markPanelPost(undefined)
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
        return this.#getXPostDisplays(request.postIds, request.details === true)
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
            if (!observation) return undefined
            return { ...observation, observedAt: receivedAt }
          })
          if (observations.some((observation) => !observation)) {
            throw new Error('Invalid X identity observation')
          }
          const validObservations =
            observations as NonNullable<(typeof observations)[number]>[]
          for (const observation of validObservations) {
            await this.#recordAvatarObservation(observation)
          }
          return { ingested: observations.length }
        }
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
      case 'GET_SIGNER_AVATARS':
        assertVersion(request)
        if (
          !Array.isArray(request.pubkeys) ||
          request.pubkeys.length === 0 ||
          request.pubkeys.length > MAX_SIGNER_AVATAR_PUBKEYS
        ) {
          throw new Error('Invalid signer avatar batch')
        }
        return Object.fromEntries(await this.#signerAvatars(request.pubkeys))
      case 'GET_OPERATOR_X_BINDINGS':
        assertVersion(request)
        return this.#getOperatorXBindings()
      case 'REPORT_ACTIVE_X_ACCOUNT':
        assertVersion(request)
        return this.#reportActiveXAccount(request.account, {
          tabId: context.senderTabId,
          windowId: context.senderWindowId,
        })
      case 'REPORT_PAGE_CHECK':
        assertVersion(request)
        if (request.result !== 'ok' && !isPageFault(request.result)) {
          throw new Error('Invalid page check')
        }
        return this.#pageFaultLock.run(() => this.#reportPageCheck(request.result))
      case 'GET_PAGE_FAULT':
        assertVersion(request)
        return this.#pageFaultRecord().then(shownPageFault)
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
      case 'PUBLISH_X_BINDING':
        assertVersion(request)
        return this.#publishXBinding(
          typeof request.handle === 'string' ? request.handle : undefined,
          requireString(request.twitterId, 'X account ID', 24),
          request.force === true,
        )
      case 'MARK_X_BINDING_SETUP': {
        assertVersion(request)
        const destination = normalizeXAccount(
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
      case 'CLEAR_X_IDENTITY_SIDES':
        assertVersion(request)
        return this.#clearXIdentitySides(
          requireString(request.twitterId, 'X account ID', 24),
          {
            bio: request.bio === true,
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
        if (
          request.delegate !== undefined &&
          typeof request.delegate !== 'boolean'
        ) {
          throw new Error('Invalid trust statement delegate')
        }
        return this.#statementLock.run(() => this.#publishTrustStatement({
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
          delegate: request.delegate,
        }))
      case 'CANCEL_TRUST_STATEMENT':
        assertVersion(request)
        if (
          request.content !== undefined &&
          (typeof request.content !== 'string' ||
            request.content.length > 10_000)
        ) {
          throw new Error('Invalid trust statement content')
        }
        return this.#statementLock.run(() => this.#publishTrustStatement({
          subject: request.subject,
          value: '',
          context: request.context,
          content:
            request.content === undefined
              ? undefined
              : sanitizeTrustContent(request.content),
        }))
      case 'QUERY_TRUST':
        assertVersion(request)
        return this.#queryTrust(
          request.subject,
          request.rootPubkey,
          request.now,
          request.bounds,
          request.format,
        )
      case 'QUERY_BINDING':
        assertVersion(request)
        return this.#queryBinding(
          request.subject,
          request.rootPubkey,
          request.now,
          request.bounds,
        )
      case 'QUERY_SIGNER_BINDINGS':
        assertVersion(request)
        return this.#querySignerBindings(
          request.subject,
          request.rootPubkey,
          request.now,
          request.bounds,
        )
      case 'PUBLISH_AVATAR_BIND':
        assertVersion(request)
        return this.#publishAvatarBind(
          requireString(request.twitterId, 'X account ID', 24),
          request.pubkey,
          request.none === true,
        )
      case 'SEARCH_NOSTR_USERS':
        assertVersion(request)
        return this.#searchNostrUsers(request.query)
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
        return this.#statementLock.run(() => this.#publishRatingStatement({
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
          authorTwitterId: request.authorTwitterId,
        }))
      case 'CANCEL_RATING_STATEMENT':
        assertVersion(request)
        if (
          request.content !== undefined &&
          (typeof request.content !== 'string' ||
            request.content.length > 10_000)
        ) {
          throw new Error('Invalid rating statement content')
        }
        return this.#statementLock.run(() => this.#publishRatingStatement({
          subject: request.subject,
          score: '',
          context: request.context,
          content:
            request.content === undefined
              ? undefined
              : sanitizeTrustContent(request.content),
        }))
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
      case 'QUERY_OTHERS':
        assertVersion(request)
        if (
          !Number.isInteger(request.limit) ||
          request.limit < 1 ||
          request.limit > MAX_OTHERS
        ) {
          throw new Error('Invalid limit')
        }
        return this.#queryOthers(request.subject, {
          limit: request.limit,
          notesOnly: request.notesOnly === true,
        })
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
      case 'SIDE_PANEL_STATE':
        assertVersion(request)
        this.#markPanelPost(
          request.open === true
            ? ((await this.#readSelectedSubject()) ?? undefined)
            : undefined,
        )
        return { ok: true }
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
        this.#liveHeld = false
        if (this.#isAutoLive()) this.#endAutoLive()
        return this.#startSync(request.overlapSeconds, request.limits)
      case 'GET_WOT_SYNC_STATUS':
        assertVersion(request)
        return structuredClone(this.#syncStatus)
      case 'STOP_WOT_SYNC': {
        assertVersion(request)
        this.#liveHeld = true
        const status = this.#stopSync()
        await this.reconcileMaintenanceAlarm()
        return status
      }
      case 'SEED_DEMO_WOT':
        assertVersion(request)
        return this.#modeLock.run(() => this.#seedDemoWot())
      case 'CLEAR_DEMO_WOT':
        assertVersion(request)
        return this.#modeLock.run(() => this.#clearDemoWot({ clearOverlay: true }))
      case 'GET_DEMO_WOT_STATUS':
        assertVersion(request)
        return this.#getDemoWotStatus()
      case 'GET_APP_MODE':
        assertVersion(request)
        return { mode: this.#appMode() }
      case 'SET_APP_MODE':
        assertVersion(request)
        return this.#modeLock.run(() => this.#setAppMode(request.mode))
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
      case 'SET_WOT_BINDING_FOLLOW':
        assertVersion(request)
        return this.#setWotBindingFollow(request.follow).then((follow) => ({
          follow,
        }))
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
      case 'GET_PUBLISH_DELAY':
        assertVersion(request)
        return { seconds: this.#publishDelaySeconds() }
      case 'SET_PUBLISH_DELAY':
        assertVersion(request)
        return this.#setPublishDelaySeconds(request.seconds).then(
          (seconds) => ({ seconds }),
        )
      case 'GET_PROBLEM_REPORT_INFO':
        assertVersion(request)
        return this.#problemReports.info()
      case 'SEND_PROBLEM_REPORT':
        assertVersion(request)
        return this.#problemReports
          .publishIssue(request.text, request.details === true)
          .then(() => ({ ok: true }))
      case 'GET_PROBLEMS':
        assertVersion(request)
        return this.#problemReports.list({
          refresh: request.refresh === true,
          from: requireOneOf(request.from ?? 'network', PROBLEM_FROM, 'from'),
          show: requireOneOf(request.show ?? 'open', PROBLEM_SHOW, 'show'),
          search: request.search ? requireString(request.search, 'search', 200) : '',
          offset: requireOffset(request.offset ?? 0),
        })
      case 'GET_SIMILAR_PROBLEMS':
        assertVersion(request)
        return this.#problemReports.similar(
          requireString(request.text, 'text', PROBLEM_TEXT_MAX),
        )
      case 'GET_PROBLEM_THREAD':
        assertVersion(request)
        return this.#problemReports.thread(requireString(request.issueId, 'issueId', 64))
      case 'COMMENT_ON_PROBLEM':
        assertVersion(request)
        return this.#problemReports
          .comment(requireString(request.issueId, 'issueId', 64), request.text)
          .then(() => ({ ok: true }))
      case 'SET_PROBLEM_STATUS':
        assertVersion(request)
        return this.#problemReports
          .setStatus(
            requireString(request.issueId, 'issueId', 64),
            request.status,
            request.comment,
          )
          .then(() => ({ ok: true }))
      case 'GET_NETWORK_SIZE':
        assertVersion(request)
        return this.#networkSizeState()
      case 'SET_NETWORK_SIZE':
        assertVersion(request)
        return this.#setNetworkSize(request.size)
      case 'GET_SIGNER_VOLUMES':
        assertVersion(request)
        return this.#signerVolumes(request.pubkey?.toLowerCase())
      case 'SET_SIGNER_VOLUME':
        assertVersion(request)
        return this.#setSignerVolume(request.pubkey.toLowerCase(), request.keep)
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
        return { enabled: this.#settings.autoSelfBind === true }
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
        return this.#getKind0Profiles(
          request.pubkeys,
          request.lookup === true,
          request.storedOnly === true,
        )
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
        return this.#modeLock.run(() => this.#deleteUserData(request.mode))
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
      cachedEventCount: await this.#ctx.repository.countEventsByKinds([
        37909, 37910,
      ]),
      wotMaxDegree: this.#wotMaxDegree(),
      followTrustRed: this.#followTrustBand().red,
      followTrustGreen: this.#followTrustBand().green,
      bindingFollow: this.#bindingFollow(),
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
      let index =
        parsedCenter === undefined
          ? undefined
          : this.#ctx.graph.nodesIndex.get(parsedCenter.graphId)
      const rated =
        index !== undefined &&
        (this.#ctx.graph.nodesList[index]?.inbound.size ?? 0) > 0
      if (!rated && parsedCenter?.kind === 'twitter_id') {
        // Nobody rated this X user yet, so every statement is about its key.
        const twitterId = twitterIdFromISubject(parsedCenter.graphId)
        const signer = twitterId ? await this.#avatarSigner(twitterId) : undefined
        if (signer) index = this.#ctx.graph.nodesIndex.get(signer) ?? index
      }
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
    // An X user speaks through its key: draw what that key trusts from here.
    const centerTwitterId = twitterIdFromISubject(
      this.#ctx.graph.nodesList[heapIndex]?.id ?? '',
    )
    const signer = centerTwitterId
      ? await this.#avatarSigner(centerTwitterId)
      : undefined
    const result = this.#ctx.graphManager.neighborhood(heapIndex, {
      ...(signer ? { outboundPubkeys: [signer] } : {}),
      direction: options.direction ?? 'both',
      valueFilter: options.valueFilter ?? 'both',
      context: RATE_INFORMATION_CONTEXT,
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

  /**
   * One wake-up, for the earliest statement that still waits to be sent. A
   * short wait runs on a timer: Chrome alarms cannot be that short.
   */
  async #armOutboxAlarm(): Promise<void> {
    const when = await this.#nextOutboxReleaseAt()
    clearTimeout(this.#outboxTimer)
    this.#outboxTimer = undefined
    const wait = when === undefined ? undefined : when - this.#now()
    if (wait !== undefined && wait <= OUTBOX_ALARM_MIN_MS) {
      this.#outboxTimer = setTimeout(() => {
        void this.#releaseHeld().catch(() => undefined)
      }, Math.max(0, wait))
    }
    if (typeof chrome === 'undefined' || !chrome.alarms?.create) return
    try {
      if (when === undefined) await chrome.alarms.clear(OUTBOX_HOLD_ALARM)
      else {
        await chrome.alarms.create(OUTBOX_HOLD_ALARM, {
          when: Math.max(when, this.#now() + OUTBOX_ALARM_MIN_MS),
        })
      }
    } catch {
      // Alarms unavailable in some test environments.
    }
  }

  async #releaseHeld(): Promise<void> {
    switch (this.#appMode()) {
      case 'demo':
        return
      case 'server':
        await this.#releaseServerHolds()
        return this.#armOutboxAlarm()
      case 'production':
        return this.#sendDueOutbox()
    }
  }

  async #nextOutboxReleaseAt(): Promise<number | undefined> {
    const now = this.#now()
    switch (this.#appMode()) {
      case 'demo':
        return undefined
      case 'server': {
        const due = (await this.#readServerHolds())
          .map((hold) => hold.heldUntil)
          .filter((heldUntil) => heldUntil > now)
        return due.length === 0 ? undefined : Math.min(...due)
      }
      case 'production':
        return this.#ctx.repository.nextOutboxAttemptAt(now)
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
      const { subject, ...statement } = event ? describeStatement(event) : {}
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
        ...(subject
          ? { subjectSummary: `${subject.type}:${subject.value}` }
          : {}),
        ...statement,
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
      const stored = await chrome.storage.local.get(SERVER_HOLD_KEY)
      const value = stored[SERVER_HOLD_KEY]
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
      await chrome.storage.local.set({ [SERVER_HOLD_KEY]: holds })
    } catch {
      /* storage unavailable */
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
    const due = (await this.#readServerHolds()).filter(
      (hold) => hold.heldUntil <= now,
    )
    if (due.length === 0) return
    this.#prepareResolver()
    // Drop holds one at a time: a new one may be added while this one is sent.
    for (const hold of due) {
      const event = await this.#ctx.repository.getEvent(hold.eventId)
      if (event) {
        try {
          const result = await this.#resolver.ingestEvent(event)
          if (result.ok) {
            await this.#markServerSent(hold.eventId)
            this.#publishStateChange('trustGraph')
          } else if (!result.restricted) {
            continue
          }
        } catch (error) {
          if (this.#resolverDown(error)) continue
        }
      }
      await this.#dropServerHold(hold.eventId)
    }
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
    const { deleted, restored } =
      await this.#ctx.repository.deleteOutboxEvent(eventId)
    if (deleted) {
      if (existing) this.#ctx.graphManager.removeRecord(existing)
      if (restored) this.#applyGraphRecord(restored)
      this.#trustMemo.clear()
      this.#trustMemoVersion = this.#ctx.graphManager.graphVersion
      this.#publishOwnChange()
      this.#publishStateChange('activity')
    }
    return { deleted }
  }

  /** Relays get statements in Live only; in other modes they keep waiting. */
  #assertOutboxLive(): void {
    if (this.#appMode() !== 'production') throw new Error(OUTBOX_LIVE_ONLY_ERROR)
  }

  async #publishOutboxNow(eventId: string): Promise<PublishResult> {
    this.#assertOutboxLive()
    const cleared = await this.#ctx.repository.clearOutboxHold(
      eventId,
      this.#now(),
      this.#settings.relays,
    )
    if (!cleared) throw new Error(`Outbox event not found: ${eventId}`)
    const delivery = publishResult(await this.#publisher.flush(eventId))
    await this.#armOutboxAlarm()
    const event = await this.#ctx.repository.getEvent(eventId)
    if (event) this.#logPublishedEvent(event, delivery)
    return delivery
  }

  async #publishOutboxAllNow(): Promise<{
    published: number
    results: PublishResult[]
  }> {
    this.#assertOutboxLive()
    const now = this.#now()
    const records = await this.#ctx.repository.listOutbox()
    for (const record of records) {
      const needsPublish = Object.values(record.relays).some(
        (relay) => relay.status !== 'published',
      )
      if (!needsPublish) continue
      await this.#ctx.repository.clearOutboxHold(
        record.eventId,
        now,
        this.#settings.relays,
      )
    }
    const results: PublishResult[] = []
    let published = 0
    // One run, so an unreachable relay is tried once and not once per row.
    for (const result of records.length === 0
      ? []
      : await this.#publisher.retryDue(records.length)) {
      if (
        result.attemptedThisRun.some(
          (url) => result.relays[url]?.status === 'delivered',
        )
      ) {
        published += 1
      }
      const delivery = publishResult(result)
      results.push(delivery)
      const event = await this.#ctx.repository.getEvent(result.eventId)
      if (event) this.#logPublishedEvent(event, delivery)
    }
    await this.#armOutboxAlarm()
    return { published, results }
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
    const rows = (await this.#ctx.repository.getAllAvatars()).map((identity) =>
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
    let signers: UnboundSignerRow[] = []
    try {
      await this.#ctx.graphManager.ensureLoaded()
      signers = this.#ctx.graphManager.unboundSigners(
        await this.#signerAvatars(this.#ctx.graphManager.signerPubkeys()),
      )
    } catch {
      signers = []
    }
    if (query) {
      signers = signers.filter((row) => this.#matchesSignerQuery(row, query))
    }
    return {
      generatedAt: this.#now(),
      total: filtered.length,
      offset,
      limit: pageLimit,
      query: options.query?.trim() ?? '',
      sortBy,
      sortDir,
      identities: filtered.slice(offset, offset + pageLimit),
      signers,
    }
  }

  #matchesSignerQuery(row: UnboundSignerRow, query: string): boolean {
    if (row.pubkey.includes(query)) return true
    if (row.name?.toLowerCase().includes(query)) return true
    const npub = npubFromPubkey(row.pubkey)
    return npub !== undefined && npub.includes(query)
  }

  #toXIdentityListRow(identity: AvatarRecord): XIdentityListRow {
    return {
      twitterId: identity.twitterId,
      handle: identity.handle,
      ...(identity.displayName ? { displayName: identity.displayName } : {}),
      ...(identity.iconPath ? { iconPath: identity.iconPath } : {}),
      ...(identity.bannerPath ? { bannerPath: identity.bannerPath } : {}),
      ...pickXVerifiedChrome(identity),
      identityLink: identity.identityLink,
      ...(identity.identityLinkAt !== undefined
        ? { identityLinkAt: identity.identityLinkAt }
        : {}),
      createdAt: identity.createdAt,
      updatedAt: identity.updatedAt,
      lastSeen: identity.lastSeen,
    }
  }

  #matchesXIdentityQuery(row: XIdentityListRow, query: string): boolean {
    if (row.twitterId.toLowerCase().includes(query)) return true
    if (row.handle.toLowerCase().includes(query)) return true
    if (row.displayName?.toLowerCase().includes(query)) return true
    if (row.identityLink && row.identityLink.includes(query)) return true
    const npub = npubFromPubkey(row.identityLink)
    return npub !== undefined && npub.includes(query)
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
      const identity = await this.#ctx.repository.getAvatar(twitterId)
      filterPubkeys = identity?.identityLink ? [identity.identityLink] : []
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

    const identities = await this.#ctx.repository.getAllAvatars()
    const identityByTwitterId = new Map(
      identities.map((row) => [row.twitterId, row] as const),
    )
    const posts = await this.#ctx.repository.getAllPosts()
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
    identityByTwitterId?: Map<string, AvatarRecord>,
    postById?: Map<string, PostRecord>,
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
    const rows: XPostListRow[] = (await this.#ctx.repository.getAllPosts()).map(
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
        ...this.#ratingWalkFields(),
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
          // Not of every post that somebody rated, only of what the user rated.
          ...(chrome.details && rating.own ? { details: chrome.details } : {}),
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

  /**
   * Drop `posts` rows that no longer have local trust evidence. Not in Demo:
   * its graph does not know the evidence for the Live rows.
   */
  async #pruneOrphanXPosts(): Promise<number> {
    if (this.#appMode() === 'demo') return 0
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
      const rating = this.#ctx.graphManager.queryRating({
        rootPubkey: root,
        subject,
        context: '',
        ...this.#ratingWalkFields(),
      })
      // A rated post stays; the second walk is only for posts without ratings.
      if (rating.claimCount > 0) return true
      const result = this.#memoizedTrustQuery({
        rootPubkey: root,
        subject,
        context: trustQueryContextForSubject(subject),
      })
      return (
        result.resolution !== 'none' ||
        result.direct?.value === 1 ||
        result.direct?.value === -1
      )
    }
    // What the user rated with another of their accounts stays as well.
    const own = await this.#ownAuthorPubkeys()
    const ratedByOwn = (postId: string): boolean =>
      this.#ctx.graphManager
        .incomingRecords([`post:id:${postId}`])
        .some((record) => own.has(record.pubkey.toLowerCase()))
    for (const post of await this.#ctx.repository.getAllPosts()) {
      // Pruned skeletons have no evidence on purpose; they mark what to refill.
      // A reload clears `prunedAt` before its events land, so keep those too.
      if (
        post.prunedAt !== undefined ||
        this.#postReload.has(post.postId) ||
        ratedByOwn(post.postId)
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
    return this.#ctx.repository.deletePostsNotIn(keep)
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
        await this.#releaseHeld()
        return structuredClone(this.#syncStatus)
      }
      // Demo mode neither sends statements nor pulls them from relays.
      if (this.#appMode() === 'demo') {
        return structuredClone(this.#syncStatus)
      }
      await this.#sendDueOutbox()
      const root = await this.#readSyncRootPubkey()
      if (root) {
        void this.requestOperatorMetadataSync()
        if (
          this.#isPeriodicSyncOn() &&
          !(await this.#isIntervalSyncFresh(root))
        ) {
          if (this.#isAutoLive()) this.#endAutoLive()
          if (!this.#isSyncBusy()) return this.#startSync()
        }
        await this.followX()
      }
      return structuredClone(this.#syncStatus)
    })()
    try {
      return await this.#maintenance
    } finally {
      this.#maintenance = undefined
    }
  }

  async #sendDueOutbox(): Promise<void> {
    try {
      await this.#publisher.retryDue()
    } finally {
      await this.#armOutboxAlarm()
    }
  }

  #isPeriodicSyncOn(): boolean {
    return (
      isContinuousSyncStrategy(this.#syncStrategy()) ||
      this.#syncIntervalMinutes() > WOT_SYNC_INTERVAL_PAUSED_MINUTES
    )
  }

  /** Every worker start runs maintenance; the interval decides about the sync. */
  async #isIntervalSyncFresh(root: string): Promise<boolean> {
    if (isContinuousSyncStrategy(this.#syncStrategy())) return false
    const stored = (await chrome.storage.local.get(LAST_SYNC_KEY))[
      LAST_SYNC_KEY
    ] as { root?: unknown; startedAt?: unknown } | undefined
    if (stored?.root !== root || typeof stored.startedAt !== 'number') {
      return false
    }
    const age = this.#now() - stored.startedAt
    return (
      age >= 0 &&
      age < this.#syncIntervalMinutes() * 60_000 - SYNC_ALARM_TOLERANCE_MS
    )
  }

  /** Remember a relay read until it is over. See `#syncRunsEnded`. */
  #trackSync<T>(run: Promise<T>): Promise<T> {
    this.#syncRuns.add(run)
    const done = () => void this.#syncRuns.delete(run)
    run.then(done, done)
    return run
  }

  /** After an abort: a read that still runs would write its cursors again. */
  async #syncRunsEnded(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      Promise.allSettled(this.#syncRuns),
      new Promise((resolve) => {
        timer = setTimeout(resolve, SYNC_END_WAIT_MS)
      }),
    ])
    clearTimeout(timer)
  }

  async #forgetLastSync(): Promise<void> {
    this.#lastPull = undefined
    this.#lastPullStatus = undefined
    this.#pulledAuthors = undefined
    await chrome.storage.local.remove(LAST_SYNC_KEY)
  }

  async #writeStoredRelays(syncCsv: string): Promise<void> {
    this.#ownRelayWrites.add(syncCsv)
    try {
      await chrome.storage.sync.set({ relays: syncCsv })
    } catch (error) {
      this.#ownRelayWrites.delete(syncCsv)
      throw error
    }
  }

  /**
   * Network settings, or another browser of this user, changed the stored list.
   * The change event of our own write is not a choice. It can arrive after the
   * user picked other relays, and would put the old list back.
   */
  async applyStoredRelayChange(value: unknown): Promise<void> {
    if (typeof value === 'string' && this.#ownRelayWrites.delete(value)) return
    const relays = parseSyncRelayList(value)
    if (!relays || relays.length === 0) return
    await this.#saveRelays(relays)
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
    if (syncArea.relays !== syncCsv) await this.#writeStoredRelays(syncCsv)
    await this.#ctx.repository.retargetOutbox(
      this.#settings.relays,
      this.#now(),
      this.#outboxHoldMs(),
    )
    await this.#armOutboxAlarm()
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
    if (
      !isContinuousSyncStrategy(this.#syncStrategy()) &&
      !this.#isAutoLive()
    ) {
      return
    }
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
      bindingFollow: this.#bindingFollow(),
      syncIntervalMinutes: this.#syncIntervalMinutes(),
      timelineRefreshSeconds: this.#timelineRefreshSeconds(),
      publishDelaySeconds: this.#publishDelaySeconds(),
      networkSize: this.#networkSize(),
      signerVolume: this.#signerVolumeChoices(),
      wotAutoLower: this.#wotAutoLowerEnabled(),
      autoSelfBind: this.#settings.autoSelfBind === true,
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
      return { canSign: false }
    }
    // Locked: trust can still be read, as that needs no secret.
    return { ...this.#publicOperator, canSign: false }
  }

  async #readPublicOperator(): Promise<void> {
    try {
      const { accounts, activeAccountId } = await readLocalAccounts()
      const active =
        accounts.find((account) => account.id === activeAccountId) ?? accounts[0]
      const pubkey = active?.pubkey?.trim().toLowerCase()
      this.#publicOperator =
        active && pubkey && /^[0-9a-f]{64}$/.test(pubkey)
          ? { pubkey, accountId: active.id }
          : undefined
    } catch {
      this.#publicOperator = undefined
    }
  }

  #requireOperatorPubkey(): string {
    const pubkey = this.#operator().pubkey
    if (pubkey) return pubkey
    if (vault.isLocked()) throw new Error(VIEWER_UNLOCK_ERROR)
    throw new Error(VIEWER_NO_IDENTITY_ERROR)
  }

  /** Live identity RPCs — never the Demo sentinel. */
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

  #assertMayPublish(viewer: ViewerIdentity): void {
    if (viewer.publish !== 'forbidden') return
    throw new Error(
      viewer.origin === 'operator' && vault.isLocked()
        ? VIEWER_UNLOCK_ERROR
        : VIEWER_FORBIDDEN_ERROR,
    )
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
    this.#publishOwnChange()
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

    const pubkey = (await this.#ctx.repository.getAvatar(tid))?.identityLink
    if (!pubkey) throw new Error(VIEWER_NO_LIVE_NPUB_ERROR)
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
    const identity = await this.#ctx.repository.getAvatar(twitterId)
    const profile = demoWotAuthorProfile(0, {
      handle: identity?.handle ?? '',
      displayName: identity?.displayName ?? '',
    })
    const metadata = {
      name: profile.name,
      display_name: profile.display_name,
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
    const pubkey = (await this.#ctx.repository.getAvatar(overlay.twitterId))
      ?.identityLink
    if (!pubkey) {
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

  /** The key of this account, or else of the active one. */
  #operatorSecretKey(accountId?: string): Uint8Array {
    if (vault.isLocked()) {
      throw new Error(VIEWER_UNLOCK_ERROR)
    }
    const key = vault.getPrivkey(accountId)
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
    const heldUntil = this.#now() + this.#outboxHoldMs()
    await this.#rememberServerHold(event.id, heldUntil)
    await this.#armOutboxAlarm()
    return {
      eventId: event.id,
      deliveredTo: 0,
      attemptedRelays: 0,
      deliveryStatus: 'pending',
      heldUntil,
    }
  }

  /** A misclick taken back in time leaves no trace, here or on a relay. */
  async #dropUnsentStatement(withdrawal: Event): Promise<boolean> {
    const dropped = await this.#ctx.repository.dropUnsentStatement(
      addressKeyForEvent(withdrawal),
    )
    if (!dropped) return false
    this.#ctx.graphManager.removeRecord(dropped)
    this.#trustMemo.clear()
    this.#trustMemoVersion = this.#ctx.graphManager.graphVersion
    this.#publishStateChange('activity')
    await this.#armOutboxAlarm()
    return true
  }

  async #commitAddressableEvent(
    event: Event,
    publish: PublishDestination,
    withdraws = false,
    options: { anyOwnKey?: boolean } = {},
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
        if (!options.anyOwnKey) this.#assertActiveNostrBoundToX()
        if (withdraws && (await this.#dropUnsentStatement(event))) {
          return {
            eventId: event.id,
            deliveredTo: 0,
            attemptedRelays: 0,
            deliveryStatus: 'complete',
          }
        }
        const now = this.#now()
        const heldUntil = now + this.#outboxHoldMs()
        await this.#ctx.repository.storeEventAndEnqueue(
          event,
          this.#settings.relays,
          { now, holdMs: this.#outboxHoldMs() },
        )
        const stored = await this.#ctx.repository.getEvent(event.id)
        if (stored) this.#applyGraphRecord(stored)
        await this.#armOutboxAlarm()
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

  async #publishTrustStatement(input: {
    subject: TrustSubject
    value: TrustValue
    context?: string
    content?: string
    activationTime?: number
    expirationTime?: number
    hintHandle?: string
    delegate?: boolean
  }): Promise<PublishResult> {
    const viewer = this.#viewer()
    this.#assertMayPublish(viewer)
    const local = viewer.publish === 'local'
    if (viewer.publish === 'relay' || viewer.publish === 'server') {
      this.#assertActiveNostrBoundToX()
    }

    if (isPostTrustSubject(input.subject) || input.subject.type === 'e') {
      throw new Error('Posts are rated with kind 37914')
    }
    const subjectError = getXSubjectValidationError(input.subject)
    if (subjectError) throw new Error(subjectError)
    const context = trustPublishContextForSubject(input.subject)
    const { targets, after } = await this.#trustTargets(
      input.subject,
      input.value,
      context,
      viewer.pubkey,
      local,
    )
    let result: PublishResult | undefined
    for (const subject of targets) {
      const event = await this.#trustStatementEvent(
        { ...input, subject, context, seen: input.subject },
        viewer,
        local,
        after,
      )
      result = await this.#commitAddressableEvent(
        event,
        viewer.publish,
        input.value === '',
      )
    }
    await this.#syncXPostRowAfterTrustPublish(input.subject, input.value)
    this.#publishOwnChange()
    return result!
  }

  /**
   * One person, one trust. A statement about an X user that has a key is about
   * the key, and the account is left as it is. A Delete takes back both, or an
   * older account statement would come back. The user is not told which: docs/
   * ResolverRules.md § One person. `after` keeps this click the latest word.
   */
  async #trustTargets(
    subject: TrustSubject,
    value: TrustValue,
    context: string,
    author: string,
    local: boolean,
  ): Promise<{ targets: TrustSubject[]; after: number }> {
    // In Server mode the claims are on the server, so no key is known here.
    if (this.#appMode() === 'server') return { targets: [subject], after: 0 }
    if (subject.type !== 'i') {
      if (value !== '' || subject.type !== 'p') return { targets: [subject], after: 0 }
      const { avatars } = await this.#querySignerBindings(subject, author)
      const targets: TrustSubject[] = []
      for (const { avatar } of avatars) {
        const account: TrustSubject = { type: 'i', value: avatar }
        if (!(await this.#ownTrustSlot(author, account, context, local))?.v) continue
        // Anyone can put this key in their bio. Only who the walk follows is this person.
        const { resolved } = this.#trustMemoSlot({ rootPubkey: author, subject: account, context })
        if (this.#ctx.graphManager.avatarKey(resolved, avatar) === subject.value) {
          targets.push(account)
        }
      }
      return { targets: [...targets, subject], after: 0 }
    }
    await this.#ctx.graphManager.ensureLoaded()
    const pubkey = this.#ctx.graphManager.avatarKey(
      this.#trustMemoSlot({ rootPubkey: author, subject, context }).resolved,
      subject.value,
    )
    if (!pubkey || pubkey === author) return { targets: [subject], after: 0 }
    const key: TrustSubject = { type: 'p', value: pubkey }
    const account = await this.#ownTrustSlot(author, subject, context, local)
    if (value !== '') {
      return { targets: [key], after: account?.created_at ?? 0 }
    }
    const targets: TrustSubject[] = []
    if (account?.v) targets.push(subject)
    if ((await this.#ownTrustSlot(author, key, context, local))?.v) targets.push(key)
    return { targets: targets.length > 0 ? targets : [subject], after: 0 }
  }

  /** The author's stored statement in this slot, a Delete included. */
  async #ownTrustSlot(
    author: string,
    subject: TrustSubject,
    context: string,
    local: boolean,
  ): Promise<EventRecord | undefined> {
    const signer = subject.type === 'p'
    const d = signer
      ? await buildKind37909D(subject.value, context)
      : await buildKind37910D(subject.value, X_TRUST_SCOPE, context)
    return this.#ctx.repository.getEventByAddressKey(
      this.#slotAddressKey(author, signer ? 37909 : 37910, d, local),
    )
  }

  async #trustStatementEvent(
    input: {
      subject: TrustSubject
      value: TrustValue
      context: string
      content?: string
      activationTime?: number
      expirationTime?: number
      delegate?: boolean
      /** What the user was looking at. Written on a statement about its key. */
      seen: TrustSubject
    },
    viewer: ViewerIdentity,
    local: boolean,
    after: number,
  ): Promise<Event> {
    const { context } = input
    const content = sanitizeTrustContent(input.content ?? '')
    const delegate = trustStatementDelegates(input.value, input.delegate)
    const extra = local
      ? { extraTags: DEMO_WOT_EXTRA_TAGS.map((tag) => [...tag]) }
      : {}
    let template
    if (input.subject.type === 'p') {
      const d = await buildKind37909D(input.subject.value, context)
      const createdAt = Math.max(
        after,
        await this.#slotCreatedAt(viewer.pubkey, 37909, d, local),
      )
      template = await buildKind37909Event({
        pubkey: input.subject.value,
        value: input.value,
        context,
        delegate,
        content,
        activationTime: input.activationTime,
        expirationTime: input.expirationTime,
        createdAt,
        ...(input.seen.type === 'i' && input.value !== ''
          ? { account: { id: input.seen.value, scope: X_TRUST_SCOPE } }
          : {}),
        ...extra,
      })
    } else {
      const d = await buildKind37910D(input.subject.value, X_TRUST_SCOPE, context)
      const createdAt = await this.#slotCreatedAt(viewer.pubkey, 37910, d, local)
      template = await buildKind37910Event({
        subject: input.subject.value,
        scope: X_TRUST_SCOPE,
        value: input.value,
        context,
        delegate,
        content,
        activationTime: input.activationTime,
        expirationTime: input.expirationTime,
        createdAt,
        ...extra,
      })
    }

    const event = this.#assembleViewerEvent(template, viewer)
    const validation =
      template.kind === 37910
        ? await validateKind37910Event(event, { verifyEvent: !local })
        : await validateKind37909Event(event, { verifyEvent: !local })
    if (!validation.valid) throw new Error(validation.errors.join('; '))

    return event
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
      ...this.#walkBounds(bounds),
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
    const subjectError = getXSubjectValidationError(subject)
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
        const subjectError = getXSubjectValidationError(item.subject)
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
    const subjectError = getXSubjectValidationError(subject)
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
        const subjectError = getXSubjectValidationError(item.subject)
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
    const subjectError = getXSubjectValidationError(subject)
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
    const subjectError = getXSubjectValidationError(subject)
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
      const signer = await this.#avatarSigner(parsed.twitterId)
      if (signer) authors.add(signer)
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
        context: RATE_INFORMATION_CONTEXT,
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

  #queryBinding(
    subject: TrustSubject,
    rootPubkey?: string,
    now?: number,
    bounds?: Partial<ResolveBounds>,
  ): Promise<BindingQueryResult> {
    const parsed =
      subject.type === 'i' ? parseCanonicalTwitterSubject(subject.value) : undefined
    if (parsed?.type !== 'account') {
      throw new Error('Binding subject must be an avatar')
    }
    if (this.#appMode() === 'server') {
      return Promise.resolve({
        subject: { ...subject },
        identityLink: '',
        verified: false,
      })
    }
    return this.#ensureGraphReady().then(() => {
      const root = rootPubkey ?? this.#viewer().pubkey
      if (!/^[0-9a-f]{64}$/.test(root)) throw new Error('Invalid root pubkey')
      const subjectError = getXSubjectValidationError(subject)
      if (subjectError) throw new Error(subjectError)
      const operator = this.#viewer().pubkey
      return this.#ctx.graphManager.queryBinding(
        {
          rootPubkey: root,
          subject,
          context: trustQueryContextForSubject(subject),
          now,
          bounds: this.#walkBounds(bounds),
          bindingFollow: this.#bindingFollow(),
        },
        operator,
      )
    })
  }

  /**
   * Signer panel Bindings. Its own request so the walk on to `maxDepth` stays
   * out of the QUERY_TRUST timing and memo.
   */
  #querySignerBindings(
    subject: TrustSubject,
    rootPubkey?: string,
    now?: number,
    bounds?: Partial<ResolveBounds>,
  ): Promise<SignerBindingsQueryResult> {
    if (subject.type !== 'p') {
      throw new Error('Signer bindings subject must be a pubkey')
    }
    const subjectError = getXSubjectValidationError(subject)
    if (subjectError) throw new Error(subjectError)
    if (this.#appMode() === 'server') {
      return Promise.resolve({ subject: { ...subject }, avatars: [] })
    }
    return this.#ensureGraphReady().then(() => {
      const root = rootPubkey ?? this.#viewer().pubkey
      if (!/^[0-9a-f]{64}$/.test(root)) throw new Error('Invalid root pubkey')
      return this.#ctx.graphManager.querySignerBindings(
        {
          rootPubkey: root,
          subject,
          context: trustQueryContextForSubject(subject),
          now,
          bounds: this.#walkBounds(bounds),
          bindingFollow: this.#bindingFollow(),
        },
        this.#viewer().pubkey,
      )
    })
  }

  /** Stored kind 0 profiles that match a name or npub fragment, best first. */
  async #searchNostrUsers(query: string): Promise<NostrUserHit[]> {
    if (typeof query !== 'string' || query.length > 200) {
      throw new Error('Invalid search')
    }
    const rank = nostrUserRanker(query)
    const hits: Array<{ rank: number; hit: NostrUserHit }> = []
    await this.#ctx.repository.iterateSigners((record) => {
      const score = rank(record)
      if (score === undefined) return
      const name = record.displayName || record.name
      hits.push({
        rank: score,
        hit: {
          pubkey: record.pubkey,
          ...(name ? { name } : {}),
          ...(record.picture ? { picture: record.picture } : {}),
        },
      })
    })
    hits.sort(
      (a, b) =>
        a.rank - b.rank ||
        (a.hit.name ?? '').localeCompare(b.hit.name ?? '') ||
        a.hit.pubkey.localeCompare(b.hit.pubkey),
    )
    return hits.slice(0, NOSTR_USER_HITS_MAX).map((row) => row.hit)
  }

  async #publishAvatarBind(
    twitterId: string,
    pubkey: string,
    none: boolean,
  ): Promise<{ ok: true }> {
    if (!isTwitterNumericId(twitterId)) throw new Error('Invalid X account ID')
    const bound = pubkey.trim().toLowerCase()
    if (!isBindingPubkey(bound)) throw new Error('Invalid bind pubkey')
    if (none && bound !== '') throw new Error('Invalid bind pubkey')
    const viewer = this.#viewer()
    this.#assertMayPublish(viewer)
    const says = bound !== '' || none
    await this.#statementLock.run(async () =>
      this.#publishSelfBind(twitterId, bound, {
        none,
        renew: says,
        ...(says ? { after: await this.#linkedClaimAt(twitterId) } : {}),
      }),
    )
    return { ok: true }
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
      const subjectError = getXSubjectValidationError(subject)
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
          const subjectError = getXSubjectValidationError(item.subject)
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
    const signer = await this.#avatarSigner(keys.twitterId)
    if (signer) keys.pubkeyHexes.add(signer)
    return keys
  }

  async #queryIncomingTrust(
    subject: TrustSubject,
  ): Promise<QueryIncomingTrustResult> {
    if (this.#appMode() === 'server') return this.#incomingFromServer(subject)
    const subjectError = getXSubjectValidationError(subject)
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
    const subjectError = getXSubjectValidationError(subject)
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
      const signer = await this.#avatarSigner(parsed.twitterId)
      if (signer) authors.add(signer)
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
    authorTwitterId?: string
  }): Promise<PublishResult> {
    const viewer = this.#viewer()
    this.#assertMayPublish(viewer)
    const local = viewer.publish === 'local'
    if (viewer.publish === 'relay' || viewer.publish === 'server') {
      this.#assertActiveNostrBoundToX()
    }

    const subjectError = getXSubjectValidationError(input.subject)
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
    const author =
      score === ''
        ? undefined
        : await this.#postAuthorSubject(input.subject, input.authorTwitterId)
    const template = await buildKind37914Event({
      subject: input.subject,
      ...(author ? { author } : {}),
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
    const validation = await validateKind37914Event(event, {
      verifyEvent: !local,
    })
    if (!validation.valid) throw new Error(validation.errors.join('; '))

    const result = await this.#commitAddressableEvent(
      event,
      viewer.publish,
      score === '',
    )
    await this.#syncXPostRowAfterRatingPublish(input.subject, score)
    this.#publishOwnChange({
      scope: 'ratings',
      subject: input.subject,
    })
    return result
  }

  /** The X account that wrote this post: what the sender sees, else the stored post. */
  async #postAuthorSubject(
    subject: TrustSubject,
    seenTwitterId: string | undefined,
  ): Promise<string | undefined> {
    const parsed =
      subject.type === 'i' ? parseCanonicalTwitterSubject(subject.value) : undefined
    if (parsed?.type !== 'post') return undefined
    return (
      xAccountTrustSubject(seenTwitterId) ??
      xAccountTrustSubject(
        (await this.#ctx.repository.getPost(parsed.postId))?.authorTwitterId,
      )
    )?.value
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
      const subjectError = getXSubjectValidationError(subject)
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
          ...(format ? { format } : {}),
          ...this.#ratingWalkFields(bounds),
        }),
      )
    })
  }

  async #queryOthers(
    subject: TrustSubject,
    options: { limit: number; notesOnly: boolean },
  ): Promise<OthersResult> {
    // A server has no such question. What it answers about the subject has to do.
    if (this.#appMode() === 'server') return { others: [], more: false }
    await this.#ensureGraphReady()
    const subjectError = getXSubjectValidationError(subject)
    if (subjectError) throw new Error(subjectError)
    return this.#ctx.graphManager.queryOthers(
      {
        rootPubkey: this.#viewer().pubkey,
        subject,
        context: isArtifactSubject(subject)
          ? ratingQueryContextForSubject(subject)
          : trustQueryContextForSubject(subject),
        ...this.#ratingWalkFields(),
      },
      options,
    )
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
          const subjectError = getXSubjectValidationError(item.subject)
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
              ...this.#ratingWalkFields(bounds),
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
    if (
      this.#trustMemoVersion !== this.#ctx.graphManager.graphVersion ||
      // A statement can begin or end while nothing else changes.
      (this.#ctx.graph.hasTimedStatements &&
        this.#now() - this.#trustMemoAt >= TIMED_MEMO_MS)
    ) {
      this.#trustMemo.clear()
      this.#trustMemoVersion = this.#ctx.graphManager.graphVersion
      this.#trustMemoAt = this.#now()
    }

    const { maxDepth } = this.#walkBounds(query.bounds)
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
      bindingFollow: this.#bindingFollow(),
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
        ? `${query.rootPubkey}|${query.subject.type}:${query.subject.value}|${query.context}|${maxDepth}|${followTrustRed}|${followTrustThreshold}|${resolved.bindingFollow}|${query.format ?? 'default'}`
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
        : await this.#ctx.repository.getAvatar(twitterId)
      const fromRow = fromGraph ?? (row ? xIdentityDisplayFromRow(row) : undefined)
      const merged =
        signedIn === twitterId
          ? fillXIdentityDisplayGaps(live, fromRow)
          : fromRow
      if (merged) displays[twitterId] = merged
    }
    return this.#withDemoChainConfirmation(displays)
  }

  /** Root and follow setting of a binding lookup. None while there is no viewer. */
  #bindingLookup(): TrustQuery | undefined {
    const root = this.#viewerState().pubkey?.toLowerCase()
    if (!root) return undefined
    return {
      rootPubkey: root,
      subject: { type: 'p', value: root },
      context: RATE_INFORMATION_CONTEXT,
      bounds: this.#walkBounds(),
      bindingFollow: this.#bindingFollow(),
    }
  }

  /**
   * The viewer's own X account. A demo or impersonated key is derived from
   * that account. The vault's own keys are bound in the heap instead.
   */
  #viewerOwnPair(): { pubkey: string; twitterId: string } | undefined {
    const viewer = this.#viewerState()
    if (!viewer.pubkey || !viewer.twitterId) return undefined
    if (viewer.origin !== 'impersonation' && this.#appMode() !== 'demo') {
      return undefined
    }
    return {
      pubkey: viewer.pubkey.toLowerCase(),
      twitterId: viewer.twitterId,
    }
  }

  /** X users shown in place of these keys, strongest first. */
  async #signerAvatars(
    pubkeys: Iterable<string>,
  ): Promise<Map<string, string[]>> {
    const wanted = new Set<string>()
    for (const raw of pubkeys) {
      const hex = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
      if (/^[0-9a-f]{64}$/.test(hex)) wanted.add(hex)
    }
    if (wanted.size === 0) return new Map()
    await this.#ctx.graphManager.ensureLoaded()
    const avatars = this.#ctx.graphManager.signerAvatars(
      this.#bindingLookup(),
      wanted,
    )
    const own = this.#viewerOwnPair()
    for (const hex of wanted) {
      const twitterId =
        own?.pubkey === hex
          ? own.twitterId
          : this.#ctx.graphManager.twitterIdForPubkey(hex)
      if (!twitterId) continue
      const mine = `user:id:${twitterId}`
      const rest = (avatars.get(hex) ?? []).filter((avatar) => avatar !== mine)
      avatars.set(hex, [mine, ...rest])
    }
    return avatars
  }

  /** The key behind an X user, by the same rule as `#signerAvatars`. */
  async #avatarSigner(twitterId: string): Promise<string | undefined> {
    const own = this.#viewerOwnPair()
    if (own?.twitterId === twitterId) return own.pubkey
    await this.#ctx.graphManager.ensureLoaded()
    const bound = this.#ctx.graphManager.pubkeyForTwitterId(twitterId)
    if (bound) return bound
    if (this.#appMode() === 'server') {
      // Claims stay on the server. The bio is all this worker can read.
      const row = await this.#ctx.repository.getAvatar(twitterId)
      return row?.identityLink || undefined
    }
    return this.#ctx.graphManager.avatarSigner(this.#bindingLookup(), twitterId)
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
    const avatars = await this.#signerAvatars(wanted)
    for (const hex of wanted) {
      const twitterId = twitterIdFromISubject(avatars.get(hex)?.[0] ?? '')
      if (!twitterId) continue
      const fromGraph = this.#ctx.graphManager.identityDisplay(twitterId)
      if (fromGraph) {
        displays[hex] = fromGraph
        continue
      }
      const row = await this.#ctx.repository.getAvatar(twitterId)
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
        ? await this.#ctx.repository.getAvatars(twitterIds)
        : new Map<string, AvatarRecord>()
    const savedKeys = await readSavedKeys().catch(() => new Set<string>())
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
      // A key that only Browser Sync knows is shown, but is not bound here.
      const completeness = await this.#operatorBindingCompleteness(
        twitterId,
        bound?.pubkey,
        identity,
        savedKeys,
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

  #slotAddressKey(
    pubkey: string,
    kind: number,
    d: string,
    local: boolean,
  ): string {
    return addressKeyForEvent(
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
  }

  async #slotCreatedAt(
    pubkey: string,
    kind: number,
    d: string,
    local: boolean,
  ): Promise<number> {
    const current = await this.#ctx.repository.getEventByAddressKey(
      this.#slotAddressKey(pubkey, kind, d, local),
    )
    return Math.max(
      Math.floor(this.#now() / 1_000),
      (current?.created_at ?? -1) + 1,
    )
  }

  /** What this key says about the key of this X account now. */
  async #ownBinding(
    twitterId: string,
    pubkey: string,
  ): Promise<EventRecord | undefined> {
    const d = await buildKind37911D(
      canonicalTwitterAccountSubject(twitterId),
      X_TRUST_SCOPE,
    )
    return this.#ctx.repository.getEventByAddressKey(
      eventAddress(BINDING_STATEMENT_KIND, pubkey, d),
    )
  }

  async #hasSelfBind(twitterId: string, pubkey: string): Promise<boolean> {
    return (await this.#ownBinding(twitterId, pubkey))?.p === pubkey
  }

  /**
   * When the key in this X user's bio claimed the X user. A statement made now
   * must be newer to overrule it, also when both fall in the same second or
   * that key's clock is a little ahead.
   */
  async #linkedClaimAt(twitterId: string): Promise<number> {
    await this.#ensureGraphReady()
    const avatar = `user:id:${twitterId}`
    const linked = this.#ctx.graph.identityLinks.get(avatar)
    const claim = linked ? this.#ctx.graph.bindingBy(linked, avatar) : undefined
    const at = claim?.created_at ?? 0
    return isFutureDated(at, Math.floor(this.#now() / 1_000)) ? 0 : at
  }

  /**
   * `renew` publishes again with a new date when nothing else changed. The date
   * is later than `after`.
   */
  async #publishSelfBind(
    twitterId: string,
    pubkey: string,
    options: { none?: boolean; renew?: boolean; after?: number } = {},
  ): Promise<void> {
    const viewer = this.#viewer()
    if (viewer.publish === 'forbidden') return
    const subject = canonicalTwitterAccountSubject(twitterId)
    const d = await buildKind37911D(subject, X_TRUST_SCOPE)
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
    const none = options.none === true
    if (
      current !== undefined &&
      current.p === pubkey &&
      (current.v === NO_BINDING_VALUE) === none &&
      !options.renew
    ) {
      return
    }
    const createdAt = Math.max(
      Math.floor(this.#now() / 1_000),
      (current?.created_at ?? -1) + 1,
      (options.after ?? -1) + 1,
    )
    const template = await buildKind37911Event({
      subject,
      scope: X_TRUST_SCOPE,
      pubkey,
      ...(none ? { none } : {}),
      createdAt,
    })
    const event = this.#assembleViewerEvent(template, viewer)
    await this.#commitAddressableEvent(event, viewer.publish)
    this.#publishOwnChange()
  }

  /**
   * Take back what this key says about this X user. Who is signed in on X, whom
   * the user views as, and Demo do not matter: the claim is public in Live.
   */
  async #withdrawSelfBind(
    twitterId: string,
    account: { id: string; pubkey: string },
  ): Promise<void> {
    const subject = canonicalTwitterAccountSubject(twitterId)
    if ((await this.#ownBinding(twitterId, account.pubkey))?.p === '') return
    const d = await buildKind37911D(subject, X_TRUST_SCOPE)
    const template = await buildKind37911Event({
      subject,
      scope: X_TRUST_SCOPE,
      pubkey: '',
      createdAt: await this.#slotCreatedAt(
        account.pubkey,
        BINDING_STATEMENT_KIND,
        d,
        false,
      ),
    })
    const key = this.#operatorSecretKey(account.id)
    let event: Event
    try {
      event = finalizeEvent(template, key)
    } finally {
      key.fill(0)
    }
    await this.#commitAddressableEvent(
      event,
      this.#appMode() === 'server' ? 'server' : 'relay',
      false,
      { anyOwnKey: true },
    )
    this.#publishOwnChange()
  }

  /**
   * The bio of the user's own X account names their key, so the key confirms
   * the account. Without this others see a bio alone, which they do not follow.
   * Public, so only when the user turned it on. Otherwise the bio guide asks.
   * Someone who said that the account has no key keeps that answer.
   */
  async #confirmOwnAccount(twitterId: string, pubkey: string): Promise<void> {
    if (this.#settings.autoSelfBind !== true) return
    if (this.#appMode() !== 'production') return
    try {
      const viewer = this.#viewer()
      if (viewer.publish !== 'relay' || viewer.pubkey !== pubkey) return
      const own = await this.#ownBinding(twitterId, pubkey)
      if (own && (own.p === pubkey || own.v === NO_BINDING_VALUE)) return
      await this.#statementLock.run(() => this.#publishSelfBind(twitterId, pubkey))
    } catch (error: unknown) {
      console.info('Attention could not confirm the X account', error)
    }
  }

  async #operatorBindingCompleteness(
    twitterId: string,
    pubkey: string | undefined,
    identity?: AvatarRecord,
    savedKeys?: ReadonlySet<string>,
  ): Promise<OperatorBindingCompleteness> {
    if (!pubkey) return UNBOUND_COMPLETENESS
    const boundNpub = npubFromPubkey(pubkey)
    const row = identity ?? (await this.#ctx.repository.getAvatar(twitterId))
    const saved =
      savedKeys ?? (await readSavedKeys().catch(() => new Set<string>()))
    const selfBindOk = await this.#hasSelfBind(twitterId, pubkey)
    return resolveOperatorBindingCompleteness({
      bound: true,
      boundNpub,
      xNpub: npubFromPubkey(row?.identityLink),
      selfBindOk,
      backupOk: saved.has(pubkey.toLowerCase()),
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
    const identity = await this.#ctx.repository.getAvatar(tid)
    if (pubkey) {
      if (identity?.identityLink === pubkey) {
        await this.#confirmOwnAccount(tid, pubkey)
      }
      await this.#alignOperatorBindingStamps(tid, pubkey, identity)
      try {
        // Connecting another X user does not take the key of the signed-in one away.
        const signedIn = normalizeBoundTwitterId((await this.#loadActiveXAccount())?.twitterId)
        if (!signedIn || signedIn === tid) await this.#followXBoundNostrAccount(tid)
      } catch {
        /* activation is best-effort; bind already persisted */
      }
    } else {
      await this.#applyModeActionChrome(this.#appMode())
    }
    this.#publishStateChange('identity', {
      twitterId: tid,
      handle: identity?.handle ?? '',
      identityLink: identity?.identityLink ?? '',
      identityLinkChanged: false,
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
    identity: AvatarRecord | undefined,
  ): Promise<void> {
    const completeness = await this.#operatorBindingCompleteness(
      twitterId,
      pubkey,
      identity,
    )
    const bioPatch = completeness.bioOk
      ? { bioUpdated: true as const, clearBioMismatch: true as const }
      : completeness.bioMismatch && identity?.identityLink
        ? {
            clearBioUpdated: true as const,
            bioMismatchNpub: npubFromPubkey(identity.identityLink),
          }
        : {
            clearBioUpdated: true as const,
            clearBioMismatch: true as const,
          }
    const bindingPatch = completeness.selfBindOk
      ? { publishedBinding: true as const }
      : { clearPublishedBinding: true as const }
    await this.#markXBindingSetup({
      twitterId,
      pubkey,
      ...bioPatch,
      ...bindingPatch,
    })
  }

  /** The user says every key they can sign with is backed up. */
  async #markMasterBackupDone(): Promise<{ ok: true }> {
    const { accounts } = await readLocalAccounts()
    await markKeysSaved(
      accounts.filter(isRecoverableKey).map((account) => account.pubkey),
    )
    await this.#applyModeActionChrome(this.#appMode())
    return { ok: true }
  }

  async #getXPostDisplays(
    postIds: readonly string[],
    details = false,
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
      // The graph is in memory, so it has no texts.
      const fromGraph = details ? undefined : this.#ctx.graphManager.postDisplay(postId)
      if (fromGraph) {
        displays[postId] = fromGraph
        continue
      }
      const row = await this.#ctx.repository.getPost(postId)
      if (!row) continue
      displays[postId] = {
        ...(row.headline ? { headline: row.headline } : {}),
        ...(row.authorHandle ? { authorHandle: row.authorHandle } : {}),
        ...(row.authorTwitterId
          ? { authorTwitterId: row.authorTwitterId }
          : {}),
        ...(row.role ? { role: row.role } : {}),
        ...(details && row.details ? { details: row.details } : {}),
        ...(row.prunedAt !== undefined ? { prunedAt: row.prunedAt } : {}),
      }
    }
    return displays
  }

  async #getXIdentity(
    twitterId: string,
  ): Promise<{ identity: AvatarRecord } | undefined> {
    if (!isTwitterNumericId(twitterId)) {
      throw new Error('Invalid X account ID')
    }
    const identity = await this.#ctx.repository.getAvatar(twitterId)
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
      // from the tab and xIdentities instead of aborting.
    }

    const stored = await this.#loadActiveXAccount()

    // On a narrow page X shows no handle. The tab still knows the numeric ID.
    let handle = fromTab?.handle || stored?.handle
    let twitterId =
      fromTab?.twitterId && isTwitterNumericId(fromTab.twitterId)
        ? fromTab.twitterId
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
    if (!handle && twitterId) {
      try {
        const row = await this.#ctx.repository.getAvatar(twitterId)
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
   * User kick: read the saved bio of this account on the focused X tab and ingest
   * it through the same bio-candidate path as the profile observer.
   */
  async #ingestSavedXBio(
    handle: string,
    twitterId: string,
  ): Promise<IngestSavedXBioResult> {
    const destination = normalizeXAccount(handle, twitterId)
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
          handle: destination.handle,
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
        ...(classified.npubs ? { npubs: classified.npubs } : {}),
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
   * Resolve handle + twitterId for identity RPCs. Prefer the caller
   * handle; otherwise use `xIdentities.handle` for this twitterId.
   */
  async #resolveXAccount(
    handle: string | undefined,
    twitterId: string,
  ): Promise<{ handle: string; twitterId: string }> {
    const tid = requireString(twitterId, 'X account ID', 24)
    if (!isTwitterNumericId(tid)) throw new Error('Invalid X account ID')
    const fromCaller =
      typeof handle === 'string' ? normalizeObservedHandle(handle) : undefined
    if (fromCaller) {
      return normalizeXAccount(fromCaller, tid)
    }
    const identity = await this.#ctx.repository.getAvatar(tid)
    const fromRow =
      typeof identity?.handle === 'string'
        ? normalizeObservedHandle(identity.handle)
        : undefined
    if (fromRow) {
      return normalizeXAccount(fromRow, tid)
    }
    const active = this.#activeXAccount
    if (
      active?.twitterId === tid &&
      typeof active.handle === 'string'
    ) {
      const fromActive = normalizeObservedHandle(active.handle)
      if (fromActive) return normalizeXAccount(fromActive, tid)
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
    const destination = normalizeXAccount(handle, twitterId)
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
    const identity = await this.#ctx.repository.getAvatar(destination.twitterId)
    const storedBioNpub = npubFromPubkey(identity?.identityLink)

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
            handle: destination.handle,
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

  /**
   * Publish the kind 37911 self-bind of this X account from its bound key.
   * Normally `#confirmOwnAccount` does this by itself.
   */
  async #publishXBinding(
    handle: string | undefined,
    twitterId: string,
    force = false,
  ): Promise<XBindingPublishResult> {
    const destination = await this.#resolveXAccount(handle, twitterId)
    await this.#requireMatchingActiveAccount(destination)
    this.#assertActiveNostrBoundToX()

    const pubkey = this.#requireLiveOperatorPubkey()
    const npub = nip19.npubEncode(pubkey)

    if (!force && (await this.#hasSelfBind(destination.twitterId, pubkey))) {
      await this.#markXBindingSetup({
        twitterId: destination.twitterId,
        pubkey,
        publishedBinding: true,
      })
      return {
        status: 'already_published',
        npub,
        handle: destination.handle,
        twitterId: destination.twitterId,
      }
    }

    const published = await this.#statementLock.run(() =>
      this.#signAndPublishSelfBind(destination.twitterId),
    )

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
    sides: { bio: boolean; selfBind: boolean },
  ): Promise<{ cleared: { bio: boolean; selfBind: boolean } }> {
    const tid = requireString(twitterId, 'X account ID', 24)
    if (!isTwitterNumericId(tid)) throw new Error('Invalid X account ID')
    let bio = false
    let selfBind = false
    // Only the key of this X user takes its claim back. The active key, which may
    // belong to another X user, would tell everyone that the two are one person.
    const bound = vault.isLocked()
      ? undefined
      : findAccountByBoundTwitterId(
          vault.listAccounts().map((account) => toBoundAccountView(account)),
          tid,
        )
    if (sides.bio) {
      bio = await this.#clearIdentityLink(tid)
      try {
        const pubkey = bound?.pubkey ?? this.#requireLiveOperatorPubkey()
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
    if (sides.selfBind) {
      try {
        if (bound) {
          await this.#statementLock.run(() => this.#withdrawSelfBind(tid, bound))
          selfBind = true
        }
      } catch {
        selfBind = false
      }
    }
    return { cleared: { bio, selfBind } }
  }

  /** Local Unlink: forget this avatar's bio link until the bio is seen again. */
  async #clearIdentityLink(twitterId: string): Promise<boolean> {
    const next = await this.#updateAvatar(twitterId, (existing) =>
      existing?.identityLink ? withoutIdentityLink(existing, this.#now()) : undefined,
    )
    if (!next) return false
    this.#publishStateChange('identity', {
      twitterId,
      handle: next.handle,
      identityLink: '',
      identityLinkChanged: true,
    })
    return true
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
      await this.#recordAvatarObservation({
        twitterId,
        handle,
        observedAt: detectedAt,
        sourceOperation: 'active-account',
        ...(displayName ? { displayName } : {}),
        ...(iconPath ? { iconPath } : {}),
      })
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
      const account = response?.account
      if (!account) return undefined
      if (!account.handle) return account.twitterId ? account : undefined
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
    destination: XAccount,
  ): Promise<void> {
    let active = await this.#loadActiveXAccount()
    if (accountsMatch(active, destination)) return

    active = await this.#refreshActiveXAccountFromTab()
    if (accountsMatch(active, destination)) return

    throw new Error(
      'Active X account must match the destination handle and numeric ID before linking',
    )
  }

  async #signAndPublishSelfBind(twitterId: string): Promise<PublishResult> {
    const proofKey = this.#operatorSecretKey()
    const selfPubkey = getPublicKey(proofKey)
    const subject = canonicalTwitterAccountSubject(twitterId)
    const template = await buildKind37911Event({
      subject,
      scope: X_TRUST_SCOPE,
      pubkey: selfPubkey,
      createdAt: await this.#slotCreatedAt(
        selfPubkey,
        BINDING_STATEMENT_KIND,
        await buildKind37911D(subject, X_TRUST_SCOPE),
        false,
      ),
    })
    let event: Event
    try {
      event = finalizeEvent(template, proofKey)
    } finally {
      proofKey.fill(0)
    }

    const signed = await validateKind37911Event(event)
    if (!signed.valid) {
      throw new Error(signed.errors.join('; '))
    }

    const delivery = await this.#commitAddressableEvent(
      event,
      this.#appMode() === 'server' ? 'server' : 'relay',
    )
    this.#publishOwnChange()
    await this.#markXBindingSetup({
      twitterId,
      pubkey: event.pubkey,
      publishedBinding: true,
    })

    return delivery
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

  /**
   * Passive GraphQL bio candidates. Every npub in the bio goes through
   * `#recordBioIdentityLink`. A profile sighting (no carrier post) is current.
   * A tweet carrier is ordered by its post time and cannot replace or clear
   * a link when that time is missing.
   */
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
      const accepted = acceptBioCandidateNpub(candidate)
      await this.#reconcileOwnBioFromPassive(accepted)
      const asOf =
        accepted.postCreatedAt ??
        (accepted.postId ? undefined : accepted.observedAt)
      const outcome = await this.#recordBioIdentityLink({
        twitterId: accepted.twitterId,
        handle: accepted.handle,
        npubs: bioCandidateNpubs(accepted),
        ...(asOf !== undefined ? { asOf } : {}),
        observedAt: accepted.observedAt,
      })
      if (outcome === 'written') recorded += 1
      else skipped += 1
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
      await this.#confirmOwnAccount(tid, bound.pubkey)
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

  async #ensureGraphReady(): Promise<void> {
    await this.#loadActiveXAccount()
    this.#ctx.appMode = this.#appMode()
    this.#syncDemoRootTwitterId()
    await this.#ctx.graphManager.ensureLoaded()
    await this.#bindOperatorHeapIdentities()
    this.#scheduleDemoGrowCatchUp()
  }

  async #ingestSupportedEvent(event: Event): Promise<void> {
    if (!STATEMENT_KINDS.includes(event.kind)) return
    // Demo mode never stores live statements from legacy import paths.
    if (this.#appMode() !== 'production') return
    await this.#syncRepository.ingestEvent(event)
  }

  #applyGraphRecord(record: EventRecord): void {
    if (!this.#ctx.graphManager.applyRecord(record)) return
    this.#trustMemo.clear()
    this.#trustMemoVersion = this.#ctx.graphManager.graphVersion
    // Trust adds people to follow. Distrust, and trust taken back, removes them.
    // A claim about a key decides who a trusted X account is.
    if (record.kind !== RATING_STATEMENT_KIND) this.#notifyLiveFrontier()
  }

  /**
   * Reload the in-memory heap from IndexedDB winners.
   * Demo: `state === 'demo'` kind 37909/37914. Live: kind 37909/37914 except demo.
   * Kind 37914 claims are indexed separately and never become hops.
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
  }

  #startSync(
    overlapSeconds = WOT_OVERLAP_SECONDS,
    bounds?: Partial<GraphBounds>,
    live = false,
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
    const limits = syncLimits({ ...this.#networkLimits(), ...bounds })
    const controller = new AbortController()
    const startedAt = this.#now()
    this.#syncController = controller
    this.#syncStatus = {
      state:
        strategy === 'frontier-interval' && !live ? 'running' : 'connecting',
      startedAt,
      strategy,
    }
    void this.#trackSync(
      this.#runSync(
        controller,
        startedAt,
        overlapSeconds,
        limits,
        strategy,
        live,
      ),
    )
    void this.reconcileMaintenanceAlarm()
    return structuredClone(this.#syncStatus)
  }

  async #runSync(
    controller: AbortController,
    startedAt: number,
    overlapSeconds: number,
    limits: GraphSyncLimits,
    strategy: SyncStrategy,
    live: boolean,
  ): Promise<void> {
    try {
      if (!(await this.#mayAskRelays())) {
        if (this.#syncController !== controller) return
        this.#syncController = undefined
        this.#syncStatus = { state: 'idle' }
        return
      }
      const rootPubkey = await this.#syncRootPubkey()
      if (strategy === 'frontier-interval' && !live) {
        await this.#runIntervalSync(
          controller,
          startedAt,
          overlapSeconds,
          limits,
          rootPubkey,
          strategy,
        )
        if (!controller.signal.aborted) await this.followX()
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
      // Only now is it known that this is a live connection.
      if (live) await this.reconcileMaintenanceAlarm()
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
    const known = this.#frontierAuthors(rootPubkey)
    try {
      const xUserIds = await this.#xDiscoveryTargets()
      const result = await this.#synchronizer.synchronize({
        relayUrls: this.#settings.relays,
        rootPubkeys: [rootPubkey],
        scope: WOT_SCOPE,
        overlapSeconds,
        xUserIds,
        limits,
        keepAllAuthors: this.#keepAllAuthors(),
        signal: controller.signal,
        // A large network takes minutes the first time. Show the nearest now.
        onProgress: () => {
          if (this.#syncController !== controller) return
          const before = new Set(known)
          this.#networkSettling ||= this.#frontierAuthors(rootPubkey).some(
            (author) => !before.has(author),
          )
          this.#publishStateChange('trustGraph')
        },
      })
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
        this.#lastPullStatus = this.#syncStatus
        this.#pulledAuthors = new Set([...known, ...result.authors])
        if (result.queries.some((query) => query.completed)) {
          await chrome.storage.local.set({
            [LAST_SYNC_KEY]: { root: rootPubkey, startedAt },
          })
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
      this.#endSettling()
      // Counted from the end: a slow pull without an answer must not repeat.
      if (!controller.signal.aborted) {
        this.#lastPull = { root: rootPubkey, at: this.#now() }
      }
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
    this.#authorSourcesAt = Number.NEGATIVE_INFINITY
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
    const network =
      strategy === 'global-continuous'
        ? undefined
        : this.#ctx.graphManager.trustNetwork([rootPubkey], limits)
    const authors = network?.authors ?? []
    await supervisor.start({
      relayUrls: this.#settings.relays,
      mode: strategy === 'global-continuous' ? 'global' : 'frontier',
      authors,
      ...(network ? { awaited: awaitedKeys(network) } : {}),
      scope: WOT_SCOPE,
      overlapSeconds,
      signal: controller.signal,
    })
    if (this.#syncController !== controller) {
      supervisor.stop()
      return
    }
    if (!this.#isSyncBusy()) return
    if (strategy !== 'global-continuous') {
      // An automatic connection follows a pull. A continuous one may be the
      // first thing that ever ran, so it reads what it does not have yet.
      this.#pulledAuthors ??= new Set(
        strategy === 'frontier-interval' ? authors : [],
      )
      this.#notifyLiveFrontier()
    }
    // The pull before an automatic connection did this already.
    if (strategy !== 'frontier-interval') void this.#trackSync(this.#pullAuthorSources())
  }

  /**
   * Beside the live subscriptions: what frontier authors publish on relays the
   * user does not follow. Interval sync does this itself.
   */
  async #pullAuthorSources(): Promise<void> {
    const controller = this.#syncController
    if (!controller || this.#authorSourcesRunning) return
    if (this.#now() - this.#authorSourcesAt < AUTHOR_SOURCES_INTERVAL_MS) return
    this.#authorSourcesRunning = true
    try {
      const root = await this.#readSyncRootPubkey()
      if (!root) return
      const result = await this.#synchronizer.syncAuthorSources({
        authors: this.#frontierAuthors(root),
        keepAllAuthors: this.#keepAllAuthors(),
        relayUrls: this.#settings.relays,
        scope: WOT_SCOPE,
        overlapSeconds: WOT_OVERLAP_SECONDS,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      this.#authorSourcesAt = this.#now()
      if (result.eventsStored > 0) this.#publishStateChange('trustGraph')
    } catch {
      /* worker shutdown / closed database; the next keep-warm tries again */
    } finally {
      this.#authorSourcesRunning = false
    }
  }

  async #ingestLiveEvent(event: Event): Promise<EventIngestResult> {
    if (this.#appMode() !== 'production') return 'rejected'
    if (STATEMENT_KINDS.includes(event.kind)) {
      const result = await this.#syncRepository.ingestEvent(event)
      if (result === 'stored') {
        this.#publishStateChange(
          'trustGraph',
          event.kind === 37914 ? { scope: 'ratings' } : undefined,
        )
      }
      return result
    }
    return 'rejected'
  }

  /** Connected although the user chose the interval: X is on screen. */
  #isAutoLive(): boolean {
    return (
      this.#liveSupervisor !== undefined &&
      !isContinuousSyncStrategy(this.#syncStrategy())
    )
  }

  #endAutoLive(): void {
    const controller = this.#syncController
    this.#syncController = undefined
    this.#liveSupervisor?.stop()
    this.#liveSupervisor = undefined
    controller?.abort()
    this.#syncStatus = this.#lastPullStatus ?? { state: 'idle' }
  }

  async #isPullDue(root: string): Promise<boolean> {
    if (await this.#isIntervalSyncFresh(root)) return false
    const last = this.#lastPull
    return last?.root !== root || this.#now() - last.at >= PULL_RETRY_MS
  }

  /**
   * Interval mode: stay connected while X is on screen and a little longer.
   * Runs when tabs or windows change, after a pull, and every 30 seconds while
   * connected.
   */
  async followX(): Promise<void> {
    if (
      this.#appMode() !== 'production' ||
      isContinuousSyncStrategy(this.#syncStrategy()) ||
      !this.#isPeriodicSyncOn() ||
      this.#liveHeld
    ) {
      return
    }
    const showing = await isXShowing()
    if (showing) this.#xShownAt = this.#now()
    const wanted = this.#now() - this.#xShownAt <= LIVE_AFTER_X_MS
    const root = wanted ? await this.#readSyncRootPubkey() : undefined
    if (!root) {
      if (this.#isAutoLive()) {
        this.#endAutoLive()
        for (const url of this.#settings.relays) this.#relay.releaseRelay?.(url)
        await this.reconcileMaintenanceAlarm()
      }
      return
    }
    const pull = await this.#isPullDue(root)
    if (this.#isAutoLive()) {
      if (!pull) return
      this.#endAutoLive()
    }
    // Nothing happens here while a pull runs: it ends with this same check.
    this.#startSync(WOT_OVERLAP_SECONDS, undefined, !pull)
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
      this.#liveHeld = false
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
    await this.followX()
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
    if (value !== (this.#settings.autoSelfBind === true)) {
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
      this.#ctx.repository.scanIdlePosts(now - settings.postIdleDays * DAY_MS),
    ])
    const avgEventBytes = storage.avgEventBytes
    const eventCount = storage.stores.nEvents ?? 0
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
    const identities = await this.#ctx.repository.getAllAvatars()
    for (const row of identities) {
      if (row.identityLink !== '') push(row.twitterId)
    }
    for (const twitterId of this.#ctx.graphManager.referencedTwitterIds()) {
      push(twitterId)
    }
    // Not whom the user merely saw: a relay would learn what they read.
    return ordered.slice(0, cap)
  }

  async #getKind0Profiles(
    pubkeys: readonly string[],
    lookup = false,
    storedOnly = false,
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
      if (
        storedOnly ||
        (!lookup &&
          !operatorPubkeys.has(pubkey) &&
          !this.#externalProfilesEnabled())
      ) {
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

  /** The trusted network may have grown: follow the new people too. */
  #notifyLiveFrontier(): void {
    if (
      !this.#liveSupervisor?.running ||
      this.#syncStrategy() === 'global-continuous' ||
      this.#backfillTimer !== undefined
    ) {
      return
    }
    this.#backfillTimer = setTimeout(() => {
      this.#backfillTimer = undefined
      void this.#trackSync(this.#followNewAuthors()).catch(() => undefined)
    }, BACKFILL_DEBOUNCE_MS)
  }

  #endSettling(): void {
    if (!this.#networkSettling) return
    this.#networkSettling = false
    this.#publishStateChange('trustGraph')
  }

  #frontierAuthors(root: string): string[] {
    return this.#ctx.graphManager.trustNetwork([root], this.#networkLimits())
      .authors
  }

  /**
   * A live subscription starts at now. So ask once for what a new author said
   * before, and what the people that author trusts said, and then listen. The
   * same for the keys that are only asked which account is theirs.
   */
  async #followNewAuthors(): Promise<void> {
    const root = await this.#readSyncRootPubkey()
    const controller = this.#syncController
    if (!root || !controller || !this.#liveSupervisor?.running) return
    if (this.#backfillRunning) return this.#notifyLiveFrontier()
    const network = this.#ctx.graphManager.trustNetwork([root], this.#networkLimits())
    const { authors } = network
    const awaited = awaitedKeys(network)
    this.#liveSupervisor.replaceAuthors(authors, awaited)
    const pulled = (this.#pulledAuthors ??= new Set())
    // Nobody listens to those who left. If they come back they are read again.
    const listened = new Set([...authors, ...awaited.map(awaitedKey)])
    for (const author of pulled) {
      if (!listened.has(author)) pulled.delete(author)
    }
    if ([...listened].every((author) => pulled.has(author))) return
    this.#networkSettling = authors.some((author) => !pulled.has(author))
    if (this.#networkSettling) this.#publishStateChange('trustGraph')
    this.#backfillRunning = true
    let answered = false
    try {
      const result = await this.#synchronizer.synchronize({
        relayUrls: this.#settings.relays,
        rootPubkeys: [root],
        alreadyPulled: pulled,
        keepAllAuthors: this.#keepAllAuthors(),
        scope: WOT_SCOPE,
        overlapSeconds: WOT_OVERLAP_SECONDS,
        limits: syncLimits(this.#networkLimits()),
        signal: controller.signal,
      })
      answered = result.queries.some((query) => query.completed)
      if (controller.signal.aborted || !answered) return
      for (const author of result.authors) pulled.add(author)
      for (const key of awaited) pulled.add(awaitedKey(key))
      if (result.eventsStored > 0) this.#publishStateChange('trustGraph')
    } finally {
      this.#backfillRunning = false
      this.#endSettling()
      // People found on the way, and clicks made meanwhile.
      if (answered) this.#notifyLiveFrontier()
    }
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
        this.#isAutoLive() ||
        (continuous &&
          this.#appMode() === 'production' &&
          this.#syncStatus.state !== 'stopped')
      if (wantKeepAlive) {
        await chrome.alarms.create(LIVE_SYNC_KEEPALIVE_ALARM, {
          periodInMinutes: LIVE_SYNC_KEEPALIVE_PERIOD_MIN,
        })
      } else {
        await chrome.alarms.clear(LIVE_SYNC_KEEPALIVE_ALARM)
      }
      const interval = continuous
        ? WOT_SYNC_INTERVAL_DEFAULT_MINUTES
        : this.#syncIntervalMinutes()
      if (interval === WOT_SYNC_INTERVAL_PAUSED_MINUTES) {
        await chrome.alarms.clear(MAINTENANCE_ALARM)
        return
      }
      // Creating it again would restart the period on every worker start.
      const existing = await chrome.alarms.get(MAINTENANCE_ALARM)
      if (existing?.periodInMinutes === interval) return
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
      await this.followX()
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
    if (this.#isSyncBusy()) {
      void this.#trackSync(this.#pullAuthorSources())
      return
    }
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

  #publishDelaySeconds(): number {
    return normalizePublishDelaySeconds(this.#settings.publishDelaySeconds)
  }

  #networkSize(): NetworkSize {
    return normalizeNetworkSize(this.#settings.networkSize)
  }

  #networkLimits(): TrustNetworkLimits {
    const { maxPeople, maxClaims } = this.#networkSize()
    return {
      maxDepth: networkDepth(this.#wotMaxDegree()),
      maxTotalAuthors: maxPeople,
      maxEvents: maxClaims,
    }
  }

  /** Whose problem reports the user sees: their own, and those of their network. */
  async #problemReader(): Promise<{ demo: boolean; own: string[]; network: string[] }> {
    await this.#ensureGraphReady()
    // A report is signed by a real key, also in Demo, where trust starts at another
    // one. The network is the one the side panel shows.
    const { accounts } = await readLocalAccounts()
    const own = accounts
      .filter((account) => account.readOnly !== true)
      .map((account) => account.pubkey.trim().toLowerCase())
    const judged = this.#demoJudged()
    if (judged) {
      const network = [...judged].flatMap(([pubkey, is]) => (is === 'trusted' ? [pubkey] : []))
      return { demo: true, own, network }
    }
    const root = this.#viewerState().pubkey ?? (await this.#readSyncRootPubkey())
    if (!root) return { demo: false, own, network: [] }
    // Everybody the user sees a trust in, also those whose statements are not fetched.
    const { authors, beyond } = this.#ctx.graphManager.trustNetwork([root], this.#networkLimits())
    return {
      demo: false,
      own,
      network: [...authors, ...beyond].filter((pubkey) => pubkey !== root || own.includes(root)),
    }
  }

  /**
   * In Demo: whom the user trusts and distrusts there. The reports are real, so the
   * invented trust must not decide about them. All of that is about X accounts and
   * invented keys. What the user says about a person who has a key is about the key.
   */
  #demoJudged(): Map<string, 'trusted' | 'distrusted'> | undefined {
    if (this.#appMode() !== 'demo') return undefined
    const judged = new Map<string, 'trusted' | 'distrusted'>()
    const root = this.#viewerState().pubkey
    if (!root) return judged
    for (const record of this.#ctx.graphManager.outgoingUserRecords(new Set([root]))) {
      if (record.kind !== 37909 || record.pubkey !== root) continue
      if (record.v === '1') judged.set(record.p, 'trusted')
      if (record.v === '-1') judged.set(record.p, 'distrusted')
    }
    return judged
  }

  /** A key that is linked to an X account is shown as that X user. */
  async #problemPeople(pubkeys: readonly string[]): Promise<ProblemPeople> {
    const displays = await this.#getXIdentityDisplaysForPubkeys(pubkeys)
    const demo = this.#demoJudged()
    return new Map(
      pubkeys.map((pubkey) => {
        const x = displays[pubkey]
        const signer = this.#ctx.graphManager.signerDisplay(pubkey)
        const name = signer?.displayName || signer?.name
        const judged = demo?.get(pubkey)
        const picture =
          x?.iconPath && isXProfileIconPath(x.iconPath)
            ? buildXProfileIconUrl(x.iconPath)
            : undefined
        return [
          pubkey,
          {
            ...(name ? { name } : {}),
            ...(judged ? { judged } : {}),
            ...(x?.twitterId && (x.displayName || x.handle)
              ? {
                  account: {
                    site: 'x' as const,
                    id: x.twitterId,
                    ...(x.displayName ? { name: x.displayName } : {}),
                    ...(x.handle ? { handle: x.handle } : {}),
                    ...(picture ? { picture } : {}),
                  },
                }
              : {}),
          },
        ]
      }),
    )
  }

  /**
   * The answer the page shows next to a name: about the linked account if there is one,
   * else about the key. When nobody said anything about the account, the key counts.
   */
  async #problemDistrusted(pubkeys: readonly string[]): Promise<Set<string>> {
    const distrusted = new Set<string>()
    const judged = this.#demoJudged()
    if (judged) {
      return new Set(pubkeys.filter((pubkey) => judged.get(pubkey) === 'distrusted'))
    }
    if (pubkeys.length === 0 || !this.#viewerState().pubkey) return distrusted
    const people = await this.#problemPeople(pubkeys)
    const ask = async (subjects: readonly (readonly [string, TrustSubject])[]) => {
      const answers: Record<string, TrustQueryResult> = {}
      for (let at = 0; at < subjects.length; at += MAX_TRUST_BATCH_ITEMS) {
        const items = subjects
          .slice(at, at + MAX_TRUST_BATCH_ITEMS)
          .map(([key, subject]) => ({ key, subject }))
        Object.assign(answers, (await this.#queryTrustBatch(items)).results)
      }
      return answers
    }
    const key = (pubkey: string) => [pubkey, { type: 'p', value: pubkey }] as const
    const linked = pubkeys.flatMap((pubkey) => {
      const account = people.get(pubkey)?.account
      return account
        ? [[pubkey, { type: 'i', value: `user:id:${account.id}` }] as const]
        : []
    })
    const accounts = await ask(linked)
    const keys = await ask(
      pubkeys
        .filter((pubkey) => (accounts[pubkey]?.resolution ?? 'none') === 'none')
        .map(key),
    )
    for (const [pubkey, answer] of [...Object.entries(accounts), ...Object.entries(keys)]) {
      if (answer.resolution === 'distrusted') distrusted.add(pubkey)
    }
    return distrusted
  }

  /** For a search by name. The names stay in the local database, like all others. */
  async #problemNames(pubkeys: readonly string[]): Promise<Map<string, string>> {
    const parts: Record<string, Record<string, unknown> | null>[] = await Promise.all(
      Array.from({ length: Math.ceil(pubkeys.length / PROFILE_BATCH) }, (_, at) =>
        this.#getKind0Profiles(
          pubkeys.slice(at * PROFILE_BATCH, (at + 1) * PROFILE_BATCH),
          true,
        ),
      ),
    )
    const names = new Map<string, string>()
    for (const [pubkey, profile] of parts.flatMap((part) => Object.entries(part))) {
      const name = [profile?.display_name, profile?.name]
        .filter((value) => typeof value === 'string')
        .join('\n')
      if (name) names.set(pubkey, name)
    }
    return names
  }

  /**
   * For a problem report, which everyone can read: what helps to understand it, and
   * nothing personal. Relays the user added are counted, not named.
   */
  async #problemDetails(): Promise<string> {
    const size = await this.#networkSizeState()
    const health = new Map(
      (await listRelayHealth()).map((row) => [row.relayUrl, row] as const),
    )
    const waiting = (await this.#ctx.repository.listOutbox()).filter((row) =>
      Object.values(row.relays).some((relay) => relay.status === 'pending'),
    )
    const twitterId = this.#activeXAccount?.twitterId
    const bound = twitterId ? this.#boundPubkeyForTwitterId(twitterId) : undefined
    const setup = twitterId
      ? await this.#operatorBindingCompleteness(twitterId, bound)
      : undefined
    const status = this.#syncStatus
    const added = this.#settings.relays.filter(
      (url) => !DEFAULT_RELAYS.includes(url),
    ).length
    const yes = (value: boolean | undefined) => (value ? 'yes' : 'no')
    return [
      `Attention ${BUILD_LABEL}`,
      `Browser: ${globalThis.navigator?.userAgent ?? 'unknown'}`,
      `Mode: ${this.#appMode()}, locked: ${yes(vault.isLocked())}`,
      `X page: ${shownPageFault(await this.#pageFaultRecord()).fault ?? 'no fault found'}`,
      `X account: signed in ${yes(Boolean(twitterId))}, key ${yes(setup?.bound)}, bio ${yes(setup?.bioOk)}, confirmed ${yes(setup?.selfBindOk)}`,
      `Network: ${size.people} of ${size.peopleFound} people, ${size.claims} claims${size.limitedBy ? `, limited by ${size.limitedBy}` : ''}${size.settling ? ', still loading' : ''}`,
      `Sync: ${this.#syncStrategy()}, every ${this.#syncIntervalMinutes()} min, ${status.state}`,
      `Settings: ${this.#wotMaxDegree()} degrees, keys ${this.#bindingFollow()}, trust ${this.#followTrustBand().red}-${this.#followTrustBand().green}`,
      `Waiting to be sent: ${waiting.length}`,
      ...DEFAULT_RELAYS.map((url) => {
        const row = health.get(url)
        const state = !this.#settings.relays.includes(url)
          ? 'turned off'
          : !row
            ? 'not used yet'
            : `${row.status}, ${row.consecutiveFailures} failures`
        return `Relay ${relayHost(url)}: ${state}`
      }),
      ...(added > 0 ? [`Relays added by the user: ${added}`] : []),
    ].join('\n')
  }

  async #networkSizeState(): Promise<NetworkSizeState> {
    const size = this.#networkSize()
    const root =
      this.#appMode() === 'production'
        ? await this.#readSyncRootPubkey()
        : undefined
    if (!root) return { ...size, people: 0, peopleFound: 0, claims: 0 }
    const network = this.#ctx.graphManager.trustNetwork(
      [root],
      this.#networkLimits(),
    )
    return {
      ...size,
      people: network.authors.length - 1,
      peopleFound: network.peopleFound,
      claims: network.claims,
      ...(this.#networkSettling ? { settling: true } : {}),
      ...(network.reasons.includes('maxTotalAuthors')
        ? { limitedBy: 'people' as const }
        : network.reasons.includes('maxEvents')
          ? { limitedBy: 'claims' as const }
          : {}),
    }
  }

  async #setNetworkSize(value: NetworkSize): Promise<NetworkSizeState> {
    const previous = this.#networkSize()
    const next = normalizeNetworkSize({ ...previous, ...value })
    if (
      next.maxPeople !== previous.maxPeople ||
      next.maxClaims !== previous.maxClaims
    ) {
      this.#settings.networkSize = next
      await this.#persistSettings()
      await this.#syncAfterSetting()
    }
    return this.#networkSizeState()
  }

  /** A setting changed what to fetch. */
  async #syncAfterSetting(): Promise<void> {
    if (this.#liveSupervisor?.running) this.#notifyLiveFrontier()
    else if (
      this.#syncIntervalMinutes() !== WOT_SYNC_INTERVAL_PAUSED_MINUTES &&
      (await this.#readSyncRootPubkey())
    ) {
      this.#startSync()
    }
  }

  #signerVolumeChoices(): SignerVolumeChoices {
    return normalizeSignerVolumeChoices(this.#settings.signerVolume)
  }

  #keepAllAuthors(): Set<string> {
    return new Set(
      Object.entries(this.#signerVolumeChoices())
        .filter(([, choice]) => choice.keep === 'all')
        .map(([pubkey]) => pubkey),
    )
  }

  #signerName(pubkey: string): string {
    const graph = this.#ctx.graphManager
    const twitterId = graph.twitterIdForPubkey(pubkey)
    const x = twitterId ? graph.identityDisplay(twitterId) : undefined
    const signer = graph.signerDisplay(pubkey)
    return (
      x?.displayName ||
      (x?.handle ? `@${x.handle}` : '') ||
      signer?.displayName ||
      signer?.name ||
      truncateNpub(pubkey)
    )
  }

  /**
   * People in the network who publish unusually much. With `pubkey`, that
   * person only, also when the user has answered already.
   */
  async #signerVolumes(only?: string): Promise<SignerVolume[]> {
    if (this.#appMode() !== 'production') return []
    const root = await this.#readSyncRootPubkey()
    if (!root) return []
    const now = this.#now()
    const nowSeconds = Math.floor(now / 1_000)
    const graph = this.#ctx.graphManager
    const network = graph.trustNetwork([root], this.#networkLimits(), nowSeconds)
    const choices = this.#signerVolumeChoices()
    const out: SignerVolume[] = []
    for (const pubkey of network.authors) {
      if (pubkey === root || (only !== undefined && pubkey !== only)) continue
      const volume = claimVolume(graph.claimsOf(pubkey), now)
      const choice = choices[pubkey]
      const ask = asksAboutVolume(volume, choice)
      if (!ask && !(only !== undefined && choice)) continue
      const through = graph.leadsTo(network, pubkey, nowSeconds)
      out.push({
        ...volume,
        pubkey,
        name: this.#signerName(pubkey),
        ...(through && through !== root
          ? { through: this.#signerName(through) }
          : {}),
        ...(choice ? { keep: choice.keep } : {}),
        ask,
      })
    }
    return out.sort((left, right) => right.claims - left.claims)
  }

  async #setSignerVolume(
    pubkey: string,
    keep: SignerVolumeKeep,
  ): Promise<SignerVolume[]> {
    const choices = this.#signerVolumeChoices()
    const before = choices[pubkey]?.keep
    const { inOneDay } = claimVolume(
      this.#ctx.graphManager.claimsOf(pubkey),
      this.#now(),
    )
    const next = normalizeSignerVolumeChoices({
      ...choices,
      [pubkey]: { keep, inOneDay },
    })
    if (!next[pubkey] || (keep !== 'all' && keep !== 'newest')) {
      throw new Error('Invalid choice')
    }
    this.#settings.signerVolume = next
    await this.#persistSettings()
    if (keep === 'all' && before !== 'all') {
      // A pull that runs now has the old limit, and would write its cursors again.
      const pulling = this.#isSyncBusy() && !this.#liveSupervisor?.running
      if (pulling) this.#stopSync()
      await this.#syncRunsEnded()
      // What was left out is older than the cursors.
      await this.#ctx.repository.deleteSyncCursorsForAuthors(new Set([pubkey]))
      this.#pulledAuthors?.delete(pubkey)
      if (pulling) this.#startSync()
      else await this.#syncAfterSetting()
    }
    return this.#signerVolumes(pubkey)
  }

  #outboxHoldMs(): number {
    return this.#publishDelaySeconds() * 1_000
  }

  /** Statements that already wait keep the time they were given. */
  async #setPublishDelaySeconds(value: unknown): Promise<number> {
    const next = normalizePublishDelaySeconds(value)
    if (next !== this.#publishDelaySeconds()) {
      this.#settings.publishDelaySeconds = next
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
    if (!this.#isPeriodicSyncOn() && this.#isAutoLive()) this.#endAutoLive()
    await this.reconcileMaintenanceAlarm()
    await this.followX()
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
      // Farther out are people who were not asked before. Nearer, only a live connection
      // has something to change.
      if (
        this.#appMode() === 'production' &&
        (next > previous || this.#liveSupervisor?.running)
      ) {
        await this.#syncAfterSetting()
      }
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

  #bindingFollow(): BindingFollow {
    return normalizeBindingFollow(this.#settings.bindingFollow)
  }

  /** Changes which hops exist, so every resolved score is asked for again. */
  async #setWotBindingFollow(follow: unknown): Promise<BindingFollow> {
    const next = normalizeBindingFollow(follow)
    if (next === this.#bindingFollow()) return next
    this.#settings.bindingFollow = next
    await this.#persistSettings()
    this.#trustMemo.clear()
    this.#trustMemoVersion = 0
    this.#publishStateChange('trustGraph')
    if (this.#appMode() === 'production') await this.#syncAfterSetting()
    return next
  }

  /** How far a walk goes: Max degree, unless the question names another one. */
  #walkBounds(asked?: Partial<ResolveBounds>): ResolveBounds {
    return {
      maxDepth:
        asked?.maxDepth === undefined
          ? this.#wotMaxDegree()
          : clampWotMaxDegree(asked.maxDepth),
    }
  }

  /** Settings every rating walk carries. */
  #ratingWalkFields(bounds?: Partial<ResolveBounds>): {
    bounds: ResolveBounds
    followTrustRed: number
    followTrustThreshold: number
    bindingFollow: BindingFollow
  } {
    const band = this.#followTrustBand()
    return {
      bounds: this.#walkBounds(bounds),
      followTrustRed: band.red,
      followTrustThreshold: band.green,
      bindingFollow: this.#bindingFollow(),
    }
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

  /** Call this and `#enterProduction` through `#modeLock`. */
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
      await this.#armOutboxAlarm()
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
      this.#stopSync()
      this.#settings.mode = 'demo'
      try {
        const existing = await this.#ctx.repository.getEventIdsByState(DEMO_EVENT_STATE)
        // Rows found when coming from Live are left from a fill that stopped halfway.
        if (existing.length === 0 || previous === 'production') {
          await this.#seedDemoWot()
          seeded = true
        }
      } catch (error) {
        this.#settings.mode = previous
        if (previous === 'production') await this.#resumeRelays()
        throw error
      }
      await this.#persistSettings()
      await this.#mirrorAppMode('demo')
      await closeModeQuestion()
      await this.#flushModeCaches()
      await this.#applyModeActionChrome('demo')
      await this.reconcileMaintenanceAlarm()
      await this.#armOutboxAlarm()
      if (previous !== 'demo') {
        this.#publishStateChange('appMode', { mode: 'demo' })
      }
      await this.#reconcileViewerOverlayForMode()
      await this.#recomputeViewer()
      this.#publishStateChange('trustGraph')
      return { mode: 'demo', seeded }
    }

    const asked = await isModeQuestionOpen()
    // Answering "Live" is no switch: the app starts there, also with a watch-only key.
    const stays = asked && previous === 'production'
    if (!stays && !(await this.#hasRealWritableAccount())) {
      throw new Error(VIEWER_NO_IDENTITY_ERROR)
    }
    await this.#enterProduction(previous, asked)
    return { mode: 'production', seeded: false }
  }

  /** `relaysWaited`: the user was still being asked Live or Demo. */
  async #enterProduction(previous: AppMode, relaysWaited = false): Promise<void> {
    // Enter production: wipe all demo data; production rows stay.
    this.#leavingDemo = true
    try {
      await this.#clearDemoWot()
      await this.#dropDemoIdentityLinks()
      this.#settings.mode = 'production'
    } finally {
      this.#leavingDemo = false
    }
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
    if (relaysWaited) {
      await closeModeQuestion()
      void this.requestOperatorMetadataSync()
    }
    if (relaysWaited || previous !== 'production') await this.#resumeRelays()
  }

  /** Back in Live: alarms, the statements that waited, and sync. */
  async #resumeRelays(): Promise<void> {
    await this.reconcileMaintenanceAlarm()
    await this.#armOutboxAlarm()
    void this.#sendDueOutbox().catch(() => undefined)
    if (this.#isPeriodicSyncOn() && (await this.#readSyncRootPubkey())) {
      this.#startSync()
    }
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

  async #pageFaultRecord(): Promise<PageFaultRecord | undefined> {
    const stored = await chrome.storage.local.get(PAGE_FAULT_KEY)
    return readPageFaultRecord(stored?.[PAGE_FAULT_KEY], BUILD_LABEL)
  }

  /** One page load on X: Attention found what it needs, or not. */
  async #reportPageCheck(result: PageFault | 'ok'): Promise<PageFaultState> {
    const before = await this.#pageFaultRecord()
    const after = nextPageFaultRecord(before, result, BUILD_LABEL)
    const shown = shownPageFault(after)
    if (after?.fault === before?.fault && after?.loads === before?.loads) return shown
    if (after) await chrome.storage.local.set({ [PAGE_FAULT_KEY]: after })
    else await chrome.storage.local.remove(PAGE_FAULT_KEY)
    if (shown.fault !== shownPageFault(before).fault) {
      this.#publishStateChange('pageFault', shown)
      await this.#applyModeActionChrome(this.#appMode())
    }
    return shown
  }

  async #applyModeActionChrome(mode: AppMode): Promise<void> {
    try {
      if (shownPageFault(await this.#pageFaultRecord()).fault) {
        await chrome.action.setBadgeText({ text: '!' })
        await chrome.action.setBadgeBackgroundColor({ color: '#f59e0b' })
        await chrome.action.setTitle({ title: 'Attention: X has changed something' })
        return
      }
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
    const identities = await this.#ctx.repository.getAllAvatars()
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
      const record: AvatarRecord = {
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
        identityLink: '',
        createdAt: now,
        updatedAt: now,
        lastSeen: now,
      }
      const added = await this.#updateAvatar(member.twitterId, (existing) =>
        existing ? undefined : record,
      )
      if (!added) continue
      this.#publishStateChange('identity', {
        twitterId: record.twitterId,
        handle: record.handle,
        identityLink: record.identityLink,
        identityLinkChanged: false,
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

  /**
   * Alias the X users of the active key onto its person node (same heap index).
   * An X user who is only signed in has no key yet, or another one.
   */
  async #bindOperatorHeapIdentities(): Promise<void> {
    if (this.#appMode() === 'demo') return
    const activeAccount = vault.getActiveAccount()
    const ids = activeAccount ? boundTwitterIdsOf(activeAccount) : []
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
   * Local-only demo graph. Clears demo rows, then writes `nEvents` with
   * columns already filled, plus `avatars`, `signers`, and `posts`.
   * Kind 37910 is avatar trust. Kind 37909 is signer trust. Kind 37911 is
   * the bind. Kind 0 display is copied into `signers` on ingest.
   * Does not publish to relays and does not alias an avatar onto a derived key.
   * Graph You is `demoActorPubkey(signed-in X)`, or the sentinel when nobody
   * is signed in. Re-seed with `SEED_DEMO_WOT`, or leave Demo and re-enter
   * when the demo store is empty.
   */
  async #seedDemoWot(): Promise<DemoWotSeedResult> {
    // After "Delete cached data" the X user is only known in the tab registry.
    await this.#loadActiveXAccount()
    // Demo operator sentinel (in-code) — no vault key required.
    const rootPubkey = this.#requireOperatorPubkey()
    const cleared = await this.#clearDemoWot()
    await this.#ensureDemoWotChainIdentities()
    this.#syncDemoRootTwitterId()

    const identities = await this.#ctx.repository.getAllAvatars()
    const posts = await this.#ctx.repository.getAllPosts()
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
      const subject = materializeDemoSubject(row.subject, fakePubkeys)
      await this.#ingestUnsignedDemo37909({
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
      const template = await buildKind37914Event({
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
        const validation = await validateKind37914Event(event, {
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

    const knownIds = new Set(identities.map((row) => row.twitterId))
    created += await this.#seedDemoIdentity(
      rootPubkey,
      baseCreatedAt + created,
      plan.authors
        .map((slot) => slot.twitterId)
        .filter((id) => knownIds.has(id) && !isDemoWotChainTwitterId(id)),
    )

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

  async #ingestUnsignedDemo37909(input: {
    authorPubkey: string
    subject: TrustSubject
    value: TrustValue
    content: string
    createdAt: number
    validate?: boolean
    delegate?: boolean
  }): Promise<EventRecord> {
    const context = trustPublishContextForSubject(input.subject)
    const extraTags = DEMO_WOT_EXTRA_TAGS.map((tag) => [...tag])
    const content = sanitizeTrustContent(input.content)
    const template =
      input.subject.type === 'p'
        ? await buildKind37909Event({
            pubkey: input.subject.value,
            value: input.value,
            context,
            delegate: trustStatementDelegates(input.value, input.delegate),
            content,
            createdAt: input.createdAt,
            extraTags,
          })
        : input.subject.value.startsWith('post:id:')
          ? await buildKind37914Event({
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
          : await buildKind37910Event({
              subject: input.subject.value,
              scope: X_TRUST_SCOPE,
              value: input.value,
              context,
              delegate: trustStatementDelegates(input.value, input.delegate),
              content,
              createdAt: input.createdAt,
              extraTags,
            })
    const event = unsignedDemoEvent(template, input.authorPubkey)
    if (input.validate) {
      const validation =
        template.kind === 37910
          ? await validateKind37910Event(event, { verifyEvent: false })
          : template.kind === 37914
            ? await validateKind37914Event(event, { verifyEvent: false })
            : await validateKind37909Event(event, { verifyEvent: false })
      if (!validation.valid) {
        throw new Error(validation.errors.join('; '))
      }
    }
    return this.#ctx.repository.ingestEvent({
      event,
      state: DEMO_EVENT_STATE,
    })
  }

  /**
   * Bio link, verified self-bind, and the empty-link tally. Witnesses are
   * signers the root trusts at one degree. No avatar is aliased to a key.
   */
  async #seedDemoIdentity(
    rootPubkey: string,
    createdAt: number,
    authorTwitterIds: readonly string[],
  ): Promise<number> {
    const identity = planDemoIdentity()
    let created = 0
    const now = this.#now()
    for (const link of identity.links) {
      await this.#writeDemoIdentityLink(link.twitterId, link.identityLink, now)
    }
    const rootTwitterId = this.#operatorTwitterId()
    if (
      rootTwitterId &&
      rootTwitterId !== identity.tallyAvatarId &&
      !identity.links.some((link) => link.twitterId === rootTwitterId)
    ) {
      await this.#writeDemoIdentityLink(rootTwitterId, rootPubkey, now)
    }

    for (let index = 0; index < identity.witnessPubkeys.length; index += 1) {
      const pubkey = identity.witnessPubkeys[index]!
      const witnessId = DEMO_TALLY_WITNESS_IDS[index] ?? String(index)
      const profile = demoWotAuthorProfile(index, {
        handle: '',
        displayName: `Tally witness ${witnessId}`,
      })
      const event = unsignedDemoEvent(
        {
          kind: 0,
          created_at: createdAt,
          tags: DEMO_WOT_EXTRA_TAGS.map((tag) => [...tag]),
          content: JSON.stringify({
            name: profile.name,
            display_name: profile.display_name,
          }),
        },
        pubkey,
      )
      await this.#ctx.repository.ingestEvent({ event, state: DEMO_EVENT_STATE })
      created += 1
      await this.#ingestUnsignedDemo37909({
        authorPubkey: rootPubkey,
        subject: { type: 'p', value: pubkey },
        value: '1',
        content: 'Opens this tally witness at the same degree as the others.',
        createdAt: createdAt + created,
        validate: index === 0,
      })
      created += 1
    }

    const bindings = [
      ...identity.bindings,
      ...authorTwitterIds.flatMap((id) => planDemoAuthorBindings(id)),
    ]
    for (let index = 0; index < bindings.length; index += 1) {
      const row = bindings[index]!
      await this.#ingestUnsignedDemoBinding({
        authorPubkey: row.authorPubkey,
        twitterId: row.twitterId,
        pubkey: row.pubkey,
        createdAt: createdAt + created,
        validate: index === 0,
      })
      created += 1
    }
    return created
  }

  async #writeDemoIdentityLink(
    twitterId: string,
    identityLink: string,
    observedAt: number,
  ): Promise<void> {
    const link = identityLink.trim().toLowerCase()
    await this.#updateAvatar(twitterId, (existing) => {
      if (!existing || existing.identityLink === link) return undefined
      if (!link) return withoutIdentityLink(existing, observedAt)
      return {
        ...existing,
        identityLink: link,
        identityLinkAt: observedAt,
        updatedAt: observedAt,
      }
    })
  }

  /**
   * The demo writes a derived key as the bio link of its X users. In Live that
   * is not what the bio says, so those links go; real ones stay.
   */
  async #dropDemoIdentityLinks(): Promise<void> {
    for (const row of await this.#ctx.repository.getAllAvatars()) {
      if (!row.identityLink) continue
      if (!isDemoActorPubkey(row.twitterId, row.identityLink)) continue
      await this.#updateAvatar(row.twitterId, (existing) =>
        existing?.identityLink === row.identityLink
          ? withoutIdentityLink(existing, this.#now())
          : undefined,
      )
    }
  }

  async #ingestUnsignedDemoBinding(input: {
    authorPubkey: string
    twitterId: string
    pubkey: string
    createdAt: number
    validate?: boolean
  }): Promise<EventRecord> {
    const template = await buildKind37911Event({
      subject: `user:id:${input.twitterId}`,
      scope: X_TRUST_SCOPE,
      pubkey: input.pubkey,
      createdAt: input.createdAt,
      extraTags: DEMO_WOT_EXTRA_TAGS.map((tag) => [...tag]),
    })
    const event = unsignedDemoEvent(template, input.authorPubkey)
    if (input.validate) {
      const validation = await validateKind37911Event(event, { verifyEvent: false })
      if (!validation.valid) throw new Error(validation.errors.join('; '))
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
        isDemo: () => this.#appMode() === 'demo' && !this.#leavingDemo,
        currentPubkey: () => this.#operator().pubkey ?? '',
        currentTwitterId: () => this.#operatorTwitterId(),
        statementCount: () => this.#demoEdges.count(),
        isWoven: (twitterId) => this.#demoEdges.isWoven(twitterId),
        pairExists: (authorPubkey, subjectTwitterId) =>
          this.#demoEdges.pairExists(authorPubkey, subjectTwitterId),
        peerTwitterIds: () => this.#demoEdges.wovenIds(),
        prepare: async () => {
          await this.#ctx.graphManager.ensureLoaded()
        },
        ensureAuthorKind0: async (twitterId) => {
          const pubkey = demoActorPubkey(twitterId)
          await this.#ensureDemoActorKind0(twitterId, pubkey)
          if (this.#ctx.graph.authorBindsAvatar(pubkey, `user:id:${twitterId}`)) {
            return
          }
          for (const row of planDemoAuthorBindings(twitterId)) {
            const stored = await this.#ingestUnsignedDemoBinding({
              ...row,
              createdAt: Math.floor(this.#now() / 1_000),
            })
            this.#ctx.graphManager.applyRecord(stored)
          }
        },
        ingestUserTrust: async (row) => {
          const stored = await this.#ingestUnsignedDemo37909({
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
    // This runs each time the worker wakes up, and a click of the user waits behind it.
    if (isDemoWotFull(this.#demoEdges.count())) return
    const identities = await this.#ctx.repository.getAllAvatars()
    let room = DEMO_WOT_MAX_STATEMENTS - this.#demoEdges.count()
    for (const row of identities) {
      if (room <= 0) return
      if (isDemoWotChainTwitterId(row.twitterId)) continue
      if (this.#demoEdges.isWoven(row.twitterId)) continue
      this.#enqueueDemoGrow(row.twitterId)
      room -= 1
    }
  }

  async #deleteUserData(mode: unknown): Promise<DeleteUserDataResult> {
    if (mode !== 'all' && mode !== 'keys' && mode !== 'cache') {
      throw new Error('Invalid delete mode')
    }
    const deleteMode = mode as DeleteUserDataMode
    await this.#clearViewerOverlay()
    this.#publishStateChange('viewer', this.#viewerState())

    if (deleteMode === 'cache' || deleteMode === 'all') {
      await this.#clearCachedData({ keepUnsent: deleteMode === 'cache' })
      // Demo lives in the cache. Without its rows every answer would be "none".
      if (deleteMode === 'cache' && this.#appMode() === 'demo') {
        await this.#seedDemoWot()
      }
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
    await this.#syncRunsEnded()
    this.#syncStatus = { state: 'idle' }
    this.#trustMemo.clear()
    this.#trustMemoVersion = 0
    const counts = await this.#ctx.repository.clearSyncData()
    await this.#forgetLastSync()
    await this.#ctx.graphManager.load()
    this.#publishStateChange('trustGraph')
    if (
      this.#appMode() === 'production' &&
      isContinuousSyncStrategy(this.#syncStrategy())
    ) {
      this.#startSync()
    }
    await this.followX()
    return counts
  }

  async #clearCachedData(options: { keepUnsent: boolean }): Promise<void> {
    this.#liveSupervisor?.stop()
    this.#liveSupervisor = undefined
    this.#syncController?.abort()
    this.#syncController = undefined
    await this.#syncRunsEnded()
    this.#syncStatus = { state: 'idle' }
    this.#activeXAccount = undefined
    this.#trustMemo.clear()
    this.#trustMemoVersion = 0
    await this.#ctx.repository.clearAllStores(options)
    await this.#forgetLastSync()
    await dropObsoleteKind0StorageKeys().catch(() => undefined)
    this.#ctx.graphManager.clear()
    if (options.keepUnsent) await this.#ctx.graphManager.load()
    void chrome.storage.session
      .remove([ACTIVE_X_ACCOUNT_SESSION_KEY, VIEWER_OVERLAY_SESSION_KEY])
      .catch(() => undefined)
    this.#publishStateChange('trustGraph')
  }

  async #destroyKeysAndLogout(): Promise<void> {
    await vault.destroy()
    await clearLocalAccounts({
      reason: 'destroy',
      extraRemove: ['autoLockMs', 'vaultUnlockGuard', SAVED_KEYS_KEY],
    })
    await chrome.storage.sync.remove('myPubkey')
    await clearAllRoamingSyncData()
    config.myPubkey = ''
  }

  async #clearExtensionLocalState(): Promise<void> {
    this.#settings = {
      relays: [...DEFAULT_RELAYS],
      mode: DEFAULT_APP_MODE,
      wotMaxDegree: WOT_MAX_DEGREE_DEFAULT,
      followTrustRed: FOLLOW_TRUST_RED_DEFAULT,
      followTrustGreen: FOLLOW_TRUST_GREEN_DEFAULT,
      bindingFollow: BINDING_FOLLOW_DEFAULT,
      syncIntervalMinutes: WOT_SYNC_INTERVAL_DEFAULT_MINUTES,
      timelineRefreshSeconds: TIMELINE_REFRESH_DEFAULT_SECONDS,
      wotAutoLower: true,
      syncStrategy: DEFAULT_SYNC_STRATEGY,
      externalProfilesEnabled: EXTERNAL_PROFILES_DEFAULT,
      autoSelfBind: false,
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
      SERVER_HOLD_KEY,
      'inactiveRelays',
      DATA_CONSENT_KEY,
      MODE_QUESTION_KEY,
    ])
    // The next worker start reads this list, not the settings below.
    await this.#writeStoredRelays(DEFAULT_RELAYS.join(',')).catch(() => undefined)
    await removeOperatorLifecycle()
    await this.#settingsStore.write({
      relays: [...DEFAULT_RELAYS],
      mode: DEFAULT_APP_MODE,
      wotMaxDegree: WOT_MAX_DEGREE_DEFAULT,
      followTrustRed: FOLLOW_TRUST_RED_DEFAULT,
      followTrustGreen: FOLLOW_TRUST_GREEN_DEFAULT,
      bindingFollow: BINDING_FOLLOW_DEFAULT,
      syncIntervalMinutes: WOT_SYNC_INTERVAL_DEFAULT_MINUTES,
      timelineRefreshSeconds: TIMELINE_REFRESH_DEFAULT_SECONDS,
      wotAutoLower: true,
      syncStrategy: DEFAULT_SYNC_STRATEGY,
      externalProfilesEnabled: EXTERNAL_PROFILES_DEFAULT,
      autoSelfBind: false,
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
    this.#trustGraphTabTimer = setTimeout(
      () => this.#flushTrustGraphTab(),
      this.#timelineRefreshSeconds() * 1000,
    )
  }

  #flushTrustGraphTab(): void {
    clearTimeout(this.#trustGraphTabTimer)
    this.#trustGraphTabTimer = undefined
    const full = this.#trustGraphTabFull
    const ratings = this.#trustGraphTabRatings
    this.#trustGraphTabFull = false
    this.#trustGraphTabRatings = false
    if (!full && !ratings) return
    this.#sendToXTabs({
      ...stateTopicMessage('trustGraph', full ? undefined : { scope: 'ratings' }),
      forPage: true,
    })
  }

  /**
   * The user did this, so every screen shows it at once. The pause of the timeline is
   * for what others send, and the publish delay is only for the relays.
   */
  #publishOwnChange(payload?: StateTopicPayloads['trustGraph']): void {
    this.#publishStateChange('trustGraph', payload)
    this.#flushTrustGraphTab()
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


  /** Change one `avatars` row in IndexedDB and put its chrome on the heap. */
  async #updateAvatar(
    twitterId: string,
    build: (existing: AvatarRecord | undefined) => AvatarRecord | undefined,
  ): Promise<AvatarRecord | undefined> {
    const record = await this.#ctx.repository.updateAvatar(
      twitterId,
      build,
      (lost) => this.#ctx.graphManager.putIdentityChrome(lost),
    )
    if (record) this.#ctx.graphManager.putIdentityChrome(record)
    return record
  }

  /** What X shows about this account. A new account joins the demo growth. */
  async #recordAvatarObservation(
    observation: Parameters<typeof buildAvatarFromObservation>[1],
  ): Promise<void> {
    let isNew = false
    let dataChanged = false
    const record = await this.#updateAvatar(observation.twitterId, (existing) => {
      const built = buildAvatarFromObservation(existing, observation)
      isNew = existing === undefined
      dataChanged = built.dataChanged
      return built.record
    })
    if (!record) return
    if (isNew) this.#enqueueDemoGrow(record.twitterId)
    if (dataChanged) {
      this.#publishStateChange('identity', {
        twitterId: record.twitterId,
        handle: record.handle,
        identityLink: record.identityLink,
        identityLinkChanged: false,
      })
    }
  }

  /**
   * Apply the bio rules to this avatar's `identityLink` and broadcast when
   * the link changed. The single write path for `identityLink`.
   */
  async #recordBioIdentityLink(input: {
    twitterId: string
    handle?: string
    npubs: readonly string[]
    asOf?: number
    observedAt: number
  }): Promise<'written' | 'skipped'> {
    const pubkeys: string[] = []
    for (const npub of input.npubs) {
      const hex = pubkeyFromNpub(npub)
      if (hex && !pubkeys.includes(hex)) pubkeys.push(hex)
    }
    const observedHandle = input.handle
      ? normalizeObservedHandle(input.handle)
      : undefined
    let linkChanged = false
    const record = await this.#updateAvatar(input.twitterId, (existing) => {
      const next = nextIdentityLink(existing, {
        pubkeys,
        ...(input.asOf !== undefined ? { asOf: input.asOf } : {}),
        observedAt: input.observedAt,
      })
      if (!next) return undefined
      const now = this.#now()
      linkChanged = next.identityLink !== (existing?.identityLink ?? '')
      const row: AvatarRecord = {
        twitterId: input.twitterId,
        handle: observedHandle ?? existing?.handle ?? '',
        ...preserveAvatarFields(existing),
        ...next,
        createdAt: existing?.createdAt ?? now,
        updatedAt: linkChanged ? now : (existing?.updatedAt ?? now),
        lastSeen: existing?.lastSeen ?? now,
      }
      if (next.identityLink === '') delete row.identityLinkAt
      return row
    })
    if (!record) return 'skipped'
    if (linkChanged) {
      this.#notifyLiveFrontier() // Their key can now be asked for its claim
      this.#publishStateChange('identity', {
        twitterId: record.twitterId,
        handle: record.handle,
        identityLink: record.identityLink,
        identityLinkChanged: true,
      })
    }
    return 'written'
  }

  async #writeXPostChrome(
    input: {
      postId: string
      authorTwitterId?: string
      authorHandle?: string
      headline?: string
      role?: PostRecord['role']
      parentPostId?: string
      details?: PostRecord['details']
    },
    observedAt?: number,
  ): Promise<PostRecord> {
    const row =
      observedAt === undefined
        ? await this.#ctx.repository.upsertPostChrome(input)
        : await this.#ctx.repository.upsertPostChrome(input, observedAt)
    this.#ctx.graphManager.putPostChrome(row)
    return row
  }

  /** Heap translation only. Miss → undefined. */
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
    postChrome?: Omit<XPostChromeInput, 'postId'>,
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
    // First, so the panel finds it when it hears of the new subject.
    await this.#rememberOpenedPost(selected.subject, postChrome)
    await this.#commitSelectedSubject(selected)
    return { opened: typeof tabId === 'number', subject: selected.subject }
  }

  /**
   * Notes opened on a visible post. Store its on-screen chrome even when
   * there is no trust or rating yet. The pruner keeps the selected post and
   * drops the row later if it is left without evidence.
   */
  async #rememberOpenedPost(
    subject: TrustSubject,
    postChrome?: Omit<XPostChromeInput, 'postId'>,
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
        ...(chrome.role ? { role: chrome.role } : {}),
        ...(chrome.details ? { details: chrome.details } : {}),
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
    await this.#commitSelectedSubject(selected)
    return { subject: selected.subject }
  }

  #selectedSubjectFromRequest(
    subject: TrustSubject,
    context: string | undefined,
  ): SelectedSubject {
    const subjectError = getXSubjectValidationError(subject)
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
    this.#markPanelPost(selected)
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
    this.#markPanelPost(selected)
  }

  #markPanelPost(selected: SelectedSubject | undefined): void {
    const parsed =
      selected?.subject.type === 'i'
        ? parseCanonicalTwitterSubject(selected.subject.value)
        : undefined
    this.#sendToXTabs({
      type: PANEL_POST_MESSAGE,
      ...(parsed?.type === 'post' ? { postId: parsed.postId } : {}),
    } satisfies PanelPostMessage)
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
