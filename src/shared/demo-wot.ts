import type { TrustSubject, TrustValue } from '../lib/nostr/kind-37909'
import { demoActorPubkey } from './demo-actor-key'
import {
  canonicalTwitterAccountSubject,
  canonicalTwitterPostSubject,
} from './x-identity'
import type { XVerifiedType } from './x-verified'

import { DEMO_EVENT_STATE } from '../storage/demo-event-state'

/** Tag name/value marking local-only demo trust events (never publish). */
export const DEMO_WOT_TAG_NAME = 'test'
export const DEMO_WOT_TAG_VALUE = 'attentionx-demo'
export const DEMO_WOT_EXTRA_TAGS: ReadonlyArray<readonly [string, string]> = [
  [DEMO_WOT_TAG_NAME, DEMO_WOT_TAG_VALUE],
]

/**
 * Spine depth so NASA lands at degree 4:
 * root → Elon (1) → SpaceX (2) → Tesla (3) → NASA (4).
 */
export const DEMO_WOT_MAX_DEPTH = 4
export const DEMO_WOT_AUTHORS_PER_DEGREE = 4
/**
 * Extra signing authors from observed `avatars`, spread across hops 1–4
 * so Elon / SpaceX / Tesla / NASA each have several witnesses. No extra may
 * `p`-skip onto a later chain hop.
 */
export const DEMO_WOT_DEGREE1_CHORUS = 16
/** Cap observed X accounts considered for user:id demo trusts (chain ids are always added). */
export const DEMO_WOT_MAX_USER_SUBJECTS = 400
/** Inclusive max network (non-root) trust statements about a single non-chain X user. */
export const DEMO_WOT_MAX_TRUSTS_PER_USER = 10
/** Operator (root) directly trusts at least this many X accounts, including Elon. Hop-1 extras are included too, one event each. */
export const DEMO_WOT_ROOT_DIRECT_USERS = 8
/** Operator (root) directly trusts only this many non-featured demo posts. */
export const DEMO_WOT_ROOT_DIRECT_POSTS = 8
/** Upper bound for observed post subjects when many users leave room under the cap. */
export const DEMO_WOT_MAX_POST_SUBJECTS = 1000
/** Hard cap for kind 37909 statements. */
export const DEMO_WOT_MAX_STATEMENTS = 2000
/** Hard cap for kind 37914 ratings (seeded in addition to statements). */
export const DEMO_WOT_MAX_RATINGS = 600

export { TRUST_GRAPH_UPDATED_MESSAGE } from './trust-graph-updated'

/** Well-known public X accounts used as the manual degree-test spine. */
export const DEMO_WOT_CHAIN: readonly DemoWotChainMember[] = [
  {
    handle: 'elonmusk',
    twitterId: '44196397',
    degree: 1,
    displayName: 'Elon Musk',
    verifiedType: 'blue',
    affiliationBadgePath:
      'https://pbs.twimg.com/profile_images/1337607516008501250/6Ggc4S5n_normal.png',
    affiliationLabel: 'Tesla',
  },
  {
    handle: 'spacex',
    twitterId: '34743251',
    degree: 2,
    displayName: 'SpaceX',
    verifiedType: 'business',
  },
  {
    handle: 'tesla',
    twitterId: '13298072',
    degree: 3,
    displayName: 'Tesla',
    verifiedType: 'business',
  },
  {
    handle: 'nasa',
    twitterId: '11348282',
    degree: 4,
    displayName: 'NASA',
    verifiedType: 'government',
  },
]

const DEMO_RATING_PRESETS: ReadonlyArray<{
  score: string
  labels: readonly string[]
}> = [
  { score: '100', labels: ['insightful'] },
  { score: '80', labels: ['genuine'] },
  { score: '60', labels: ['funny'] },
  { score: '40', labels: ['ai-slop'] },
  { score: '20', labels: ['misleading'] },
  { score: '0', labels: ['spam'] },
]

/**
 * The notes are placeholder text on purpose. The accounts in Demo are real ones from
 * the timeline, and nobody may read here what they never said.
 */
const DEMO_NOTES = [
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit.',
  'Sed do eiusmod tempor incididunt ut labore.',
  'Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip.',
  'Duis aute irure dolor.',
  'Excepteur sint occaecat cupidatat non proident.',
  'Curabitur pretium tincidunt lacus, nulla gravida orci a odio.',
  'Nullam varius, turpis et commodo pharetra.',
  'Integer in mauris eu nibh euismod gravida, duis ac tellus et risus vulputate vehicula.',
  'Donec lobortis risus a elit.',
  'Etiam tempor, ut ullamcorper ligula eu tempor congue.',
  'Praesent dapibus neque id cursus faucibus.',
  'Aliquam erat volutpat.',
  'Vestibulum ante ipsum primis in faucibus orci luctus et ultrices posuere cubilia.',
  'Morbi interdum mollis sapien.',
  'Phasellus lacinia, magna a ullamcorper laoreet.',
  'Pellentesque habitant morbi tristique senectus et netus.',
  'Maecenas mattis tortor id nulla.',
  'Quisque nisl felis, venenatis tristique, dignissim in, ultrices sit amet, augue.',
  'Proin sodales libero eget ante.',
  'Nunc feugiat mi a tellus consequat imperdiet.',
  'Vivamus vestibulum nulla nec ante.',
  'Fusce nec tellus sed augue semper porta.',
  'Class aptent taciti sociosqu ad litora torquent per conubia nostra.',
  'Suspendisse in justo eu magna luctus suscipit.',
] as const

/** The same author always writes the same note. In one list no two are the same. */
export function demoWotNote(authorIndex: number): string {
  return DEMO_NOTES[(Math.max(-1, authorIndex) + 1) % DEMO_NOTES.length]!
}

/**
 * Distinct names for StatementScan. Index-stable so re-seeds keep the same
 * reviewer name for the same author slot.
 */
const DEMO_AUTHOR_NAMES: readonly string[] = [
  'Ada Okonkwo',
  'Ben Calder',
  'Cora Voss',
  'Diego Hale',
  'Elena Park',
  'Farid Nasser',
  'Greta Holm',
  'Hiro Tanaka',
  'Ines Duarte',
  'Jonas Klein',
  'Keisha Ward',
  'Luca Moretti',
  'Maya Singh',
  'Noah Berg',
  'Olga Petrov',
  'Priya Shah',
  'Quinn Adler',
  'Rosa Mendes',
  'Samir Cole',
  'Tessa Nguyen',
  'Uma Patel',
  'Viktor Lang',
  'Willa Brooks',
  'Ximena Ruiz',
  'Yuri Sokolov',
  'Zara Ahmed',
  'Amina Farouk',
  'Blair Chen',
  'Cam Reed',
  'Dalia Frost',
  'Eli Navarro',
  'Faye Ortiz',
  'Gita Rao',
  'Hassan Idris',
  'Ivy Laurent',
  'Jules Weber',
  'Kira Bennett',
  'Leo Strauss',
  'Nadia Costa',
  'Omar Diallo',
]

