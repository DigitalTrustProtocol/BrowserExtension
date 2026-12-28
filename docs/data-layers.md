# Data layers and X-ID identity

Page-facing identifiers, selection, and caches for content, the side panel, and
Application. The durable tables are specified in
[design.md § Database](design.md#5-database).

See also [architecture.md](architecture.md) (storage, X content first,
[Digital Trust Protocol](architecture.md#digital-trust-protocol)) and
[NIP-32009.md](NIP-32009.md), [NIP-32010.md](NIP-32010.md),
[NIP-32011.md](NIP-32011.md), and [NIP-32014.md](NIP-32014.md).

## Identifier rules

**Entities vs connections**

- **Users and posts** are entities. Their durable application id is the numeric
  X id (`twitterId` / `postId`).
- **Trusts and ratings** are connections. Their protocol slot is the `d` tag.
  Because `d` is not globally unique, the application key is
  `addressKey` = `kind:pubkey:d` (`eventAddress` / `nEvents.addressKey`).

`d` is the SHA-256 defined in that kind's NIP. Kind `32009` hashes the
Signer and context. Kind `32010`, kind `32011`, and kind `32014` include
scope. A new signed event in the same slot **replaces** the connection;
`eventId` is only the current occupant. Delete (empty `v` / empty `score` /
empty bind `p`) keeps the slot winner with no active edge.

React controls on panel, Application, and content identify a user by
`twitterId` and a post by `postId`. Props, list `key`s, and hooks never take
npub, hex, or handle as the entity id.

| Kind | Page / React key | Backend |
|------|------------------|---------|
| Avatar (entity) | `twitterId` | PK on `avatars`. Resolved signer comes from the heap |
| Signer (entity) | pubkey hex | PK on `signers` when kind 0 chrome exists. The signed kind 0 row is in `nEvents` |
| Post (entity) | `postId` | PK on `posts` |
| Trust / rating / bind (connection) | `connectionKey` (= `nEvents.addressKey`) | `d` tag = slot; winning `eventId` is occupant only |
| Handle | display only | secondary index on `avatars` |
| npub / hex | Signer key | wire identity. An avatar React key stays `twitterId` |

Protocol subjects: a Signer is a pubkey on kind `32009`. An avatar is
`user:id:<digits>` with `s=x.com` on kind `32010`. A post is
`post:id:<digits>` with `s=x.com` on kind `32014`. Pages pass bare digits.
The backend converts at event and graph boundaries.

Until a numeric id is known, content may target DOM by handle but must not
publish selection, persist, or query trust.

Do **not** use `src/graph/trust` `Edge.addressableId` as `connectionKey`. That
internal slot string is `author|type:value|context`, not `nEvents.addressKey`.
If the walk cannot handle a case, change it in
[`src/graph/trust/`](../src/graph/trust/) — do not add a resolver outside that
folder. Mapping and chrome stay in Attention wrappers.

## Layers

```text
Content / Panel / Application
        │
        ▼
PageEntityStore (keyed useUser / usePost + selection prefetch)
        │
        ▼
SelectedSubject bus  (SELECT_SUBJECT / OPEN_SIDE_PANEL / SELECTED_SUBJECT_CHANGED)
        │
        ▼
AttentionXBackend
        │
        ├── AttentionXRepository → IndexedDB (durable: nEvents / avatars / signers / posts)
        └── GraphManager → Graph heap (runtime truth: edges, binds, chrome caches)
```

- **Storage:** [`AttentionXRepository`](../src/storage/repository.ts) is the
  only IndexedDB access. No identity catalog beside the Graph. If a RAM list
  of `avatars` / `signers` / `posts` is needed, it lives **on the Graph
  instance** (see
  [architecture.md § Trust graph heap](architecture.md#trust-graph-heap-runtime-source-of-truth)).
  Rows stream into that instance with Dexie `each`. The load does not
  deserialize event `tags`. See [design.md § Load path](design.md#53-load-path).
- **Translation:** GraphManager / backend only. Pages never call npub ↔ X id.
  twitterId ↔ npub lookups live on the Graph, from kind `32011`, not a sibling
  map and not a column on `avatars`.
- **List/graph chrome:** avatar display for lists, full avatar row for the
  focused avatar, signer display from `signers`. **Operator chrome** (popup
  AccountBar, Settings Bindings rows, permissions / activity labels) is the
  **current signed-in X user** (`avatars` displayName / handle / iconPath).
  The Signer panel is the surface that shows kind 0 name and picture. The
  header is not a Nostr switcher. Settings **Nostr Keys** lists keys. Settings
  **Bindings** lists operator X pairing. The public Binding panel is specified
  **Bindings** lists operator X pairing. The public Binding panel is specified
  in [design.md](design.md). Operator completeness (bio / kind 0 / 10011) is
  the identity link on `avatars`, the `signers` row, and the kind `10011` event.
- **Selection:** keep [`SelectedSubject`](../src/shared/selected-subject.ts)
  and [`GRAPH_FOCUS`](../src/shared/graph-deeplink.ts). Do not dual-slot
  `{userId, postId}`.
- **Page cache:** TrustStore-shaped keyed maps, not “one selected user + one
  selected post.”

## Backend identity translation

Not a page RPC. The heap answers either direction after the avatar stream and
the kind `32011` stream are applied.
[design.md § Identity link](design.md#35-identity-link) is the rule:

- `avatars.identityLink` is set. That pubkey is the signer, even
  when no binding event from that signer is in memory, and even when other
  claims score higher.
- `identityLink` is set and a kind `32011` from that signer to this avatar is in
  memory. The pair is verified. Other bindings for this avatar are ignored, except
  a newer statement by the asker.
- `identityLink` is empty. The winner is the current tally in
  [binding-resolution.md](binding-resolution.md). A tie names no signer.

```ts
npubForTwitterId(twitterId: string): Promise<string | undefined>
twitterIdForNpub(npub: string): Promise<string | undefined>
```

- Hex and bech32 normalize to the same lookup. Kind `10011` confirms a
  verified pair and is not a hop.
- Miss → `undefined`. Never invent an X id for a signer that no avatar
  resolved to.
- `GET_X_IDENTITY_DISPLAYS_FOR_PUBKEYS` stays for list chrome when an avatar
  resolved to that pubkey. React still keys that avatar by `twitterId`. A
  signer with no resolved avatar is keyed by pubkey.

## Selection

Keep `SELECT_SUBJECT` / `SELECTED_SUBJECT_CHANGED` / history.
Panel routing reads `GET_PANEL_SESSION` `intent.selected` — there is no
selected-subject GET RPC.

**Graph → panel:** canvas clicks keep `OPEN_SIDE_PANEL` (commit + broadcast +
open/update the panel). `SELECT_SUBJECT` remains for selection without opening.

| Subject | What the click opens |
|---------|----------------------|
| Avatar | `{ type:'i', value:'user:id:<twitterId>' }` opens the Avatar panel |
| Signer | `{ type:'p', value:'<hex>' }` opens the Signer panel |
| Post | `{ type:'i', value:'post:id:<postId>' }` opens the Post panel |

A pubkey that an avatar resolves to is not given an invented `twitterId`.
The graph draws that pair as the Avatar node and omits the Signer node. Each
resolved avatar of one signer is its own node, and that signer's edges are
drawn on each of them. A signer with no resolved avatar stays a Signer node.
When the signed-in X avatar resolves to the vault key, that avatar is the
**You** node. See [design.md § Graph](design.md#46-graph).

**Panel → graph:** `GRAPH_FOCUS` opens/centers the canvas. Do not live-mirror
every timeline chip into the graph.

Profile URL only when an X id exists: `canonicalTwitterProfileUrl` →
`https://x.com/i/user/<twitterId>`. Posts: `https://x.com/i/status/<postId>`.
New tab, user click only.

## Unidentified display

Query is unchanged. The canvas and panel **draw** two unidentified cases
(both selectable). Do not drop them from `QUERY_TRUST`. Do not scrape X to
fill chrome.

1. **Has X id, no `avatars` chrome** — Unknown stub on the Avatar panel.
   User-initiated `https://x.com/i/user/<twitterId>`. Copy: the X profile is
   not identified yet, with "trusted" only when the graph trusts it.
2. **Pubkey with no resolved avatar** — Signer panel. Kind 0 name and picture
   when the `signers` row exists. Otherwise the npub. No x.com link. Kind 0
   chrome is never drawn as that avatar's X chrome.

When avatar chrome later arrives (`X_IDENTITY_UPDATED`), upgrade Unknown stubs
in place.

**Trusted by:** `QUERY_INCOMING_TRUST` — every local 1-hop inbound statement
(`Graph.in`), including Neutral and distrust, whether or not the author is on
the operator's last-degree WoT path. On the Avatar panel these are kind
`32010` statements about that account and kind `32009` statements about the key
behind it. An author who made both is listed once, with the current one
([ResolverRules § One person](ResolverRules.md#one-person)). On the Signer panel these are kind `32009` statements about that
key only. `QUERY_TRUST` remains the WoT resolve
(scores, last-degree evidence, Path). When resolve is empty,
`QUERY_TRUST.statements` still fills from the same inbound edges so chips can
show network evidence.

**Trusts:** `QUERY_OUTGOING_TRUST`, for the statements a key authored about X
users and keys. The Signer panel asks for its own key. The Avatar panel asks
for the key behind that X user, and says so when there is none. A person it
names both as an X user and as a key is listed once, with the newest statement. An avatar does
not author trust.

**Who a row shows:** the X user that stands in for the key, else the Nostr
user. The rule is in [design.md § 4](design.md#4-product-surfaces). `GET_SIGNER_AVATARS`
answers it for lists and the graph. A row is a button that opens the panel of
the person it shows.

## Page keyed cache

One [`PageEntityStore`](../src/shared/page-entity-store.ts) instance per
document (content, popup, cockpit):

- `Map<twitterId, XIdentityRecord>` and `Map<postId, XPostRecord>` with
  in-flight coalesce.
- `useUser(twitterId)` / `usePost(postId)` (React) and content equivalents.
- Extract `twitterId` / `postId` from `SelectedSubject` for React; keep the
  bus as `SelectedSubject`.
- A single selection-prefetch owner coalesces `QUERY_TRUST` + eligible
  `QUERY_OUTGOING_TRUST` so Header and Notes subscribe rather than fetch
  twice. StatementScan loads `QUERY_INCOMING_TRUST` and
  `QUERY_OUTGOING_TRUST` itself.
- Lists/graph: `GET_X_IDENTITY_DISPLAYS` when chrome exists; else Unknown or
  external-unidentified.

## Scope ingest

Kind `32009` has no `s` tag. On x.com, kind `32010`, kind `32011`, and kind
`32014` are eligible only at `s=x.com`. `s=nostr` is not published and is
not queried. Ratings never expand hops.

| Kind | Eligible `s` |
|------|----------------|
| `32009` Signer | none; the tag is not part of the event |
| `32010` Avatar | exactly **`x.com`** |
| `32011` bind | exactly **`x.com`** |
| `32014` rating | exactly **`x.com`** |

Signer publish does not add `s`. Avatar and post publish use `s=x.com`.
See [architecture.md § Scope policy](architecture.md#scope-policy-attention-on-xcom).

## Connection UI keys

React rows for kinds `32009`, `32010`, `32011`, and `32014`, plus Notes,
identity-panel statements, and graph chrome that name “this trust”, key by
`connectionKey` copied from `EventRecord.addressKey`. The backend enriches graph query responses by
resolving each winning `eventId` to the stored event row. Path evidence still
uses source `eventId`s.

Same `d` from two authors → two `connectionKey`s. Replacing an event
preserves the key and changes `eventId`.

## Future: central X user directory

A hosted, somewhat-trusted **verified X user ↔ npub** list is planned. When it
exists, the extension may resolve identities **off X** for people who appear
in Nostr events but are missing from local `avatars`.

- Lookups: npub → twitterId and twitterId → npub (and enough chrome to leave
  Unknown), keyed from event authors/subjects the operator has not scrolled
  into on X.
- Does **not** replace local `avatars` / `posts` as the store of
  *observed* timeline chrome. Directory results need explicit remote
  provenance and must not be written as locally observed X chrome without a
  later schema decision.
- Still never GraphQL/oEmbed-scrape X to grow the graph. User-initiated
  `x.com/i/user/<id>` stays allowed.
- Unknown stubs stay until chrome arrives.
- Distinct from a mutual npub-to-npub association, which remains out of
  scope. The identity link in this extension is the pubkey column on
  `avatars`.

Hook (not implemented): `resolveRemoteXIdentity({ npub?, twitterId? })`
behind the backend — never called from page-world, never a secret/token leak.

## Out of scope (this pass)

- The [`src/graph/trust/`](../src/graph/trust/) package.
- Fetching X profiles/posts for unknown subjects.
- New IndexedDB stores / `ATTENTIONX_DB_VERSION` bump.
- Identity Link.
- The central directory service.
