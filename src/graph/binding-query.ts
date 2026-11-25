/**
 * Binding panel payload from the avatar walk that just ran.
 * Tally rows are Bindings.claims on that ScoreResolver. No second walk.
 */

import { TRUST_STATEMENT_KIND } from '../lib/nostr/kind-32009'
import { graphSubjectId } from './adapter'
import { executeTrustQuery } from './query'
import type { Graph } from './trust/Graph'
import type { Link } from './trust/Bindings'
import type { ScoreResolver } from './trust/ScoreResolver'
import type { IBindingEvent } from './trust/types'
import type {
  BindingAuthorClaim,
  BindingOwnStatement,
  BindingPair,
  BindingQueryResult,
  BindingTallyRow,
  TrustQuery,
  TrustSubject,
} from './types'

function avatarSubjectId(subject: TrustSubject): string {
  return graphSubjectId(subject)
}

function tallyFromLink(graph: Graph, link: Link): BindingTallyRow | undefined {
  const pubkey = graph.nodesList[link.pIndex]?.id
  if (!pubkey) return undefined
  const author =
    link.authorIndex !== undefined
      ? graph.nodesList[link.authorIndex]?.id
      : undefined
  return {
    pubkey,
    count: link.votedCount,
    selfBind:
      author !== undefined && author.toLowerCase() === pubkey.toLowerCase(),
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

function networkPairs(
  graph: Graph,
  avatar: string,
  allowed: Set<string>,
  operator: string,
  active: string,
): BindingPair[] {
  const avatarKey = avatar.toLowerCase()
  const byPubkey = new Map<string, Set<string>>()
  const add = (pubkey: string, author: string) => {
    const key = pubkey.toLowerCase()
    const authors = byPubkey.get(key) ?? new Set<string>()
    authors.add(author.toLowerCase())
    byPubkey.set(key, authors)
  }
  for (const author of allowed) {
    const node = graph.getNode(author)
    if (!node?.bindings) continue
    for (const index of node.bindings) {
      const binding = graph.bindingsList[index]
      if (!binding?.p) continue
      if (binding.i.toLowerCase() !== avatarKey) continue
      add(binding.p, binding.pubkey)
    }
  }
  const pairs: BindingPair[] = []
  for (const [pubkey, authors] of byPubkey) {
    const authorList = [...authors]
    pairs.push({
      pubkey,
      count: authorList.length,
      authors: authorList,
      own: authors.has(operator),
      active: pubkey === active,
    })
  }
  return pairs
}

/**
 * Runs the avatar trust walk, then reads the claims that walk stored.
 * `operatorPubkey` is the vault key that authors Yours.
 */
export function executeBindingQuery(
  graph: Graph,
  resolver: ScoreResolver,
  query: TrustQuery,
  graphVersion: number,
  operatorPubkey: string,
): BindingQueryResult {
  const trust = executeTrustQuery(graph, resolver, query, graphVersion)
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
  const active = (identityLink || trust.resolvedSigner || '').toLowerCase()
  const allowed = trustedAuthors(graph, query.rootPubkey)
  for (const link of resolver.recordedClaims(avatar)) {
    for (const index of link.authorIndexes) {
      const id = graph.nodesList[index]?.id
      if (id) allowed.add(id.toLowerCase())
    }
  }
  const pairs = networkPairs(graph, avatar, allowed, operator, active)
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
      active: true,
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
  if (identityLink.length > 0) return result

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
