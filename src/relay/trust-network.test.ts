import { describe, expect, it } from 'vitest'
import { awaitedKeys, walkTrustNetwork } from './trust-network'

const id = (letter: string) => letter.repeat(64)
const [root, a, b, c, d, e] = ['f', 'a', 'b', 'c', 'd', 'e'].map(id) as [
  string, string, string, string, string, string,
]

function walk(
  trust: Record<string, string[]>,
  limits: Partial<Parameters<typeof walkTrustNetwork>[1]> = {},
  claims: Record<string, number> = {},
) {
  return walkTrustNetwork(
    [root],
    { maxDepth: 4, maxTotalAuthors: 100, maxEvents: 100, ...limits },
    {
      trustedBy: (author) => trust[author] ?? [],
      claimsBy: (author) => claims[author] ?? 0,
    },
  )
}

describe('walkTrustNetwork', () => {
  it('puts the nearest first, and among them those most people trust', () => {
    const network = walk({
      [root]: [a, b],
      [a]: [root, b, c, d],
      [b]: [d],
      [d]: [e],
    })
    expect(network.levels).toEqual([[root], [a, b], [d, c], [e]])
    expect(network).toMatchObject({ peopleFound: 5, reasons: [] })
  })

  it('never leaves out someone the user trusts directly', () => {
    const network = walk(
      { [root]: [a, b, c], [a]: [d] },
      { maxTotalAuthors: 1, maxEvents: 1 },
      { [root]: 3, [a]: 1 },
    )
    expect(network.authors).toEqual([root, a, b, c])
    expect(network).toMatchObject({ peopleFound: 4, reasons: ['maxTotalAuthors'] })
  })

  it('stops at the claims limit and goes no farther out', () => {
    const network = walk(
      { [root]: [a], [a]: [b, c], [b]: [d] },
      { maxEvents: 10 },
      { [root]: 1, [a]: 2, [b]: 7 },
    )
    expect(network.authors).toEqual([root, a, b])
    expect(network).toMatchObject({ claims: 10, peopleFound: 3, reasons: ['maxEvents'] })
  })

  it('tells who is one step beyond the depth, the best known first', () => {
    const network = walk({ [root]: [a, b], [a]: [b, c, d], [b]: [d], [d]: [e] }, { maxDepth: 1 })
    expect(network.authors).toEqual([root, a, b])
    expect(network).toMatchObject({ peopleFound: 2, reasons: ['maxDepth'], beyond: [d, c] })
    expect(walk({ [root]: [a] }).beyond).toEqual([])
  })

  it('has nobody beyond the depth once a limit is reached', () => {
    const trust = { [root]: [a, b], [a]: [c, d] }
    expect(walk(trust, { maxDepth: 1, maxTotalAuthors: 3 }).beyond).toEqual([c])
    expect(walk(trust, { maxDepth: 1, maxTotalAuthors: 2 }).beyond).toEqual([])
    expect(walk(trust, { maxDepth: 1, maxEvents: 5 }, { [a]: 5 }).beyond).toEqual([])
  })

  it('asks a key for its account once, whatever the reason', () => {
    expect(awaitedKeys({ unconfirmed: [a, b], beyond: [b, c] })).toEqual([a, b, c])
  })
})
