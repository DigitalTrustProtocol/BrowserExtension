/**
 * Vendored Trust heap graph + resolvers (DigitalTrustProtocol/Trust).
 *
 * Do not modify this package without explicit permission. It is fragile
 * under AI interference. Change Attention wrappers in `src/graph`
 * (`graph.ts`, `adapter.ts`, `query.ts`, `ratings/`) instead.
 */

export {
  edgeSubject,
  isActiveStatement,
  isValidAt,
  ratingEdgeScore,
  trustEdgeValue,
  type IEdge,
} from './Edge'
export {
  Graph,
  type GraphTrustConnectionOptions,
  type GraphTrustConnectionPayload,
  type GraphTrustEdgePayload,
  type GraphTrustValue,
  type IGraph,
} from './Graph'
export type {
  IResolveStrategy,
  IResolveStrategyOptions,
  ResolveFormat,
  ScoreKind,
} from './IResolveStrategy'
// The live walk.
export { StepResolver } from './BindingResolver'
export { default as stepResolver } from './BindingResolver'
export { Node } from './Node'
export { default as pathStrategyJson } from './pathStrategyJson'
export { IndexScoreMap, RatingScore, Score, SignerScore, type IScore, type IRatingScore, type ISignerScore } from './Score'
export type {
  ExtractedSubject,
  HeapEventFields,
  IBindingEvent,
  ITrustEvent,
  Identity,
  SubjectType,
} from './types'
