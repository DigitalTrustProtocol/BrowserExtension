/**
 * Binding panel payload from the avatar walk that just ran.
 * Tally rows are Bindings.claims on that ScoreResolver. No second walk.
 */

import { graphSubjectId } from './adapter'
import { executeTrustQuery } from './query'
import type { Graph } from './trust/Graph'
import type { Link } from './trust/Bindings'
import type { ScoreResolver } from './trust/ScoreResolver'
import type { IBindingEvent } from './trust/types'
import type {
  BindingAuthorClaim,
  BindingOwnStatement,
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
  const result: BindingQueryResult = {
    subject: { ...query.subject },
    identityLink,
    verified,
    ...(trust.resolvedSigner ? { resolvedSigner: trust.resolvedSigner } : {}),
    ...(yours ? { yours } : {}),
  }
  if (identityLink.length > 0) return result

  const operator = operatorPubkey.toLowerCase()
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
