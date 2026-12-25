/**
 * Frozen scores for TrustGraph/corpus/resolver/equal.json.
 * RESOLVER_CORPUS_WRITE=1 rewrites the file from the exported StepResolver.
 * Every resolver in resolver-suite.ts must give the frozen scores, case by
 * case. No resolver is the reference at test time.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolverEqualCases } from './resolver-equal-cases'
import { materializeCase, materializeCorpus, type ResolverCorpus } from './resolver-equal'
import { RESOLVERS } from './resolver-suite'

export const resolverCorpusPath = resolve(
  process.cwd(),
  '../TrustGraph/corpus/resolver/equal.json',
)

function readCorpus(): ResolverCorpus {
  return JSON.parse(readFileSync(resolverCorpusPath, 'utf8')) as ResolverCorpus
}

describe('resolver equality corpus', () => {
  it('matches the frozen extension scores', () => {
    const live = materializeCorpus(resolverEqualCases())
    if (process.env.RESOLVER_CORPUS_WRITE === '1' || !existsSync(resolverCorpusPath)) {
      mkdirSync(dirname(resolverCorpusPath), { recursive: true })
      writeFileSync(resolverCorpusPath, `${JSON.stringify(live, null, 2)}\n`)
    }
    expect(live).toEqual(readCorpus())
  })
})

describe.each(RESOLVERS)('$name gives the frozen scores', (entry) => {
  // Read in the test, after the case above may have written a missing file.
  let frozen: ResolverCorpus | undefined
  it.each(resolverEqualCases())('$id', (spec) => {
    frozen ??= readCorpus()
    expect(materializeCase(spec, entry.create())).toEqual(
      frozen.cases.find((stored) => stored.id === spec.id),
    )
  })
})