export interface DemoWotAuthorProfile {
  name: string
  display_name: string
}

/**
 * Kind-0 chrome for a demo author. Prefer bound X identity names so Graph
 * and StatementScan show Elon / SpaceX instead of anonymous reviewers.
 * No `picture`: the UI shows the generic Nostr photo, so a demo key never
 * looks like an X account.
 */
export function demoWotAuthorProfile(
  authorIndex: number,
  author?: Pick<DemoWotAuthorSlot, 'handle' | 'displayName'>,
): DemoWotAuthorProfile {
  const n = Math.max(0, Math.floor(authorIndex))
  const person = DEMO_AUTHOR_NAMES[n % DEMO_AUTHOR_NAMES.length]!
  const fromAuthor = author
    ? author.displayName.trim() ||
      (author.handle ? `@${author.handle}` : '')
    : ''
  const name =
    fromAuthor ||
    (n < DEMO_AUTHOR_NAMES.length ? person : `${person} ${n + 1}`)
  return { name, display_name: name }
}

export interface DemoWotChainMember {
  handle: string
  twitterId: string
  degree: number
  displayName: string
  verifiedType?: XVerifiedType
  affiliationBadgePath?: string
  affiliationLabel?: string
}

export interface DemoWotUserCandidate {
  twitterId: string
  handle?: string
  displayName?: string
  /** Prefer higher values — recently seen accounts are likelier on the timeline. */
  lastSeen: number
}

/** Demo signing slot bound 1:1 to an `avatars` row. */
export interface DemoWotAuthorSlot {
  twitterId: string
  handle: string
  displayName: string
  hop: number
}

export interface DemoWotPostCandidate {
  postId: string
  authorTwitterId?: string
  lastSeen: number
  createdAt?: number
}

export interface DemoWotResolvedChainMember extends DemoWotChainMember {
  /** Newest observed `posts` row by this account, if any. */
  latestPostId: string | undefined
  /** Observed `posts` rows only — never synthesized. */
  postIds: string[]
}

export function isDemoWotEvent(event: {
  tags: ReadonlyArray<readonly string[]>
  state?: string
}): boolean {
  if (event.state === DEMO_EVENT_STATE) return true
  return event.tags.some(
    (tag) =>
      tag[0] === DEMO_WOT_TAG_NAME && tag[1] === DEMO_WOT_TAG_VALUE,
  )
}

export function isDemoWotChainTwitterId(twitterId: string): boolean {
  return DEMO_WOT_CHAIN.some((member) => member.twitterId === twitterId)
}

/** Chain accounts that do not yet have an `avatars` row. */
export function demoWotMissingChainMembers(
  users: readonly DemoWotUserCandidate[],
): DemoWotChainMember[] {
  const knownIds = new Set(
    users.map((row) => row.twitterId).filter((id) => /^\d+$/.test(id)),
  )
  return resolveDemoWotChain(users).filter(
    (member) => !knownIds.has(member.twitterId),
  )
}

export type DemoWotSubjectRef =
  | { type: 'p'; authorIndex: number }
  | { type: 'user'; twitterId: string }
  | { type: 'post'; postId: string }

export interface DemoWotPlannedStatement {
  /** `-1` = Graph You: the derived nostr key, or the sentinel when nobody is signed in. Never an X id. */
  authorIndex: number
  subject: DemoWotSubjectRef
  value: TrustValue
  context: string
  /** The note: placeholder text, never empty. */
  content: string
}

export interface DemoWotPlannedRating {
  authorIndex: number
  subject: { type: 'post'; postId: string }
  score: string
  labels: string[]
}

export interface DemoWotPlan {
  fakeAuthorCount: number
  maxDepth: number
  userSubjects: number
  postSubjects: number
  statements: DemoWotPlannedStatement[]
  ratings: DemoWotPlannedRating[]
  chain: DemoWotResolvedChainMember[]
  /** Signing authors: chain members then hop-1 extras from `avatars`. */
  authors: DemoWotAuthorSlot[]
}

function hashDigits(twitterId: string): number {
  let h = 0
  for (let i = 0; i < twitterId.length; i += 1) {
    h = (h * 31 + twitterId.charCodeAt(i)) >>> 0
  }
  return h
}

/** Deterministic 0..DEMO_WOT_MAX_TRUSTS_PER_USER trusts for one non-chain user. */
export function demoTrustsPerUser(twitterId: string): number {
  return hashDigits(twitterId) % (DEMO_WOT_MAX_TRUSTS_PER_USER + 1)
}

/** Crowd polarity for SpaceX / Tesla / NASA at the hitting hop. Predecessor stays `'1'`. */
function laterChainCrowdValue(
  _memberIndex: number,
  authorIndex: number,
  predecessorIndex: number,
): TrustValue {
  if (authorIndex === predecessorIndex) return '1'
  return '1'
}

function normalizeHandle(handle: string | undefined): string {
  return (handle ?? '').trim().replace(/^@/, '').toLowerCase()
}

function normalizeCandidates(input: {
  users?: readonly DemoWotUserCandidate[]
  twitterIds?: readonly string[]
}): DemoWotUserCandidate[] {
  const fromUsers = (input.users ?? []).map((row) => ({
    twitterId: row.twitterId.trim(),
    handle: normalizeHandle(row.handle),
    displayName: (row.displayName ?? '').trim(),
    lastSeen:
      typeof row.lastSeen === 'number' && Number.isFinite(row.lastSeen)
        ? row.lastSeen
        : 0,
  }))
  const fromIds = (input.twitterIds ?? []).map((id) => ({
    twitterId: id.trim(),
    handle: '',
    displayName: '',
    lastSeen: 0,
  }))
  const merged = [...fromUsers, ...fromIds].filter((row) =>
    /^\d+$/.test(row.twitterId),
  )

  const byId = new Map<string, DemoWotUserCandidate>()
  for (const row of merged) {
    const previous = byId.get(row.twitterId)
    if (!previous || row.lastSeen > previous.lastSeen) {
      byId.set(row.twitterId, row)
      continue
    }
    if (!previous.handle && row.handle) {
      byId.set(row.twitterId, { ...previous, handle: row.handle })
    }
    const current = byId.get(row.twitterId) ?? previous
    if (!current.displayName && row.displayName) {
      byId.set(row.twitterId, { ...current, displayName: row.displayName })
    }
  }

  return [...byId.values()].sort((a, b) => {
    if (b.lastSeen !== a.lastSeen) return b.lastSeen - a.lastSeen
    return a.twitterId < b.twitterId ? -1 : a.twitterId > b.twitterId ? 1 : 0
  })
}

