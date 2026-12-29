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
}

export interface TrustNetworkSource {
  /** Pubkeys this author trusts and delegates to. */
  trustedBy(author: string): Iterable<string>
  /** Claims this author has made that are known here. */
  claimsBy(author: string): number
}

const PUBKEY_HEX = /^[0-9a-f]{64}$/

/**
 * The people the roots reach through positive trust, nearest first. Within the
 * same distance, those trusted by most people one step nearer come first, and
 * the pubkey settles the rest, so the same claims always give the same network.
 */
export function walkTrustNetwork(
  roots: readonly string[],
  limits: TrustNetworkLimits,
  source: TrustNetworkSource,
): TrustNetwork {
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

  for (let depth = 0; current.length > 0; depth += 1) {
    const trusters = new Map<string, number>()
    for (const author of current) {
      for (const pubkey of source.trustedBy(author)) {
        if (included.has(pubkey)) continue
        trusters.set(pubkey, (trusters.get(pubkey) ?? 0) + 1)
      }
    }
    if (trusters.size === 0) break
    if (depth >= limits.maxDepth) {
      reasons.push('maxDepth')
      break
    }
    peopleFound += trusters.size
    const ranked = [...trusters]
      .sort(
        ([left, leftCount], [right, rightCount]) =>
          rightCount - leftCount || (left < right ? -1 : 1),
      )
      .map(([pubkey]) => pubkey)
    const next: string[] = []
    for (const pubkey of ranked) {
      if (depth > 0) {
        if (people >= limits.maxTotalAuthors) reasons.push('maxTotalAuthors')
        else if (claims >= limits.maxEvents) reasons.push('maxEvents')
        if (reasons.length > 0) break
      }
      next.push(pubkey)
      included.add(pubkey)
      people += 1
      claims += source.claimsBy(pubkey)
    }
    if (next.length > 0) levels.push(next)
    // Everyone further on is farther away than those just left out.
    if (reasons.length > 0) break
    current = next
  }
  return { levels, authors: levels.flat(), claims, peopleFound, reasons }
}
