import { trustScoreResolution } from '../shared/trust-score'
import {
  DEFAULT_FOLLOW_TRUST_BAND,
  type FollowTrustBand,
} from '../shared/wot-follow-trust-threshold'
import type { BindingFollow } from '../shared/wot-binding-follow'

export type TrustValue = -1 | 0 | 1

/** Active graph evidence, including Neutral (`0`). Tombstones never enter the graph. */
export type ActiveTrustValue = TrustValue

export type TrustSubject =
  | { type: 'p'; value: string }
  | { type: 'e'; value: string }
  | { type: 'i'; value: string }

/** Avatar panel for `user:id`. Signer panel for a pubkey. Other subjects stay signers. */
export function trustSubjectRole(subject: TrustSubject): 'avatar' | 'signer' {
  if (
    subject.type === 'i' &&
    subject.value.toLowerCase().startsWith('user:id:')
  ) {
    return 'avatar'
  }
  return 'signer'
}

export type ContextMatch = 'exact' | 'parent' | 'general'

export interface ResolvedStatement {
  eventId: string
  /** Storage addressKey (kind:pubkey:d). Page UI key for this connection. */
  connectionKey?: string
  author: string
  subject: TrustSubject
  context: string
  requestedContext: string
  contextMatch: ContextMatch
  value: ActiveTrustValue
  createdAt: number
  activeFrom?: number
  activeUntil?: number
  content?: string
  labels?: string[]
  /** Display-only sanitized descriptions keyed by label token. Not a WoT input. */
  labelHints?: Record<string, string>
  /** Number of positive pubkey hops from the query root to the evidence author. */
  distance: number
}

export interface TrustPath {
  /** Ordered pubkeys from the root through the statement author. */
  authors: string[]
  subject: TrustSubject
  /** Traversal event IDs followed by the terminal evidence event ID. */
  sourceEventIds: string[]
}

export type GraphNodeKind = 'pubkey' | 'twitter_id' | 'post' | 'other'

/**
 * Canvas / RPC vis id: heap `node.index` / `edgesList` index as a number,
 * or a synthetic string (`agg:…`, rating `eventId`, ego-snapshot wire ids).
 */
export type GraphVisId = number | string

/** Serializable Graph/Path vis node. Heap Path/neighborhood `id` is `node.index`. */
export interface GraphPathViewNode {
  id: GraphVisId
  kind: GraphNodeKind
  depth: number
  label: string
  subject?: TrustSubject
}

/** Serializable Graph/Path vis edge. Heap kind 37909 `id` is the edgesList index. */
export interface GraphPathViewEdge {
  id: GraphVisId
  from: GraphVisId
  to: GraphVisId
  value: 1 | 0 | -1
  context: string
  eventId: string
  depth: number
}

export interface GraphPathView {
  nodes: GraphPathViewNode[]
  edges: GraphPathViewEdge[]
}

export type TrustResolution = 'trusted' | 'distrusted' | 'mixed' | 'none'

export type TrustQueryFormat = 'default' | 'path'

/**
 * The degree 1 answer on a subject you trust or distrust yourself: what the
 * people you trust directly say. Nobody further out is counted.
 */
export interface TrustCircle {
  trust: number
  distrust: number
  /** Their answer on its own. `none` when nobody said Trust or Distrust. */
  resolution: TrustResolution
  /** People with the opposite value, stated after your own statement. */
  changed: number
  /** At least two have changed since, and they outnumber those who agree. */
  warning: boolean
}