function normalizePosts(
  posts: readonly DemoWotPostCandidate[] | undefined,
): DemoWotPostCandidate[] {
  const byId = new Map<string, DemoWotPostCandidate>()
  for (const row of posts ?? []) {
    const postId = row.postId.trim()
    if (!/^\d+$/.test(postId)) continue
    const authorTwitterId = row.authorTwitterId?.trim()
    const next: DemoWotPostCandidate = {
      postId,
      lastSeen:
        typeof row.lastSeen === 'number' && Number.isFinite(row.lastSeen)
          ? row.lastSeen
          : 0,
      ...(authorTwitterId && /^\d+$/.test(authorTwitterId)
        ? { authorTwitterId }
        : {}),
      ...(typeof row.createdAt === 'number' && Number.isFinite(row.createdAt)
        ? { createdAt: row.createdAt }
        : {}),
    }
    const previous = byId.get(postId)
    if (!previous || next.lastSeen > previous.lastSeen) {
      byId.set(postId, next)
    }
  }
  return [...byId.values()].sort(comparePostsLatestFirst)
}

function comparePostsLatestFirst(
  a: DemoWotPostCandidate,
  b: DemoWotPostCandidate,
): number {
  if (b.lastSeen !== a.lastSeen) return b.lastSeen - a.lastSeen
  const aCreated = a.createdAt ?? 0
  const bCreated = b.createdAt ?? 0
  if (bCreated !== aCreated) return bCreated - aCreated
  if (a.postId === b.postId) return 0
  return a.postId < b.postId ? 1 : -1
}

export function resolveDemoWotChain(
  users: readonly DemoWotUserCandidate[],
): DemoWotChainMember[] {
  return DEMO_WOT_CHAIN.map((member) => {
    const byHandle = users.find(
      (row) => row.handle && row.handle === member.handle,
    )
    const byId = users.find((row) => row.twitterId === member.twitterId)
    return {
      ...member,
      twitterId: byHandle?.twitterId ?? byId?.twitterId ?? member.twitterId,
    }
  })
}

function postsForAuthor(
  posts: readonly DemoWotPostCandidate[],
  twitterId: string,
): DemoWotPostCandidate[] {
  return posts.filter((row) => row.authorTwitterId === twitterId)
}

function resolveChainPosts(
  chain: readonly DemoWotChainMember[],
  observed: readonly DemoWotPostCandidate[],
): DemoWotResolvedChainMember[] {
  return chain.map((member) => {
    const postIds = postsForAuthor(observed, member.twitterId).map(
      (row) => row.postId,
    )
    return {
      ...member,
      postIds,
      latestPostId: postIds[0],
    }
  })
}

function ratingPreset(index: number): { score: string; labels: string[] } {
  const preset = DEMO_RATING_PRESETS[index % DEMO_RATING_PRESETS.length]!
  return { score: preset.score, labels: [...preset.labels] }
}

function highRatingPreset(index: number): { score: string; labels: string[] } {
  const preset = DEMO_RATING_PRESETS[index % 3]!
  return { score: preset.score, labels: [...preset.labels] }
}

/**
 * Spread hop-1 extras across hops 1–4 so SpaceX / Tesla / NASA each have
 * several same-or-later witnesses. Prefer hop 1 (Elon crowd), then hop 2.
 */
/** Move extras onto `hopIndex` until that bucket has `min` people. */
function fillHop(
  buckets: [
    DemoWotUserCandidate[],
    DemoWotUserCandidate[],
    DemoWotUserCandidate[],
    DemoWotUserCandidate[],
  ],
  hopIndex: number,
  min: number,
): void {
  const target = buckets[hopIndex]
  if (!target || target.length >= min) return
  const donor = buckets[3]
  while (target.length < min && donor.length > 0) {
    const row = donor.pop()
    if (row) target.push(row)
  }
}

function splitExtrasByHop(
  extras: readonly DemoWotUserCandidate[],
): [
  DemoWotUserCandidate[],
  DemoWotUserCandidate[],
  DemoWotUserCandidate[],
  DemoWotUserCandidate[],
] {
  const n1 = Math.ceil(extras.length / 2)
  const rest1 = extras.length - n1
  const n2 = Math.ceil(rest1 / 2)
  const rest2 = rest1 - n2
  const n3 = Math.ceil(rest2 / 2)
  return [
    extras.slice(0, n1),
    extras.slice(n1, n1 + n2),
    extras.slice(n1 + n2, n1 + n2 + n3),
    extras.slice(n1 + n2 + n3),
  ]
}

type DemoWotStatementDraft = Omit<DemoWotPlannedStatement, 'content'>

/**
 * Builds a deterministic multi-hop WoT plan:
 * - Signing authors are the chain X accounts plus extras from `avatars`
 *   (no anonymous Ada/Ben keys). Elon is author 0. Extras are spread across
 *   hops 1–4 so each chain account has several witnesses.
 * - p-mesh: root → hop-1 extras (not the chain account — that trust is one
 *   `user:id` row). Hop h → hop h+1 extras only. No second event from the
 *   same issuer onto the same account.
 * - user:id: the same derived key judging an X account (the X id is the
 *   subject, never the author). Every author at hop ≥ (degree − 1) may
 *   vouch except itself. Elon stays all `'1'` (root + crowd). SpaceX /
 *   Tesla keep the predecessor `'1'` spine and mix Neutral (`'0'`)
 *   and distrust (`'-1'`) on other **hitting-hop** witnesses. NASA's hitting
 *   hop (degree 4) is exactly 3 trust and 1 distrust so the score stays
 *   green. Earlier hops stay silent (distrust would become the hitting
 *   degree). Root never comments on SpaceX / Tesla / NASA.
 * - hop-1 densely trusts + rates the latest observed Elon and SpaceX posts
 *   (never the post author); Tesla's latest post at hop 2, NASA's at hop 3.
 *   Only the latest observed post per chain account is rated.
 * - remaining observed users/posts fill the statement budget
 *   (user:id only from `avatars`; post:id only from observed `posts`
 *   whose author is already in that set — trust statements only, no ratings)
 * - every row has a note of placeholder text, a different one per author
 * - authors get kind-0 name from identity chrome (re-seed via SEED_DEMO_WOT)
 * - no entity trusts itself (own `p`, own `user:id`, or own post)
 * - extras omit the operator's active/bound X id (root, not a demo extra)
 * - excluded ids are never `user:id` or own-post subjects (root is not a demo character)
 */
