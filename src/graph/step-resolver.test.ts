/**
 * ScoreResolver is the resolveMulti walk, one degree per next().
 * resolve() is one subject through that same walk.
 * format 'path' backtracks found subjects and stops at a score already recorded.
 * Subjects with no evidence stay in the result with degree 0.
 */
import { describe, expect, it } from 'vitest'
import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-32010'
import { WOT_MAX_DEGREE_DEFAULT } from '../shared/wot-max-degree'
import { HeapTrustHarness, trustRecord } from './heap-test-harness'
import type { Graph } from './trust/Graph'
import type { IResolveStrategyOptions } from './trust/IResolveStrategy'
import { AvatarScore, RatingScore, SignerScore, type Score } from './trust/Score'
import { ScoreResolver } from './trust/ScoreResolver'
import type { TrustSubject, TrustValue } from './types'

const NOW = 10
const root = 'root'

function pubkey(id: string): TrustSubject {
  return { type: 'p', value: id }
}

function post(id: string): TrustSubject {
  return { type: 'i', value: `post:id:${id}` }
}

function trust(
  eventId: string,
  author: string,
  subject: TrustSubject,
  value: TrustValue,
): ReturnType<typeof trustRecord> {
  return trustRecord(eventId, author, subject, value, { context: 'identity' })
}

function depthGraph() {
  return [
    trust('root-alice', root, pubkey('alice'), 1),
    trust('alice-bob', 'alice', pubkey('bob'), 1),
    trust('bob-carol', 'bob', pubkey('carol'), 1),
    trust('carol-dave', 'carol', pubkey('dave'), 1),
    trust('root-post-a', root, post('a'), 1),
    trust('alice-post-b', 'alice', post('b'), 1),
    trust('dave-post-e', 'dave', post('e'), 1),
  ]
}

const subjects = ['post:id:a', 'alice', 'post:id:b', 'post:id:e', 'post:id:missing']

function options(graph: Graph, extra: Partial<IResolveStrategyOptions> = {}): IResolveStrategyOptions {
  return {
    graph,
    format: 'default',
    followTrustThreshold: 1,
    now: NOW,
    kind: AVATAR_TRUST_KIND,
    maxDepth: WOT_MAX_DEGREE_DEFAULT,
    trustContext: 'identity',
    scoreContext: 'identity',
    ...extra,
  }
}

function scoreView(score: Score): Record<string, unknown> {
  const view: Record<string, unknown> = {
    type: score instanceof AvatarScore || score instanceof SignerScore
      ? 'trust'
      : score instanceof RatingScore
        ? 'rating'
        : 'score',
    subject: score.subject,
    subjectIndex: score.subjectIndex,
    kind: score.kind,
    count: score.count,
    degree: score.degree,
  }
  if (score instanceof AvatarScore || score instanceof SignerScore) {
    view.trust = score.trust
    view.distrust = score.distrust
    view.neutral = score.neutral
    view.trustValue = score.trustValue
  }
  if (score.edges) view.edges = [...score.edges]
  return view
}