export interface TrustQueryResult {
  subject: TrustSubject
  /** Avatar for `user:id`. Signer for a pubkey. Present even when the walk is empty. */
  subjectRole: 'avatar' | 'signer'
  context: string
  resolution: TrustResolution
  /** Count of +1 edges at the hitting degree. */
  trust: number
  /** Count of -1 edges at the hitting degree. */
  distrust: number
  /**
   * Count of Neutral (`0`) edges at the hitting degree.
   * Not included in `trust` / `distrust` / percent. Missing means 0.
   */
  neutral?: number
  /** Sum of edge values (trust − distrust). */
  trustValue: number
  /** Hitting degree (Me=0, direct trust in subject = 1). */
  degree: number
  connected: boolean
  /** Set when this avatar resolved to one signer. */
  resolvedSigner?: string
  /** Avatars whose resolution is this signer. */
  boundAvatars?: string[]
  direct?: ResolvedStatement
  /** Only with your own Trust or Distrust, and only from the local walk. */
  circle?: TrustCircle
  statements: ResolvedStatement[]
  /** @deprecated Path UI uses `pathView`. Kept empty for RPC compat. */
  paths: TrustPath[]
  /** Heap-index vis for Path (`format: 'path'`). */
  pathView?: GraphPathView
  sourceEventIds: string[]
  computedAt: number
  graphVersion: number
  truncated: boolean
  /** Clamped hop peer trust-score percent used for this resolve (green knob). */
  followTrustThreshold: number
  /** Red/yellow boundary percent used for this resolve. */
  followTrustRed: number
}

/** One signer named for an avatar by the trusted network. */
export interface BindingPair {
  /** Bound pubkey (64 hex, or the demo key as stored). */
  pubkey: string
  /** Authors on this pair at the degree that opened it, plus the pubkey's own claim. */
  count: number
  /** Those authors. Each has an active kind 37911 for this avatar and this pubkey. */
  authors: string[]
  /** The operator published one of those claims. */
  own: boolean
  /** This pair is the binding in use. */
  active: boolean
}

/** An avatar whose resolution, for the asker, is this signer. */
export interface SignerBindingAvatar {
  /** `user:id:<digits>`. */
  avatar: string
  /**
   * Authors on this signer's pair at the degree that opened it, plus the
   * signer's own claim. 0 when only the identity link names the signer.
   */
  count: number
  /** The identity link names this signer and the signer binds the avatar. */
  verified: boolean
  /** The operator binds the avatar to this signer. */
  own?: boolean
}

/** Signer panel Bindings: every avatar whose resolution is this pubkey. */
export interface SignerBindingsQueryResult {
  subject: TrustSubject
  /** Highest count first. */
  avatars: SignerBindingAvatar[]
}
export interface BindingTallyRow {
  /** Bound pubkey (64 hex). */
  pubkey: string
  count: number
  /** The claim author stored on that link is the bound pubkey. */
  selfBind: boolean
  degree: number
}

/** Another author's kind 37911 claim while the identity link is empty. */
export interface BindingAuthorClaim {
  author: string
  pubkey: string
  count: number
  selfBind: boolean
  degree: number
}

/** The operator says this avatar has no Nostr user. */
export interface BindingNoneStatement {
  eventId: string
  createdAt: number
  /** False when a verified pair was confirmed after it. That pair decides. */
  active: boolean
}

/** Operator's active kind 37911 for this avatar. */
export interface BindingOwnStatement {
  pubkey: string
  eventId: string
  createdAt: number
}

/**
 * Binding panel payload. `tally` and `others` are present only when
 * `identityLink` is empty. A tie leaves `resolvedSigner` unset.
 */
export interface BindingQueryResult {
  subject: TrustSubject
  /** 64 hex, or empty when the avatar has no identity link. */
  identityLink: string
  /** The bio names `identityLink`, and that key claims this avatar. */
  verified: boolean
  /** The asker's newer statement decides instead of the verified pair. */
  overruled?: boolean
  /** The operator said "no binding". Exclusive with `yours`. */
  none?: BindingNoneStatement
  /** Keys that claim this avatar themselves, trusted or not. Lowercase. */
  selfClaims?: string[]
  resolvedSigner?: string
  /** Every pair the walk recorded for this avatar, highest count first. */
  pairs?: BindingPair[]
  /** Signers the operator trusts, for the picker. */
  networkSigners?: string[]
  tally?: BindingTallyRow[]
  yours?: BindingOwnStatement
  others?: BindingAuthorClaim[]
}

/**
 * Bounds for StepResolver / QUERY_TRUST.
 * Fan-out caps are not applied on the heap resolve path.
 */