export function planDemoWotNetwork(input: {
  users?: readonly DemoWotUserCandidate[]
  posts?: readonly DemoWotPostCandidate[]
  /** @deprecated Prefer `users` with `lastSeen`. */
  twitterIds?: readonly string[]
  maxDepth?: number
  authorsPerDegree?: number
  maxUserSubjects?: number
  postSubjects?: number
  /** Operator / bound X ids: not signing extras, never user:id or own-post subjects. */
  excludeTwitterIds?: readonly string[]
}): DemoWotPlan {
  const observedUsers = normalizeCandidates(input)
  const chain = resolveDemoWotChain(observedUsers)
  const chainIds = new Set(chain.map((member) => member.twitterId))
  const protectedLaterIds = new Set(
    chain.filter((member) => member.degree > 1).map((member) => member.twitterId),
  )

  const recentUsers = observedUsers
    .filter((row) => !chainIds.has(row.twitterId))
    .slice(
      0,
      Math.max(
        0,
        Math.min(
          input.maxUserSubjects ?? DEMO_WOT_MAX_USER_SUBJECTS,
          DEMO_WOT_MAX_USER_SUBJECTS,
        ),
      ),
    )
  const excludedAuthorIds = new Set(
    (input.excludeTwitterIds ?? []).filter((id) => /^\d{1,24}$/.test(id)),
  )
  const twitterIds = [
    ...chain.map((member) => member.twitterId),
    ...recentUsers.map((row) => row.twitterId),
  ]

  const observedPosts = normalizePosts(input.posts)
  const resolvedChain = resolveChainPosts(chain, observedPosts)

  const maxDepth = Math.max(
    DEMO_WOT_CHAIN.length,
    Math.min(input.maxDepth ?? DEMO_WOT_MAX_DEPTH, DEMO_WOT_MAX_DEPTH),
  )
  const extras = recentUsers
    .filter((row) => !excludedAuthorIds.has(row.twitterId))
    .slice(0, DEMO_WOT_DEGREE1_CHORUS)
  const extrasByHop = splitExtrasByHop(extras)
  // Tesla plus three witnesses: 3 trust and 1 distrust at NASA's degree-4 hop.
  fillHop(extrasByHop, 2, 3)
  const authors: DemoWotAuthorSlot[] = [
    ...resolvedChain.map((member) => ({
      twitterId: member.twitterId,
      handle: member.handle,
      displayName: member.displayName,
      hop: member.degree,
    })),
    ...extrasByHop.flatMap((rows, hopOffset) =>
      rows.map((row) => ({
        twitterId: row.twitterId,
        handle: row.handle ?? '',
        displayName: row.displayName ?? '',
        hop: hopOffset + 1,
      })),
    ),
  ]
  const fakeAuthorCount = authors.length
  const statements: DemoWotPlannedStatement[] = []
  const ratings: DemoWotPlannedRating[] = []
  const usedPostIds = new Set<string>()
  const postOwnerById = new Map<string, string>()
  for (const row of observedPosts) {
    if (row.authorTwitterId) postOwnerById.set(row.postId, row.authorTwitterId)
  }

  const sourceHop = (authorIndex: number): number | undefined => {
    if (authorIndex < 0) return 0
    return authors[authorIndex]?.hop
  }
  const isExcludedSubject = (twitterId: string | undefined): boolean =>
    Boolean(twitterId && excludedAuthorIds.has(twitterId))
  const isSelfTrust = (row: DemoWotStatementDraft): boolean => {
    if (row.authorIndex >= 0 && row.subject.type === 'p') {
      if (row.subject.authorIndex === row.authorIndex) return true
    }
    const ownId =
      row.authorIndex < 0 ? undefined : authors[row.authorIndex]?.twitterId
    if (row.subject.type === 'user') {
      if (ownId && row.subject.twitterId === ownId) return true
      if (isExcludedSubject(row.subject.twitterId)) return true
    }
    if (row.subject.type === 'post') {
      const owner = postOwnerById.get(row.subject.postId)
      if (ownId && owner === ownId) return true
      if (isExcludedSubject(owner)) return true
    }
    return false
  }
  const wouldShorten = (row: DemoWotStatementDraft): boolean => {
    if (row.value !== '1') return false
    const hop = sourceHop(row.authorIndex)
    if (hop === undefined) return false
    if (row.subject.type === 'user') {
      const twitterId = row.subject.twitterId
      const target = authors.find((slot) => slot.twitterId === twitterId)
      if (target) return hop + 1 < target.hop
      return false
    }
    if (row.subject.type === 'p') {
      const target = authors[row.subject.authorIndex]
      if (!target) return false
      return hop + 1 < target.hop
    }
    return false
  }

  const claimedPerson = new Set<string>()
  const targetPersonId = (row: DemoWotStatementDraft): string | undefined => {
    if (row.subject.type === 'user') return row.subject.twitterId
    if (row.subject.type === 'p') return authors[row.subject.authorIndex]?.twitterId
    return undefined
  }
  const pushStatement = (row: DemoWotStatementDraft): boolean => {
    if (isSelfTrust(row) || wouldShorten(row)) return true
    const personId = targetPersonId(row)
    const claim =
      personId === undefined ? undefined : `${row.authorIndex}:${personId}`
    if (claim && claimedPerson.has(claim)) return true
    if (statements.length >= DEMO_WOT_MAX_STATEMENTS) return false
    statements.push({ ...row, content: demoWotNote(row.authorIndex) })
    if (claim) claimedPerson.add(claim)
    if (row.subject.type === 'post') usedPostIds.add(row.subject.postId)
    return true
  }
  const pushRating = (row: DemoWotPlannedRating): boolean => {
    if (ratings.length >= DEMO_WOT_MAX_RATINGS) return false
    ratings.push(row)
    return true
  }

  const chainAuthorAtHop = (hop: number): number | undefined => {
    const member = resolvedChain.find((row) => row.degree === hop)
    if (!member) return undefined
    const index = authors.findIndex(
      (slot) => slot.hop === hop && slot.twitterId === member.twitterId,
    )
    return index < 0 ? undefined : index
  }

  const authorsAtHop = (hop: number): number[] =>
    authors.flatMap((slot, index) => (slot.hop === hop ? [index] : []))
  const hop1Authors = (): number[] => authorsAtHop(1)

  const done = (): DemoWotPlan =>
    finish(
      fakeAuthorCount,
      maxDepth,
      twitterIds.length,
      usedPostIds.size,
      statements,
      ratings,
      resolvedChain,
      authors,
    )

  // You trusts each account once, as user:id (Elon, then other recent
  // accounts). No p hop onto those same accounts.
  for (let hop = 1; hop < maxDepth; hop += 1) {
    const sources = authorsAtHop(hop)
    const targets = authorsAtHop(hop + 1)
    for (const source of sources) {
      for (const target of targets) {
        if (chainAuthorAtHop(authors[target]?.hop ?? -1) === target) continue
        if (
          !pushStatement({
            authorIndex: source,
            subject: { type: 'p', authorIndex: target },
            value: '1',
            context: '',
          })
        ) {
          return done()
        }
      }
    }
  }

  // Back-trusts onto earlier chain accounts are the user:id rows below.
  // A p hop as well would be a second event from the same issuer.

  const elon = resolvedChain[0]!
  const spacex = resolvedChain[1]!
  const tesla = resolvedChain[2]!
  const nasa = resolvedChain[3]!

  // Hitting-degree crowd plus later back-trusts. Elon stays `'1'`. SpaceX /
  // Tesla / NASA mix Neutral/distrust on non-predecessor **hitting-hop**
  // witnesses so last-degree QUERY_TRUST evidence shows all three polarities.
  // Earlier hops stay silent (distrust would become the hitting degree).
  // Root never comments on SpaceX / Tesla / NASA.
  for (let memberIndex = 0; memberIndex < resolvedChain.length; memberIndex += 1) {
    const member = resolvedChain[memberIndex]!
    const minHop = member.degree - 1
    const predecessorIndex = memberIndex > 0 ? memberIndex - 1 : undefined
    if (minHop <= 0) {
      // Skipped when root already `p`-trusts this account. One issuer, one event.
      if (
        !pushStatement({
          authorIndex: -1,
          subject: { type: 'user', twitterId: member.twitterId },
          value: '1',
          context: '',
        })
      ) {
        return done()
      }
    }
    for (let authorIndex = 0; authorIndex < authors.length; authorIndex += 1) {
      const hop = authors[authorIndex]?.hop
      if (hop === undefined || hop < minHop) continue
      const value: TrustValue =
        predecessorIndex === undefined || hop > minHop
          ? '1'
          : laterChainCrowdValue(memberIndex, authorIndex, predecessorIndex)
      if (
        !pushStatement({
          authorIndex,
          subject: { type: 'user', twitterId: member.twitterId },
          value,
          context: '',
        })
      ) {
        return done()
      }
    }
  }

  const ensureLaterChainPolarityMix = (memberIndex: number): boolean => {
    const member = resolvedChain[memberIndex]
    if (!member) return true
    const twitterId = member.twitterId
    const predecessorIndex = memberIndex - 1
    const minHop = member.degree - 1
    const hitting = authorsAtHop(minHop).filter(
      (index) =>
        index !== predecessorIndex && authors[index]?.twitterId !== twitterId,
    )
    const needed = ['-1', '0'] as const
    for (const polarity of needed) {
      const hasPolarity = statements.some(
        (row) =>
          row.subject.type === 'user' &&
          row.subject.twitterId === twitterId &&
          row.value === polarity &&
          hitting.includes(row.authorIndex),
      )
      if (hasPolarity) continue

      const flipFrom = (from: TrustValue, keepOne: boolean): boolean => {
        const matches = statements.flatMap((row, index) =>
          row.subject.type === 'user' &&
          row.subject.twitterId === twitterId &&
          row.value === from &&
          hitting.includes(row.authorIndex)
            ? [index]
            : [],
        )
        if (keepOne && matches.length < 2) return false
        const flip = matches[matches.length - 1]
        if (flip === undefined) return false
        statements[flip] = { ...statements[flip]!, value: polarity }
        return true
      }

      if (flipFrom('1', false)) continue
      const other: TrustValue = polarity === '0' ? '-1' : '0'
      if (flipFrom(other, true)) continue
    }
    return true
  }

  /**
   * Degree-4 evidence is hop 3 only. Tesla stays trust. Two other hop-3
   * authors trust NASA and one distrusts, so the share is 75 (green).
   * Extra hop-3 rows are removed. Later hops are not hitting evidence.
   */
  const shapeNasaHittingScore = (): void => {
    const nasaId = nasa.twitterId
    const predecessor = chainAuthorAtHop(3)
    const others = authorsAtHop(3).filter(
      (index) =>
        index !== predecessor && authors[index]?.twitterId !== nasaId,
    )
    if (predecessor === undefined || others.length < 3) return
    const trustAuthors = new Set(others.slice(0, 2))
    const distrustAuthor = others[2]!
    const drop = new Set(others.slice(3))
    const rewrite = (index: number, value: TrustValue): void => {
      const row = statements[index]
      if (!row || row.value === value) return
      statements[index] = { ...row, value }
    }
    for (let index = statements.length - 1; index >= 0; index -= 1) {
      const row = statements[index]
      if (!row || row.subject.type !== 'user' || row.subject.twitterId !== nasaId) {
        continue
      }
      if (authors[row.authorIndex]?.hop !== 3) {
        statements.splice(index, 1)
        continue
      }
      if (row.authorIndex === predecessor) {
        rewrite(index, '1')
        continue
      }
      if (drop.has(row.authorIndex)) {
        statements.splice(index, 1)
        continue
      }
      if (trustAuthors.has(row.authorIndex)) rewrite(index, '1')
      else if (row.authorIndex === distrustAuthor) rewrite(index, '-1')
    }
  }

  for (let memberIndex = 1; memberIndex < resolvedChain.length; memberIndex += 1) {
    if (resolvedChain[memberIndex]?.twitterId === nasa.twitterId) continue
    if (!ensureLaterChainPolarityMix(memberIndex)) return done()
  }
  shapeNasaHittingScore()

  const trusteesForPost = (hop: number, ownerTwitterId: string): number[] => {
    const atHop = authorsAtHop(hop).filter(
      (index) => authors[index]?.twitterId !== ownerTwitterId,
    )
    if (atHop.length > 0) return atHop
    const later: number[] = []
    for (let laterHop = hop + 1; laterHop <= maxDepth; laterHop += 1) {
      later.push(
        ...authorsAtHop(laterHop).filter(
          (index) => authors[index]?.twitterId !== ownerTwitterId,
        ),
      )
    }
    return later
  }

  const trustAndRatePostsFromHop = (
    postIds: readonly string[],
    hop: number,
    dense: boolean,
    ownerTwitterId: string,
  ): boolean => {
    const hopAuthors = trusteesForPost(hop, ownerTwitterId)
    for (let p = 0; p < postIds.length; p += 1) {
      const postId = postIds[p]!
      const raters = dense
        ? hopAuthors
        : hopAuthors.slice(0, Math.min(4, hopAuthors.length))
      for (let a = 0; a < raters.length; a += 1) {
        const authorIndex = raters[a]!
        if (
          !pushStatement({
            authorIndex,
            subject: { type: 'post', postId },
            value: '1',
            context: '',
          })
        ) {
          return false
        }
        const preset = dense ? highRatingPreset(a) : ratingPreset(p + a)
        pushRating({
          authorIndex,
          subject: { type: 'post', postId },
          score: preset.score,
          labels: preset.labels,
        })
      }
    }
    return true
  }

  // Latest observed post per chain account only: hop-1 densely trusts and
  // rates Elon + SpaceX (never the author); Tesla's latest at hop 2, NASA's
  // at hop 3. No synthetic posts, no non-latest posts, no other users' posts.
  if (elon.latestPostId) {
    if (!trustAndRatePostsFromHop([elon.latestPostId], 1, true, elon.twitterId)) {
      return done()
    }
  }
  if (spacex.latestPostId) {
    if (
      !trustAndRatePostsFromHop(
        [spacex.latestPostId],
        1,
        true,
        spacex.twitterId,
      )
    ) {
      return done()
    }
  }
  if (tesla.latestPostId) {
    if (
      !trustAndRatePostsFromHop(
        [tesla.latestPostId],
        2,
        false,
        tesla.twitterId,
      )
    ) {
      return done()
    }
  }
  if (nasa.latestPostId) {
    if (
      !trustAndRatePostsFromHop([nasa.latestPostId], 3, false, nasa.twitterId)
    ) {
      return done()
    }
  }

  // You trusts many different accounts, once each: Elon and every hop-1
  // extra, then other recent accounts up to that same count. Never a second
  // event onto an account already trusted. Never SpaceX / Tesla / NASA.
  const rootDirectPool = twitterIds.filter((id) => !protectedLaterIds.has(id))
  const rootAccountIds: string[] = [elon.twitterId]
  for (const index of hop1Authors()) {
    if (chainAuthorAtHop(1) === index) continue
    const twitterId = authors[index]?.twitterId
    if (!twitterId || rootAccountIds.includes(twitterId)) continue
    rootAccountIds.push(twitterId)
  }
  const rootTrustTarget = Math.max(DEMO_WOT_ROOT_DIRECT_USERS, rootAccountIds.length)
  for (const twitterId of rootDirectPool) {
    if (rootAccountIds.length >= rootTrustTarget) break
    if (rootAccountIds.includes(twitterId) || protectedLaterIds.has(twitterId)) continue
    rootAccountIds.push(twitterId)
  }
  for (const twitterId of rootAccountIds) {
    if (twitterId === elon.twitterId) continue
    if (
      !pushStatement({
        authorIndex: -1,
        subject: { type: 'user', twitterId },
        value: '1',
        context: '',
      })
    ) {
      return done()
    }
  }

  // One account that You trusts and your people come to distrust afterwards,
  // so the warning has an example (docs/trust-warnings.md). Statements are
  // dated in this order, so every distrust is newer than your trust.
  const disputedId = twitterIds.find(
    (id) =>
      !chainIds.has(id) &&
      !rootAccountIds.includes(id) &&
      !authors.some((slot) => slot.twitterId === id),
  )
  if (disputedId) {
    const crowd = hop1Authors()
    const rows: DemoWotStatementDraft[] = [
      {
        authorIndex: -1,
        subject: { type: 'user', twitterId: disputedId },
        value: '1',
        context: '',
      },
      ...crowd.map((authorIndex, index): DemoWotStatementDraft => ({
        authorIndex,
        subject: { type: 'user', twitterId: disputedId },
        value: index % 3 === 2 ? '1' : '-1',
        context: '',
      })),
    ]
    for (const row of rows) if (!pushStatement(row)) return done()
  }

  // A later author already has the network's opinion on its key. Its X user is
  // the same person, so a second, different opinion here would contradict it.
  const laterAuthorIds = new Set(
    authors.filter((slot) => slot.hop > 1).map((slot) => slot.twitterId),
  )
  const otherUserIds = twitterIds.filter(
    (id) => !chainIds.has(id) && !laterAuthorIds.has(id) && id !== disputedId,
  )
  const chainPostIdSet = new Set(
    resolvedChain.flatMap((member) => member.postIds),
  )
  const knownAuthorIds = new Set(twitterIds)
  const otherObservedPosts = observedPosts.filter(
    (row) =>
      !chainPostIdSet.has(row.postId) &&
      !!row.authorTwitterId &&
      knownAuthorIds.has(row.authorTwitterId),
  )
  const remainingAfterChain = DEMO_WOT_MAX_STATEMENTS - statements.length
  const otherPostBudget = Math.min(
    otherObservedPosts.length,
    input.postSubjects ?? DEMO_WOT_MAX_POST_SUBJECTS,
    DEMO_WOT_MAX_POST_SUBJECTS,
    remainingAfterChain,
  )
  const postReserve = Math.min(remainingAfterChain, otherPostBudget * 2)
  const userStatementLimit =
    statements.length + Math.max(0, remainingAfterChain - postReserve)

  // Network opinions on other observed X users. Chain ids already handled.
  for (let i = 0; i < otherUserIds.length; i += 1) {
    if (statements.length >= userStatementLimit) break
    const twitterId = otherUserIds[i]!
    const trustCount = demoTrustsPerUser(twitterId)
    const witnesses = authorsAtHop(1).filter(
      (index) => authors[index]?.twitterId !== twitterId,
    )
    const max = Math.min(trustCount, witnesses.length)
    const start = i % Math.max(1, witnesses.length)
    for (let j = 0; j < max; j += 1) {
      if (statements.length >= userStatementLimit) break
      const authorIndex = witnesses[(start + j) % witnesses.length]!
      const mix = (hashDigits(twitterId) + j) % 7
      const value: TrustValue = mix === 0 ? '-1' : mix === 1 ? '0' : '1'
      if (
        !pushStatement({
          authorIndex,
          subject: { type: 'user', twitterId },
          value,
          context: '',
        })
      ) {
        return done()
      }
    }
  }

  const otherPostCount = Math.min(
    otherObservedPosts.length,
    otherPostBudget,
    DEMO_WOT_MAX_STATEMENTS - statements.length,
  )

  const otherPostIds: string[] = []
  for (const row of otherObservedPosts) {
    if (otherPostIds.length >= otherPostCount) break
    otherPostIds.push(row.postId)
  }

  const rootDirectPosts = Math.min(DEMO_WOT_ROOT_DIRECT_POSTS, otherPostIds.length)
  const hop1 = hop1Authors()
  const laterAuthors: number[] = []
  for (let hop = 2; hop <= maxDepth; hop += 1) {
    laterAuthors.push(...authorsAtHop(hop))
  }

  for (let i = 0; i < otherPostIds.length; i += 1) {
    const postId = otherPostIds[i]!
    const authorIndex = i < rootDirectPosts ? -1 : hop1[i % hop1.length]!
    if (
      !pushStatement({
        authorIndex,
        subject: { type: 'post', postId },
        value: i % 9 === 0 ? '-1' : i % 7 === 0 ? '0' : '1',
        context: '',
      })
    ) {
      return done()
    }

    const secondAuthor = laterAuthors[i % laterAuthors.length]!
    if (secondAuthor !== authorIndex && statements.length < DEMO_WOT_MAX_STATEMENTS) {
      if (
        !pushStatement({
          authorIndex: secondAuthor,
          subject: { type: 'post', postId },
          value: i % 11 === 0 ? '-1' : i % 5 === 0 ? '0' : '1',
          context: '',
        })
      ) {
        return done()
      }
    }
  }

  return done()
}

