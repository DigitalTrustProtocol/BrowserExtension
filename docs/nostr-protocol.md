# Attention Nostr protocol

Attention uses the Digital Trust Protocol. The subjects and the product
context are in
[architecture.md § Digital Trust Protocol](architecture.md#digital-trust-protocol).
Wire format stays in the NIP drafts. The walk stays in
[ResolverRules.md](ResolverRules.md).

- **Signer** — addressable kind [`32009`](NIP-32009.md). One `p`. No `s`.
  Trust, Neutral, distrust, and Delete. A hop only when `v` is `"1"` and
  `delegate` is `"1"`.
- **Avatar** — addressable kind [`32010`](NIP-32010.md). One `i` and one `s`.
  On X, `user:id:<digits>` and `s=x.com`. A hop only when `delegate` is `"1"`,
  through the pubkey the avatar resolves to for the asker. The avatar and that
  pubkey are one person: of one author's statements about them, the
  [most specific, and then the newest](NIP-32010.md#the-current-statement), is
  used.
- **Binding** — addressable kind [`32011`](NIP-32011.md). Joins an avatar to
  a Signer. No `c`. `v` is `"1"` with a `p`, `"0"` for "no binding", or empty.
  Not a hop and not a degree. See
  [wot-bindings.md](wot-bindings.md) and
  [binding-resolution.md](binding-resolution.md).
- **Post** — addressable kind [`32014`](NIP-32014.md). A rating of an
  artifact. On X, `post:id:<digits>` and `s=x.com`. Never a hop. `"0"` is a
  rating; empty `score` Deletes.
- Kind [`10011`](NIP-39.md) is a NIP-39 X identity claim. It confirms a bio
  npub. It is not a trust hop.

Product trust context for kind `32009` and kind `32010` is
`rate:information`. Kind `32011` has no `c`. Kind `32014` omits `c`.

Optional `l` tags on kind `32009`, kind `32010`, and kind `32014` augment
the statement with further human clarification. They are not hops and are
not part of `d`. The three questions are in
[wot-questions.md](wot-questions.md).

A statement is open: the required tags make it valid, and a reader ignores the
rest. See [NIP-32009 § Open statement](NIP-32009.md#open-statement).

A mutable handle is never a durable subject. Avatar publishing waits until
a numeric account id is resolved. Signer trust names a pubkey. It does not
carry `user:id` or `post:id`. Tag examples stay in the NIP drafts.

The question control is local-only. It updates the current card and
publishes no Nostr event.

Content is an optional short human explanation. Attention product policy:
optional, never required; about a 144-character plain-text compose cap;
show in path and detail views only. See
[design.md § Trust statement content](design.md#trust-statement-content-human-reasons).
Attention does not put X post bodies or X authentication data in events.

## Validation and replacement

Before storage or graph use, the backend verifies the Nostr shape, event
hash, signature, and that kind's checklist in its NIP. The newest valid
event for `(author pubkey, d)` wins by greatest `created_at`; the lexically
lower event ID wins a timestamp tie. An event dated more than 600 seconds ahead
of the local clock is not stored ([NIP-32009 § Dates](NIP-32009.md#dates)).

Statements only move forward. A later one in the slot cancels the one before it,
and a kind `5` has no effect
([NIP-32009 § Forward only](NIP-32009.md#forward-only)). Kind `10002` tells on
which other relays an author publishes
([§ Finding statements](NIP-32009.md#finding-statements)). It is not a trust hop.

Empty `v` on kind `32009`, `32010`, or `32011`, and empty `score` on kind `32014`,
Delete the slot and do not revive an older statement. Neutral (`v = "0"`)
is an active trust statement, kept in the graph, and is not a hop. `"0"` on
kind `32014` is a rating. On kind `32011` it says that the avatar has no pubkey.

Context lookup for kind `32009` and kind `32010` tries the exact context,
its nearest parents, then the omitted `c`. Neutral occupies the slot. A
Delete does not. For an avatar that is done in both kinds, and the newest of
the two results is used ([NIP-32010](NIP-32010.md#the-current-statement)). Kind `32014` does not use that
fallback.

## Local WoT interpretation

`BindingResolver` is the walk. Hops are kind `32009` when the signer is kept,
and kind `32010` only through the linked signer. Kind `32011` is read inside
the degree. Kind `32014` is evidence only. The checklist is
[ResolverRules.md](ResolverRules.md).

Relay synchronization and query traversal are bounded by depth, fan-out,
authors, and event count. Data Synchronization settings choose interval
frontier REQ/EOSE, heap-frontier live subscriptions, or Subscribe all
(author-unfiltered live kinds `32009`, `32010`, `32011`, and `32014` — not
an all-kinds firehose). Kind `10011` is not requested. Kind `32009` pulls
are by author and do not send `#s`. Kind `32010`, `32011`, and `32014`
pulls use `#s: ["x.com"]`. Continuous modes keep the service worker warm so
live sockets and the Graph heap are not idled off between events; interval
mode may sleep until the next alarm. Query results retain direct and
reachable statements, paths, source event IDs, graph version, and truncation
state. The resolution is `trusted`, `distrusted`, `mixed`, or `none`; it is
local to the selected root and context and is not an objective or numerical
Web-of-Trust score.

Current winning signed events are durable in IndexedDB. Superseded
addressable replacements should not be retained locally (see
[architecture.md § Minimal data and memory](architecture.md#minimal-data-and-memory-product-rule)).
Per-relay cursors use an overlap window and advance after EOSE. Publishing
is write-through to IndexedDB and a durable per-relay outbox before
delivery is attempted.

## Kind 10011 X identity linking

[NIP-39](NIP-39.md) links the event author's Nostr key to an X account by
numeric id. The handle can change, so it is not the account key. The id is
`x_id:<numeric-id>` or `twitter_id:<numeric-id>` (same digits, either name).
The value after the identity is the location hint `bio`:

```json
{
  "kind": 10011,
  "tags": [
    ["i", "x_id:11348282", "bio"],
    ["i", "twitter:nasa", "bio"]
  ],
  "content": ""
}
```

`twitter_id:11348282` is the same account key. `bio` tells a reader the npub
is in the X profile description. That description arrives with accounts
already on a timeline. A post id in that slot is deprecated: retrieving the
post is an active search, and Attention does not call the X API. When
Attention updates this replaceable event, it removes prior X-provider tags
and preserves unrelated provider tags and content. A rename updates
`twitter:<handle>` and keeps the same id.

The signature and the id tag are the claim. Attention does not fetch the X
profile. The claim confirms a bio npub when both name the same key and X id.
It does not open a trust hop.
