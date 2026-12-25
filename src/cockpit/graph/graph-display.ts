import type { XIdentityDisplay, XPostDisplay } from '../../shared/contracts'
import type { GraphVisId, TrustSubject } from '../../graph'
import { visIdRecordKey } from '../../graph'
import { npubFromPubkey } from '../../identity/x-identity-row'
import { buildXProfileIconUrl } from '../../shared/x-profile-display'
import { linkEndpointId, type GraphVizData, type GraphVizLink, type GraphVizNode } from './types'

export function subjectOfGraphNode(node: {
  subject?: TrustSubject
}): TrustSubject | undefined {
  return node.subject
}

function numericIdFromIValue(
  value: string,
  prefix: 'user:id:' | 'post:id:',
): string | undefined {
  if (!value.startsWith(prefix)) return undefined
  const id = value.slice(prefix.length)
  return /^\d{1,24}$/.test(id) ? id : undefined
}

export function twitterIdFromGraphNode(node: {
  subject?: TrustSubject
}): string | undefined {
  const subject = subjectOfGraphNode(node)
  if (subject?.type !== 'i') return undefined
  return numericIdFromIValue(subject.value, 'user:id:')
}

export function postIdFromGraphNode(node: {
  subject?: TrustSubject
}): string | undefined {
  const subject = subjectOfGraphNode(node)
  if (subject?.type !== 'i') return undefined
  return numericIdFromIValue(subject.value, 'post:id:')
}

export function labelFromXIdentityDisplay(
  display: XIdentityDisplay,
): string | undefined {
  const labels = labelsFromXIdentityDisplay(display)
  return labels.label
}

export function labelsFromXIdentityDisplay(
  display: XIdentityDisplay,
): { label?: string; subtitle?: string } {
  const handle = display.handle ? `@${display.handle}` : undefined
  if (display.displayName?.trim()) {
    return {
      label: display.displayName.trim(),
      ...(handle ? { subtitle: handle } : {}),
    }
  }
  if (handle) return { label: handle }
  return {}
}

export function pictureFromXIdentityDisplay(
  display: XIdentityDisplay,
): string | undefined {
  return display.iconPath ? buildXProfileIconUrl(display.iconPath) : undefined
}

/** Apply xIdentities display chrome onto a graph node (label / @handle / avatar). */
export function applyXDisplayToGraphNode<
  T extends {
    label: string
    subtitle?: string
    picture?: string
    nostrConfirmed?: boolean
  },
>(
  node: T,
  display: XIdentityDisplay,
  options?: { keepLabel?: boolean },
): T {
  const labels = labelsFromXIdentityDisplay(display)
  const picture = pictureFromXIdentityDisplay(display)
  const next = {
    ...node,
    ...(labels.label && !options?.keepLabel ? { label: labels.label } : {}),
    ...(labels.subtitle ? { subtitle: labels.subtitle } : {}),
    ...(picture ? { picture } : {}),
    ...(display.nostrConfirmed ? { nostrConfirmed: true as const } : {}),
  }
  if (!display.nostrConfirmed && 'nostrConfirmed' in next) {
    delete next.nostrConfirmed
  }
  if ((labels.label || labels.subtitle) && 'unidentifiedKind' in next) {
    delete (next as { unidentifiedKind?: unknown }).unidentifiedKind
  }
  return next
}

export function unidentifiedKindForGraphNode(node: {
  kind: string
  isRoot?: boolean
}): 'x-id' | 'external' | undefined {
  if (node.isRoot) return undefined
  if (node.kind === 'twitter_id') return 'x-id'
  return undefined
}

export function labelsFromXPostDisplay(
  display: XPostDisplay,
): { label?: string; subtitle?: string } {
  const handle = display.authorHandle
    ? `@${display.authorHandle.replace(/^@/, '')}`
    : undefined
  const headline = display.headline?.trim()
  if (headline) {
    return {
      label: headline,
      ...(handle ? { subtitle: handle } : {}),
    }
  }
  if (handle) return { subtitle: handle }
  return {}
}

/** Apply xPosts chrome onto a post graph node (headline / @author). */
export function applyXPostDisplayToGraphNode<
  T extends {
    label: string
    subtitle?: string
  },
