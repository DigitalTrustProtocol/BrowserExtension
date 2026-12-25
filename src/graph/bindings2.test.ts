/**
 * Bindings slot table against docs/binding-resolution.md. Each scenario in
 * that document is one test. Claims are recorded through `addNode`, the way
 * the walk records a visited author, so author dedupe is covered too.
 */
import { describe, expect, it } from 'vitest'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-32011'
import { Bindings } from './trust/Bindings'
import { Graph } from './trust/Graph'
import type { IBindingEvent } from './trust/types'

function hex(n: number): string {
  return n.toString(16).padStart(64, '0')
}

function avatar(n: number): string {
  return `user:id:${n}`
}

function bindEvent(author: string, avatarId: string, npub: string, at: number): IBindingEvent {
  return {
    id: at.toString(16).padStart(64, 'a'),
    pubkey: author,
    created_at: at,
    kind: BINDING_STATEMENT_KIND,
    addressKey: `${BINDING_STATEMENT_KIND}:${author}:${avatarId}`,
    i: avatarId,
    s: 'x.com',
    p: npub,
  }
}

/** One fresh author (`hex(author)`) asserts avatar ↔ npub, visited at `degree`. */
function claim(
  graph: Graph,
  bindings: Bindings,
  author: number,
  avatarId: string,
  npub: string,
  degree: number,
): void {
  graph.addNode(avatarId, 'i')
  graph.addNode(npub, 'p')
  const pubkey = hex(author)
  expect(graph.applyBinding(bindEvent(pubkey, avatarId, npub, author))).toBe(true)
  bindings.addNode(graph.getNode(pubkey)!.index, degree)
}

function claims(
  graph: Graph,
  bindings: Bindings,
  count: number,
  avatarId: string,
  npub: string,
  degree: number,
  start: number,
): number {
  for (let n = 0; n < count; n++) {
    claim(graph, bindings, start + n, avatarId, npub, degree)
  }
  return start + count
}

/** The npub's own kind 32011 for this avatar, visited at `degree`. */
function selfBind(
  graph: Graph,
  bindings: Bindings,
  npubNumber: number,
  avatarId: string,
  degree: number,
): void {
  claim(graph, bindings, npubNumber, avatarId, hex(npubNumber), degree)
}

function index(graph: Graph, id: string): number {
  return graph.getNode(id)!.index
}

function tally(graph: Graph, bindings: Bindings, avatarId: string): Record<string, number> {
  const rows: Record<string, number> = {}
  for (const link of bindings.claims(index(graph, avatarId))) {
    rows[graph.nodesList[link.pIndex]!.id] = link.votedCount
  }
  return rows
}

