/**
 * Which extra relays to read, from the relay lists of the people in the
 * frontier. An author who writes to one of the user's own relays is already
 * covered, so nobody else's relay is contacted for them.
 */

export const MAX_AUTHOR_RELAYS = 8
export const RELAYS_PER_AUTHOR = 2

export interface AuthorRelay {
  relayUrl: string
  authors: string[]
}

export function planAuthorRelays(
  writeRelays: ReadonlyMap<string, readonly string[]>,
  ownRelays: readonly string[],
): AuthorRelay[] {
  const own = new Set(ownRelays)
  const uncovered = [...writeRelays]
    .filter(([, relays]) => relays.length > 0 && !relays.some((url) => own.has(url)))
    .sort(([left], [right]) => left.localeCompare(right))
  const listed = new Map<string, number>()
  for (const [, relays] of uncovered) {
    for (const url of relays) listed.set(url, (listed.get(url) ?? 0) + 1)
  }
  // Relays shared by most authors first, so few sockets cover many people.
  const ranked = [...listed]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([url]) => url)
  const left = new Map(uncovered.map(([author]) => [author, RELAYS_PER_AUTHOR]))
  const plan: AuthorRelay[] = []
  for (const relayUrl of ranked) {
    if (plan.length >= MAX_AUTHOR_RELAYS) break
    const authors = uncovered
      .filter(([author, relays]) => left.get(author)! > 0 && relays.includes(relayUrl))
      .map(([author]) => author)
    if (authors.length === 0) continue
    for (const author of authors) left.set(author, left.get(author)! - 1)
    plan.push({ relayUrl, authors })
  }
  return plan
}
