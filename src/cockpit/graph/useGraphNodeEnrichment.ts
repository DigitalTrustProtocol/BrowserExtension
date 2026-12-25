import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from 'react'
import type { XIdentityDisplay, XPostDisplay } from '../../shared/contracts'
import type { GraphVisId, TrustSubject } from '../../graph'
import { xIdentityDisplayHasChrome } from '../../identity/x-identity-display'
import {
  projectResolvedAvatars,
  hydrateGraphDataChrome,
  ingestNeighborhoodChrome,
  nodeNeedsXPostEnrichment,
  nodeNeedsXProfileEnrichment,
  postIdFromGraphNode,
  rootNeedsSignedInXProfile,
  subjectOfGraphNode,
  twitterIdFromGraphNode,
  type GraphChromeCaches,
  type GraphPubkeyProfileChrome,
} from './graph-display'
import {
  GRAPH_DISPLAY_BATCH,
  loadProfileDisplays,
  loadSignerAvatars,
  loadViewerXDisplay,
  loadXIdentityDisplays,
  loadXPostDisplays,
} from './graph-rpc'
import type { GraphVizData } from './types'

/**
 * Enriches graph nodes with display labels / pictures. Neighborhood RPC
 * chrome hydrates first; miss-path display RPCs and kind-0 stay as fallback
 * for unbound hops.
 */