function finish(
  fakeAuthorCount: number,
  maxDepth: number,
  userSubjects: number,
  postSubjects: number,
  statements: DemoWotPlannedStatement[],
  ratings: DemoWotPlannedRating[],
  chain: DemoWotResolvedChainMember[],
  authors: DemoWotAuthorSlot[],
): DemoWotPlan {
  return {
    fakeAuthorCount,
    maxDepth,
    userSubjects,
    postSubjects,
    statements,
    ratings,
    chain,
    authors,
  }
}

export function materializeDemoSubject(
  subject: DemoWotSubjectRef,
  pubkeys: readonly string[],
): TrustSubject {
  if (subject.type === 'user') {
    return {
      type: 'i',
      value: canonicalTwitterAccountSubject(subject.twitterId),
    }
  }
  if (subject.type === 'post') {
    return {
      type: 'i',
      value: canonicalTwitterPostSubject(subject.postId),
    }
  }
  const pubkey = pubkeys[subject.authorIndex]
  if (!pubkey) {
    throw new Error(`Missing demo author pubkey at ${subject.authorIndex}`)
  }
  return { type: 'p', value: pubkey }
}

/** Positive-`p` hop distance from root (`-1`). Missing authors are omitted. */
export function demoWotAuthorHops(
  plan: DemoWotPlan,
): Map<number, number> {
  const distance = new Map<number, number>()
  const queue = [-1]
  distance.set(-1, 0)
  const pEdges = plan.statements.filter(
    (row) => row.subject.type === 'p' && row.value === '1',
  )
  const userEdges = plan.statements.filter(
    (row) => row.subject.type === 'user' && row.value === '1',
  )
  const authorByTwitterId = new Map(
    plan.authors.map((slot, index) => [slot.twitterId, index]),
  )
  while (queue.length > 0) {
    const author = queue.shift()!
    const depth = distance.get(author) ?? 0
    const visit = (child: number): void => {
      if (distance.has(child)) return
      const slotHop = plan.authors[child]?.hop
      if (slotHop !== undefined && slotHop !== depth + 1) return
      distance.set(child, depth + 1)
      queue.push(child)
    }
    for (const edge of pEdges) {
      if (edge.authorIndex !== author || edge.subject.type !== 'p') continue
      visit(edge.subject.authorIndex)
    }
    for (const edge of userEdges) {
      if (edge.authorIndex !== author || edge.subject.type !== 'user') continue
      const child = authorByTwitterId.get(edge.subject.twitterId)
      if (child === undefined) continue
      visit(child)
    }
  }
  return distance
}

