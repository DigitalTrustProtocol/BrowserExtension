/**
 * Binding panel payload from one avatar walk. The walk goes on to `maxDepth`
 * so every kind 37911 claim out to that depth is recorded. The tally, the
 * resolved signer, and the pairs are read from that walk. No second walk.
 */

import { TRUST_STATEMENT_KIND } from '../lib/nostr/kind-37909'
import { graphSubjectId } from './adapter'
import { executeTrustQuery, walkAvatarSubjects } from './query'
import type { Graph } from './trust/Graph'
import { saysNoBinding, type Link } from './trust/Bindings'
import type { IResolveStrategy } from './trust/IResolveStrategy'
import { AvatarScore } from './trust/Score'
import type {
  BindingAuthorClaim,
  BindingOwnStatement,
  BindingPair,
  BindingQueryResult,
  BindingTallyRow,
  SignerBindingAvatar,
  SignerBindingsQueryResult,
  TrustQuery,
  TrustSubject,
} from './types'

/** A walk that reads back the kind 37911 rows it stored. */
export interface ClaimsResolver extends IResolveStrategy {
  /** Rows that vote for this avatar. Empty when the pair is verified. */
  claimsFor(subjectId: string): Link[]
  /** Every row the walk stored for this avatar, voting or not. */
  recordedClaims(subjectId: string): Link[]
  /** The npub the walk goes to for this avatar, under the user's `follow` setting. */
  followedSigner(subjectId: string): string | undefined
}

function avatarSubjectId(subject: TrustSubject): string {
  return graphSubjectId(subject)
}

function tallyFromLink(graph: Graph, link: Link): BindingTallyRow | undefined {
  const pubkey = graph.nodesList[link.pIndex]?.id
  if (!pubkey) return undefined
  return {
    pubkey,
    count: link.votedCount,
    selfBind: link.self === 1,
    degree: link.degree,
  }
}

function claimFromLink(graph: Graph, link: Link): BindingAuthorClaim | undefined {
  const row = tallyFromLink(graph, link)
  if (!row) return undefined
  const author =
    link.authorIndex !== undefined
      ? graph.nodesList[link.authorIndex]?.id
      : undefined
  if (!author) return undefined
  return { author, ...row }
}

function operatorBinding(
  graph: Graph,
  operatorPubkey: string,
  avatar: string,
): BindingOwnStatement | undefined {
  const own = graph.bindingBy(operatorPubkey, avatar)
  if (!own?.p) return undefined
  return {
    pubkey: own.p.toLowerCase(),
    eventId: own.id,
    createdAt: own.created_at,
  }
}

/** Keys that claim this avatar themselves. A claim, not proof of the avatar. */
function selfClaims(graph: Graph, avatar: string): string[] {
  const keys = new Set<string>()
  for (const binding of graph.bindingsList) {
    if (!binding?.p || binding.i.toLowerCase() !== avatar) continue
    const key = binding.p.toLowerCase()
    if (key === binding.pubkey.toLowerCase()) keys.add(key)
  }
  return [...keys]
}

function trustedAuthors(
  graph: Graph,
  root: string,
  context: string | undefined,
): Set<string> {
  const allowed = new Set<string>([root.toLowerCase()])
  for (const row of graph.out(root, {
    kind: TRUST_STATEMENT_KIND,
    value: 1,
    context,
  })) {
    allowed.add(row.subject.toLowerCase())
  }
  return allowed
}

/**
 * One pair per npub the walk stored for this avatar. `count` is the authors
 * on that pair at the degree that opened it, plus the npub's own claim.
 */
function walkPairs(
  graph: Graph,
  links: readonly Link[],
  operator: string,
  active: string,
): BindingPair[] {
  const pairs: BindingPair[] = []
  for (const link of links) {
    const pubkey = graph.nodesList[link.pIndex]?.id.toLowerCase()
    if (!pubkey) continue
    const authors: string[] = []
    for (const index of link.authorIndexes) {
      const id = graph.nodesList[index]?.id
      if (id) authors.push(id.toLowerCase())
    }
    pairs.push({
      pubkey,
      count: authors.length,
      authors,
      own: authors.includes(operator),
      active: pubkey === active,
    })
  }
  return pairs
}