>(node: T, display: XPostDisplay): T {
  const labels = labelsFromXPostDisplay(display)
  return {
    ...node,
    ...(labels.label ? { label: labels.label } : {}),
    ...(labels.subtitle ? { subtitle: labels.subtitle } : {}),
  }
}

export function nodeNeedsXProfileEnrichment(
  node: { id: GraphVisId; kind: string; label: string; subject?: TrustSubject },
): string | undefined {
  if (node.kind !== 'twitter_id') return undefined
  const twitterId = twitterIdFromGraphNode(node)
  if (!twitterId) return undefined
  if (node.label !== 'X user' && !node.label.startsWith('X · ')) return undefined
  return twitterId
}

/** Post still using the default `Post · {id}` / localized label, or missing author. */
export function nodeNeedsXPostEnrichment(node: {
  id: GraphVisId
  kind: string
  label: string
  subtitle?: string
  subject?: TrustSubject
}): string | undefined {
  if (node.kind !== 'post') return undefined
  const postId = postIdFromGraphNode(node)
  if (!postId) return undefined
  const hasDefaultLabel =
    node.label === 'Post' ||
    node.label.startsWith('Post · ') ||
    /^[^\s]+ · \d+$/.test(node.label)
  if (!hasDefaultLabel && node.subtitle?.startsWith('@')) return undefined
  return postId
}

/** Root "You" needs signed-in X chrome when handle/avatar are still missing. */
export function rootNeedsSignedInXProfile(node: {
  isRoot?: boolean
  subtitle?: string
  picture?: string
}): boolean {
  if (!node.isRoot) return false
  return !node.subtitle?.startsWith('@') || !node.picture
}

export interface GraphPubkeyProfileChrome {
  name?: string
  picture?: string
}

/** In-memory graph chrome so expand/collapse can reapply avatars without RPC. */
export interface GraphChromeCaches {
  xByTwitterId: ReadonlyMap<string, XIdentityDisplay>
  xByPubkey: ReadonlyMap<string, XIdentityDisplay>
  profileByPubkey: ReadonlyMap<string, GraphPubkeyProfileChrome>
  postById: ReadonlyMap<string, XPostDisplay>
  rootXDisplay?: XIdentityDisplay
}

const TWITTER_ID_KEY = /^\d{1,24}$/
const PUBKEY_HEX_KEY = /^[0-9a-f]{64}$/

/** Merge neighborhood RPC chrome into cockpit caches (twitterId and pubkey keys). */
export function ingestNeighborhoodChrome(
  caches: {
    xByTwitterId: Map<string, XIdentityDisplay>
    xByPubkey: Map<string, XIdentityDisplay>
    postById: Map<string, XPostDisplay>
  },
  payload: {
    identities?: Record<string, XIdentityDisplay>
    posts?: Record<string, XPostDisplay>
  },
): void {
  for (const [key, display] of Object.entries(payload.identities ?? {})) {
    if (TWITTER_ID_KEY.test(key)) caches.xByTwitterId.set(key, display)
    else if (PUBKEY_HEX_KEY.test(key)) caches.xByPubkey.set(key, display)
    if (display.twitterId && TWITTER_ID_KEY.test(display.twitterId)) {
      caches.xByTwitterId.set(display.twitterId, display)
    }
  }
  for (const [postId, display] of Object.entries(payload.posts ?? {})) {
    if (TWITTER_ID_KEY.test(postId)) caches.postById.set(postId, display)
  }
}

type GraphChromeNode = {
  id: GraphVisId
  kind: string
  label: string
  isRoot?: boolean
  subtitle?: string
  picture?: string
  unidentifiedKind?: 'x-id' | 'external'
  nostrConfirmed?: boolean
  subject?: TrustSubject
}

export function graphNodeChromeChanged(
  prev: GraphChromeNode,
  next: GraphChromeNode,
): boolean {
  return (
    next.label !== prev.label ||
    next.subtitle !== prev.subtitle ||
    next.picture !== prev.picture ||
    next.unidentifiedKind !== prev.unidentifiedKind ||
    next.nostrConfirmed !== prev.nostrConfirmed
  )
}