describe('ScoreResolver', () => {
  it('resolve matches resolveMulti for one subject, including statements', () => {
    const graph = new HeapTrustHarness(depthGraph()).graph
    const shared = options(graph)
    const multi = new ScoreResolver().resolveMulti(root, subjects, shared)

    for (const subjectId of ['post:id:a', 'alice', 'post:id:b', 'post:id:e']) {
      expect(new ScoreResolver().resolve(root, subjectId, shared).map(scoreView)).toEqual(
        multi.filter((score) => score.subject === subjectId).map(scoreView),
      )
    }
    expect(multi.map((score) => score.subject)).toEqual([
      'post:id:a',
      'alice',
      'post:id:b',
      'post:id:e',
    ])
    expect(multi.find((score) => score.subject === 'post:id:a')).toMatchObject({
      count: 1,
      degree: 1,
      connected: true,
    })
    expect(multi.find((score) => score.subject === 'post:id:e')).toMatchObject({
      count: 0,
      degree: 0,
      connected: false,
    })

    const statements = new ScoreResolver().resolveMulti(
      root,
      subjects,
      options(graph, { format: 'statements' }),
    )
    expect(
      statements.find((score) => score.subject === 'post:id:a')?.edges?.size,
    ).toBeGreaterThan(0)
    expect(statements.find((score) => score.subject === 'post:id:e')?.edges).toBeUndefined()
  })

  it('next walks one degree and found flips when a subject is hit', () => {
    const graph = new HeapTrustHarness(depthGraph()).graph
    const step = new ScoreResolver()
    const timeStop: { truncated?: 'time' } = {}

    expect(step.start(root, ['post:id:a', 'post:id:e'], options(graph, { timeStop }))).toBe(true)
    expect(step.found).toBe(false)
    expect(step.degree).toBe(0)

    expect(step.next()).toBe(true)
    expect(step.degree).toBe(1)
    expect(step.found).toBe(true)
    expect(step.subjectsToProcess.map((subject) => subject.subject)).toEqual(['post:id:e'])

    expect(step.next()).toBe(true)
    expect(step.degree).toBe(2)
    expect(step.subjectsToProcess.map((subject) => subject.subject)).toEqual(['post:id:e'])

    const stepped = new ScoreResolver()
    stepped.start(root, subjects, options(graph))
    while (stepped.next()) {
      // Caller decides how far to push.
    }
    expect(stepped.result().map(scoreView)).toEqual(
      new ScoreResolver().resolveMulti(root, subjects, options(graph)).map(scoreView),
    )
    expect(timeStop.truncated).toBeUndefined()
  })

  it('deadline stops before the next degree', () => {
    const graph = new HeapTrustHarness(depthGraph()).graph
    const timeStop: { truncated?: 'time' } = {}
    const step = new ScoreResolver()
    const shared = options(graph, { deadline: 1, timeStop })

    step.start(root, ['post:id:a', 'post:id:e'], shared)
    expect(step.next()).toBe(true)
    expect(step.next()).toBe(false)
    expect(timeStop.truncated).toBe('time')
    expect(step.result().map(scoreView)).toEqual(
      new ScoreResolver().resolveMulti(root, ['post:id:a', 'post:id:e'], shared).map(scoreView),
    )
    expect(step.result().find((score) => score.subject === 'post:id:a')?.connected).toBe(true)
    expect(step.result().find((score) => score.subject === 'post:id:e')?.connected).toBe(false)
  })

  it('one subject path backtracks to the observer', () => {
    const graph = new HeapTrustHarness(depthGraph()).graph
    const shared = options(graph, { format: 'path' })
    const ids = (scores: Score[]): string[] =>
      scores.map((score) => {
        if (score.subject) return score.subject
        if (score.subjectIndex === undefined) return '?'
        return graph.nodesList[score.subjectIndex]?.id ?? '?'
      })

    const signer = options(graph, { format: 'path', kind: 32009 })
    expect(ids(new ScoreResolver().resolve(root, 'alice', signer))).toEqual(['alice', 'root'])
    expect(ids(new ScoreResolver().resolve(root, 'bob', signer))).toEqual(['bob', 'alice', 'root'])
    expect(ids(new ScoreResolver().resolve(root, 'post:id:b', shared))).toEqual([
      'post:id:b',
      'alice',
      'root',
    ])
    const missed = new ScoreResolver().resolve(root, 'post:id:e', shared)
    expect(missed).toHaveLength(1)
    expect(missed[0]).toMatchObject({ subject: 'post:id:e', count: 0, degree: 0, connected: false })
    expect(new ScoreResolver().resolve(root, 'post:id:missing', shared)).toEqual([])
  })

  it('multi-subject path stops at a score already recorded', () => {
    const graph = new HeapTrustHarness([
      ...depthGraph(),
      trust('stranger-post-f', 'stranger', post('f'), 1),
    ]).graph
    const shared = options(graph, { format: 'path', maxDepth: 6 })
    const subjectIds = ['post:id:e', 'bob', 'post:id:b', 'post:id:f', 'post:id:a']
    const seen = new Set<string>()
    const missed: Score[] = []
    const found: Score[] = []
    for (const subjectId of subjectIds) {
      const path = new ScoreResolver().resolve(root, subjectId, shared)
      if (path.length === 0 || path[0]?.count === 0) {
        missed.push(...path)
        continue
      }
      for (const score of path) {
        const key = `${score.subjectIndex}:${score.kind}`
        if (seen.has(key)) break
        seen.add(key)
        found.push(score)
      }
    }
    const scores = new ScoreResolver().resolveMulti(root, subjectIds, shared)
    const singleLength = subjectIds.reduce(
      (count, subjectId) => count + new ScoreResolver().resolve(root, subjectId, shared).length,
      0,
    )
    const bySlot = (row: Record<string, unknown>) =>
      `${String(row.subjectIndex)}:${String(row.kind)}`
    expect(scores.map(scoreView).sort((a, b) => bySlot(a).localeCompare(bySlot(b)))).toEqual(
      [...missed, ...found].map(scoreView).sort((a, b) => bySlot(a).localeCompare(bySlot(b))),
    )
    expect(scores.filter((score) => score.subject === 'post:id:f')).toHaveLength(1)
    expect(scores.length).toBeLessThan(singleLength)
  })

  it('missing observer and an empty subject list return no scores', () => {
    const graph = new HeapTrustHarness(depthGraph()).graph
    const shared = options(graph)
    const step = new ScoreResolver()

    expect(step.start('nobody', subjects, shared)).toBe(false)
    expect(step.result()).toEqual([])
    expect(step.resolveMulti(root, [], shared)).toEqual([])
    expect(step.resolveMulti('nobody', subjects, shared)).toEqual([])
  })
})