/**
 * The walk records claims only for avatars that have a node. An avatar that a
 * claim names and nobody has rated yet has none, so it gets one here.
 */
function ensureClaimedNode(graph: Graph, avatar: string): void {
  if (graph.nodesIndex.get(avatar) === undefined) graph.addNode(avatar, 'i')
}

/** Whether any active kind 37911 names a key, or "no binding", for this avatar. */
function hasClaim(graph: Graph, avatar: string): boolean {
  return graph.bindingsList.some(
    (binding) =>
      !!binding &&
      (binding.p !== '' || saysNoBinding(binding)) &&
      binding.i.toLowerCase() === avatar,
  )
}

/**
 * Runs the avatar trust walk on to `maxDepth`, then reads the claims that
 * walk stored. `operatorPubkey` is the vault key that authors Yours.
 */
export function executeBindingQuery(
  graph: Graph,
  resolver: ClaimsResolver,
  query: TrustQuery,
  graphVersion: number,
  operatorPubkey: string,
): BindingQueryResult {
  const avatar = avatarSubjectId(query.subject)
  if (hasClaim(graph, avatar)) ensureClaimedNode(graph, avatar)
  const trust = executeTrustQuery(graph, resolver, query, graphVersion, {
    stopWhenFound: false,
  })
  const nodeIndex = graph.nodesIndex.get(avatar)
  const identityLink =
    nodeIndex !== undefined
      ? graph.identityLinkFor(nodeIndex)
      : (graph.identityLinks.get(avatar) ?? '')
  const linkClaim =
    identityLink.length > 0 ? graph.bindingBy(identityLink, avatar) : undefined
  const verified =
    linkClaim !== undefined &&
    linkClaim.p.toLowerCase() === identityLink.toLowerCase()
  // Same rule as `Bindings.ownDecides`, for the asker of this walk.
  const newerThanLink = (author: string): boolean => {
    const own = graph.bindingBy(author, avatar)
    return !!own && (!verified || own.created_at > linkClaim.created_at)
  }
  const ownDecides = newerThanLink(query.rootPubkey)
  const overruled =
    verified &&
    ownDecides &&
    graph.bindingBy(query.rootPubkey, avatar)?.p.toLowerCase() !==
      identityLink.toLowerCase()
  const ownRow = graph.bindingBy(operatorPubkey, avatar)
  const none =
    ownRow && saysNoBinding(ownRow)
      ? {
          eventId: ownRow.id,
          createdAt: ownRow.created_at,
          active: newerThanLink(operatorPubkey),
        }
      : undefined
  const claimedBy = selfClaims(graph, avatar)
  const yours = operatorBinding(graph, operatorPubkey, avatar)
  const operator = operatorPubkey.toLowerCase()
  // The walk ranks the evidence: the asker's newer statement, a verified pair,
  // the nearest claims, then the bio.
  const active = (
    verified && !overruled ? identityLink : (trust.resolvedSigner ?? '')
  ).toLowerCase()
  const recorded = resolver.recordedClaims(avatar)
  // The picker offers the operator's direct trustees and every recorded author.
  const allowed = trustedAuthors(graph, query.rootPubkey, query.context)
  for (const link of recorded) {
    for (const index of link.authorIndexes) {
      const id = graph.nodesList[index]?.id
      if (id) allowed.add(id.toLowerCase())
    }
  }
  const pairs = walkPairs(graph, recorded, operator, active)
  if (yours && !pairs.some((row) => row.pubkey === yours.pubkey)) {
    pairs.push({
      pubkey: yours.pubkey,
      count: 1,
      authors: [operator],
      own: true,
      active: yours.pubkey === active,
    })
  }
  if (identityLink && !pairs.some((row) => row.pubkey === identityLink.toLowerCase())) {
    const pubkey = identityLink.toLowerCase()
    pairs.push({
      pubkey,
      count: 0,
      authors: [],
      own: false,
      active: pubkey === active,
    })
  }
  pairs.sort((a, b) => b.count - a.count || a.pubkey.localeCompare(b.pubkey))

  const result: BindingQueryResult = {
    subject: { ...query.subject },
    identityLink,
    verified,
    ...(overruled ? { overruled } : {}),
    ...(none ? { none } : {}),
    ...(claimedBy.length > 0 ? { selfClaims: claimedBy } : {}),
    ...(trust.resolvedSigner ? { resolvedSigner: trust.resolvedSigner } : {}),
    ...(pairs.length > 0 ? { pairs } : {}),
    networkSigners: [...allowed].sort(),
    ...(yours ? { yours } : {}),
  }
  if (verified && !overruled) return result

  const tally: BindingTallyRow[] = []
  const others: BindingAuthorClaim[] = []
  for (const link of resolver.claimsFor(avatar)) {
    const row = tallyFromLink(graph, link)
    if (!row) continue
    tally.push(row)
    const claim = claimFromLink(graph, link)
    if (!claim) continue
    if (claim.author.toLowerCase() === operator) continue
    others.push(claim)
  }
  if (tally.length > 0) result.tally = tally
  if (others.length > 0) result.others = others
  return result
}