export function hydrateGraphNodeChrome<T extends GraphChromeNode>(
  node: T,
  caches: GraphChromeCaches,
): T {
  if (node.isRoot && caches.rootXDisplay) {
    return applyXDisplayToGraphNode(node, caches.rootXDisplay, {
      keepLabel: true,
    })
  }
  const twitterId = twitterIdFromGraphNode(node)
  if (twitterId) {
    const display = caches.xByTwitterId.get(twitterId)
    if (display) return applyXDisplayToGraphNode(node, display)
  }
  const postId = postIdFromGraphNode(node)
  if (postId && node.kind === 'post') {
    const display = caches.postById.get(postId)
    if (display) return applyXPostDisplayToGraphNode(node, display)
  }
  const subject = subjectOfGraphNode(node)
  if (subject?.type !== 'p' || node.isRoot) return node
  const profile = caches.profileByPubkey.get(subject.value)
  const npub = npubFromPubkey(subject.value)
  if (!profile && !npub) return node
  const next = {
    ...node,
    ...(profile?.name ? { label: profile.name } : {}),
    ...(profile?.picture ? { picture: profile.picture } : {}),
    ...(npub && !node.subtitle ? { subtitle: npub } : {}),
  }
  delete next.unidentifiedKind
  return next
}

export function hydrateGraphDataChrome<
  T extends { nodes: U[] },
  U extends GraphChromeNode,
>(data: T, caches: GraphChromeCaches): T {
  let changed = false
  const nodes = data.nodes.map((node) => {
    const next = hydrateGraphNodeChrome(node, caches)
    if (graphNodeChromeChanged(node, next)) {
      changed = true
      return next
    }
    return node
  })
  return changed ? { ...data, nodes } : data
}