describe('binding-resolution scenarios', () => {
  it('1. two avatars, one strong npub: each avatar keeps its own tally', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const [i1, i2, p1, p2] = [avatar(1), avatar(2), hex(1), hex(2)]
    let author = 100
    author = claims(graph, bindings, 4, i1, p1, 1, author)
    author = claims(graph, bindings, 2, i1, p2, 1, author)
    author = claims(graph, bindings, 2, i2, p1, 1, author)
    claims(graph, bindings, 1, i2, p2, 1, author)

    expect(bindings.findSigner(index(graph, i1))?.pIndex).toBe(index(graph, p1))
    expect(bindings.findSigner(index(graph, i2))?.pIndex).toBe(index(graph, p1))
    expect(tally(graph, bindings, i1)).toEqual({ [p1]: 4, [p2]: 2 })
    expect(tally(graph, bindings, i2)).toEqual({ [p1]: 2, [p2]: 1 })

    const p1Avatars = bindings.recordedAvatars(index(graph, p1)).map((link) => link.iIndex)
    expect(p1Avatars.sort()).toEqual([index(graph, i1), index(graph, i2)].sort())
    expect(bindings.recordedAvatars(index(graph, p2))).toEqual([])
    // p2 ↔ i2 stays stored with its vote. i2's own tally is what beats it.
    const kept = bindings.recorded(index(graph, i2)).find((link) => link.pIndex === index(graph, p2))
    expect(kept?.votedCount).toBe(1)
  })

  it('2. two avatars, two npubs: neither result reads the other tally', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const [i1, i2, p1, p2] = [avatar(1), avatar(2), hex(1), hex(2)]
    let author = 100
    author = claims(graph, bindings, 4, i1, p1, 1, author)
    author = claims(graph, bindings, 2, i1, p2, 1, author)
    author = claims(graph, bindings, 2, i2, p1, 1, author)
    claims(graph, bindings, 5, i2, p2, 1, author)

    expect(bindings.findSigner(index(graph, i1))?.pIndex).toBe(index(graph, p1))
    expect(bindings.findSigner(index(graph, i2))?.pIndex).toBe(index(graph, p2))
    expect(bindings.recordedAvatars(index(graph, p1)).map((l) => l.iIndex)).toEqual([index(graph, i1)])
    expect(bindings.recordedAvatars(index(graph, p2)).map((l) => l.iIndex)).toEqual([index(graph, i2)])
  })

  it('3. a tie at the nearest degree names no npub and still shows both rows', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const [i1, p1, p2] = [avatar(1), hex(1), hex(2)]
    let author = 100
    author = claims(graph, bindings, 2, i1, p1, 1, author)
    claims(graph, bindings, 2, i1, p2, 1, author)

    expect(bindings.findSigner(index(graph, i1))).toBeUndefined()
    expect(tally(graph, bindings, i1)).toEqual({ [p1]: 2, [p2]: 2 })
    expect(bindings.recordedAvatars(index(graph, p1))).toEqual([])
  })

  it('4. degree 0 beats a larger later tally, and does not block that npub elsewhere', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const [i1, i2, p1, p2] = [avatar(1), avatar(2), hex(1), hex(2)]
    let author = 100
    author = claims(graph, bindings, 1, i1, p1, 0, author)
    author = claims(graph, bindings, 8, i1, p2, 2, author)
    claims(graph, bindings, 8, i2, p1, 2, author)

    expect(bindings.findSigner(index(graph, i1))?.pIndex).toBe(index(graph, p1))
    expect(tally(graph, bindings, i1)).toEqual({ [p1]: 1 })
    const farther = bindings.recorded(index(graph, i1)).find((l) => l.pIndex === index(graph, p2))
    expect(farther).toMatchObject({ degree: 2, external: 8, votedCount: 0 })

    expect(bindings.findSigner(index(graph, i2))?.pIndex).toBe(index(graph, p1))
    expect(tally(graph, bindings, i2)).toEqual({ [p1]: 8 })
  })

  it('5. a later claim for a new npub is stored and does not vote', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const [i1, p1, p2] = [avatar(1), hex(1), hex(2)]
    let author = 100
    author = claims(graph, bindings, 1, i1, p1, 0, author)
    claims(graph, bindings, 1, i1, p2, 1, author)

    expect(bindings.findSigner(index(graph, i1))?.pIndex).toBe(index(graph, p1))
    expect(tally(graph, bindings, i1)).toEqual({ [p1]: 1 })
    expect(bindings.recorded(index(graph, i1))).toHaveLength(2)
  })

  it('6. several authors at one degree record on one row', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const [i1, p1] = [avatar(1), hex(1)]
    claims(graph, bindings, 2, i1, p1, 1, 100)

    const link = bindings.findSigner(index(graph, i1))
    expect(link?.pIndex).toBe(index(graph, p1))
    expect(link).toMatchObject({ degree: 1, external: 2, self: 0, votedCount: 2 })
    expect(link?.authorIndexes).toHaveLength(2)
    expect(bindings.recorded(index(graph, i1))).toHaveLength(1)
  })

  it('7. verified identity link answers before any row is read', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const [i1, i2, p1, p2, p9] = [avatar(1), avatar(2), hex(1), hex(2), hex(9)]
    graph.setIdentityLink(i1, p9)
    graph.addNode(i1, 'i')
    graph.addNode(p9, 'p')
    expect(graph.applyBinding(bindEvent(p9, i1, p9, 1))).toBe(true)
    let author = 100
    author = claims(graph, bindings, 1, i1, p1, 0, author)
    author = claims(graph, bindings, 4, i1, p2, 1, author)
    claims(graph, bindings, 2, i2, p9, 1, author)

    const winner = bindings.findSigner(index(graph, i1))
    expect(winner?.pIndex).toBe(index(graph, p9))
    expect(winner?.verified).toBe(true)
    expect(bindings.claims(index(graph, i1))).toEqual([])
    // Other avatars still use their own slots, and p9 can win one by tally.
    expect(bindings.findSigner(index(graph, i2))?.pIndex).toBe(index(graph, p9))
    expect(bindings.recordedAvatars(index(graph, p9)).map((l) => l.iIndex).sort()).toEqual(
      [index(graph, i1), index(graph, i2)].sort(),
    )
  })

  describe('8. a self-bind is one claim at its own degree', () => {
    it('does not break a tie at a nearer degree', () => {
      const graph = new Graph()
      const bindings = new Bindings(graph)
      const [i1, p1, p2] = [avatar(1), hex(1), hex(2)]
      let author = 100
      author = claims(graph, bindings, 1, i1, p1, 1, author)
      claims(graph, bindings, 1, i1, p2, 1, author)
      expect(bindings.findSigner(index(graph, i1))).toBeUndefined()

      selfBind(graph, bindings, 1, i1, 2)

      expect(bindings.findSigner(index(graph, i1))).toBeUndefined()
      expect(tally(graph, bindings, i1)).toEqual({ [p1]: 1, [p2]: 1 })
    })

    it("cannot cancel the asker's own claim or a nearer one", () => {
      for (const degree of [0, 1]) {
        const graph = new Graph()
        const bindings = new Bindings(graph)
        const [i1, p1] = [avatar(1), hex(1)]
        claim(graph, bindings, 100, i1, p1, degree)
        selfBind(graph, bindings, 2, i1, 3)

        expect(bindings.findSigner(index(graph, i1))?.pIndex).toBe(index(graph, p1))
        expect(tally(graph, bindings, i1)).toEqual({ [p1]: 1 })
      }
    })

    it('is stored without a vote when a nearer claim exists', () => {
      const graph = new Graph()
      const bindings = new Bindings(graph)
      const [i1, p1, p2] = [avatar(1), hex(1), hex(2)]
      claims(graph, bindings, 3, i1, p1, 1, 100)
      selfBind(graph, bindings, 2, i1, 2)

      expect(bindings.findSigner(index(graph, i1))?.pIndex).toBe(index(graph, p1))
      expect(tally(graph, bindings, i1)).toEqual({ [p1]: 3 })
      const row = bindings.recorded(index(graph, i1)).find((l) => l.pIndex === index(graph, p2))
      expect(row).toMatchObject({ degree: 2, external: 0, self: 1, votedCount: 0 })
    })

    it('a farther external claim adds nothing', () => {
      const graph = new Graph()
      const bindings = new Bindings(graph)
      const [i1, p1, p2] = [avatar(1), hex(1), hex(2)]
      let author = 100
      author = claims(graph, bindings, 1, i1, p1, 1, author)
      claims(graph, bindings, 1, i1, p2, 2, author)

      expect(bindings.findSigner(index(graph, i1))?.pIndex).toBe(index(graph, p1))
      expect(tally(graph, bindings, i1)).toEqual({ [p1]: 1 })
    })

    it('a self-bind that is the only claim uses the ordinary rule at its degree', () => {
      const graph = new Graph()
      const bindings = new Bindings(graph)
      const [i1, p1] = [avatar(1), hex(1)]
      selfBind(graph, bindings, 1, i1, 2)

      const link = bindings.findSigner(index(graph, i1))
      expect(link?.pIndex).toBe(index(graph, p1))
      expect(link).toMatchObject({ degree: 2, self: 1, votedCount: 1 })
    })

    it('a self-bind plus an external at the same degree is two votes', () => {
      const graph = new Graph()
      const bindings = new Bindings(graph)
      const [i1, p1, p2] = [avatar(1), hex(1), hex(2)]
      let author = 100
      author = claims(graph, bindings, 1, i1, p1, 1, author)
      claims(graph, bindings, 1, i1, p2, 1, author)
      selfBind(graph, bindings, 1, i1, 1)

      expect(bindings.findSigner(index(graph, i1))?.pIndex).toBe(index(graph, p1))
      expect(tally(graph, bindings, i1)).toEqual({ [p1]: 2, [p2]: 1 })
    })
  })
})