/** Hitting degree for a user:id / post:id subject, or `undefined` if untrusted. */
export function demoWotSubjectDegree(
  plan: DemoWotPlan,
  subject: { type: 'user'; twitterId: string } | { type: 'post'; postId: string },
): number | undefined {
  const hops = demoWotAuthorHops(plan)
  let best: number | undefined
  const consider = (authorIndex: number): void => {
    const hop = authorIndex === -1 ? 0 : hops.get(authorIndex)
    if (hop === undefined) return
    const degree = hop + 1
    if (best === undefined || degree < best) best = degree
  }
  for (const row of plan.statements) {
    if (row.value !== '1') continue
    if (subject.type === 'user') {
      if (row.subject.type === 'user' && row.subject.twitterId === subject.twitterId) {
        consider(row.authorIndex)
        continue
      }
      if (row.subject.type === 'p') {
        const slot = plan.authors[row.subject.authorIndex]
        if (slot?.twitterId === subject.twitterId) consider(row.authorIndex)
      }
      continue
    }
    if (row.subject.type !== 'post' || row.subject.postId !== subject.postId) continue
    consider(row.authorIndex)
  }
  return best
}

/**
 * Avatars the panels open after a demo seed.
 * Verified pair: Elon (simulated bio plus his own kind 37911).
 * Bio plus network: SpaceX (bio pubkey, no self-bind, confirmed by a witness).
 * Tally winner: NASA.
 * Tesla is a verified pair too, so the walk can continue the spine.
 * The walk does not follow a key that only a bio names, so every chain
 * avatar on the way to NASA has a kind 37911 behind it.
 * Witness keys are signers only — they are not avatar rows.
 */
