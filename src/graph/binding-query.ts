/**
 * Binding panel payload from one avatar walk. The walk goes on to `maxDepth`
 * so every kind 32011 claim out to that depth is recorded. The tally, the
 * resolved signer, and the pairs are read from that walk. No second walk.
 */

import { TRUST_STATEMENT_KIND } from '../lib/nostr/kind-32009'
import { graphSubjectId } from './adapter'
import { executeTrustQuery, walkAvatarSubjects } from './query'
import type { Graph } from './trust/Graph'
import type { Link } from './trust/Bindings'
import type { IResolveStrategy } from './trust/IResolveStrategy'
import { AvatarScore } from './trust/Score'
import type { IBindingEvent } from './trust/types'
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

/** A walk that reads back the kind 32011 rows it stored. */
export interface ClaimsResolver extends IResolveStrategy {
  /** Rows that vote for this avatar. Empty when the pair is verified. */
  claimsFor(subjectId: string): Link[]
  /** Every row the walk stored for this avatar, voting or not. */
  recordedClaims(subjectId: string): Link[]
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
  const author = graph.getNode(operatorPubkey)
  if (!author?.bindings) return undefined
  const avatarKey = avatar.toLowerCase()
  let best: IBindingEvent | undefined
  for (const index of author.bindings) {
    const binding = graph.bindingsList[index]
    if (!binding?.p) continue
    if (binding.i.toLowerCase() !== avatarKey) continue
    if (!best || binding.created_at >= best.created_at) best = binding
  }
  if (!best?.p) return undefined
  return {
    pubkey: best.p.toLowerCase(),
    eventId: best.id,
    createdAt: best.created_at,
  }
}

function trustedAuthors(graph: Graph, root: string): Set<string> {
  const allowed = new Set<string>([root.toLowerCase()])
  for (const row of graph.out(root, { kind: TRUST_STATEMENT_KIND, value: 1 })) {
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
  const trust = executeTrustQuery(graph, resolver, query, graphVersion, {
    stopWhenFound: false,
  })
  const avatar = avatarSubjectId(query.subject)
  const nodeIndex = graph.nodesIndex.get(avatar)
  const identityLink =
    nodeIndex !== undefined
      ? graph.identityLinkFor(nodeIndex)
      : (graph.identityLinks.get(avatar) ?? '')
  const verified =
    identityLink.length > 0 && graph.authorBindsAvatar(identityLink, avatar)
  const yours = operatorBinding(graph, operatorPubkey, avatar)
  const operator = operatorPubkey.toLowerCase()
  // The walk ranks the evidence: a verified pair, the nearest claims, then the bio.
  const active = (verified ? identityLink : (trust.resolvedSigner ?? '')).toLowerCase()
  const recorded = resolver.recordedClaims(avatar)
  // The picker offers the operator's direct trustees and every recorded author.
  const allowed = trustedAuthors(graph, query.rootPubkey)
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
    ...(trust.resolvedSigner ? { resolvedSigner: trust.resolvedSigner } : {}),
    ...(pairs.length > 0 ? { pairs } : {}),
    networkSigners: [...allowed].sort(),
    ...(yours ? { yours } : {}),
  }
  if (verified) return result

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

/**
 * Signer panel Bindings: every avatar whose resolution is this pubkey.
 * Candidates come from the heap: the avatars whose identity link names it, and
 * the avatars a kind 32011 names it for. A bio that no claim speaks about is
 * settled without a walk. The rest go into one walk, on to `maxDepth`, and are
 * listed when that walk resolves them to this pubkey.
 */
export function executeSignerBindingsQuery(
  graph: Graph,
  resolver: ClaimsResolver,
  query: TrustQuery,
): SignerBindingsQueryResult {
  const signer = query.subject.value.toLowerCase()
  const linked = graph.identityAvatars.get(signer)
  const rows = new Map<string, SignerBindingAvatar>()
  const claimed = new Set<string>()
  const unconfirmed = new Set<string>()
  for (const avatar of linked ?? []) {
    rows.set(avatar, { avatar, count: 0, verified: false })
    if (!graph.authorBindsAvatar(signer, avatar)) unconfirmed.add(avatar)
  }
  if (unconfirmed.size > 0) {
    for (const binding of graph.bindingsList) {
      const avatar = binding?.p ? binding.i.toLowerCase() : ''
      if (unconfirmed.has(avatar)) claimed.add(avatar)
    }
  }
  for (const index of graph.getNode(signer)?.incomingBindings ?? []) {
    const avatar = graph.bindingsList[index]?.i
    if (avatar) claimed.add(avatar.toLowerCase())
  }
  if (claimed.size > 0) {
    for (const score of walkAvatarSubjects(graph, resolver, query, [...claimed])) {
      const avatar = score.subject
      if (!avatar || !(score instanceof AvatarScore)) continue
      const resolved = score.signerLink && graph.nodesList[score.signerLink.pIndex]?.id
      if (resolved?.toLowerCase() !== signer) {
        rows.delete(avatar) // The network names another npub, or is split
        continue
      }
      rows.set(avatar, { avatar, count: 0, verified: false })
    }
    for (const row of rows.values()) {
      row.count = signerPairCount(graph, resolver, row.avatar, signer)
      row.verified = linked?.has(row.avatar) === true && graph.authorBindsAvatar(signer, row.avatar)
    }
  }

  const avatars = [...rows.values()].sort(
    (a, b) => b.count - a.count || a.avatar.localeCompare(b.avatar),
  )
  return { subject: { ...query.subject }, avatars }
}
