/**
 * An avatar and its npub are one person: docs/ResolverRules.md § One person.
 * Each author has one vote, and the latest of their two statements is it.
 */
import { describe, expect, it } from 'vitest'
import type { BindingFollow } from '../shared/wot-binding-follow'
import type { EventRecord } from '../storage/types'
import { executeAvatarKeyQuery } from './binding-query'
import { bindingRecord, HeapTrustHarness, ratingRecord, trustRecord } from './heap-test-harness'
import { executeTrustQuery, executeTrustQueryBatch } from './query'
import { RESOLVERS } from './resolver-suite'
import type { IBindingEvent } from './trust/types'
import type { TrustQuery, TrustQueryResult, TrustSubject, TrustValue } from './types'

const hex = (n: number): string => n.toString(16).padStart(64, '0')
const ME = hex(1)
const ANNA = hex(2)
const BOB = hex(3)
const CARL = hex(4)
const DORA = hex(5)
const FAKE = hex(6)
const ANNA_X = 'user:id:21'
const ANNA_X2 = 'user:id:22'
const FAR_X = 'user:id:23'
const FAR = hex(9)
const POST = 'post:id:99'

const at = (value: string): TrustSubject => ({ type: value.includes(':') ? 'i' : 'p', value })

let serial = 0
interface Said { v: TrustValue; t: number; delegate?: boolean; c?: string; until?: number }
function says(author: string, about: string, said: Said): EventRecord {
  serial += 1
  return {
    ...trustRecord(`e${serial}`, author, at(about), said.v, {
      createdAt: said.t,
      context: said.c ?? 'rate:information',
      ...(said.until !== undefined ? { activeUntil: said.until } : {}),
    }),
    delegated: said.v === 1 && said.delegate !== false,
  }
}

/** The bio names the key, and the key claims the avatar. */
function confirmed(harness: HeapTrustHarness, avatar: string, key: string): void {
  harness.trustGraph.setIdentityLink(avatar, key)
  harness.trustGraph.applyBinding(bindingRecord(key, avatar, key))
}

