/**
 * Vendored from DigitalTrustProtocol/Trust (IResolveStrategy.ts).
 * Attention: resolve returns Score[] (no server ApiEnvelope).
 */

import type { BindingFollow } from '../../shared/wot-binding-follow'
import type { IGraph } from './Graph'
import type { Score } from './Score'

/** Output format: default (counts + degree). `path` is handled in query.ts. */
export type ResolveFormat = 'number' | 'default' | 'path' | 'statements'

export type ScoreKind = 37909 | 37910 | 37914

export interface IResolveStrategyOptions {
  graph?: IGraph
  maxDepth?: number // Default: 4
  /**
   * Default true: the walk ends on the degree where every subject has
   * evidence. False walks on to `maxDepth` or an empty layer, so kind 37911
   * claims are recorded out to that depth. BindingResolver only.
   */
  stopWhenFound?: boolean
  /**
   * When the asker has a trust or distrust of its own on a subject, also
   * record what the asker's direct trustees say about it (`score.circle`).
   * That is at most one more degree. It never changes a score or a degree.
   */
  circle?: boolean
  trustContext?: string // Default: identity
  scoreContext?: string // Default: undefined
  followTrustThreshold?: number // Default: 75
  respectDirectDistrust?: boolean // Default: true
  format?: ResolveFormat // Default: 'default'
  /** Unix seconds for edge activate/expire checks (default: now). */
  now?: number // Default: now
  /**
   * Evidence kind to score. `37909` signer, `37910` avatar, `37914` rating.
   * Default: 37909. One walk; hops still expand signer and avatar edges.
   */
  kind?: ScoreKind
  /**
   * Keep an edge only when its `s` tag is one of these. Omit for no scope
   * filter. Checked after the context index, on the edge already loaded.
   */
  scopes?: readonly string[]
  /**
   * How many degrees may start. Checked once before each degree, not on a
   * wall clock: `0` stops before degree 1. Omit for no time limit.
   * A hit from a degree that was allowed to start still stands.
   */
  deadline?: number
  /** Set when `deadline` stops the walk before a degree. */
  timeStop?: { truncated?: 'time' }
  bindings?: {
    /**
     * Weakest evidence that lets an avatar lead to its npub. Default:
     * `network`. It limits hops only: an avatar subject still names the npub
     * that the strongest evidence points to.
     */
    follow?: BindingFollow
    expand?: {
      /**
       * Sideways bind depth inside one degree. `0`: avatars bind only from
       * claims already recorded when the degree opens. `n`: a claim recorded
       * by a signer that an avatar bound in this degree can bind another
       * avatar, through `n` such links. Above `0`, a claim recorded at a later
       * degree also binds an avatar the walk met earlier and left unbound.
       */
      sideways?: number
    }
  }
}

export interface IResolveStrategy {
  readonly name: string
  resolve(
    authorId: string,
    subjectId: string,
    options?: IResolveStrategyOptions,
  ): Score[]
  resolveMulti(
    authorId: string,
    subjectIds: string[],
    options?: IResolveStrategyOptions,
  ): Score[]
}