/** Authors on the pair that names `signer`, from the walk that just ran. */
function signerPairCount(
  graph: Graph,
  resolver: ClaimsResolver,
  avatar: string,
  signer: string,
): number {
  for (const link of resolver.recordedClaims(avatar)) {
    if (graph.nodesList[link.pIndex]?.id.toLowerCase() === signer) {
      return link.authorIndexes.length
    }
  }
  return 0
}

/** An avatar that resolves to `signer`, before the rows are grouped by key. */
interface SignerAvatarRow extends SignerBindingAvatar {
  signer: string
}

/**
 * Every avatar that resolves to one of these keys. Candidates come from the
 * heap: the avatars whose identity link names a key, and the avatars a kind
 * 37911 names a key for. A bio that no claim speaks about is settled without a
 * walk. The rest go into one walk, on to `maxDepth`, however many keys were
 * asked for.
 */
function signerAvatarRows(
  graph: Graph,
  resolver: ClaimsResolver,
  query: TrustQuery,
  signers: ReadonlySet<string>,
): SignerAvatarRow[] {
  const owner = new Map<string, string>() // avatar → signer
  const claimed = new Set<string>()
  const unconfirmed = new Set<string>()
  for (const signer of signers) {
    for (const avatar of graph.identityAvatars.get(signer) ?? []) {
      owner.set(avatar, signer)
      if (!graph.authorBindsAvatar(signer, avatar)) unconfirmed.add(avatar)
    }
    for (const index of graph.getNode(signer)?.incomingBindings ?? []) {
      const avatar = graph.bindingsList[index]?.i
      if (avatar) claimed.add(avatar.toLowerCase())
    }
  }
  if (unconfirmed.size > 0) {
    for (const binding of graph.bindingsList) {
      const speaks = binding && (binding.p !== '' || saysNoBinding(binding))
      const avatar = speaks ? binding.i.toLowerCase() : ''
      if (unconfirmed.has(avatar)) claimed.add(avatar)
    }
  }
  if (claimed.size > 0) {
    for (const avatar of claimed) ensureClaimedNode(graph, avatar)
    for (const score of walkAvatarSubjects(graph, resolver, query, [...claimed])) {
      const avatar = score.subject
      if (!avatar || !(score instanceof AvatarScore)) continue
      const resolved = score.signerLink
        ? graph.nodesList[score.signerLink.pIndex]?.id.toLowerCase()
        : undefined
      if (resolved && signers.has(resolved)) owner.set(avatar, resolved)
      else owner.delete(avatar) // The network names another npub, or is split
    }
  }
  const rows: SignerAvatarRow[] = []
  for (const [avatar, signer] of owner) {
    rows.push({
      avatar,
      signer,
      count: claimed.size > 0 ? signerPairCount(graph, resolver, avatar, signer) : 0,
      verified:
        graph.identityAvatars.get(signer)?.has(avatar) === true &&
        graph.authorBindsAvatar(signer, avatar),
    })
  }
  return rows
}