export const DEMO_BIO_AVATAR_ID = '34743251'
export const DEMO_VERIFIED_AVATAR_ID = '44196397'
export const DEMO_SPINE_AVATAR_ID = '13298072'
export const DEMO_TALLY_AVATAR_ID = '11348282'
export const DEMO_TALLY_WITNESS_IDS = ['880001', '880002', '880003'] as const

export interface DemoIdentityLinkRow {
  twitterId: string
  /** 64 lowercase hex, or empty when the bio has no npub. */
  identityLink: string
}

export interface DemoIdentityBindingRow {
  /** Kind 37911 author. */
  authorPubkey: string
  /** `p` tag. Empty is an unbind; demo claims are non-empty. */
  pubkey: string
  twitterId: string
}

export interface DemoIdentityPlan {
  bioAvatarId: string
  verifiedAvatarId: string
  tallyAvatarId: string
  /** Signer the nearest-degree tally must select for the tally avatar. */
  tallyWinnerPubkey: string
  /** Signer that loses that tally. A tie is not this avatar. */
  tallyLoserPubkey: string
  links: DemoIdentityLinkRow[]
  bindings: DemoIdentityBindingRow[]
  /** Root kind 37909 targets so these authors are visited at one degree. */
  witnessPubkeys: readonly string[]
}

/**
 * Identity-link rows and kind 37911 claims for the demo panels.
 * Each chain avatar's signer is `demoActorPubkey(twitterId)`. The seed
 * writes that key as a kind 0 signer. Elon's signer also publishes a kind
 * 37911 whose `p` is that same key and whose avatar is Elon, so the bio
 * column and the self-bind are a verified pair. Tesla is the same. SpaceX
 * keeps the bio pubkey and has no self-bind: one witness confirms it. The tally
 * avatar's link is empty: two witnesses name its own key and one names the
 * third witness, all at the same degree.
 */
