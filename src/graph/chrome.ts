/**
 * Display chrome attached on the Graph instance (not RuntimeContext / Backend).
 */

import { xIdentityDisplayFromRow } from '../identity/x-identity-display'
import type {
  SignerDisplay,
  XIdentityDisplay,
  XPostDisplay,
} from '../shared/contracts'
import { parseCanonicalTwitterSubject } from '../shared/x-identity'
import type { AvatarRecord, PostRecord, SignerRecord } from '../storage/types'
import type { Graph } from './trust/Graph'
import type { GraphPathViewNode } from './types'

const IDENTITIES = Symbol.for('attentionx.graph.avatars')
const POSTS = Symbol.for('attentionx.graph.posts')
const SIGNERS = Symbol.for('attentionx.graph.signers')

type GraphChromeHost = Graph & {
  [IDENTITIES]?: Map<string, XIdentityDisplay>
  [POSTS]?: Map<string, XPostDisplay>
  [SIGNERS]?: Map<string, SignerDisplay>
}

function host(graph: Graph): GraphChromeHost {
  return graph as GraphChromeHost
}

export function attachGraphChrome(graph: Graph): void {
  const g = host(graph)
  g[IDENTITIES] ??= new Map()
  g[POSTS] ??= new Map()
  g[SIGNERS] ??= new Map()
}

export function resetGraphChrome(graph: Graph): void {
  graphIdentities(graph).clear()
  graphPosts(graph).clear()
  graphSigners(graph).clear()
}

export function graphIdentities(
  graph: Graph,
): Map<string, XIdentityDisplay> {
  attachGraphChrome(graph)
  return host(graph)[IDENTITIES]!
}

export function graphPosts(graph: Graph): Map<string, XPostDisplay> {
  attachGraphChrome(graph)
  return host(graph)[POSTS]!
}

/** Kind 0 display columns keyed by pubkey hex. */
export function graphSigners(graph: Graph): Map<string, SignerDisplay> {
  attachGraphChrome(graph)
  return host(graph)[SIGNERS]!
}

export function xPostDisplayFromRow(row: PostRecord): XPostDisplay {
  return {
    ...(row.headline ? { headline: row.headline } : {}),
    ...(row.authorHandle ? { authorHandle: row.authorHandle } : {}),
    ...(row.authorTwitterId ? { authorTwitterId: row.authorTwitterId } : {}),
    ...(row.role ? { role: row.role } : {}),
    ...(row.prunedAt !== undefined ? { prunedAt: row.prunedAt } : {}),
  }
}

export function signerDisplayFromRow(row: SignerRecord): SignerDisplay {
  return {
    ...(row.name ? { name: row.name } : {}),
    ...(row.displayName ? { displayName: row.displayName } : {}),
    ...(row.picture ? { picture: row.picture } : {}),
    ...(row.banner ? { banner: row.banner } : {}),
    eventId: row.eventId,
  }
}

export function putIdentityChrome(graph: Graph, row: AvatarRecord): void {
  graphIdentities(graph).set(row.twitterId, xIdentityDisplayFromRow(row))
}

export function putPostChrome(graph: Graph, row: PostRecord): void {
  graphPosts(graph).set(row.postId, xPostDisplayFromRow(row))
}

export function putSignerChrome(graph: Graph, row: SignerRecord): void {
  graphSigners(graph).set(row.pubkey.toLowerCase(), signerDisplayFromRow(row))
}

export function twitterIdFromISubject(iSubject: string): string | undefined {
  const parsed = parseCanonicalTwitterSubject(iSubject)
  return parsed?.type === 'account' ? parsed.twitterId : undefined
}

export function twitterIdsForPubkey(graph: Graph, hex: string): string[] {
  const aliases = graph.pToI.get(hex.toLowerCase())
  if (!aliases || aliases.size === 0) return []
  const ids: string[] = []
  for (const iKey of aliases) {
    const twitterId = twitterIdFromISubject(iKey)
    if (twitterId) ids.push(twitterId)
  }
  return ids
}

/** Last bound twitterId for this pubkey (load / bind insertion order). */
export function twitterIdForPubkey(
  graph: Graph,
  hex: string,
): string | undefined {
  const ids = twitterIdsForPubkey(graph, hex)
  return ids.length === 0 ? undefined : ids[ids.length - 1]
}

/**
 * X user shown as the author behind this key. The X bio names the key and
 * the key binds that X user. A bio alone is not enough: anyone can put
 * another person's npub in a bio and take over how their statements look.
 */
export function verifiedTwitterIdForPubkey(
  graph: Graph,
  hex: string,
): string | undefined {
  const pubkey = hex.toLowerCase()
  for (const avatar of graph.identityAvatars.get(pubkey) ?? []) {
    if (!graph.authorBindsAvatar(pubkey, avatar)) continue
    const twitterId = twitterIdFromISubject(avatar)
    if (twitterId) return twitterId
  }
  return undefined
}

export function pubkeyForTwitterId(
  graph: Graph,
  twitterId: string,
): string | undefined {
  return graph.iToP.get(`user:id:${twitterId}`)
}

export function chromeForNeighborhoodNodes(
  graph: Graph,
  nodes: readonly GraphPathViewNode[],
): {
  identities: Record<string, XIdentityDisplay>
  posts: Record<string, XPostDisplay>
} {
  const identities: Record<string, XIdentityDisplay> = {}
  const posts: Record<string, XPostDisplay> = {}
  const identityMap = graphIdentities(graph)
  const postMap = graphPosts(graph)
  for (const node of nodes) {
    const value = node.subject?.value ?? ''
    const parsed = parseCanonicalTwitterSubject(value)
    if (parsed?.type === 'account') {
      const display = identityMap.get(parsed.twitterId)
      if (display) identities[parsed.twitterId] = display
      continue
    }
    if (parsed?.type === 'post') {
      const display = postMap.get(parsed.postId)
      if (display) posts[parsed.postId] = display
      continue
    }
    if (node.subject?.type === 'p') {
      const hex = node.subject.value.trim().toLowerCase()
      const twitterId = twitterIdForPubkey(graph, hex)
      if (!twitterId) continue
      const display = identityMap.get(twitterId)
      if (!display) continue
      identities[twitterId] = display
      identities[hex] = display
    }
  }
  return { identities, posts }
}