/** Signer panel Bindings: every avatar whose resolution is this pubkey. */
export function executeSignerBindingsQuery(
  graph: Graph,
  resolver: ClaimsResolver,
  query: TrustQuery,
  operatorPubkey: string,
): SignerBindingsQueryResult {
  const signer = query.subject.value.toLowerCase()
  const avatars = signerAvatarRows(graph, resolver, query, new Set([signer]))
    .map(({ avatar, count, verified }) => ({
      avatar,
      count,
      verified,
      ...(operatorBinding(graph, operatorPubkey, avatar)?.pubkey === signer
        ? { own: true }
        : {}),
    }))
    .sort((a, b) => b.count - a.count || a.avatar.localeCompare(b.avatar))
  return { subject: { ...query.subject }, avatars }
}

/**
 * Whether an X user may stand in for a key. A bio alone is not enough: anyone
 * can put another person's npub in a bio and take over how their statements
 * look. The user can accept it with the `bio` follow setting.
 */
function standsIn(
  row: Pick<SignerBindingAvatar, 'count' | 'verified'>,
  query: TrustQuery,
): boolean {
  return row.verified || row.count > 0 || query.bindingFollow === 'bio'
}

/**
 * The X users shown in place of each key, strongest first. A key with none is
 * absent and is shown as a Nostr user. One walk for the whole list.
 */
export function executeSignerAvatarsQuery(
  graph: Graph,
  resolver: ClaimsResolver,
  query: TrustQuery,
  signers: Iterable<string>,
): Map<string, string[]> {
  const wanted = new Set<string>()
  for (const signer of signers) wanted.add(signer.toLowerCase())
  const rows = signerAvatarRows(graph, resolver, query, wanted)
    .filter((row) => standsIn(row, query))
    .sort(
      (a, b) =>
        Number(b.verified) - Number(a.verified) ||
        b.count - a.count ||
        a.avatar.localeCompare(b.avatar),
    )
  const result = new Map<string, string[]>()
  for (const row of rows) {
    const list = result.get(row.signer)
    if (list) list.push(row.avatar)
    else result.set(row.signer, [row.avatar])
  }
  return result
}

/**
 * The key a statement about this avatar is written to: the one the walk itself
 * goes to. Goes on to `maxDepth`, because a claim can be farther away than the
 * statements it joins. Undefined means the avatar has no key.
 */
export function executeAvatarKeyQuery(
  graph: Graph,
  resolver: ClaimsResolver,
  query: TrustQuery,
  avatar: string,
): string | undefined {
  const id = avatar.toLowerCase()
  if (graph.claimedKeys(id).size === 0 && !graph.identityLinks.has(id)) return undefined
  ensureClaimedNode(graph, id)
  walkAvatarSubjects(graph, resolver, query, [id])
  return resolver.followedSigner(id)
}

/** The key behind an X user, by the same rule as `executeSignerAvatarsQuery`. */
export function executeAvatarSignerQuery(
  graph: Graph,
  resolver: ClaimsResolver,
  query: TrustQuery,
  avatar: string,
): string | undefined {
  const key = avatar.toLowerCase()
  const candidates = new Set<string>()
  const linked = graph.identityLinks.get(key)
  if (linked) candidates.add(linked.toLowerCase())
  for (const binding of graph.bindingsList) {
    if (binding?.p && binding.i.toLowerCase() === key) {
      candidates.add(binding.p.toLowerCase())
    }
  }
  if (candidates.size === 0) return undefined
  return signerAvatarRows(graph, resolver, query, candidates).find(
    (row) => row.avatar === key && standsIn(row, query),
  )?.signer
}