describe('recording', () => {
  it('records an author once, even when the walk reaches the signer twice', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const [i1, p1] = [avatar(1), hex(1)]
    claim(graph, bindings, 100, i1, p1, 1)
    const author = index(graph, hex(100))

    expect(bindings.addNode(author, 1)).toBe(false)
    expect(bindings.addNode(author, 2)).toBe(false)
    expect(bindings.findSigner(index(graph, i1))).toMatchObject({ external: 1, votedCount: 1 })
  })

  it('records every binding on one author at its degree', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const author = hex(50)
    const [first, second, npub] = [avatar(1), avatar(2), hex(1)]
    graph.addNode(first, 'i')
    graph.addNode(second, 'i')
    expect(graph.applyBinding(bindEvent(author, first, npub, 1))).toBe(true)
    expect(graph.applyBinding(bindEvent(author, second, npub, 2))).toBe(true)
    bindings.addNode(graph.getNode(author)!.index, 0)

    expect(bindings.findSigner(index(graph, first))).toMatchObject({ pIndex: index(graph, npub), degree: 0 })
    expect(bindings.findSigner(index(graph, second))).toMatchObject({ pIndex: index(graph, npub), degree: 0 })
  })

  it('reports the avatar a claim named', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const named: number[] = []
    bindings.onClaim = (iIndex) => named.push(iIndex)
    const [i1, i2, p1] = [avatar(1), avatar(2), hex(1)]
    claim(graph, bindings, 100, i1, p1, 1)
    claim(graph, bindings, 101, i2, p1, 1)
    claim(graph, bindings, 102, i2, p1, 2) // farther external: stored, no vote, no wake

    expect(named).toEqual([index(graph, i1), index(graph, i2)])
  })

  it('skips an unbind and an avatar with no node', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const author = hex(50)
    graph.addNode(avatar(1), 'i')
    graph.applyBinding(bindEvent(author, avatar(1), hex(1), 1))
    graph.applyBinding(bindEvent(author, avatar(1), '', 2))
    bindings.add(bindEvent(author, avatar(2), hex(1), 3), 0)
    bindings.addNode(graph.getNode(author)!.index, 0)

    expect(bindings.recorded(index(graph, avatar(1)))).toEqual([])
    expect(graph.getNode(avatar(2))).toBeNull()
  })

  it('lets a nearer author own the row when claims arrive out of walk order', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const [i1, p1] = [avatar(1), hex(1)]
    claim(graph, bindings, 100, i1, p1, 2)
    claim(graph, bindings, 101, i1, p1, 0)

    expect(bindings.findSigner(index(graph, i1))).toMatchObject({ degree: 0, external: 1, votedCount: 1 })
  })
})