export function planDemoIdentity(): DemoIdentityPlan {
  const bio = demoActorPubkey(DEMO_BIO_AVATAR_ID)
  const verified = demoActorPubkey(DEMO_VERIFIED_AVATAR_ID)
  const spine = demoActorPubkey(DEMO_SPINE_AVATAR_ID)
  const witnesses = DEMO_TALLY_WITNESS_IDS.map((id) => demoActorPubkey(id))
  // The winner is NASA's own demo key. A witness key would not do: the root
  // trusts the witnesses, and trust in a person's key is trust in the person,
  // so NASA would sit at degree 1 instead of at the end of the chain.
  const winner = demoActorPubkey(DEMO_TALLY_AVATAR_ID)
  const loser = witnesses[2]!
  return {
    bioAvatarId: DEMO_BIO_AVATAR_ID,
    verifiedAvatarId: DEMO_VERIFIED_AVATAR_ID,
    tallyAvatarId: DEMO_TALLY_AVATAR_ID,
    tallyWinnerPubkey: winner,
    tallyLoserPubkey: loser,
    links: [
      { twitterId: DEMO_BIO_AVATAR_ID, identityLink: bio },
      { twitterId: DEMO_VERIFIED_AVATAR_ID, identityLink: verified },
      { twitterId: DEMO_SPINE_AVATAR_ID, identityLink: spine },
      { twitterId: DEMO_TALLY_AVATAR_ID, identityLink: '' },
    ],
    bindings: [
      {
        authorPubkey: verified,
        pubkey: verified,
        twitterId: DEMO_VERIFIED_AVATAR_ID,
      },
      {
        authorPubkey: spine,
        pubkey: spine,
        twitterId: DEMO_SPINE_AVATAR_ID,
      },
      {
        authorPubkey: witnesses[0]!,
        pubkey: bio,
        twitterId: DEMO_BIO_AVATAR_ID,
      },
      {
        authorPubkey: witnesses[0]!,
        pubkey: winner,
        twitterId: DEMO_TALLY_AVATAR_ID,
      },
      {
        authorPubkey: witnesses[1]!,
        pubkey: winner,
        twitterId: DEMO_TALLY_AVATAR_ID,
      },
      {
        authorPubkey: witnesses[2]!,
        pubkey: loser,
        twitterId: DEMO_TALLY_AVATAR_ID,
      },
    ],
    witnessPubkeys: witnesses,
  }
}

/**
 * Connects a demo author's X user to its key, so the panels and the graph show
 * the X user. The key says so itself and the first witness confirms it. The
 * claims are demo events: the X user's stored bio is left alone.
 */
export function planDemoAuthorBindings(
  twitterId: string,
): DemoIdentityBindingRow[] {
  const pubkey = demoActorPubkey(twitterId)
  const witness = demoActorPubkey(DEMO_TALLY_WITNESS_IDS[0])
  return [
    { authorPubkey: pubkey, pubkey, twitterId },
    { authorPubkey: witness, pubkey, twitterId },
  ]
}

/** One kind 37910 `user:id` row. Never a `p` hop. */
export interface DemoWotGrowStatement {
  authorPubkey: string
  subjectTwitterId: string
  value: TrustValue
  content: string
}

const DEMO_WOT_ELON_TWITTER_ID = DEMO_WOT_CHAIN[0]!.twitterId
const DEMO_WOT_LATER_CHAIN_IDS = new Set(
  DEMO_WOT_CHAIN.filter((member) => member.degree > 1).map(
    (member) => member.twitterId,
  ),
)

function growPolarity(twitterId: string, slot: number): TrustValue {
  const mix = (hashDigits(twitterId) + slot) % 7
  if (mix === 0) return '-1'
  if (mix === 1) return '0'
  return '1'
}

function growStatement(
  authorPubkey: string,
  subjectTwitterId: string,
  value: TrustValue,
): DemoWotGrowStatement {
  const author = authorPubkey.trim().toLowerCase()
  return {
    authorPubkey: author,
    subjectTwitterId,
    value,
    content: demoWotNote(hashDigits(author)),
  }
}

function growPeerIds(
  peerTwitterIds: readonly string[],
  subjectTwitterId: string,
): string[] {
  const seen = new Set<string>()
  const peers: string[] = []
  for (const raw of peerTwitterIds) {
    const id = raw.trim()
    if (!/^\d+$/.test(id) || seen.has(id)) continue
    if (id === subjectTwitterId || id === DEMO_WOT_ELON_TWITTER_ID) continue
    if (DEMO_WOT_LATER_CHAIN_IDS.has(id)) continue
    seen.add(id)
    peers.push(id)
  }
  peers.sort()
  return peers
}

/** One from the user, one about Elon, and up to two about others. */
export const DEMO_WOT_GROW_MAX_PER_USER = 4

/**
 * Statements for one newly observed X account.
 * The current account authors one incoming kind 37910 `user:id`. The observed
 * account authors outgoing `user:id` rows (Elon, then peers). No `p` rows and
 * no derived-key alias. Chain accounts are not grown — that would shortcut
 * Elon → NASA.
 */
export function planDemoWotUserGrow(input: {
  twitterId: string
  peerTwitterIds?: readonly string[]
  currentPubkey: string
  currentTwitterId?: string
}): DemoWotGrowStatement[] {
  const twitterId = input.twitterId.trim()
  const currentPubkey = input.currentPubkey.trim().toLowerCase()
  if (!/^\d+$/.test(twitterId) || !/^[0-9a-f]{64}$/.test(currentPubkey)) {
    return []
  }
  if (isDemoWotChainTwitterId(twitterId)) return []

  const authorPubkey = demoActorPubkey(twitterId)
  const rows: DemoWotGrowStatement[] = []
  const trustsSelf =
    input.currentTwitterId?.trim() === twitterId ||
    currentPubkey === authorPubkey
  if (!trustsSelf) {
    rows.push(growStatement(currentPubkey, twitterId, growPolarity(twitterId, 0)))
  }
  rows.push(growStatement(authorPubkey, DEMO_WOT_ELON_TWITTER_ID, '1'))

  const peers = growPeerIds(input.peerTwitterIds ?? [], twitterId)
  const extra = hashDigits(twitterId) % (DEMO_WOT_GROW_MAX_PER_USER - 1)
  if (peers.length === 0 || extra === 0) return rows
  const start = hashDigits(twitterId) % peers.length
  const chosen = new Set<string>()
  for (let slot = 0; slot < extra && chosen.size < peers.length; slot += 1) {
    const peer = peers[(start + slot) % peers.length]!
    if (chosen.has(peer)) continue
    chosen.add(peer)
    rows.push(growStatement(authorPubkey, peer, growPolarity(twitterId, slot + 1)))
  }
  return rows
}
