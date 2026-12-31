export interface TrustNetworkLimits {
  /** Hops from the roots. */
  maxDepth: number
  /** People besides the roots. Those the roots trust directly always count in. */
  maxTotalAuthors: number
  /** Claims the people in the network have made. */
  maxEvents: number
}

export type TrustNetworkLimit = 'maxDepth' | 'maxTotalAuthors' | 'maxEvents'

export interface TrustNetwork {
  /** The roots, then the people one hop away, then two, and so on. */
  levels: string[][]
  /** All levels in one list, nearest first. */
  authors: string[]
  /** Claims made by `authors`. */
  claims: number
  /** People found besides the roots. More than are in `authors` when a limit is reached. */
  peopleFound: number
  /** Limits that left people out. */
  reasons: TrustNetworkLimit[]
  /**
   * Keys that the bio of a trusted account names and that have not claimed it,
   * nearest first. A bio alone puts nobody in the network; their claim does.
   */
  unconfirmed: string[]
  /**
   * People one step beyond `maxDepth`, as many as the limits have room for. The
   * network judges them, but nobody asks what they say. See `awaitedKeys`.
   */
  beyond: string[]
}

/**
 * Keys that are asked for one thing only: which X account is theirs. Without that answer
 * what the network says about a key does not show on the account.
 */
export function awaitedKeys(network: Pick<TrustNetwork, 'unconfirmed' | 'beyond'>): string[] {
  return [...new Set([...network.unconfirmed, ...network.beyond])]
}

export interface TrustNetworkSource {
  /** Pubkeys this author trusts and delegates to. */
  trustedBy(author: string): Iterable<string>
  /** Claims this author has made that are known here. */
  claimsBy(author: string): number
  /** This author is in the network: what they say about keys counts from now on. */
  meet?(author: string, depth: number): void
  /** Keys of accounts trusted earlier, named by those met since the last call. */
  woken?(): string[]
}

const PUBKEY_HEX = /^[0-9a-f]{64}$/

/**
 * The people the roots reach through positive trust, nearest first. Within the
 * same distance, those trusted by most people one step nearer come first, and
 * the pubkey settles the rest, so the same claims always give the same network.
 * An account whose key becomes known only farther out joins there.
 */
export function walkTrustNetwork(
  roots: readonly string[],
  limits: TrustNetworkLimits,
  source: TrustNetworkSource,
): Omit<TrustNetwork, 'unconfirmed'> {
  const reasons: TrustNetworkLimit[] = []
  let current = [
    ...new Set(roots.map((root) => root.trim().toLowerCase())),
  ]
    .filter((root) => PUBKEY_HEX.test(root))
    .sort()
  const levels = [current]
  const included = new Set(current)
  let claims = 0
  for (const root of current) claims += source.claimsBy(root)
  let people = 0
  let peopleFound = 0
  let beyond: string[] = []

  const isFull = (): TrustNetworkLimit | undefined =>
    people >= limits.maxTotalAuthors
      ? 'maxTotalAuthors'
      : claims >= limits.maxEvents
        ? 'maxEvents'
        : undefined
  const include = (pubkey: string, level: string[]) => {
    level.push(pubkey)
    included.add(pubkey)
    people += 1
    claims += source.claimsBy(pubkey)
  }

  for (let depth = 0; current.length > 0; depth += 1) {
    // Those met here can name the key of an account trusted before, and that
    // person can name the next one.
    for (let met = 0; met < current.length; ) {
      for (; met < current.length; met += 1) source.meet?.(current[met]!, depth)
      for (const pubkey of source.woken?.() ?? []) {
        if (included.has(pubkey)) continue
        peopleFound += 1
        const full = depth > 1 ? isFull() : undefined
        if (full) reasons.push(full)
        else include(pubkey, current)
      }
    }
    if (reasons.length > 0) break
    const trusters = new Map<string, number>()
    for (const author of current) {
      for (const pubkey of source.trustedBy(author)) {
        if (included.has(pubkey)) continue
        trusters.set(pubkey, (trusters.get(pubkey) ?? 0) + 1)
      }
    }
    if (trusters.size === 0) break
    const ranked = [...trusters]
      .sort(
        ([left, leftCount], [right, rightCount]) =>
          rightCount - leftCount || (left < right ? -1 : 1),
      )
      .map(([pubkey]) => pubkey)
    if (depth >= limits.maxDepth) {
      reasons.push('maxDepth')
      beyond = isFull() ? [] : ranked.slice(0, limits.maxTotalAuthors - people)
      break
    }
    peopleFound += trusters.size
    const next: string[] = []
    for (const pubkey of ranked) {
      if (depth > 0) {
        const full = isFull()
        if (full) {
          reasons.push(full)
          break
        }
      }
      include(pubkey, next)
    }
    if (next.length > 0) levels.push(next)
    // Everyone further on is farther away than those just left out.
    if (reasons.length > 0) break
    current = next
  }
  return {
    levels,
    authors: levels.flat(),
    claims,
    peopleFound,
    reasons: [...new Set(reasons)],
    beyond,
  }
}