export interface ResolveBounds {
  /** Maximum hops from root to target (StepResolver hard-caps at 7). */
  maxDepth: number
}

/**
 * Bounds for WoT relay sync expansion (START_WOT_SYNC).
 * Not used by StepResolver.
 */
export interface GraphBounds {
  maxDepth: number
  /** Maximum authors besides the root. Those it trusts directly always count in. */
  maxTotalAuthors: number
  /** Maximum claims made by those authors. */
  maxEvents: number
}

export interface TrustQuery {
  rootPubkey: string
  subject: TrustSubject
  context?: string
  now?: number
  bounds?: Partial<ResolveBounds>
  /** default = score only; path = reconstruct paths for graph UI. */
  format?: TrustQueryFormat
  /** Hop peer trust-score percent (0–100). Default 75 (green knob). */
  followTrustThreshold?: number
  /** Red/yellow boundary percent. Default 25. */
  followTrustRed?: number
  /** Weakest binding evidence a hop accepts. Default `network`. */
  bindingFollow?: BindingFollow
}

export interface RatingClaimEvidence {
  eventId: string
  author: string
  subject: TrustSubject
  context: string
  /** Active numeric score in [0, 100]. Cancels are not stored as claims. */
  score: number
  labels: string[]
  /** Display-only sanitized descriptions keyed by label token. Not a WoT or rating-filter input. */
  labelHints?: Record<string, string>
  content: string
  createdAt: number
  activeFrom?: number
  activeUntil?: number
  /** Positive-p hops from the query root to the claim author (root = 0). */
  distance: number
}

/** What somebody else said about one account or post. See `executeOthersQuery`. */
export interface OtherAnswer {
  eventId: string
  author: string
  /** How near the author is. Somebody the user trusts directly is 1. */
  distance: number
  createdAt: number
  content: string
  labels: string[]
  labelHints?: Record<string, string>
  /** Of a post, 0 to 100. */
  score?: number
  /** Of an account. */
  value?: ActiveTrustValue
}

export interface OthersResult {
  others: OtherAnswer[]
  /** There may be more, further out or beyond the limit. */
  more: boolean
}

export interface RatingQuery {
  rootPubkey: string
  subject: TrustSubject
  context?: string
  /** When non-empty, keep claims that have at least one matching label. */
  labels?: string[]
  now?: number
  bounds?: Partial<ResolveBounds>
  /** default = score only; path = reconstruct issuer hop chains for graph UI. */
  format?: TrustQueryFormat
  /** Follow threshold of the walk, and the green knob for rating tones. */
  followTrustThreshold?: number
  /** Echoed red knob for rating tones. */
  followTrustRed?: number
  /** Weakest binding evidence a hop accepts. Default `network`. */
  bindingFollow?: BindingFollow
}

export interface RatingQueryResult {
  subject: TrustSubject
  context: string
  claims: RatingClaimEvidence[]
  averageScore: number | null
  claimCount: number
  /** Hitting degree (none = 0, own rating = 1, people you trust = 2). */
  degree: number
  own?: RatingClaimEvidence
  sourceEventIds: string[]
  /** @deprecated Path UI uses `pathView` / `ratingEdges`. */
  paths: TrustPath[]
  /** Issuer hop vis (`format: 'path'`). */
  pathView?: GraphPathView
  /** Terminal kind 37914 strokes (not heap edges). */
  ratingEdges?: GraphPathViewEdge[]
  computedAt: number
  graphVersion: number
  /** Green knob used for rating tone (hops stay at 1). */
  followTrustThreshold: number
  /** Red knob used for rating tone. */
  followTrustRed: number
  /**
   * The post's events were pruned for storage and are being fetched again
   * from relays; this result is incomplete until a later `trustGraph` update.
   */
  rebuilding?: true
}

/** Share percent vs the follow-trust band (defaults 25 / 75). */
export function resolutionFromCounts(
  trust: number,
  distrust: number,
  connected: boolean,
  band: FollowTrustBand = DEFAULT_FOLLOW_TRUST_BAND,
): TrustResolution {
  return trustScoreResolution(trust, distrust, connected, band)
}