function uniqueIds(ids: readonly GraphVisId[]): GraphVisId[] {
  const seen = new Set<GraphVisId>()
  const out: GraphVisId[] = []
  for (const id of ids) {
    if (id === '') continue
    if (seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

export interface ResolvedAvatarIndex {
  /** Pubkey hex → avatar subjects (`user:id:`) whose resolution is that signer. */
  avatarsBySigner: ReadonlyMap<string, readonly string[]>
  /**
   * Signed-in X avatar. When it resolves to the root pubkey, that avatar is
   * the You node and the vault pubkey is not drawn beside it.
   */
  youAvatar?: string
}

export function indexFromIdentityLinks(
  links: Record<string, string> | undefined,
): Map<string, string[]> {
  const map = new Map<string, string[]>()
  if (!links) return map
  for (const [avatar, pubkey] of Object.entries(links)) {
    if (!avatar.startsWith('user:id:')) continue
    addResolvedAvatar(map, pubkey, avatar)
  }
  return map
}

/** @returns true when the avatar was not already listed for this signer. */
export function addResolvedAvatar(
  map: Map<string, string[]>,
  signer: string,
  avatar: string,
): boolean {
  if (!avatar.startsWith('user:id:')) return false
  const key = signer.toLowerCase()
  const list = map.get(key)
  if (!list) {
    map.set(key, [avatar])
    return true
  }
  if (list.includes(avatar)) return false
  list.push(avatar)
  list.sort()
  return true
}

function signerAvatarList(
  node: GraphVizNode,
  index: ResolvedAvatarIndex,
): readonly string[] | undefined {
  const subject = subjectOfGraphNode(node)
  if (subject?.type !== 'p') return undefined
  const list = index.avatarsBySigner.get(subject.value.toLowerCase())
  if (!list || list.length === 0) return undefined
  return list
}

function avatarVisId(subject: string): string {
  return `avatar:${subject}`
}

/**
 * Omit a signer that has resolved avatars. Draw each avatar, and draw that
 * signer's edges on every one of those avatars. A signer with none stays.
 * When youAvatar resolves to the root pubkey, that avatar is the You node.
 */
export function projectResolvedAvatars(
  data: GraphVizData,
  index: ResolvedAvatarIndex,
): GraphVizData {
  const needs = data.nodes.some((node) => signerAvatarList(node, index))
  if (!needs) return data

  const existingByAvatar = new Map<string, GraphVizNode>()
  for (const node of data.nodes) {
    const subject = subjectOfGraphNode(node)
    if (subject?.type === 'i' && subject.value.startsWith('user:id:')) {
      existingByAvatar.set(subject.value, node)
    }
  }

  const byId = new Map<GraphVisId, GraphVizNode>()
  const replacements = new Map<GraphVisId, GraphVisId[]>()

  const ensureAvatar = (
    avatar: string,
    from: GraphVizNode,
    asYou: boolean,
  ): GraphVisId => {
    const existing = existingByAvatar.get(avatar)
    if (existing) {
      const current = byId.get(existing.id) ?? existing
      const collapsedFromIds = uniqueIds([
        ...(current.collapsedFromIds ?? []),
        ...(from.id === existing.id ? [] : [from.id]),
      ])
      const nextNode: GraphVizNode = {
        ...current,
        depth: Math.min(current.depth, from.depth),
        ...(asYou ? { isRoot: true, label: 'You' } : {}),
        ...(from.isFocus || current.isFocus ? { isFocus: true } : {}),
        ...(collapsedFromIds.length > 0 ? { collapsedFromIds } : {}),
      }
      byId.set(existing.id, nextNode)
      return existing.id
    }
    const id = avatarVisId(avatar)
    const created: GraphVizNode = {
      id,
      kind: 'twitter_id',
      depth: from.depth,
      label: asYou ? 'You' : 'X user',
      subject: { type: 'i', value: avatar },
      collapsedFromIds: [from.id],
      ...(asYou ? { isRoot: true } : {}),
      ...(from.isFocus ? { isFocus: true } : {}),
    }
    byId.set(id, created)
    existingByAvatar.set(avatar, created)
    return id
  }

  for (const node of data.nodes) {
    const avatars = signerAvatarList(node, index)
    if (!avatars) {
      if (!byId.has(node.id)) byId.set(node.id, node)
      continue
    }
    const youHere = Boolean(
      node.isRoot && index.youAvatar && avatars.includes(index.youAvatar),
    )
    const targets: GraphVisId[] = []
    let keptSignerId = false
    for (const avatar of avatars) {
      const asYou = youHere && avatar === index.youAvatar
      if (asYou) {
        const existing = existingByAvatar.get(avatar)
        if (existing && existing.id !== node.id) {
          targets.push(ensureAvatar(avatar, node, true))
          continue
        }
        const youNode: GraphVizNode = {
          ...node,
          kind: 'twitter_id',
          label: 'You',
          isRoot: true,
          subject: { type: 'i', value: avatar },
        }
        delete youNode.unidentifiedKind
        byId.set(node.id, youNode)
        targets.push(node.id)
        keptSignerId = true
        continue
      }
      targets.push(ensureAvatar(avatar, node, false))
    }
    replacements.set(node.id, targets)
    if (!keptSignerId) byId.delete(node.id)
  }

  const links: GraphVizLink[] = []
  const seen = new Set<string>()
  for (const link of data.links) {
    const sources = replacements.get(linkEndpointId(link.source)) ?? [
      linkEndpointId(link.source),
    ]
    const targets = replacements.get(linkEndpointId(link.target)) ?? [
      linkEndpointId(link.target),
    ]
    for (const source of sources) {
      for (const target of targets) {
        if (source === target) continue
        const key = String(link.id) + ':' + String(source) + ':' + String(target)
        if (seen.has(key)) continue
        seen.add(key)
        links.push({ ...link, source, target })
      }
    }
  }

  return { nodes: [...byId.values()], links }
}


/** Look up a batch result by current node id or a remapped hop's former vis id. */
export function lookupByGraphNodeId<T>(
  node: { id: GraphVisId; collapsedFromIds?: readonly GraphVisId[] },
  byId: Readonly<Record<string, T>>,
): T | undefined {
  const direct = byId[visIdRecordKey(node.id)]
  if (direct) return direct
  for (const id of node.collapsedFromIds ?? []) {
    const aliased = byId[visIdRecordKey(id)]
    if (aliased) return aliased
  }
  return undefined
}

/** Resolve a canvas/click id onto the current node after bound-hop collapse. */
export function findGraphVizNode(
  nodes: readonly GraphVizNode[],
  nodeId: GraphVisId,
): GraphVizNode | undefined {
  const direct = nodes.find((node) => node.id === nodeId)
  if (direct) return direct
  return nodes.find((node) => node.collapsedFromIds?.includes(nodeId))
}
