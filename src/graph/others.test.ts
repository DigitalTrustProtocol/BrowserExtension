/**
 * What others said about a subject, nearest first, also when the user answered it.
 */
import { describe, expect, it } from 'vitest'
import { bindingRecord, HeapTrustHarness, ratingRecord, trustRecord } from './heap-test-harness'
import { executeOthersQuery } from './others'
import { stepResolver } from './trust'
import type { TrustSubject, TrustValue } from './types'

const hex = (n: number): string => n.toString(16).padStart(64, '0')

const ROOT = hex(1)
const [A, B, C, D] = [hex(2), hex(3), hex(4), hex(5)]
const [FAR, FAR2, FARTHER, STRANGER] = [hex(6), hex(7), hex(8), hex(9)]
const POST: TrustSubject = { type: 'i', value: 'post:id:77' }
const ACCOUNT: TrustSubject = { type: 'i', value: 'user:id:50' }

const p = (value: string): TrustSubject => ({ type: 'p', value })
let ids = 0
const trust = (from: string, to: TrustSubject, value: TrustValue = 1, at = 1, content = '') =>
  trustRecord(`t${(ids += 1)}`, from, to, value, { createdAt: at, content })
const rate = (from: string, score: number, content = '', at = 1) =>
  ratingRecord(`r${(ids += 1)}`, from, POST, score, { createdAt: at, content })

/** ROOT trusts A to D. A and B trust FAR, only A trusts FAR2. FAR trusts FARTHER. */
const NETWORK = () => [
  ...[A, B, C, D].map((friend) => trust(ROOT, p(friend))),
  trust(A, p(FAR)),
  trust(B, p(FAR)),
  trust(A, p(FAR2)),
  trust(FAR, p(FARTHER)),
]

type Statement = ReturnType<typeof trust>

function ask(
  statements: readonly Statement[],
  options: { subject?: TrustSubject; limit?: number; notesOnly?: boolean; harness?: HeapTrustHarness } = {},
) {
  const heap = options.harness ?? new HeapTrustHarness()
  for (const statement of [...NETWORK(), ...statements]) heap.upsert(statement)
  const subject = options.subject ?? POST
  return executeOthersQuery(
    heap.graph,
    stepResolver,
    { rootPubkey: ROOT, subject, ...(subject === POST ? { context: '' } : {}), now: 1_000 },
    { limit: options.limit ?? 3, notesOnly: options.notesOnly ?? true },
  )
}
const who = (result: ReturnType<typeof ask>) =>
  result.others.map((other) => [other.author, other.distance])

describe('what others said', () => {
  it('is the same before and after the own answer', () => {
    const others = [rate(A, 20, 'from A', 5), rate(FAR, 80, 'from FAR', 9)]
    const before = ask(others)
    expect(who(before)).toEqual([[A, 1], [FAR, 2]])
    expect(ask([...others, rate(ROOT, 100, 'mine', 10)])).toEqual(before)
    expect(before.others[0]).toMatchObject({ score: 20, content: 'from A', createdAt: 5 })
  })

  it('has the newest first among those the user trusts directly', () => {
    const result = ask([
      rate(A, 20, 'old', 1),
      rate(B, 20, 'newest', 9),
      rate(C, 20, 'new', 5),
      rate(D, 20, 'older', 3),
      rate(FAR, 20, 'far, but the newest of all', 50),
    ])
    expect(who(result)).toEqual([[B, 1], [C, 1], [D, 1]])
    expect(result.more).toBe(true)
  })

  it('has those whom most people trust first, further out', () => {
    const result = ask([rate(FAR2, 20, 'one friend trusts me', 9), rate(FAR, 20, 'two do', 1)])
    expect(who(result)).toEqual([[FAR, 2], [FAR2, 2]])
    expect(result.more).toBe(false)
  })

  it('goes further out only until there are enough', () => {
    const near = [rate(A, 20, 'a'), rate(FAR, 20, 'b')]
    expect(who(ask([...near, rate(FARTHER, 20, 'c')]))).toEqual([[A, 1], [FAR, 2], [FARTHER, 3]])
    expect(who(ask([...near, rate(FARTHER, 20, 'c')], { limit: 1 }))).toEqual([[A, 1]])
  })

  it('leaves out those without a note, with a very long one, and strangers', () => {
    const result = ask([
      rate(A, 20),
      rate(B, 20, ' \n '),
      rate(C, 20, 'x'.repeat(145)),
      rate(D, 20, 'x'.repeat(144)),
      rate(STRANGER, 20, 'nobody trusts me'),
    ])
    expect(who(result)).toEqual([[D, 1]])
  })

  it('has everybody for the panel, whatever they wrote', () => {
    const result = ask([rate(A, 20), rate(C, 20, 'x'.repeat(500)), rate(ROOT, 100, 'mine')], {
      notesOnly: false,
      limit: 50,
    })
    expect(new Set(result.others.map((other) => other.author))).toEqual(new Set([A, C]))
  })

  it('does not hear people the user distrusts', () => {
    expect(ask([trust(ROOT, p(A), -1, 5), rate(A, 20, 'a')]).others).toEqual([])
  })

  it('does not search when nobody wrote a note', () => {
    ask([rate(A, 20), rate(ROOT, 100, 'mine')])
    expect(stepResolver.degree).toBe(0)
    ask([rate(A, 20, 'near'), rate(B, 20, 'near'), rate(C, 20, 'near'), rate(FARTHER, 20, 'far')])
    expect(stepResolver.degree).toBe(2)
  })

  it('works for an account, and leaves out what it says about itself', () => {
    const heap = new HeapTrustHarness()
    heap.graph.applyBinding(bindingRecord(FAR2, ACCOUNT.value, FAR2))
    const result = ask(
      [
        trust(A, ACCOUNT, -1, 5, 'sold in June'),
        trust(ROOT, ACCOUNT, 1, 6, 'mine'),
        trust(FAR2, ACCOUNT, 1, 7, 'I am great'),
      ],
      { subject: ACCOUNT, harness: heap },
    )
    expect(who(result)).toEqual([[A, 1]])
    expect(result.others[0]).toMatchObject({ value: -1, content: 'sold in June' })
  })

  it('reads an account and its key as one person', () => {
    const heap = new HeapTrustHarness()
    const key = hex(60)
    heap.graph.applyBinding(bindingRecord(B, ACCOUNT.value, key))
    const result = ask(
      [
        // The later one about the key counts, and it has no note.
        trust(A, ACCOUNT, 1, 5, 'about the account'),
        trust(A, p(key), -1, 6),
        trust(C, p(key), -1, 7, 'about the key'),
      ],
      { subject: ACCOUNT, harness: heap },
    )
    expect(who(result)).toEqual([[C, 1]])
  })

  it('does not change the score', () => {
    const heap = new HeapTrustHarness()
    for (const statement of [...NETWORK(), rate(A, 20, 'a'), rate(ROOT, 100)]) heap.upsert(statement)
    const query = { rootPubkey: ROOT, subject: POST, now: 1_000 }
    const before = heap.queryRating(query)
    executeOthersQuery(heap.graph, stepResolver, { ...query, context: '' }, { limit: 3, notesOnly: true })
    expect(heap.queryRating(query)).toEqual(before)
    expect(before.claimCount).toBe(1)
  })
})
