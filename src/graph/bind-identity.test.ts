import { describe, expect, it } from 'vitest'
import { HeapTrustHarness, trustRecord } from './heap-test-harness'
import { stepResolver } from './trust'
import { Graph } from './trust/Graph'
import type { ITrustEvent } from './trust/types'
import { TRUST_STATEMENT_KIND } from '../lib/nostr/kind-37909'
import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-37910'
import { RATING_STATEMENT_KIND } from '../lib/nostr/kind-37914'
import type { TrustSubject, TrustValue } from './types'

const ROOT = 'root'
const NEVE_PK = 'neve'
const ARCHIVE_PK = 'archive'

function iUser(twitterId: string): TrustSubject {
  return { type: 'i', value: `user:id:${twitterId}` }
}

function stmt(
  eventId: string,
  author: string,
  subject: TrustSubject,
  value: TrustValue,
) {
  return trustRecord(eventId, author, subject, value, { context: 'rate:information' })
}

function boundGraph(records: ReturnType<typeof stmt>[]) {
  const graph = new Graph()
  graph.bindIdentity('user:id:16224', NEVE_PK)
  graph.bindIdentity('user:id:999', ARCHIVE_PK)
  for (const record of records) graph.applyTrustEvent(record)
  return graph
}

describe('Graph i↔p identity map', () => {
  it('converts an i-node to a p-node in place (same index)', () => {
    const graph = new Graph()
    const record = stmt('e1', ROOT, iUser('16224'), 1)
    expect(graph.applyTrustEvent(record)).toBe(true)
    const before = graph.getNode('user:id:16224')
    expect(before?.type).toBe('i')
    const index = before!.index
    graph.bindIdentity('user:id:16224', NEVE_PK)
    const after = graph.getNode(NEVE_PK)
    expect(after?.index).toBe(index)
    expect(after?.type).toBe('p')
    expect(after?.id).toBe(NEVE_PK)
    expect(graph.getNode('user:id:16224')?.index).toBe(index)
    expect(graph.iToP.get('user:id:16224')).toBe(NEVE_PK)
    expect(graph.pToI.get(NEVE_PK)?.has('user:id:16224')).toBe(true)
  })

  it('does not treat a bound user:id edge as a signer hop', () => {
    const heap = boundGraph([
      stmt('root-neve', ROOT, iUser('16224'), 1),
      stmt('neve-archive', NEVE_PK, iUser('999'), 1),
    ])
    const scores = stepResolver.resolve(ROOT, ARCHIVE_PK, {
      graph: heap,
      format: 'path',
      followTrustThreshold: 1,
      now: 10,
      trustContext: 'rate:information',
      scoreContext: 'rate:information',
      kind: TRUST_STATEMENT_KIND,
    })
    const hit = scores.find((row) => row.subject === ARCHIVE_PK)
    expect(hit?.connected || (hit?.count ?? 0) > 0).toBe(false)
  })

  it('does not walk a distrusted user:id as a trusted hop', () => {
    const harness = new HeapTrustHarness()
    harness.bindIdentity('user:id:16224', NEVE_PK)
    harness.bindIdentity('user:id:999', ARCHIVE_PK)
    harness.upsert(stmt('root-neve', ROOT, iUser('16224'), -1))
    harness.upsert(stmt('neve-archive', NEVE_PK, iUser('999'), 1))
    const archive = harness.query({
      rootPubkey: ROOT,
      subject: iUser('999'),
      context: 'rate:information',
      now: 10,
      format: 'path',
    })
    expect(archive.connected).toBe(false)
    const neveDirect = harness.query({
      rootPubkey: ROOT,
      subject: iUser('16224'),
      context: 'rate:information',
      now: 10,
      format: 'path',
    })
    expect(neveDirect.direct).toMatchObject({ value: -1 })
    expect(neveDirect.resolution).toBe('distrusted')
  })

  it('moves user:id edges onto the new pubkey when rebound', () => {
    const harness = new HeapTrustHarness()
    harness.bindIdentity('user:id:1', 'alpha')
    harness.upsert(stmt('root-x', ROOT, iUser('1'), 1))
    harness.upsert(stmt('root-alpha', ROOT, { type: 'p', value: 'alpha' }, 1))
    harness.bindIdentity('user:id:1', 'beta')

    const alpha = harness.query({
      rootPubkey: ROOT,
      subject: { type: 'p', value: 'alpha' },
      context: 'rate:information',
      now: 10,
    })
    const rebound = harness.query({
      rootPubkey: ROOT,
      subject: iUser('1'),
      context: 'rate:information',
      now: 10,
    })
    expect(alpha.statements.map((row) => row.eventId)).toEqual(['root-alpha'])
    expect(alpha.direct).toMatchObject({ value: 1, eventId: 'root-alpha' })
    expect(rebound.direct).toMatchObject({ value: 1, eventId: 'root-x' })
    expect(harness.trustGraph.pToI.get('alpha')?.has('user:id:1')).toBeFalsy()

    harness.upsert(
      trustRecord('root-x-down', ROOT, iUser('1'), -1, {
        context: 'rate:information',
        createdAt: 2,
      }),
    )
    const alphaAfter = harness.query({
      rootPubkey: ROOT,
      subject: { type: 'p', value: 'alpha' },
      context: 'rate:information',
      now: 10,
    })
    const betaAfter = harness.query({
      rootPubkey: ROOT,
      subject: iUser('1'),
      context: 'rate:information',
      now: 10,
    })
    expect(alphaAfter.direct).toMatchObject({ value: 1, eventId: 'root-alpha' })
    expect(betaAfter.direct).toMatchObject({ value: -1, eventId: 'root-x-down' })
  })

  it('does not walk past Neve when your signer +1 and bound identity −1 share her node', () => {
    const harness = new HeapTrustHarness()
    harness.bindIdentity('user:id:16224', NEVE_PK)
    harness.bindIdentity('user:id:999', ARCHIVE_PK)
    harness.upsert(stmt('root-neve-p', ROOT, { type: 'p', value: NEVE_PK }, 1))
    harness.upsert(stmt('root-neve', ROOT, iUser('16224'), -1))
    harness.upsert(stmt('neve-archive', NEVE_PK, iUser('999'), 1))
    expect(
      harness.trustGraph.edgesList.some(
        (edge) =>
          edge?.id === 'root-neve-p' &&
          edge.p === NEVE_PK &&
          edge.v === '1',
      ),
    ).toBe(true)
    const neve = harness.query({
      rootPubkey: ROOT,
      subject: iUser('16224'),
      context: 'rate:information',
      now: 10,
      format: 'path',
    })
    expect(neve.trust).toBe(0)
    expect(neve.distrust).toBe(1)
    expect(neve.subjectRole).toBe('avatar')
    const archive = harness.query({
      rootPubkey: ROOT,
      subject: iUser('999'),
      context: 'rate:information',
      now: 10,
      format: 'path',
    })
    expect(archive.connected).toBe(true)
    expect(archive.trust).toBe(1)
    expect(archive.degree).toBe(2)
  })

  it('queries bound own user:id as disconnected when nobody issued onto You', () => {
    const harness = new HeapTrustHarness()
    harness.bindIdentity('user:id:1', ROOT)
    harness.upsert(stmt('root-neve', ROOT, iUser('16224'), 1))
    const self = harness.query({
      rootPubkey: ROOT,
      subject: iUser('1'),
      context: 'rate:information',
      now: 10,
    })
    expect(self.connected).toBe(false)
    expect(self.resolution).toBe('none')
    expect(self.statements).toEqual([])
    expect(self.direct).toBeUndefined()
  })

  describe('two X accounts of one key', () => {
    const own = (value: TrustValue, id: string, createdAt: number, twitterId: string) =>
      trustRecord(id, 'friend', iUser(twitterId), value, {
        context: 'rate:information',
        createdAt,
      })
    const linked = (records: ReturnType<typeof own>[]) => {
      const harness = new HeapTrustHarness()
      harness.upsert(stmt('root-friend', ROOT, { type: 'p', value: 'friend' }, 1))
      harness.bindIdentity('user:id:1', ROOT)
      harness.bindIdentity('user:id:2', ROOT)
      for (const record of records) harness.upsert(record)
      return (twitterId: string) =>
        harness.query({
          rootPubkey: ROOT,
          subject: iUser(twitterId),
          context: 'rate:information',
          now: 10,
        }).resolution
    }

    it('keep their own trust', () => {
      const see = linked([own(1, 'one', 1, '1'), own(-1, 'two', 1, '2')])
      expect([see('1'), see('2')]).toEqual(['trusted', 'distrusted'])
    })

    it('taking back trust in one keeps the trust in the other', () => {
      const back = { ...own(1, 'two-back', 5, '2'), v: '', delegated: false }
      const see = linked([own(1, 'one', 1, '1'), own(1, 'two', 1, '2'), back])
      expect([see('1'), see('2')]).toEqual(['trusted', 'none'])
    })
  })

  it('stores kind 37914 on the heap without creating hops', () => {
    const graph = new Graph()
    const rating = stmt('r', ROOT, iUser('16224'), 1)
    rating.kind = RATING_STATEMENT_KIND
    rating.v = ''
    rating.score = '80'
    rating.addressKey = rating.addressKey.replace(
      `${AVATAR_TRUST_KIND}:`,
      `${RATING_STATEMENT_KIND}:`,
    )
    expect(graph.applyTrustEvent(rating)).toBe(true)
    expect(graph.edgesList.some((edge) => edge?.kind === RATING_STATEMENT_KIND)).toBe(
      true,
    )
    expect(graph.out(ROOT, { now: 10, context: 'rate:information' })).toEqual([])
    expect(TRUST_STATEMENT_KIND).toBe(37909)
  })

  it('keeps 37909 and 37914 in separate heap slots', () => {
    const graph = new Graph()
    const trust = stmt('t', ROOT, iUser('16224'), 1)
    const rating = stmt('r', ROOT, iUser('16224'), 1)
    rating.kind = RATING_STATEMENT_KIND
    rating.v = ''
    rating.score = '80'
    rating.addressKey = rating.addressKey.replace(
      `${AVATAR_TRUST_KIND}:`,
      `${RATING_STATEMENT_KIND}:`,
    )
    expect(graph.applyTrustEvent(trust)).toBe(true)
    expect(graph.applyTrustEvent(rating)).toBe(true)
    expect(
      graph.edgesList.filter((edge) => edge?.kind === AVATAR_TRUST_KIND),
    ).toHaveLength(1)
    expect(
      graph.edgesList.filter((edge) => edge?.kind === RATING_STATEMENT_KIND),
    ).toHaveLength(1)
    expect(graph.out(ROOT, { now: 10, context: 'rate:information', kind: AVATAR_TRUST_KIND })).toHaveLength(1)
    expect(graph.out(ROOT, { now: 10, context: 'rate:information', kind: AVATAR_TRUST_KIND })[0]?.edge.kind).toBe(
      AVATAR_TRUST_KIND,
    )
  })

  it('registers a kind-prefixed context bucket for the event kind only', () => {
    const graph = new Graph()
    const record = stmt('e1', ROOT, iUser('16224'), 1)
    expect(graph.applyTrustEvent(record)).toBe(true)
    expect(graph.getContextIndex('rate:information', AVATAR_TRUST_KIND)).toBeDefined()
    expect(
      graph.getContextIndex('rate:information', RATING_STATEMENT_KIND),
    ).toBeUndefined()

    const rating = stmt('r1', ROOT, iUser('16224'), 1)
    rating.kind = RATING_STATEMENT_KIND
    rating.v = ''
    rating.score = '80'
    rating.addressKey = rating.addressKey.replace(
      `${AVATAR_TRUST_KIND}:`,
      `${RATING_STATEMENT_KIND}:`,
    )
    expect(graph.applyTrustEvent(rating)).toBe(true)
    expect(
      graph.getContextIndex('rate:information', RATING_STATEMENT_KIND),
    ).toBeDefined()
  })

  it('keeps an empty-nValue tombstone in memory and unlinks adjacency', () => {
    const graph = new Graph()
    const live = stmt('e1', ROOT, iUser('16224'), 1)
    expect(graph.applyTrustEvent(live)).toBe(true)
    expect(graph.out(ROOT, { now: 10, context: 'rate:information', kind: AVATAR_TRUST_KIND })).toHaveLength(1)

    const tomb: ITrustEvent = { ...live, id: 'e2', created_at: 2, v: '' }
    expect(graph.applyTrustEvent(tomb)).toBe(true)
    expect(graph.out(ROOT, { now: 10, context: 'rate:information', kind: AVATAR_TRUST_KIND })).toEqual([])
    expect(graph.edgesList[0]).toBe(tomb)
    expect(tomb.v).toBe('')
  })

  it('ignores an older live event after a tombstone wins the slot', () => {
    const graph = new Graph()
    const tomb: ITrustEvent = stmt('e2', ROOT, iUser('16224'), 1)
    tomb.created_at = 2
    tomb.v = ''
    expect(graph.applyTrustEvent(tomb)).toBe(true)

    const stale = stmt('e1', ROOT, iUser('16224'), 1)
    stale.created_at = 1
    stale.addressKey = tomb.addressKey
    expect(graph.applyTrustEvent(stale)).toBe(false)
    expect(graph.out(ROOT, { now: 10, context: 'rate:information', kind: AVATAR_TRUST_KIND })).toEqual([])
    expect(graph.edgesList[0]).toBe(tomb)
  })

  it('lets a newer live event replace a tombstone', () => {
    const graph = new Graph()
    const tomb: ITrustEvent = stmt('e2', ROOT, iUser('16224'), 1)
    tomb.created_at = 2
    tomb.v = ''
    expect(graph.applyTrustEvent(tomb)).toBe(true)

    const live = stmt('e3', ROOT, iUser('16224'), 1)
    live.created_at = 3
    live.addressKey = tomb.addressKey
    expect(graph.applyTrustEvent(live)).toBe(true)
    expect(graph.out(ROOT, { now: 10, context: 'rate:information', kind: AVATAR_TRUST_KIND })).toHaveLength(1)
    expect(graph.edgesList[0]).toBe(live)
  })

  it('does not unlink when an empty nValue is older than the live edge', () => {
    const graph = new Graph()
    const live = stmt('e1', ROOT, iUser('16224'), 1)
    live.created_at = 5
    expect(graph.applyTrustEvent(live)).toBe(true)
    const tomb: ITrustEvent = { ...live, id: 'e0', created_at: 1, v: '' }
    expect(graph.applyTrustEvent(tomb)).toBe(false)
    expect(graph.out(ROOT, { now: 10, context: 'rate:information', kind: AVATAR_TRUST_KIND })).toHaveLength(1)
    expect(graph.edgesList[0]).toBe(live)
  })

  it('stamps heap index on the EventRecord for Score.addTrust', () => {
    const graph = new Graph()
    const record: ITrustEvent = stmt('e1', ROOT, iUser('16224'), 1)
    expect(graph.applyTrustEvent(record)).toBe(true)
    expect(record.index).toBe(0)
    expect(graph.edgesList[record.index!]).toBe(record)
    const replacement: ITrustEvent = stmt('e2', ROOT, iUser('16224'), -1)
    replacement.created_at = 2
    replacement.addressKey = record.addressKey
    expect(graph.applyTrustEvent(replacement)).toBe(true)
    expect(replacement.index).toBe(0)
    expect(graph.edgesList[0]).toBe(replacement)
  })
})
