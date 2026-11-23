# Code that still differs from the design

This list is the gap between the running extension and
[design.md](design.md). The product rules stay in that document. Change these
in order. Each item is its own increment.

The running code is inspiration. Use a current function when it already matches the design, such as a Dexie `each` stream, a kind builder, or the outbox hold. Do not copy a path because it exists. When the code and [design.md](design.md) disagree, the design wins.

`src/graph/trust` stays locked. If the binding payload cannot be answered from
the heap, ask before editing that folder. Do not add a second resolver.

## 1. Database and the stream into the heap

[design.md § Database](design.md#5-database) and
[§ Load path](design.md#53-load-path).

Today:

- [src/storage/schema.ts](../src/storage/schema.ts) stores `events`,
  `xIdentities`, and `xPosts`. There is no `signers` table. `XIdentityRecord`
  keeps the bio npub inside proof columns. It has no identity-link column that
  the heap treats as the winner. `EventRecord` in
  [src/storage/types.ts](../src/storage/types.ts) uses `subject`,
  `subjectType`, `c_tag`, `nValue`, `delegate`, and `boundPubkey` instead of
  the columns `d`, `p`, `i`, `k`, `s`, `c`, `v`, `score`, `delegated`, `x`,
  `y`, `l`, `addressKey`, and `state`.
- [src/storage/repository.ts](../src/storage/repository.ts) already streams
  events with `iterateEvents`, `iterateEventsByState`, and
  `iterateEventsByKinds` (`each`). `getAllXIdentities` and `getAllXPosts` use
  `toArray`.
- [src/background/graphManager.ts](../src/background/graphManager.ts) `load`
  streams events by kind into `applyTrustEvent` / `applyBinding`.
  `loadAllXIdentities` loads every identity with `toArray` and then derives a
  bind pubkey from the identity row.

Replace the schema with `nEvents`, `avatars`, `signers`, `posts`, and the
operational tables. `avatars.identityLink` is the 64-hex signer pubkey from
the bio. `identityLinkAt` is when it was observed. Bump the Dexie version so
the development database is deleted. Fill the `nEvents` columns before insert.
Stream `avatars`, `signers`, and `posts` with `each`. The heap load reads
columns and does not deserialize `tags`. Stream `identityLink` onto the heap
as data. Do not tally it in GraphManager. The three rules in
[design.md § Identity link](design.md#35-identity-link) are the verified list
inside `src/graph/trust`, and that edit waits for an explicit yes.

## 2. Test data and demo data

[design.md § What the running code still owes](design.md#11-what-the-running-code-still-owes-this-specification).

Do this after step 1 and before any panel or graph UI work. The UI is built
by looking at a loaded demo, so the seed and the fixtures have to match the
new tables first.

Rewrite:

- [docs/demo-wot.md](demo-wot.md), [src/shared/demo-wot.ts](../src/shared/demo-wot.ts), [src/shared/demo-wot.test.ts](../src/shared/demo-wot.test.ts), [src/background/demo-wot-grow.ts](../src/background/demo-wot-grow.ts), and the `#seedDemoWot` path in [src/background/backend.ts](../src/background/backend.ts).
- Event and identity fixtures under `src/**/*.test.ts` that still build `xIdentities`, `xPosts`, or event rows with `subject` / `nValue` / `delegate` / `boundPubkey`.
- [scripts/test-relay/sim/events.ts](../scripts/test-relay/sim/events.ts).

The demo seed writes `nEvents` rows with the columns already filled, plus `avatars`, `signers`, and `posts`. Include three avatars the panels can open: `identityLink` set and no kind `32011` from that signer, a verified pair, and an avatar with an empty `identityLink` whose signer is the tally winner. `SEED_DEMO_WOT` still clears and reloads the local demo. It does not publish to relays.

## 3. Remove code the new data path does not call

After steps 1 and 2, delete data code that no longer has a caller. Do not keep the old store, the old row shape, or a shim that writes both.

Remove, once nothing in `src/` or `scripts/` still calls them:

- The `events`, `xIdentities`, and `xPosts` tables and their record types, replaced by `nEvents`, `avatars`, `signers`, and `posts`.
- `postNpub`, `eventNpub`, `proofSource`, and the other proof columns. `evaluateXIdentityRow` no longer picks a winner from bio, post proof, and kind `32009`.
- `getAllXIdentities` / `getAllXPosts` on the graph load path, and any loader that `toArray`s a domain table and then walks it again.
- Identity ingest that still treats `REPORT_X_PROOF_CANDIDATES` as a source for `identityLink`.

Confirm with a search that each symbol is unused before deleting it. Leave a function that publish or the panels still call until the increment that replaces that function, and delete it in that same increment. Do not edit `src/graph/trust` in this cleanup.

## 4. Publish target and Delegate

[design.md § Trust popup](design.md#45-trust-popup).

[src/background/backend.ts](../src/background/backend.ts) `#publishTrustStatement`
(and the second publish site near the demo path) sets `delegate` from
`value === '1'`. When `#confirmedAvatarPubkey` returns a key, a `user:id`
subject is published as kind `32009`.

`PUBLISH_TRUST_STATEMENT` in
[src/shared/contracts.ts](../src/shared/contracts.ts) has no `delegate` field.
The x.com trust dialog in `src/content` has no Delegate checkbox.

A `user:id` subject publishes kind `32010`. A `p` subject publishes kind
`32009`. Trust sends `delegate` only when the checkbox is on. The default for
Trust is on.

## 5. Avatar scores on the query result

[design.md § Trust query](design.md#66-trust-query).

[src/graph/score-read.ts](../src/graph/score-read.ts) `trustScoreCounts` reads
`SignerScore` and returns zeros for `AvatarScore`.
[src/graph/query.ts](../src/graph/query.ts) maps that into `TrustQueryResult`.
The result has no `subjectRole`, `resolvedSigner`, or `boundAvatars`.

Map the avatar counts from the score the walk already produced. Add the role
and the resolved signer or bound avatars on the result. Do not add a second
walk.

## 6. Split the side panel

[design.md § Product surfaces](design.md#4-product-surfaces).

[src/popup/components/Home/SubjectNotes.tsx](../src/popup/components/Home/SubjectNotes.tsx)
`notesPanelKind` returns `user` for both `user:id` and `p`.
[src/popup/components/Home/SubjectHeader.tsx](../src/popup/components/Home/SubjectHeader.tsx)
paints X chrome for that user panel. Outgoing trust is
`QUERY_OUTGOING_TRUST` on the same panel.

An `i` of `user:id` is the Avatar panel. A `p` is the Signer panel, with kind
0 chrome from `signers`. The author control on the post panel opens the Avatar
panel. On-page mounts in [docs/x-page-chrome.md](x-page-chrome.md) open the
Avatar panel.

## 7. Binding panel payload

[design.md § Binding panel](design.md#43-binding-panel) and
[§ Trust query](design.md#66-trust-query).

There is no `QUERY_BINDING`. Settings
[src/popup/components/Settings/BindingsSection.tsx](../src/popup/components/Settings/BindingsSection.tsx)
is the operator setup (recovery, bio, kind `10011`). Kind `32011` self-bind is
a worker side effect when the bio matches. It is not a panel control.

[src/graph/trust/Bindings.ts](../src/graph/trust/Bindings.ts) `findSigner`
keeps the first link when the top counts tie. `findAvatars` returns every
claim, including losers. `Link` keeps a count and one author index.

The Binding panel needs the strict winner, the tally, the operator's kind
`32011`, and the other claims, from events already on the heap. If the heap
cannot return that, ask before changing `src/graph/trust`.

## 8. Graph projection and node labels

[design.md § Graph](design.md#46-graph).

[src/graph/adapter.ts](../src/graph/adapter.ts) `classifyTrustSubject` labels
nodes `pubkey`, `twitter_id`, or `post`.
[src/cockpit/graph/graph-display.ts](../src/cockpit/graph/graph-display.ts)
draws a bound pubkey as the X user when `xIdentities` matches, and an unbound
pubkey as an external trusted user. The root stays the vault pubkey.

Label nodes Avatar, Signer, or Post. Apply the display filter from the design.
An avatar click opens the Avatar panel. A signer click opens the Signer panel.

## 9. Cockpit kind labels

After the panels exist, cockpit event lists still print raw kind numbers for
`32010` and `32011`.
[src/cockpit/pages/EventsPage.tsx](../src/cockpit/pages/EventsPage.tsx) names
`32009`, `32014`, and `10011` only.
[src/cockpit/pages/UsersPage.tsx](../src/cockpit/pages/UsersPage.tsx) is one row
per X identity. A signer with no avatar does not appear there.
