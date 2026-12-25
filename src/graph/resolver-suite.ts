/**
 * Test-only. Every trust resolver the shared resolver suite runs.
 *
 * A resolver can be built many ways. It must give the same scores for the
 * same graph and query. The walk tests (`step-resolver`, `index-resolver`,
 * `index-resolver-multi`, `path-resolve`), the equality corpus
 * (`resolver-equal`), and the binding cases (`resolver-bindings`) run once
 * per entry here. A new resolver is added to `RESOLVERS` and nowhere else.
 */

import type { ClaimsResolver } from './binding-query'
import type { IResolveStrategyOptions } from './trust/IResolveStrategy'
import type { IScore, Score } from './trust/Score'
import { BindingResolver } from './trust/BindingResolver'

/** What the shared suite calls on a resolver: the production surface plus the iterator. */
export interface ResolverUnderTest extends ClaimsResolver {
  /** One walk, one degree per `next()`. */
  start(observerId: string, subjectIds: string[], options?: IResolveStrategyOptions): boolean
  next(): boolean
  result(): Score[]
  readonly found: boolean
  readonly degree: number
  readonly subjectsToProcess: readonly IScore[]
}

export interface ResolverEntry {
  readonly name: string
  /** A fresh resolver. Tests never share one across cases. */
  create(): ResolverUnderTest
}

export const RESOLVERS: readonly ResolverEntry[] = [
  { name: 'BindingResolver', create: () => new BindingResolver() },
]
