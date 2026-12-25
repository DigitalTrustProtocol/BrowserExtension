/**
 * On a subject you answered yourself, the people you trust directly are asked
 * too, and nobody further out. The warning rule is docs/trust-warnings.md.
 */
import { describe, expect, it } from 'vitest'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-32011'
import { HeapTrustHarness, trustRecord } from './heap-test-harness'
import { executeTrustQuery, executeTrustQueryBatch } from './query'
import { stepResolver } from './trust'
import type { TrustQueryResult, TrustSubject, TrustValue } from './types'

const hex = (n: number): string => n.toString(16).padStart(64, '0')

const ROOT = hex(1)
const A = hex(2)
const B = hex(3)
const C = hex(4)
const FAR = hex(5)
const FAR2 = hex(6)
const SUBJECT = 'user:id:50'
const OTHER = 'user:id:51'

type Row = [from: string, to: string, value: TrustValue, at: number]

const subjectOf = (id: string): TrustSubject => ({
  type: id.startsWith('user:id:') ? 'i' : 'p',
  value: id,
})

function harness(rows: readonly Row[]): HeapTrustHarness {
  return new HeapTrustHarness(
    rows.map(([from, to, value, at], index) =>
      trustRecord(`s${index}`, from, subjectOf(to), value, { createdAt: at }),
    ),
  )
}

const query = (id = SUBJECT) => ({
  rootPubkey: ROOT,
  subject: subjectOf(id),
  now: 1_000,
})

function ask(rows: readonly Row[]): TrustQueryResult {
  return executeTrustQuery(harness(rows).graph, stepResolver, query(), 1)
}

const FRIENDS: Row[] = [
  [ROOT, A, 1, 1],
  [ROOT, B, 1, 1],
  [ROOT, C, 1, 1],
]

describe('what the people you trust say', () => {
  it('leaves your own answer as the score', () => {
    const result = ask([
      ...FRIENDS,
      [ROOT, SUBJECT, 1, 100],
      [A, SUBJECT, -1, 200],
      [B, SUBJECT, -1, 200],
    ])
    expect(result).toMatchObject({
      resolution: 'trusted',
      trust: 1,
      distrust: 0,
      degree: 1,
    })
    expect(result.statements).toHaveLength(1)
    expect(result.circle).toEqual({
      trust: 0,
      distrust: 2,
      resolution: 'distrusted',
      changed: 2,
      warning: true,
    })
  })

  it('never counts degree 2', () => {
    const result = ask([
      [ROOT, A, 1, 1],
      [A, FAR, 1, 1],
      [A, FAR2, 1, 1],
      [ROOT, SUBJECT, 1, 100],
      [FAR, SUBJECT, -1, 200],
      [FAR2, SUBJECT, -1, 200],
    ])
    expect(result.circle).toMatchObject({ trust: 0, distrust: 0, warning: false })
  })

  it('is absent when you have no trust or distrust of your own', () => {
    expect(ask([...FRIENDS, [A, SUBJECT, -1, 200]]).circle).toBeUndefined()
    expect(
      ask([...FRIENDS, [ROOT, SUBJECT, 0, 100], [A, SUBJECT, -1, 200]]).circle,
    ).toBeUndefined()
  })

  it.each<[string, Row[], boolean]>([
    ['two who changed', [[A, SUBJECT, -1, 200], [B, SUBJECT, -1, 200]], true],
    ['only one who changed', [[A, SUBJECT, -1, 200]], false],
    ['both already said so before you', [[A, SUBJECT, -1, 50], [B, SUBJECT, -1, 50]], false],
    ['neutral is no opinion', [[A, SUBJECT, 0, 200], [B, SUBJECT, 0, 200]], false],
  ])('warns only when it should: %s', (_name, rows, warning) => {
    expect(
      ask([...FRIENDS, [ROOT, SUBJECT, 1, 100], ...rows]).circle?.warning,
    ).toBe(warning)
  })

  it('needs them to outnumber those who agree with you', () => {
    const rows: Row[] = [
      ...FRIENDS,
      [ROOT, FAR, 1, 1],
      [ROOT, SUBJECT, 1, 100],
      [A, SUBJECT, -1, 200],
      [B, SUBJECT, -1, 200],
      [C, SUBJECT, 1, 50],
    ]
    expect(ask(rows).circle?.warning).toBe(true)
    expect(ask([...rows, [FAR, SUBJECT, 1, 50]]).circle?.warning).toBe(false)
  })

  it('works the other way when you distrust', () => {
    expect(
      ask([
        ...FRIENDS,
        [ROOT, SUBJECT, -1, 100],
        [A, SUBJECT, 1, 200],
        [B, SUBJECT, 1, 200],
      ]).circle,
    ).toMatchObject({ resolution: 'trusted', changed: 2, warning: true })
  })

  it('clears when you state it again', () => {
    expect(
      ask([
        ...FRIENDS,
        [ROOT, SUBJECT, 1, 300],
        [A, SUBJECT, -1, 200],
        [B, SUBJECT, -1, 200],
      ]).circle,
    ).toMatchObject({ distrust: 2, changed: 0, warning: false })
  })

  it('hears a trusted X user through its key once, and not the subject itself', () => {
    const heap = harness([
      [ROOT, 'user:id:60', 1, 1],
      [ROOT, A, 1, 1],
      [ROOT, SUBJECT, 1, 100],
      [A, SUBJECT, -1, 200],
      [B, SUBJECT, 1, 200],
    ])
    // A stands behind user 60, B behind the subject.
    for (const [signer, avatar] of [
      [A, 'user:id:60'],
      [B, SUBJECT],
    ] as const) {
      heap.trustGraph.setIdentityLink(avatar, signer)
      heap.trustGraph.applyBinding({
        id: `b${signer.slice(-1)}`.padStart(64, '0'),
        pubkey: signer,
        created_at: 2,
        kind: BINDING_STATEMENT_KIND,
        addressKey: `${BINDING_STATEMENT_KIND}:${signer}:${avatar}`,
        i: avatar,
        s: 'x.com',
        p: signer,
      })
    }
    expect(
      executeTrustQuery(heap.graph, stepResolver, query(), 1).circle,
    ).toMatchObject({ trust: 0, distrust: 1 })
  })

  it('gives the same answer in a batch, and leaves the others alone', () => {
    const heap = harness([
      ...FRIENDS,
      [ROOT, SUBJECT, 1, 100],
      [A, SUBJECT, -1, 200],
      [B, SUBJECT, -1, 200],
      [A, FAR, 1, 1],
      [FAR, OTHER, 1, 1],
    ])
    const [mine, other] = executeTrustQueryBatch(
      heap.graph,
      stepResolver,
      [query(), query(OTHER)],
      1,
    )
    expect(mine!.circle).toMatchObject({ distrust: 2, warning: true })
    expect(other).toMatchObject({ resolution: 'trusted', degree: 3 })
    expect(other!.circle).toBeUndefined()
  })
})
