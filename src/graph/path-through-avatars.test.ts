/**
 * Path format when the walk hops through avatars: the trust edges point at the
 * avatar and the next statements come from its signer, so both are on the path.
 */
import { describe, expect, it } from 'vitest'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-37911'
import { HeapTrustHarness, trustRecord } from './heap-test-harness'
import { executeTrustQuery } from './query'
import { stepResolver } from './trust'
import type { IBindingEvent } from './trust/types'
import type { TrustSubject, TrustValue } from './types'

const hex = (n: number): string => n.toString(16).padStart(64, '0')

const ROOT = hex(1)
const ALICE = hex(2)
const BOB = hex(3)
const CAROL = hex(4)
const ALICE_X = 'user:id:21'
const BOB_X = 'user:id:22'
const TARGET = 'user:id:23'

const NAMES = new Map([
  [ROOT, 'root'],
  [ALICE, 'alice'],
  [BOB, 'bob'],
  [CAROL, 'carol'],
  [ALICE_X, 'aliceX'],
  [BOB_X, 'bobX'],
  [TARGET, 'target'],
])

type Statement = [from: string, to: string, value: TrustValue]

/** ALICE and BOB each confirm their own X user. */
function path(statements: readonly Statement[]) {
  const harness = new HeapTrustHarness(
    statements.map(([from, to, value], index) => {
      const subject: TrustSubject = {
        type: to.startsWith('user:id:') ? 'i' : 'p',
        value: to,
      }
      return trustRecord(`s${index}`, from, subject, value)
    }),
  )
  for (const [signer, avatar, at] of [
    [ALICE, ALICE_X, 2],
    [BOB, BOB_X, 3],
  ] as const) {
    const binding: IBindingEvent = {
      id: `${at}`.padStart(64, 'b'),
      pubkey: signer,
      created_at: at,
      kind: BINDING_STATEMENT_KIND,
      addressKey: `${BINDING_STATEMENT_KIND}:${signer}:${avatar}`,
      i: avatar,
      s: 'x.com',
      p: signer,
    }
    harness.trustGraph.setIdentityLink(avatar, signer)
    harness.trustGraph.applyBinding(binding)
  }
  const result = executeTrustQuery(
    harness.graph,
    stepResolver,
    {
      rootPubkey: ROOT,
      subject: { type: 'i', value: TARGET },
      now: 10,
      format: 'path',
    },
    1,
  )
  const view = result.pathView ?? { nodes: [], edges: [] }
  const name = new Map(
    view.nodes.map((node) => [
      node.id,
      NAMES.get(node.subject?.value ?? '') ?? '?',
    ]),
  )
  return {
    degree: result.degree,
    edges: view.edges
      .map((edge) => `${name.get(edge.from)}>${name.get(edge.to)}`)
      .sort(),
  }
}

describe('path through avatars', () => {
  it('reaches the asker when every hop is an avatar', () => {
    expect(
      path([
        [ROOT, ALICE_X, 1],
        [ALICE, BOB_X, 1],
        [BOB, TARGET, 1],
      ]),
    ).toEqual({
      degree: 3,
      edges: ['alice>bobX', 'bob>target', 'root>aliceX'],
    })
  })

  it('shows both ways in when the key and its avatar are trusted', () => {
    expect(
      path([
        [ROOT, ALICE, 1],
        [ROOT, ALICE_X, 1],
        [ALICE, TARGET, 1],
      ]).edges,
    ).toEqual(['alice>target', 'root>alice', 'root>aliceX'])
  })

  it('leaves out an avatar met later than its key', () => {
    // CAROL trusts ALICE_X one degree after ROOT already trusted ALICE's key.
    expect(
      path([
        [ROOT, ALICE, 1],
        [ROOT, CAROL, 1],
        [CAROL, ALICE_X, 1],
        [ALICE, BOB, 1],
        [BOB, TARGET, 1],
      ]).edges,
    ).toEqual(['alice>bob', 'bob>target', 'root>alice'])
  })

  it('leaves out an avatar that is not trusted enough to hop through', () => {
    expect(
      path([
        [ROOT, ALICE, 1],
        [ROOT, ALICE_X, -1],
        [ALICE, TARGET, 1],
      ]).edges,
    ).toEqual(['alice>target', 'root>alice'])
  })
})
