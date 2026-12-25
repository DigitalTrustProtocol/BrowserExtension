# `src/graph/trust`

The Trust heap graph and the only trust walk. It started as a copy of
DigitalTrustProtocol/Trust and is maintained here.

If Graph or the walk cannot do what Attention needs, change it in this folder.
Do not write compensation code or a second resolver outside it. A change to
the walk needs:

- a test, and a green shared suite ([`resolver-suite.ts`](../resolver-suite.ts))
- [docs/ResolverRules.md](../../../docs/ResolverRules.md) updated
- a note in the hand-off when it alters who is trusted

`bindings.follow` (`src/shared/wot-binding-follow.ts`) is how sure the walk
must be of an avatar's npub before it hops through it. Order and default:
[docs/binding-design.md](../../../docs/binding-design.md).

`BindingResolver` (exported as `StepResolver`) is the trust walk, including
path backtrack. `ScoreResolver.ts` is an earlier walk and is not used. Attention
`query.ts` maps `Score[]` to DTOs only. Do not add another `IResolveStrategy`
(do not grow `identity-index-resolver.ts`).

Wrappers that may attach chrome/identity caches on the Graph instance and
compose GraphManager payloads:

- `src/graph/graph.ts`
- `src/graph/adapter.ts`
- `src/graph/query.ts`
- `src/graph/ratings/` (rating overlay; not a hop resolver)

Product rule: [docs/architecture.md § Trust graph heap](../../../docs/architecture.md#trust-graph-heap-runtime-source-of-truth).

The heap is the runtime source of truth. Do not build a parallel event list,
identity map, or chrome catalog beside `Graph`.