export function useGraphNodeEnrichment(
  rawData: GraphVizData,
  setRawData: Dispatch<SetStateAction<GraphVizData>>,
  selectedId: GraphVisId | undefined,
  showUserIcons: boolean,
): {
  clearDisplayRequestCaches: () => void
  hydrateFromCache: (data: GraphVizData) => GraphVizData
  resolveSignerAvatars: (
    nodes: readonly { subject?: TrustSubject; isRoot?: boolean }[],
  ) => Promise<void>
  ingestNeighborhoodChromePayload: (payload: {
    identities?: Record<string, XIdentityDisplay>
    posts?: Record<string, XPostDisplay>
  }) => void
} {
  const xByTwitterId = useRef(new Map<string, XIdentityDisplay>())
  const xByPubkey = useRef(new Map<string, XIdentityDisplay>())
  const profileByPubkey = useRef(new Map<string, GraphPubkeyProfileChrome>())
  const postById = useRef(new Map<string, XPostDisplay>())
  const rootXDisplay = useRef<XIdentityDisplay | undefined>(undefined)
  const avatarsBySigner = useRef(new Map<string, string[]>())
  const signersAsked = useRef(new Set<string>())
  const youTwitterId = useRef<string | undefined>(undefined)

  const xDisplayInFlight = useRef(new Set<string>())
  const pubkeyXDisplayInFlight = useRef(new Set<string>())
  const pubkeyXTried = useRef(new Set<string>())
  const pubkeyProfileInFlight = useRef(new Set<string>())
  const pubkeyProfileTried = useRef(new Set<string>())
  const xPostInFlight = useRef(new Set<string>())
  const selectedEnrichmentRequests = useRef(new Set<GraphVisId>())
  const rootXProfileRequested = useRef(false)

  const snapshotCaches = useCallback((): GraphChromeCaches => {
    return {
      xByTwitterId: xByTwitterId.current,
      xByPubkey: xByPubkey.current,
      profileByPubkey: profileByPubkey.current,
      postById: postById.current,
      ...(rootXDisplay.current ? { rootXDisplay: rootXDisplay.current } : {}),
    }
  }, [])

  const ingestNeighborhoodChromePayload = useCallback(
    (payload: {
      identities?: Record<string, XIdentityDisplay>
      posts?: Record<string, XPostDisplay>
    }) => {
      ingestNeighborhoodChrome(
        {
          xByTwitterId: xByTwitterId.current,
          xByPubkey: xByPubkey.current,
          postById: postById.current,
        },
        payload,
      )
    },
    [],
  )

  const resolutionIndex = useCallback(() => {
    const youAvatar = youTwitterId.current
      ? `user:id:${youTwitterId.current}`
      : undefined
    return {
      avatarsBySigner: avatarsBySigner.current,
      ...(youAvatar ? { youAvatar } : {}),
    }
  }, [])

  const hydrateFromCache = useCallback(
    (data: GraphVizData): GraphVizData => {
      return projectResolvedAvatars(
        hydrateGraphDataChrome(data, snapshotCaches()),
        resolutionIndex(),
      )
    },
    [resolutionIndex, snapshotCaches],
  )

  /**
   * Ask which X users stand in for the keys on these nodes. Call it before
   * `hydrateFromCache`, so a key is never drawn and then swapped away.
   */
  const resolveSignerAvatars = useCallback(
    async (
      nodes: readonly { subject?: TrustSubject; isRoot?: boolean }[],
    ): Promise<void> => {
      const pubkeys = new Set<string>()
      for (const node of nodes) {
        if (node.subject?.type !== 'p') continue
        const pubkey = node.subject.value.toLowerCase()
        if (!signersAsked.current.has(pubkey)) pubkeys.add(pubkey)
      }
      if (pubkeys.size > 0) {
        const found = await loadSignerAvatars([...pubkeys]).catch(() => null)
        if (!found) return
        for (const pubkey of pubkeys) {
          signersAsked.current.add(pubkey)
          const avatars = found[pubkey]
          if (avatars) avatarsBySigner.current.set(pubkey, avatars)
        }
      }
      const root = nodes.find((node) => node.isRoot)
      if (root?.subject?.type !== 'p') return
      const you = avatarsBySigner.current.get(root.subject.value.toLowerCase())
      if (you?.[0]) youTwitterId.current ??= you[0].slice('user:id:'.length)
    },
    [],
  )

  const clearDisplayRequestCaches = useCallback(() => {
    xByTwitterId.current.clear()
    xByPubkey.current.clear()
    profileByPubkey.current.clear()
    postById.current.clear()
    rootXDisplay.current = undefined
    avatarsBySigner.current = new Map()
    signersAsked.current.clear()
    youTwitterId.current = undefined
    xDisplayInFlight.current.clear()
    pubkeyXDisplayInFlight.current.clear()
    pubkeyXTried.current.clear()
    pubkeyProfileInFlight.current.clear()
    pubkeyProfileTried.current.clear()
    xPostInFlight.current.clear()
    selectedEnrichmentRequests.current.clear()
    rootXProfileRequested.current = false
  }, [])

  useEffect(() => {
    const onMessage = (message: {
      type?: string
      twitterId?: string
    }) => {
      if (message?.type !== 'X_IDENTITY_UPDATED') return
      const twitterId = message.twitterId
      if (typeof twitterId === 'string' && /^\d{1,24}$/.test(twitterId)) {
        xByTwitterId.current.delete(twitterId)
        xDisplayInFlight.current.delete(twitterId)
        for (const [pubkey, display] of xByPubkey.current) {
          if (display.twitterId === twitterId) {
            xByPubkey.current.delete(pubkey)
            pubkeyXDisplayInFlight.current.delete(pubkey)
            pubkeyXTried.current.delete(pubkey)
          }
        }
        if (rootXDisplay.current?.twitterId === twitterId) {
          rootXDisplay.current = undefined
          rootXProfileRequested.current = false
        }
        selectedEnrichmentRequests.current.clear()
      } else {
        clearDisplayRequestCaches()
      }
      setRawData((current) => ({ ...current, nodes: current.nodes.slice() }))
    }
    chrome.runtime.onMessage.addListener(onMessage)
    return () => {
      chrome.runtime.onMessage.removeListener(onMessage)
    }
  }, [clearDisplayRequestCaches, setRawData])

  // Reattach cached chrome whenever nodes are recreated (expand / collapse).
  useEffect(() => {
    setRawData((current) => hydrateFromCache(current))
  }, [hydrateFromCache, rawData.nodes, setRawData])

  // Root "You" ← viewer X chrome (impersonated identity, else signed-in operator).
  useEffect(() => {
    const root = rawData.nodes.find((node) => node.isRoot)
    if (!root || rootXProfileRequested.current) return
    if (!rootNeedsSignedInXProfile(root) && !rootXDisplay.current) {
      rootXProfileRequested.current = true
      return
    }
    if (rootXDisplay.current && !rootNeedsSignedInXProfile(root)) {
      rootXProfileRequested.current = true
      return
    }
    rootXProfileRequested.current = true
    void loadViewerXDisplay()
      .then((display) => {
        if (display?.twitterId) youTwitterId.current = display.twitterId
        if (!display?.twitterId || !xIdentityDisplayHasChrome(display)) {
          rootXProfileRequested.current = false
          if (display?.twitterId) {
            setRawData((current) => hydrateFromCache(current))
          }
          return
        }
        rootXDisplay.current = display
        xByTwitterId.current.set(display.twitterId, display)
        setRawData((current) => hydrateFromCache(current))
      })
      .catch(() => {
        rootXProfileRequested.current = false
      })
  }, [hydrateFromCache, rawData.nodes, setRawData])

  // xPosts chrome for post nodes (headline / @author).
  useEffect(() => {
    const postIds = [
      ...new Set(
        rawData.nodes
          .map((node) => nodeNeedsXPostEnrichment(node))
          .filter((id): id is string => Boolean(id)),
      ),
    ]
      .filter(
        (id) => !postById.current.has(id) && !xPostInFlight.current.has(id),
      )
      .slice(0, GRAPH_DISPLAY_BATCH)

    if (postIds.length === 0) return
    for (const id of postIds) xPostInFlight.current.add(id)
    void loadXPostDisplays(postIds)
      .then((displays) => {
        for (const id of postIds) {
          xPostInFlight.current.delete(id)
          postById.current.set(id, displays[id] ?? {})
        }
        setRawData((current) => hydrateFromCache(current))
      })
      .catch(() => {
        for (const id of postIds) xPostInFlight.current.delete(id)
      })
  }, [hydrateFromCache, rawData.nodes, setRawData])

  useEffect(() => {
    if (!showUserIcons) return

    const twitterIds = [
      ...new Set(
        rawData.nodes
          .filter(
            (node) =>
              node.kind === 'twitter_id' &&
              (!node.picture || nodeNeedsXProfileEnrichment(node)),
          )
          .map((node) => twitterIdFromGraphNode(node))
          .filter((id): id is string => Boolean(id)),
      ),
    ]
      .filter(
        (id) =>
          !xByTwitterId.current.has(id) && !xDisplayInFlight.current.has(id),
      )
      .slice(0, GRAPH_DISPLAY_BATCH)

    if (twitterIds.length > 0) {
      for (const id of twitterIds) xDisplayInFlight.current.add(id)
      void loadXIdentityDisplays(twitterIds)
        .then((displays) => {
          for (const id of twitterIds) {
            xDisplayInFlight.current.delete(id)
            xByTwitterId.current.set(id, displays[id] ?? {})
          }
          setRawData((current) => hydrateFromCache(current))
        })
        .catch(() => {
          for (const id of twitterIds) xDisplayInFlight.current.delete(id)
        })
    }

    const pubkeys = rawData.nodes
      .filter((node) => node.kind === 'pubkey' && !node.isRoot && !node.picture)
      .map((node) => subjectOfGraphNode(node))
      .filter(
        (subject): subject is Extract<TrustSubject, { type: 'p' }> =>
          subject?.type === 'p' &&
          !profileByPubkey.current.has(subject.value) &&
          !pubkeyProfileTried.current.has(subject.value) &&
          !pubkeyProfileInFlight.current.has(subject.value),
      )
      .map((subject) => subject.value)
      .slice(0, GRAPH_DISPLAY_BATCH)

    if (pubkeys.length === 0) return
    for (const pubkey of pubkeys) pubkeyProfileInFlight.current.add(pubkey)
    void loadProfileDisplays(pubkeys)
      .then((profiles) => {
        for (const pubkey of pubkeys) {
          pubkeyProfileInFlight.current.delete(pubkey)
          pubkeyProfileTried.current.add(pubkey)
          const profile = profiles[pubkey]
          if (profile?.name || profile?.picture) {
            profileByPubkey.current.set(pubkey, profile)
          }
        }
        setRawData((current) => hydrateFromCache(current))
      })
      .catch(() => {
        for (const pubkey of pubkeys) {
          pubkeyProfileInFlight.current.delete(pubkey)
        }
      })
  }, [hydrateFromCache, rawData.nodes, setRawData, showUserIcons])

  useEffect(() => {
    if (showUserIcons) return
    const twitterIds = [
      ...new Set(
        rawData.nodes
          .map((node) => nodeNeedsXProfileEnrichment(node))
          .filter((id): id is string => Boolean(id)),
      ),
    ]
      .filter(
        (id) =>
          !xByTwitterId.current.has(id) && !xDisplayInFlight.current.has(id),
      )
      .slice(0, GRAPH_DISPLAY_BATCH)
    if (twitterIds.length === 0) return
    for (const id of twitterIds) xDisplayInFlight.current.add(id)
    void loadXIdentityDisplays(twitterIds)
      .then((displays) => {
        for (const id of twitterIds) {
          xDisplayInFlight.current.delete(id)
          xByTwitterId.current.set(id, displays[id] ?? {})
        }
        setRawData((current) => hydrateFromCache(current))
      })
      .catch(() => {
        for (const id of twitterIds) xDisplayInFlight.current.delete(id)
      })
  }, [hydrateFromCache, rawData.nodes, setRawData, showUserIcons])

  useEffect(() => {
    if (!selectedId) return
    const node = rawData.nodes.find((entry) => entry.id === selectedId)
    if (!node) return
    if (
      !node.picture ||
      nodeNeedsXProfileEnrichment(node) ||
      nodeNeedsXPostEnrichment(node) ||
      rootNeedsSignedInXProfile(node)
    ) {
      setRawData((current) => hydrateFromCache(current))
    }
    if (
      node.picture &&
      !nodeNeedsXProfileEnrichment(node) &&
      !nodeNeedsXPostEnrichment(node) &&
      !rootNeedsSignedInXProfile(node)
    ) {
      return
    }
    if (selectedEnrichmentRequests.current.has(selectedId)) return

    const postId = postIdFromGraphNode(node)
    if (postId && node.kind === 'post') {
      selectedEnrichmentRequests.current.add(selectedId)
      void loadXPostDisplays([postId])
        .then((displays) => {
          const display = displays[postId]
          if (!display) {
            selectedEnrichmentRequests.current.delete(selectedId)
            return
          }
          postById.current.set(postId, display)
          setRawData((current) => hydrateFromCache(current))
        })
        .catch(() => {
          selectedEnrichmentRequests.current.delete(selectedId)
        })
      return
    }

    const twitterId = twitterIdFromGraphNode(node)
    if (twitterId) {
      selectedEnrichmentRequests.current.add(selectedId)
      void loadXIdentityDisplays([twitterId])
        .then((displays) => {
          const display = displays[twitterId]
          if (!display) {
            selectedEnrichmentRequests.current.delete(selectedId)
            return
          }
          xByTwitterId.current.set(twitterId, display)
          setRawData((current) => hydrateFromCache(current))
        })
        .catch(() => {
          selectedEnrichmentRequests.current.delete(selectedId)
        })
      return
    }

    if (node.isRoot && rootNeedsSignedInXProfile(node)) {
      selectedEnrichmentRequests.current.add(selectedId)
      void loadViewerXDisplay()
        .then((display) => {
          if (display?.twitterId) youTwitterId.current = display.twitterId
          if (!display?.twitterId || !xIdentityDisplayHasChrome(display)) {
            selectedEnrichmentRequests.current.delete(selectedId)
            if (display?.twitterId) {
              setRawData((current) => hydrateFromCache(current))
            }
            return
          }
          rootXDisplay.current = display
          xByTwitterId.current.set(display.twitterId, display)
          setRawData((current) => hydrateFromCache(current))
        })
        .catch(() => {
          selectedEnrichmentRequests.current.delete(selectedId)
        })
      return
    }

    const subject = subjectOfGraphNode(node)
    if (subject?.type !== 'p' || node.isRoot) return
    selectedEnrichmentRequests.current.add(selectedId)
    void loadProfileDisplays([subject.value])
      .then((profiles) => {
        const profile = profiles[subject.value]
        if (!profile) {
          selectedEnrichmentRequests.current.delete(selectedId)
          return
        }
        profileByPubkey.current.set(subject.value, profile)
        setRawData((current) => hydrateFromCache(current))
      })
      .catch(() => {
        selectedEnrichmentRequests.current.delete(selectedId)
      })
  }, [hydrateFromCache, rawData.nodes, selectedId, setRawData])

  return {
    clearDisplayRequestCaches,
    hydrateFromCache,
    resolveSignerAvatars,
    ingestNeighborhoodChromePayload,
  }
}