describe('identity link', () => {
  it('lets any claim beat a key that only the bio names', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const avatarId = avatar(1)
    const linked = hex(9)
    const other = hex(2)
    graph.setIdentityLink(avatarId, linked)
    claims(graph, bindings, 1, avatarId, other, 3, 10)

    const avatarIndex = index(graph, avatarId)
    const winner = bindings.findSigner(avatarIndex)
    expect(winner?.pIndex).toBe(index(graph, other))
    expect(winner?.verified).toBe(false)
    expect(graph.identityLinkFor(avatarIndex)).toBe(linked)
    expect(graph.iToP.has(avatarId)).toBe(false)
    expect(graph.getNode(avatarId)?.type).toBe('i')
    expect(bindings.claims(avatarIndex).map((link) => link.pIndex)).toEqual([index(graph, other)])
  })

  it('names the bio key when nobody claims the avatar, and leaves a tie a tie', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const [quiet, split, linked] = [avatar(1), avatar(2), hex(9)]
    for (const id of [quiet, split]) {
      graph.addNode(id, 'i')
      graph.setIdentityLink(id, linked)
    }
    claim(graph, bindings, 100, split, hex(1), 1)
    claim(graph, bindings, 101, split, hex(2), 1)

    expect(bindings.findSigner(index(graph, quiet))?.pIndex).toBe(index(graph, linked))
    expect(bindings.findSigner(index(graph, split))).toBeUndefined()
  })

  it('accepts evidence down to the follow level and no further', () => {
    const levels = ['confirmed', 'own', 'network', 'bio'] as const
    const accepted = (setup: (graph: Graph, bindings: Bindings) => void) => {
      const graph = new Graph()
      const bindings = new Bindings(graph)
      graph.addNode(avatar(1), 'i')
      setup(graph, bindings)
      return levels.filter((level) => bindings.signerFor(index(graph, avatar(1)), level))
    }
    const linked = hex(9)
    expect(
      accepted((graph) => {
        graph.setIdentityLink(avatar(1), linked)
        graph.applyBinding(bindEvent(linked, avatar(1), linked, 1))
      }),
    ).toEqual(['confirmed', 'own', 'network', 'bio'])
    expect(
      accepted((graph, bindings) => claim(graph, bindings, 100, avatar(1), linked, 0)),
    ).toEqual(['own', 'network', 'bio'])
    expect(
      accepted((graph, bindings) => claim(graph, bindings, 100, avatar(1), linked, 1)),
    ).toEqual(['network', 'bio'])
    expect(accepted((graph) => graph.setIdentityLink(avatar(1), linked))).toEqual(['bio'])
  })

  it('names the signer with a strictly higher count at the nearest degree', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const avatarId = avatar(1)
    const near = hex(1)
    const far = hex(2)
    let author = 500
    author = claims(graph, bindings, 2, avatarId, near, 1, author)
    author = claims(graph, bindings, 1, avatarId, far, 1, author)
    claims(graph, bindings, 9, avatarId, far, 3, author)

    const avatarIndex = index(graph, avatarId)
    expect(graph.identityLinkFor(avatarIndex)).toBe('')
    expect(bindings.findSigner(avatarIndex)?.pIndex).toBe(index(graph, near))
    expect(bindings.findSigner(avatarIndex)?.verified).toBe(false)
    expect(tally(graph, bindings, avatarId)).toEqual({ [near]: 2, [far]: 1 })
  })

  it('verifies the identity-link signer and ignores other claims', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const avatarId = avatar(1)
    const linked = hex(9)
    const other = hex(2)
    graph.setIdentityLink(avatarId, linked)
    graph.addNode(avatarId, 'i')
    graph.addNode(linked, 'p')
    expect(graph.applyBinding(bindEvent(linked, avatarId, linked, 1))).toBe(true)
    claims(graph, bindings, 4, avatarId, other, 1, 20)

    const avatarIndex = index(graph, avatarId)
    expect(bindings.recorded(avatarIndex)).toHaveLength(1)
    const winner = bindings.findSigner(avatarIndex)
    expect(winner?.pIndex).toBe(index(graph, linked))
    expect(winner?.verified).toBe(true)
    expect(bindings.identityVerified(avatarIndex)).toBe(true)
    expect(bindings.claims(avatarIndex)).toEqual([])
  })

  it('clears the identity link and falls back to the tally', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const avatarId = avatar(1)
    const linked = hex(9)
    const other = hex(2)
    graph.setIdentityLink(avatarId, linked)
    graph.setIdentityLink(avatarId, '')
    claims(graph, bindings, 1, avatarId, other, 1, 1)

    const avatarIndex = index(graph, avatarId)
    expect(graph.identityLinkFor(avatarIndex)).toBe('')
    expect(graph.identityLinks.has(avatarId)).toBe(false)
    expect(bindings.findSigner(avatarIndex)?.pIndex).toBe(index(graph, other))
    expect(bindings.findSigner(avatarIndex)?.verified).toBe(false)
  })
})