describe.each(RESOLVERS)('one person: $name', ({ create }) => {
  function world(statements: EventRecord[], setup?: (h: HeapTrustHarness) => void) {
    const harness = new HeapTrustHarness(statements, {}, create())
    if (setup) setup(harness)
    else confirmed(harness, ANNA_X, ANNA)
    const query = (about: string, extra: Partial<TrustQuery> = {}): TrustQuery => ({
      rootPubkey: ME,
      subject: at(about),
      now: 1_000,
      ...extra,
    })
    const ask = (about: string, extra?: Partial<TrustQuery>): TrustQueryResult =>
      executeTrustQuery(harness.graph, create(), query(about, extra), 1)
    return { harness, query, ask }
  }
  const show = (r: TrustQueryResult) => ({
    resolution: r.resolution,
    trust: r.trust,
    distrust: r.distrust,
    degree: r.degree,
  })
  const TRUSTED = { resolution: 'trusted', trust: 1, distrust: 0 }
  const DISTRUSTED = { resolution: 'distrusted', trust: 0, distrust: 1 }
  const NOTHING = { trust: 0, distrust: 0 }

  // `advice` is whether Anna's trust of FAR reaches the asker.
  const rows: Array<{
    name: string
    account?: Said
    key?: Said
    result: object
    advice: boolean
  }> = [
    { name: 'older account trust, newer key trust', account: { v: 1, t: 1 }, key: { v: 1, t: 2 }, result: TRUSTED, advice: true },
    { name: 'older account trust, newer key trust without delegate', account: { v: 1, t: 1 }, key: { v: 1, t: 2, delegate: false }, result: TRUSTED, advice: false },
    { name: 'older account trust, newer Neutral on the key', account: { v: 1, t: 1 }, key: { v: 0, t: 2 }, result: NOTHING, advice: false },
    { name: 'older account trust, newer key distrust', account: { v: 1, t: 1 }, key: { v: -1, t: 2 }, result: DISTRUSTED, advice: false },
    { name: 'older account distrust, newer key trust', account: { v: -1, t: 1 }, key: { v: 1, t: 2 }, result: TRUSTED, advice: true },
    { name: 'older key trust, newer account distrust', key: { v: 1, t: 1 }, account: { v: -1, t: 2 }, result: DISTRUSTED, advice: true },
    { name: 'older Neutral on the key, newer account trust', key: { v: 0, t: 1 }, account: { v: 1, t: 2 }, result: TRUSTED, advice: true },
    { name: 'older key distrust, newer account trust', key: { v: -1, t: 1 }, account: { v: 1, t: 2 }, result: TRUSTED, advice: false },
    { name: 'same second, the key wins', key: { v: -1, t: 5 }, account: { v: 1, t: 5 }, result: DISTRUSTED, advice: false },
    { name: 'only the key', key: { v: 1, t: 1 }, result: TRUSTED, advice: true },
    { name: 'only the key, distrusted', key: { v: -1, t: 1 }, result: DISTRUSTED, advice: false },
    { name: 'only the account', account: { v: 1, t: 1 }, result: TRUSTED, advice: true },
    { name: 'only the account, without delegate', account: { v: 1, t: 1, delegate: false }, result: TRUSTED, advice: false },
    { name: 'expired key distrust does not take part', account: { v: 1, t: 1 }, key: { v: -1, t: 2, until: 500 }, result: TRUSTED, advice: true },
  ]

  function pair(author: string, row: (typeof rows)[number]): EventRecord[] {
    return [
      ...(row.account ? [says(author, ANNA_X, row.account)] : []),
      ...(row.key ? [says(author, ANNA, row.key)] : []),
      says(ANNA, FAR_X, { v: 1, t: 1 }),
      says(ANNA, FAR, { v: 1, t: 1 }),
    ]
  }

  it.each(rows)('the asker: $name', (row) => {
    const { ask } = world(pair(ME, row))
    expect(ask(ANNA_X)).toMatchObject(row.result)
    expect(ask(FAR_X).resolution).toBe(row.advice ? 'trusted' : 'none')
    expect(ask(FAR).resolution).toBe(row.advice ? 'trusted' : 'none')
  })

  it.each(rows)('somebody the asker follows: $name', (row) => {
    const { ask } = world([says(ME, BOB, { v: 1, t: 1 }), ...pair(BOB, row)])
    expect(ask(ANNA_X)).toMatchObject(row.result)
    expect(ask(FAR_X).resolution).toBe(row.advice ? 'trusted' : 'none')
  })

  it('shows the current statement as the own one', () => {
    const { ask } = world([says(ME, ANNA_X, { v: 1, t: 1 }), says(ME, ANNA, { v: -1, t: 2 })])
    expect(ask(ANNA_X).direct).toMatchObject({ value: -1, createdAt: 2 })
    expect(ask(ANNA_X).statements).toHaveLength(1)
  })

  it('a deleted key statement brings the account statement back', () => {
    const { harness, ask } = world([says(ME, ANNA_X, { v: 1, t: 1 }), says(ME, ANNA, { v: -1, t: 2 })])
    const gone = { ...says(ME, ANNA, { v: 1, t: 3 }), v: '', delegated: false } as EventRecord
    harness.upsert(gone)
    expect(ask(ANNA_X)).toMatchObject(TRUSTED)
  })

  it('a question about the key reads key statements only', () => {
    const { ask } = world([says(ME, ANNA_X, { v: -1, t: 2 }), says(ME, ANNA, { v: 1, t: 1 })])
    expect(ask(ANNA)).toMatchObject(TRUSTED)
    expect(world([says(ME, ANNA_X, { v: 1, t: 2 })]).ask(ANNA).resolution).toBe('none')
  })

  it('counts one author once, and several authors together', () => {
    const { ask } = world([
      says(ME, BOB, { v: 1, t: 1 }),
      says(ME, CARL, { v: 1, t: 1 }),
      says(BOB, ANNA_X, { v: 1, t: 1 }),
      says(BOB, ANNA, { v: 1, t: 2 }),
      says(CARL, ANNA_X, { v: -1, t: 1 }),
    ])
    expect(show(ask(ANNA_X))).toEqual({ resolution: 'mixed', trust: 1, distrust: 1, degree: 2 })
  })

  it('two accounts of one key both read its statement', () => {
    const { ask } = world([says(ME, ANNA, { v: 1, t: 1 })], (h) => {
      confirmed(h, ANNA_X, ANNA)
      h.trustGraph.setIdentityLink(ANNA_X2, ANNA)
      h.trustGraph.applyBinding({ ...bindingRecord(ANNA, ANNA_X2, ANNA), id: 'x2' })
    })
    expect(show(ask(ANNA_X))).toEqual({ ...TRUSTED, degree: 1 })
    expect(show(ask(ANNA_X2))).toEqual({ ...TRUSTED, degree: 1 })
  })

  describe('which binding', () => {
    const claim = (author: string, key = ANNA, t = 1): IBindingEvent =>
      bindingRecord(author, ANNA_X, key, { createdAt: t })
    const none = (author: string, t = 1): IBindingEvent => ({ ...claim(author, '', t), v: '-1' })
    const network = [says(ME, BOB, { v: 1, t: 1 }), says(ME, CARL, { v: 1, t: 1 })]
    const ALL: BindingFollow[] = ['confirmed', 'own', 'network', 'bio']
    const cases: Array<[string, (h: HeapTrustHarness) => void, BindingFollow[]]> = [
      ['confirmed by both sides', (h) => confirmed(h, ANNA_X, ANNA), ALL],
      ['made by the asker', (h) => h.trustGraph.applyBinding(claim(ME)), ['own', 'network', 'bio']],
      ['made by the network', (h) => h.trustGraph.applyBinding(claim(BOB)), ['network', 'bio']],
      ['only in the bio', (h) => h.trustGraph.setIdentityLink(ANNA_X, ANNA), ['bio']],
      ['by a stranger', (h) => h.trustGraph.applyBinding(claim(DORA)), []],
      ['a tie', (h) => { h.trustGraph.applyBinding(claim(BOB)); h.trustGraph.applyBinding(claim(CARL, FAKE)) }, []],
      ['the asker says no key', (h) => { h.trustGraph.applyBinding(claim(BOB)); h.trustGraph.applyBinding(none(ME)) }, []],
    ]
    it.each(cases)('%s', (_name, setup, follows) => {
      const { harness, query, ask } = world([...network, says(ME, ANNA, { v: -1, t: 1 })], setup)
      for (const bindingFollow of ALL) {
        const joined = follows.includes(bindingFollow)
        expect([bindingFollow, show(ask(ANNA_X, { bindingFollow }))]).toEqual([
          bindingFollow,
          joined ? { ...DISTRUSTED, degree: 1 } : { resolution: 'none', ...NOTHING, degree: 0 },
        ])
        // The button writes to the key that the walk reads.
        expect(executeAvatarKeyQuery(harness.graph, create(), query(ANNA_X, { bindingFollow }), ANNA_X)).toBe(
          joined ? ANNA : undefined,
        )
      }
    })

    it.each([1, 2, 3])('a claim %i hops away joins the asker own newer key statement', (hops) => {
      const chain = [ME, BOB, CARL, DORA]
      const hopsOut = chain.slice(0, hops).map((from, i) => says(from, chain[i + 1]!, { v: 1, t: 1 }))
      const { ask } = world(
        [...hopsOut, says(ME, ANNA_X, { v: 1, t: 1 }), says(ME, ANNA, { v: -1, t: 2 })],
        (h) => h.trustGraph.applyBinding(claim(chain[hops]!)),
      )
      expect(show(ask(ANNA_X))).toEqual({ ...DISTRUSTED, degree: 1 })
      expect(ask(ANNA_X).direct).toMatchObject({ value: -1 })
    })

    it('a claim the walk never believes leaves the account answer', () => {
      const { ask } = world(
        [...network, says(ME, ANNA_X, { v: 1, t: 1 }), says(ME, FAKE, { v: -1, t: 2 })],
        (h) => h.trustGraph.applyBinding(claim(DORA, FAKE)),
      )
      expect(show(ask(ANNA_X))).toEqual({ ...TRUSTED, degree: 1 })
    })

    it('the circle hears statements about the key', () => {
      const { ask } = world(
        [...network, says(ME, ANNA_X, { v: 1, t: 1 }), says(BOB, ANNA, { v: -1, t: 2 }), says(CARL, ANNA_X, { v: -1, t: 2 })],
        (h) => h.trustGraph.applyBinding(claim(BOB)),
      )
      expect(ask(ANNA_X)).toMatchObject({ ...TRUSTED, circle: { trust: 0, distrust: 2, changed: 2, warning: true } })
    })
  })

  it('answers the same alone and in a batch', () => {
    const { harness, query, ask } = world([
      says(ME, BOB, { v: 1, t: 1 }),
      says(ME, CARL, { v: 1, t: 1 }),
      says(ME, ANNA_X, { v: 1, t: 1 }),
      says(BOB, ANNA, { v: -1, t: 1 }),
      says(CARL, ANNA, { v: -1, t: 1 }),
      says(DORA, ANNA_X2, { v: 1, t: 1 }), // Nobody reaches Dora, so this one keeps the walk going
      says(BOB, FAR_X, { v: -1, t: 1 }),
    ])
    const abouts = [ANNA_X, ANNA_X2, FAR_X]
    const batch = executeTrustQueryBatch(harness.graph, create(), abouts.map((about) => query(about)), 1)
    expect(batch.map(show)).toEqual(abouts.map((about) => show(ask(about))))
    expect(show(batch[0]!)).toEqual({ ...TRUSTED, degree: 1 })
  })

  it("somebody else's key trust without delegate does not close the account", () => {
    const { ask } = world([
      says(ME, BOB, { v: 1, t: 1 }),
      says(ME, CARL, { v: 1, t: 1 }),
      says(BOB, ANNA_X, { v: 1, t: 1 }),
      says(CARL, ANNA, { v: 1, t: 1, delegate: false }),
      says(ANNA, FAR, { v: 1, t: 1 }),
      says(FAR, FAR_X, { v: 1, t: 1 }),
    ])
    expect(show(ask(FAR_X))).toEqual({ ...TRUSTED, degree: 4 })
  })

  it('counts a distrust of the key once when it decides who is followed', () => {
    const friends = [BOB, CARL, DORA, FAKE]
    const { ask } = world([
      ...friends.map((friend) => says(ME, friend, { v: 1, t: 1 })),
      ...friends.slice(0, 3).map((friend) => says(friend, ANNA_X, { v: 1, t: 1 })),
      says(FAKE, ANNA, { v: -1, t: 1 }),
      says(ANNA, FAR_X, { v: 1, t: 1 }),
    ])
    expect(ask(FAR_X)).toMatchObject(TRUSTED) // 3 of 4 is 75%
  })

  describe('context', () => {
    const far = says(BOB, FAR_X, { v: 1, t: 1 })
    it('a specific Neutral closes a general trust', () => {
      const { ask } = world([says(ME, BOB, { v: 1, t: 1, c: '' }), says(ME, BOB, { v: 0, t: 2 }), far])
      expect(ask(FAR_X).resolution).toBe('none')
    })
    it('a specific trust stands over a newer general distrust', () => {
      const { ask } = world([says(ME, BOB, { v: 1, t: 1 }), says(ME, BOB, { v: -1, t: 2, c: '' }), far])
      expect(ask(FAR_X)).toMatchObject(TRUSTED)
    })
    it('a specific account statement stands over a newer general key statement', () => {
      const { ask } = world([says(ME, ANNA_X, { v: -1, t: 1 }), says(ME, ANNA, { v: 1, t: 2, c: '' })])
      expect(ask(ANNA_X)).toMatchObject(DISTRUSTED)
    })
  })

  describe('ratings', () => {
    const rate = (trusting: number, distrusting: number, followTrustThreshold?: number) => {
      const friends = Array.from({ length: trusting + distrusting }, (_, i) => hex(100 + i))
      const { harness } = world([
        ...friends.map((friend) => says(ME, friend, { v: 1, t: 1 })),
        ...friends.map((friend, i) => says(friend, BOB, { v: i < trusting ? 1 : -1, t: 1 })),
        ratingRecord('r', BOB, at(POST), 100),
      ])
      return harness.queryRating({
        rootPubkey: ME,
        subject: at(POST),
        now: 1_000,
        ...(followTrustThreshold !== undefined ? { followTrustThreshold } : {}),
      }).claimCount
    }
    it('count from the follow threshold and up', () => {
      expect(rate(1, 9)).toBe(0)
      expect(rate(2, 1)).toBe(0)
      expect(rate(3, 1)).toBe(1)
      expect(rate(2, 1, 60)).toBe(1)
    })
    describe('by somebody trusted without delegate', () => {
      const alone = { v: 1, t: 1, delegate: false } as const
      const authors = (statements: EventRecord[], format?: 'path') => {
        const result = world([
          ...statements,
          ratingRecord('ra', ANNA, at(POST), 80),
          ratingRecord('rb', BOB, at(POST), 20),
        ]).harness.queryRating({
          rootPubkey: ME,
          subject: at(POST),
          now: 1_000,
          ...(format ? { format } : {}),
        })
        return result.claims.map((claim) => claim.author).sort()
      }
      it('count, but not those of the people they trust', () => {
        expect(authors([says(ME, ANNA, alone), says(ANNA, BOB, { v: 1, t: 1 })])).toEqual([ANNA])
        expect(authors([says(ME, ANNA, alone)], 'path')).toEqual([ANNA])
        // The walk stops at Carl, so Bob is never reached
        expect(authors([says(ME, CARL, alone), says(CARL, BOB, { v: 1, t: 1 })])).toEqual([])
      })
      it('count once, next to somebody trusted with it', () => {
        expect(authors([says(ME, ANNA, alone), says(ME, BOB, { v: 1, t: 1 })])).toEqual([ANNA, BOB])
        expect(authors([says(ME, ANNA, alone), says(ME, ANNA_X, alone)])).toEqual([ANNA])
      })
      it('count when the trust is about the account', () => {
        expect(authors([says(ME, ANNA_X, alone), says(ANNA, BOB, { v: 1, t: 1 })])).toEqual([ANNA])
      })
      it('do not count below the follow threshold, or when the key is distrusted', () => {
        const friends = [says(ME, CARL, { v: 1, t: 1 }), says(ME, DORA, { v: 1, t: 1 })]
        expect(authors([...friends, says(CARL, ANNA, alone), says(DORA, ANNA, { v: -1, t: 1 })])).toEqual([])
        expect(authors([says(ME, ANNA_X, alone), says(ME, ANNA, { v: -1, t: 2 })])).toEqual([])
      })
      it('do not make their word about other people count', () => {
        const { ask } = world([says(ME, ANNA, alone), says(ANNA, FAR_X, { v: -1, t: 1 })])
        expect(ask(FAR_X).resolution).toBe('none')
      })
    })
    it('stop when the key of the rater is distrusted', () => {
      const rated = (statements: EventRecord[]) =>
        world([...statements, ratingRecord('r', ANNA, at(POST), 80)]).harness.queryRating({
          rootPubkey: ME,
          subject: at(POST),
          now: 1_000,
        }).claimCount
      expect(rated([says(ME, ANNA_X, { v: 1, t: 1 })])).toBe(1)
      expect(rated([says(ME, ANNA_X, { v: 1, t: 1 }), says(ME, ANNA, { v: -1, t: 2 })])).toBe(0)
    })
  })
})
