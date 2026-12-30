# Documentation index

Use this page to pick the right doc for a task. For AI assistants, [AGENTS.md](../AGENTS.md) is the repo entry point.

## By task

| I want to… | Read |
|------------|------|
| Understand why this exists and the ideas every feature should follow | [principles.md](principles.md) |
| Understand runtime components, security boundaries, and the four trust kinds | [architecture.md](architecture.md) · [§ Digital Trust Protocol](architecture.md#digital-trust-protocol) |
| Understand product surfaces (Avatar, Signer, Binding, Post), the database, and the heap load | [design.md](design.md) |
| See which code still implements the previous schema and user panel | [panel-rewrite.md](panel-rewrite.md) |
| Back up and restore keys (the recovery file) | [recovery-file.md](recovery-file.md) |
| Read the dormant Chrome Sync design, later lockers and passkeys | [easy-account-roaming.md](easy-account-roaming.md) |
| Decide what is still open in the event format before the first community | [protocol-open-questions.md](protocol-open-questions.md) |
| Name a trust duty (`verb:realm:object:part`) | [context.md](context.md) |
| Build a compatible app, or check one against example claims | [dtp-examples.md](dtp-examples.md) |
| Implement or review kind `37909` Signer trust | [NIP-37909.md](NIP-37909.md) |
| Implement or review kind `37910` avatar trust | [NIP-37910.md](NIP-37910.md) |
| Implement or review kind `37911` avatar bind | [NIP-37911.md](NIP-37911.md) |
| Understand how people meet bindings: one person with a signature, the Signed mark, and known gaps | [binding-design.md](binding-design.md) |
| Resolve an avatar ↔ npub pair inside the asker's WoT | [wot-bindings.md](wot-bindings.md) |
| Identify bindings by degree (scenarios and the procedure) | [binding-resolution.md](binding-resolution.md) |
| Check the local trust walk rules | [ResolverRules.md](ResolverRules.md) |
| Understand Signer, Avatar, and Post (the three questions) | [wot-questions.md](wot-questions.md) |
| Warn a user when people they trust disagree with their own trust (partly built) | [trust-warnings.md](trust-warnings.md) |
| Implement or review kind `37914` ratings | [NIP-37914.md](NIP-37914.md) |
| Attention `s` rules on x.com (Signer has no `s`; Avatar, bind, and ratings use `x.com`) | [architecture.md § Scope policy](architecture.md#scope-policy-attention-on-xcom) |
| Decide how / whether trust events get free-text reasons | [design.md § Trust statement content](design.md#trust-statement-content-human-reasons) |
| Manage held / queued relay publishes | Application Outbox tab (`?page=outbox`) |
| See how Attention uses Nostr event kinds and tags | [nostr-protocol.md](nostr-protocol.md) |
| Check whether new work will hitch the X timeline | [architecture.md § Timeline CPU](architecture.md#timeline-cpu-and-responsiveness-product-rule) |
| Change the trust heap or the walk (only in `src/graph/trust`; no compensation resolvers) | [architecture.md § Trust graph heap](architecture.md#trust-graph-heap-runtime-source-of-truth) · [`src/graph/trust/README.md`](../src/graph/trust/README.md) |
| Treat the Graph heap as runtime source of truth (GraphManager facade) | [architecture.md § Trust graph heap](architecture.md#trust-graph-heap-runtime-source-of-truth) |
| Design hot-graph / scroll performance for the service worker | [architecture.md § Hot trust graph](architecture.md#hot-trust-graph-and-scroll-performance) |
| Apply minimal storage / prune replaced addressable events | [architecture.md § Minimal data and memory](architecture.md#minimal-data-and-memory-product-rule) |
| Understand X-content-first chrome (`avatars` / `posts`) | [architecture.md § X content first](architecture.md#x-content-first-display-chrome) |
| See which X.com pages get which Avatar and Post chrome | [x-page-chrome.md](x-page-chrome.md) |
| Operator chrome (presented user), Nostr Keys vs Bindings, and soft-bind (1 X→1 Nostr, many X on one key) | [architecture.md § Operator binding](architecture.md#operator-binding-x--nostr) · [architecture.md § The presented user](architecture.md#the-presented-user) |
| Identify users/posts/connections across content, panel, and Application | [data-layers.md](data-layers.md) |
| Build or review Demo mode WoT seed data | [demo-wot.md](demo-wot.md) |
| Run the local Nostr test relay | [test-relay.md](test-relay.md) |
| Paste the Chrome Web Store long description | [chrome-web-store.md](chrome-web-store.md) |
| See what to fix before submitting to the Chrome Web Store | [chrome-web-store-review.md](chrome-web-store-review.md) |

## File summary

| File | Contents |
|------|----------|
| [principles.md](principles.md) | The problem, the one question, the principles, email as an example, and what is built |
| [architecture.md](architecture.md) | MV3 components, Digital Trust Protocol (Signer, Avatar, bind, Post), Trust Graph heap, stream load, WoT sync, the trust walk, timeline CPU |
| [design.md](design.md) | Avatar, Signer, Binding, and Post panels; `nEvents` columns; stream into the heap; trust query |
| [panel-rewrite.md](panel-rewrite.md) | Code that still implements the previous schema and the single user panel, in change order |
| [recovery-file.md](recovery-file.md) | The key backup: file format, opening rules, the reminder, and why the Google copy is off |
| [easy-account-roaming.md](easy-account-roaming.md) | Dormant: key copy through Chrome Sync; later lockers + passkeys |
| [protocol-open-questions.md](protocol-open-questions.md) | Open questions about the event format, with a recommendation for each |
| [dtp-examples.md](dtp-examples.md) | How to use the example claims in `examples/dtp-examples.json` |
| [context.md](context.md) | Context path: `verb:realm:object:part`, walk, delegation, examples |
| [NIP-37909.md](NIP-37909.md) | Kind `37909` Signer trust, and why avatar trust is a separate kind |
| [NIP-37910.md](NIP-37910.md) | Kind `37910` platform avatar trust, the current-statement rule, and why it stays separate from kind `37909` |
| [NIP-37911.md](NIP-37911.md) | Kind `37911` avatar-to-npub bind |
| [binding-design.md](binding-design.md) | Product design of bindings: states, words, screens, what a binding does to trust, gaps. Partly built |
| [wot-bindings.md](wot-bindings.md) | Asker's verified and unverified avatar ↔ npub lists inside a WoT walk |
| [binding-resolution.md](binding-resolution.md) | Per-avatar binding resolution by degree, with scenarios |
| [ResolverRules.md](ResolverRules.md) | Trust walk rules: degree, hops, avatar bind, one person with one trust, evidence |
| [NIP-37914.md](NIP-37914.md) | Kind `37914` subject rating (wire format unchanged) |
| [wot-questions.md](wot-questions.md) | Signer, Avatar, and Post: the three questions |
| [trust-warnings.md](trust-warnings.md) | Trust warnings: when they show, how re-issuing clears them, limits. Partly built |
| [problem-reports.md](problem-reports.md) | Reporting a problem, and how the trust network filters reports and marks |
| [nostr-protocol.md](nostr-protocol.md) | Project map of kinds `37909`, `37910`, `37911`, and `37914` |
| [data-layers.md](data-layers.md) | Avatar, Signer, and Post keys; selection bus; page cache; `s=x.com` on Avatar, bind, and ratings |
| [x-page-chrome.md](x-page-chrome.md) | X.com hosts and mount slots. User mounts present the Avatar |
| [demo-wot.md](demo-wot.md) | Demo mode WoT planner, author binding, chain degrees, chrome rules |
| [test-relay.md](test-relay.md) | Local Nostr test relay for load, publish, and live-event tests |
| [bloom-subscription-proposal.md](bloom-subscription-proposal.md) | An idea, not built: how the system can grow, with a small fingerprint of your network (Bloom filter) |
| [chrome-web-store.md](chrome-web-store.md) | Store listing long description to paste into the dashboard |

## Related project files

- [AGENTS.md](../AGENTS.md) — agent working standard, onboarding, source layout, Cursor rules
- [README.md](../README.md) — install, commands, feature summary
- [.cursor/rules/](../.cursor/rules/) — always-on and scoped AI rules
