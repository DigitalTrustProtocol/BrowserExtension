# Attention backend specification

## 1. Purpose

Attention is a TypeScript Chrome Manifest V3 extension that adds a
decentralized trust and context layer to X timelines, profiles, search results,
and post pages.

**Product analogy:** Attention is a *decentralized Community Report* — people
mark accounts and posts they trust or distrust, optionally with a short human
reason, and others see that evidence through their own web of trust. Like
Community Notes–style crowdsourced context, the goal is shared judgment on
what deserves attention; unlike a platform-run notes system, there is no
central scorer or bridge ranking. Each user roots the filter in their Nostr
identity, signed Signer, Avatar, and Post events travel on public relays,
and X is the bootstrap surface (stable avatar and post subjects plus NIP-39
links), not the authority.

The backend is responsible for:

- Nostr identity and signing;
- relay synchronization and publishing;
- stable X account and post identification;
- NIP-39 identity-proof verification;
- kind `32009`, `32010`, `32011`, and `32014` validation and replacement;
- durable local event storage;
- construction and bounded traversal of a local Web-of-Trust (WoT) graph;
- fast query results for the content-page UI.

A standing product constraint: take as little CPU as possible so X's timeline
stays responsive. New work must be checked for timeline cost; if the feed
gets slow, nothing else matters. See
[architecture.md § Timeline CPU](architecture.md#timeline-cpu-and-responsiveness-product-rule).

The initial system is local-first. Nostr relays provide public transport and
storage, while IndexedDB provides the local event database. No central
Attention service is required. A specialized service may be added later, but
its output must remain independently verifiable from signed source events.

## 2. Architectural boundaries

X is an untrusted and frequently changing host page.

- The extension may read rendered semantic page data.
- A dedicated page-world observer may passively inspect allowlisted X JSON
  responses to extract public post IDs, handles, and numeric user `rest_id`
  values that X uses to render the current page.
- The observer clones responses for identity extraction. It does not modify X
  requests. The only intentional response rewrite is the timeline JSON trust
  filter (hide-only on allowlisted home/timeline GraphQL)
  so filtered items never mount — required for timeline render performance.
- Only normalized identity observations are forwarded to the isolated content
  script. Raw response bodies, request headers, cookies, authorization tokens,
  and unrelated fields are never forwarded or stored.
- Interception is an extraction adapter, not a protocol dependency. X response
  shapes and operation names are undocumented, so semantic DOM, public profile
  JSON-LD, verified NIP-39 mappings, and unresolved states remain required
  fallbacks.
- The extension does not fetch public X profile pages or call the X API.
  A kind `10011` claim is taken from its tags. The npub is read from a bio
  already present in a loaded timeline. A post-id proof is deprecated.
- Linking an X account uses the bio. Attention does not open X's compose
  window to publish a proof post.
- The Nostr secret key never enters the content script or page context.
- Signing, relay access, storage, identity verification, and graph computation
  run in the background service worker.
- The service worker can be suspended at any time. Durable state belongs in
  IndexedDB; the in-memory graph is a rebuildable cache.

Although X account IDs and public posts are public identifiers, intercepted
responses can also contain personalized, protected, or unrelated data. The
implementation therefore uses operation and field allowlists and immediately
discards everything except the minimum public identity tuple.

## 3. Protocols and identifiers

### 3.0 Event kinds

Attention uses these Nostr kinds:

| Kind | Role |
|------|------|
| `10011` | NIP-39 X ↔ Nostr identity claim (`x_id` or `twitter_id`; handle is display). Not a hop. |
| `32009` | Signer trust (`p`). Neutral, distrust, and Delete. A hop only when `delegate` is `"1"`. |
| `32010` | Avatar trust (`i` + `s`). On X, `user:id` and `s=x.com`. |
| `32011` | Avatar bind. Joins an avatar to a Signer. Not a hop. |
| `32014` | Post and other artifact ratings. Never a hop. |

Optional `l` tags on kind `32009`, kind `32010`, and kind `32014` augment the
statement with further human clarification. They are not hops and are not
part of `d`.

See [NIP-32009.md](NIP-32009.md), [NIP-32010.md](NIP-32010.md),
[NIP-32011.md](NIP-32011.md), [NIP-32014.md](NIP-32014.md), and
[NIP-39.md](NIP-39.md). The subjects are in
[architecture.md § Digital Trust Protocol](architecture.md#digital-trust-protocol).

### 3.1 Nostr identity

The extension uses a Nostr public key as its local identity. Secret keys live
in an encrypted vault (AES-256-GCM, PBKDF2 210k iterations) in
`chrome.storage.local`. Keys are decrypted only in the background service
worker while the vault is unlocked; content and page-context code never receive
them. Supported account types include BIP-39 generated keys, imported nsec /
mnemonic / ncryptsec, watch-only npub, and NIP-46 bunker. Attention does not
expose `window.nostr` to other sites. Legacy unencrypted
`secretKeyHex` settings are migrated into the vault on startup.

Planned Easy onboarding (“Use this browser account”) hides key handling for
casual users and mirrors a sealed vault blob via Chrome Sync (later optional
third-party lockers and passkey unlock). Advanced wizard methods stay available.
See [easy-account-roaming.md](easy-account-roaming.md).

### 3.2 X accounts

An X handle is mutable and must never be the canonical identity of an account.
The canonical X account identifier is the decimal numeric user ID, written
`x_id:<id>` or `twitter_id:<id>` (same digits, either name):

```text
x_id:11348282
twitter_id:11348282
```

The normalized avatar subject for an X account is kind `32010`:

```text
i = user:id:11348282
s = x.com
```

Publishers use `c=curate:information`. Signer trust is kind `32009` on a
pubkey and has no `s`. A post rating is kind `32014` with `s=x.com` and
omits `c`.

Rules:

- Accept only non-empty decimal digits.
- Preserve the decimal string exactly; do not convert it to a JavaScript
  `number`.
- Store the current lowercase handle only as a mutable display / URL value on
  the `xIdentities` row (keyed by `twitterId`).
- A handle change updates that column but not the canonical subject.
- If the numeric ID cannot be resolved, profile trust publishing is disabled.
  Attention must not publish a durable profile statement keyed only by handle.

Resolution order:

1. Numeric ID already present in local `xIdentities` (lookup by `twitterId`).
2. A sanitized observation from an allowlisted X JSON response containing both
   `rest_id` and the corresponding username.
3. Semantic metadata in the rendered page, when present.
4. Public profile JSON-LD at `https://x.com/<handle>`; read
   `mainEntity.identifier`.
5. A verified NIP-39 mapping whose id tag is `x_id` or `twitter_id`. The
   handle tag is not required.
6. Otherwise return an unresolved state and retry with backoff.

Timeline post DOM normally contains the handle and post ID, but not the numeric
user ID. Avatar asset IDs, React IDs, generated classes, and accessibility IDs
must not be treated as account IDs. An intercepted `rest_id` is accepted only
when it occurs in a recognized user object together with the matching
username.

### 3.3 X posts

The numeric status ID is stable across handle changes. The normalized post
subject is kind `32014`:

```text
i = post:id:2080659774136291424
s = x.com
```

Publishers omit `c`. A post rating is not a hop.

The canonical display/link URL is handle-independent:

```text
https://x.com/i/web/status/2080659774136291424
```

### 3.4 NIP-39 identity links

NIP-39 uses replaceable kind `10011`, not kind `10111`. The wire is specified
in [NIP-39.md](NIP-39.md). The account is the numeric id (`x_id` or
`twitter_id`), because the handle can change. Attention publishes a location
hint, not a post id:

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

`twitter_id:11348282` is the same account key. `bio` means the npub is in the
X profile description, which arrives with accounts already on a timeline.
`twitter:<handle>` is optional display. A post id in the hint slot is
deprecated.

The first implementation supports one primary X account per Nostr key (aligned
with local vault `boundTwitterId` operator binding — see architecture). When
publishing an updated kind `10011` event, it:

1. queries the author's current kind `10011`;
2. preserves unrelated provider tags;
3. replaces the existing `x_id`, `twitter_id`, and `twitter` tags, keeping
   the same numeric id and hint `bio`;
4. signs and publishes the complete replacement event.

### 3.5 NIP-39 proof

The X-side pointer is the profile bio (`npub1… (nostr)`), seen passively in
a timeline or profile payload already loaded. Attention does not generate a
proof post, open X compose, search X, or call the X API.

A post-id proof is deprecated. Finding that post is an active search. The
bio is not. A legacy post id is only a link a person can open. Attention
does not request it.

Before accepting an X/Nostr link, the verifier checks:

1. the kind `10011` event signature;
2. an id tag, `x_id` or `twitter_id` (the handle tag is not the account);
3. for a current event, that hint is `bio`;
4. the bio npub, when one was already observed, matches the event author and
   the claimed X id.

Verification states are:

```text
unresolved | pending | verified | invalid | conflict
```

A missing bio observation or an unreachable relay produces `pending`, not
`invalid`. Claims that cannot be checked must not create graph aliases.

Multiple Nostr keys may validly prove control of the same X account over time
on the network. Attention preserves provenance and does not silently choose one
key as the account's unique owner. Locally, the extension still enforces one
operator vault binding per X id (see architecture); future **Identity Link** may
associate npubs without collapsing X trust subjects.

### 3.6 Trust statements

Direct trust inputs are kind `32009` (Signer) and kind `32010` (Avatar),
defined in [NIP-32009.md](NIP-32009.md) and [NIP-32010.md](NIP-32010.md).
Kind `32011` joins an avatar to a Signer and carries no trust value. Kind
`32014` rates a Post and is not a hop. Optional `l` labels augment a trust
or rating statement with further human clarification; they are not hops and
are not part of `d`.

- `v = "1"` means trust. It is a hop only when `delegate` is `"1"`. On kind
  `32010` the hop enters the pubkey in that author's kind `32011`.
- `v = "0"` means Neutral (active; not a hop; may carry a reason).
- `v = "-1"` means distrust.
- empty `v` Deletes the slot.
- `c` optionally scopes trust. Product trust uses `curate:information`.
- One newest valid event is resolved per `(author pubkey, d)`.

An X account is an avatar, not a kind `32009` subject:

```json
{
  "kind": 32010,
  "tags": [
    ["d", "<sha256 of the kind 32010 material>"],
    ["i", "user:id:11348282"],
    ["s", "x.com"],
    ["v", "1"],
    ["c", "curate:information"]
  ],
  "content": "Maintains the library and reviews security reports."
}
```

An X post is a rating, not a kind `32009` subject:

```json
{
  "kind": 32014,
  "tags": [
    ["d", "<sha256 of the kind 32014 material>"],
    ["i", "post:id:2080659774136291424"],
    ["s", "x.com"],
    ["score", "20"]
  ],
  "content": ""
}
```

Signer trust names a `p` tag and has no `s`. A post does not create a
traversable edge. An avatar creates a traversable edge only when `v` is
`"1"`, `delegate` is `"1"`, and that author's kind `32011` names the pubkey.
The avatar statement and the Signer statement are independent. An active
kind `32010` hides that author's kind `32009` for that avatar. Do not count
them as two people. See
[architecture.md § Digital Trust Protocol](architecture.md#digital-trust-protocol).

#### Trust statement `content` (human reasons)

Kind `32009` and kind `32010` `content` is an **optional** human-readable reason. The ternary
`v` tag remains the only machine-primary trust input. Prose is augmentation for
humans (and later AI), not structured protocol data and not part of graph
scoring.

**Product decision (Attention):**

- **Optional, never required.** Empty `content` is a complete statement.
- **Ternary-first UX.** Timeline chips and quick actions show polarity and
  evidence counts only — not reasons.
- **Show reasons in path / detail views**, not on every chip. Keep reasons on
  the signed event in IndexedDB; load them when a detail surface needs them.
  Do not put free text on the in-memory graph hot path (`ReducedTrustStatement`
  stays free of `content`).
- **Signer and Avatar over posts.** Free text is more valuable for trust of
  a person than for a post rating. Prefer one-tap publish for posts; offer
  an optional short reason in a confirm dialog for a Signer or an Avatar.
  Post-level reasons overlap X replies and quote-posts; do not turn trust into
  a second comment timeline.
- **Attention write cap ~144 Unicode characters** (SMS-sized). Protocol /
  validation may still allow up to 1024 for interop; the composer must stay
  stricter.
- **Strict plain text only.** No required markup language, no Markdown/HTML
  rendering. Trim, normalize whitespace, strip control characters and
  injection shapes (`<>`, `javascript:`, `data:`, `vbscript:`, `on*=`) via
  `sanitizeTrustContent` **before** the event is built and signed (content
  script + authoritative service-worker pass). Display as escaped text /
  React text children only — never `innerHTML`. Machine meaning belongs in
  tags (`c`, subject type), not in prose dialects.

**Relay regret hold:** after local store, relay publish waits about 5 minutes
(`OUTBOX_HOLD_MS`) so the user can replace or remove the event from the
Outbox Manager. The local graph updates immediately; superseded addressable
winners drop the prior outbox row so replaced events are never published.

**Why this shape:** As a decentralized Community Report, Attention needs a
portable filter that is not centrally controlled. It bootstraps on X by
publishing Signer and Avatar trust, and Post ratings, on stable subjects (plus NIP-39
identity links). Bootstrap stays cheap when publish is a tap; optional short
reasons are the human “note” layer on top of the machine edge, without
slowing publish or bloating the hot graph.

## 4. Backend components

### 4.1 Page-world observer and content adapter

The page-world observer starts before X initializes its network clients. It
wraps `fetch` and `XMLHttpRequest` only to inspect cloned successful JSON
responses from an allowlist of X operation names and response content types.
That allowlist includes timeline feeds and `TweetDetail`, which is how X loads
post conversations and paginated replies. Original requests and responses
continue unchanged.

The observer recognizes versioned user-object shapes, including objects that
carry identity under `core` when `legacy` is null, and reply authors nested in
`VerticalConversation` timeline modules. It pairs `rest_id` with
`legacy.screen_name` or an equivalent username field. It emits only:

```ts
interface ObservedXIdentity {
  twitterId: string
  handle: string
  observedAt: number
  sourceOperation: string
  postIds?: string[]
}
```

The isolated content script validates `window.postMessage` source and schema,
combines observed and rendered post IDs, and forwards bounded sanitized batches
to the background. The bridge never receives extension secrets or gives page
code direct access to extension APIs.

All values received from the page are untrusted and validated again in the
background. Unknown operations and response shapes are ignored. Parsing has
strict byte, depth, object-count, and rate limits.

### 4.2 Identity resolver

Responsibilities:

- normalize handles for URLs;
- ingest sanitized `rest_id` and username observations into `xIdentities`
  (keyed by `twitterId`);
- keep a singular latest `handle`, `displayName`, and `iconPath` per row;
- bump `lastSeen` on ingest; set `updatedAt` only when row data changes;
- query and validate kind `10011` claims from the `x_id` or `twitter_id` tag and the `bio` hint;
- do not search X for a proof post;
- expose resolution state and provenance;
- detect conflicting mappings.

Backend lookups are always by `twitterId`. The handle column is mutable and
may change when an account renames; it is not a durable key. Numeric-ID
mappings and proof records remain durable and retain `verifiedAt` and source
metadata so they can be rechecked.

### 4.3 Event validator and reducer

Responsibilities:

- verify Nostr IDs and signatures before storage;
- enforce kind `32009`, `32010`, `32011`, and `32014` validation rules;
- validate supported kind `10011` tags;
- calculate and verify deterministic `d` tags;
- resolve addressable-event replacement using `created_at`, then lexical event
  ID for ties;
- retain deleted (empty `v`) and expired newest events without reviving older events;
- preserve unknown tags in raw events.

Invalid events may be counted for diagnostics but never enter indexes or the
graph.

### 4.4 Relay synchronizer

The synchronizer uses user-configured relays and stores relay provenance.

Bootstrap:

1. Start from the user's configured root Nostr pubkey or pubkeys.
2. Query kind `32009` events authored by the roots. Do not send `#s`.
3. Validate and store the events.
4. Follow kind `32009` hops (`v` is `"1"` and `delegate` is `"1"`) up to
   configured bounds. Kind `32010` expands only through that author's kind
   `32011`.
5. Query newly discovered authors and repeat. Then pull kind `32010` and
   kind `32011` for the frozen authors with `#s: ["x.com"]`. Those pulls do
   not expand the frontier. Then pull kind `32014` with `#s: ["x.com"]`.
6. Kind `10011` is not part of this pull.

Incremental synchronization:

- Store a cursor per relay and query scope.
- Use `since = lastSeenCreatedAt - overlapSeconds` to avoid missing events
  sharing a timestamp or arriving late.
- Deduplicate by event ID.
- Advance a cursor only after end-of-stored-events (EOSE).
- Periodically re-query current addressable slots to detect replacements.
- Retry relays independently with exponential backoff and jitter.
- Never interpret absence from one relay as deletion or distrust.

Bounds are required:

```ts
interface GraphLimits {
  maxDepth: number
  maxAuthorsPerLevel: number
  maxTotalAuthors: number
  maxEvents: number
}
```

Defaults must be conservative and user-configurable later.

### 4.5 Local event repository

IndexedDB is the durable backend store. Attention optimizes for **minimal disk
and memory**: persist the current winning signed event per addressable /
replaceable slot, not a local archive of superseded replacements. Relays remain
the historical source. See
[architecture.md § Minimal data and memory](architecture.md#minimal-data-and-memory-product-rule).

Store the seven NIP-01 event fields plus `firstSeenAt` (canonical re-serialize
on publish). Validate on ingest; do not retain losers after a newer winner for
the same `(kind, pubkey, d)` is accepted. Keep Delete (empty `v`) and Neutral
(`v=0`) winners.

Required object stores:

```text
events
  key: event id
  value: signed Nostr fields plus firstSeenAt, addressKey (kind:pubkey:d),
         optional state (e.g. demo)
  indexes: kind, pubkey, created_at, addressKey (unique), state

relayObservations
  key: relayUrl:eventId
  value: firstSeenAt, lastSeenAt

syncCursors
  key: relayUrl:scopeHash
  value: lastSeenCreatedAt, lastEoseAt, retry state

xIdentities
  key: twitterId
  value: latest handle, displayName, iconPath, NIP-39 / X-proof columns,
         state, createdAt, updatedAt (data changed), lastSeen (ingest touch)

outbox
  key: event id
  value: per-relay publish status and retry state
```

`chrome.storage.local` remains for the small settings object, relay
configuration, and the PoC signing key. It is not used as the WoT event
database.

Database migrations are explicit and versioned. An interrupted migration must
be restartable.

### 4.6 In-memory graph

The graph is built from reduced local events, not directly from relay results.

Node types:

- Signer pubkey: traversable when a kind `32009` hop is delegated;
- X avatar (`user:id`): traversable only as the pubkey that author's kind
  `32011` names when the kind `32010` delegates;
- X post ID: terminal rating evidence.

Edge and statement rules:

- a hop is `v = "1"` with `delegate = "1"` on kind `32009`, or the same on
  kind `32010` through that author's kind `32011`;
- `v = "-1"` is evidence about a subject, not a negative traversal edge;
- `v = "0"` is Neutral: stored in the graph, shown in evidence lists, not a hop;
- empty `v` or empty `score` Deletes the slot and contributes no active statement;
- kind `32014` never expands traversal;
- context resolution for trust follows exact context, nearest parent, then
  omitted `c`; an active kind `32010` does not fall through to kind `32009`
  for that avatar;
- expired or not-yet-active newest events contribute nothing;
- path depth, fan-out, authors, and total events are capped;
- every result retains paths and source event IDs for explanation.

The service worker lazily rebuilds the graph after startup and updates affected
nodes after event ingestion. No correctness assumption depends on the graph
remaining in memory.

### 4.7 Trust query engine

The backend returns evidence, not an unexplained universal score:

```ts
interface TrustQueryResult {
  subject: string
  context: string
  resolution: 'trusted' | 'distrusted' | 'mixed' | 'none'
  direct?: ResolvedStatement
  statements: ResolvedStatement[]
  paths: TrustPath[]
  sourceEventIds: string[]
  computedAt: number
  graphVersion: number
  truncated: boolean
}
```

The initial evaluator may report direct and reachable statements plus graph
distance. A numerical weighting formula must be specified and tested before
the UI presents a derived score. A raw count of statements must never be
labelled a Web-of-Trust score.

### 4.8 Publisher and outbox

Publishing is local-first with a relay regret hold:

1. validate, sanitize optional `content`, and sign in the service worker;
2. atomically store the event and per-relay outbox entry with
   `nextAttemptAt = now + OUTBOX_HOLD_MS` (~5 minutes);
3. update the address winner, reducer, and **local** graph immediately;
4. after the hold (or Outbox Manager “Publish now”), publish independently to
   configured relays;
5. retain per-relay success and retry status; schedule `chrome.alarms` for hold
   release so delivery is not stuck on the 15-minute maintenance cadence.

Local success does not imply relay delivery. Replacing an addressable slot
deletes the superseded event and its outbox row so replaced events are never
published. The Application **Outbox** tab (`?page=outbox`) lists held/queued
items, can publish now, or remove (local `deleteEvent` + graph rebuild; does
not recall already-delivered relay copies).

The UI receives the event ID, delivery status, and optional `heldUntil`.

## 5. Background message API

The frontend depends on background messages rather than relay or IndexedDB
details. New backend APIs carry schema version `1`; compatibility popup and
assessment requests remain accepted without a request version, while every
response identifies version `1`:

```text
GET_STATE
GENERATE_IDENTITY
IMPORT_IDENTITY
CLEAR_IDENTITY
SAVE_RELAYS

INGEST_X_IDENTITIES
GET_X_IDENTITY
GENERATE_X_PROOF
VERIFY_X_PROOF
PUBLISH_X_IDENTITY
REPORT_ACTIVE_X_ACCOUNT
GET_ACTIVE_X_ACCOUNT
PREPARE_X_PROOF_COMPOSER
CONFIRM_X_PROOF_COMPOSER
GET_PROOF_COMPOSER_SESSION
CAPTURE_X_PROOF_POST
CANCEL_PROOF_COMPOSER

PUBLISH_TRUST_STATEMENT
CANCEL_TRUST_STATEMENT
QUERY_TRUST

START_WOT_SYNC
GET_WOT_SYNC_STATUS
STOP_WOT_SYNC
```

Messages use serializable data. The background rejects other extension origins
and validates each newer request's version plus relevant lengths, numeric IDs,
contexts, and Nostr identifiers.

## 6. Startup and runtime flow

1. The service worker opens and migrates IndexedDB.
2. It loads settings and the configured Nostr root, rebuilds the in-memory
   graph, and retries due outbox entries.
3. Startup and 15-minute `chrome.alarms` maintenance runs bounded incremental
   relay synchronization when an identity is configured.
4. New valid events update local indexes; the graph is rebuilt after ingestion
   and synchronization.
5. The page observer reports sanitized user-ID observations in batches.
6. The content script associates observations with visible posts.
7. Trust queries return currently stored evidence immediately, including
   truncation and computation metadata.

The current UI shows evidence resolution and truncated/partial state but does
not yet expose a complete cached-versus-fresh sync lifecycle.

## 7. Security, privacy, and abuse controls

- Treat page messages, relay events, profile HTML, and proof posts as untrusted.
- Apply strict size limits before parsing or storing data.
- Never expose secret-key material to content scripts.
- Observe only explicitly allowlisted X JSON operations and successful JSON
  responses needed to render public users or posts.
- Copy only `{twitterId, handle, postIds?, observedAt, sourceOperation}` from
  intercepted data; discard raw payloads immediately.
- Never collect request headers, cookies, authorization tokens, direct
  messages, protected-post bodies, or unrelated personalized timeline data.
- Never modify X requests. Do not modify X responses except the intentional
  timeline JSON rewrite (hide/filter of the page X already loaded) used to optimize
  timeline rendering.
- Proof-post submission requires a preview and a fresh explicit confirmation.
- Never submit any other X post or account action.
- Verify the active X account matches the intended numeric account before
  submitting a proof.
- Rate-limit identity resolution and cache negative results.
- Use multiple relays; record provenance and partial failures.
- Preserve evidence for every displayed conclusion.
- Make clear that trust is subjective to the selected roots and contexts.
- Provide local deletion/export controls before production release.

## 8. Optional future services

A future Attention service may provide:

- relay aggregation;
- precomputed graph snapshots;
- identity-proof monitoring;
- abuse and spam heuristics;
- availability for constrained clients.

Such a service is an optimization, not an oracle. Responses should include
signed source event IDs, graph parameters, and enough provenance for local
verification. A peer-to-peer transport may also be added later without changing
the event model or local query API.

## 9. Backend implementation phases and status

### Phase A — protocol core: implemented

- kind `32009`, `32010`, `32011`, and `32014` builders, parsers, validators,
  deterministic `d` calculation, replacement reduction, and
  activation/expiration handling where the kind defines it;
- Signer (`p`), Avatar (`user:id` + `s=x.com`), bind, and Post (`post:id` +
  `s=x.com`) subjects;
- kind `10011` merge, parse, signature validation, proof verification, and
  publication;
- unit tests with valid and adversarial fixtures.

### Phase B — durable local backend: implemented

- versioned IndexedDB schema and restartable atomic upgrades;
- raw event repository, address and tag indexes, relay provenance, X identity
  records, and repository-level raw import/export;
- relay synchronizer with EOSE cursor advancement, overlap windows,
  deduplication, retry, and conservative graph-sync limits;
- durable per-relay outbox with retry and partial-delivery state;
- `chrome.alarms` maintenance for sync and due outbox work.

### Phase C — identity and WoT: implemented, with validation still needed

- allowlisted `MAIN`-world JSON observer and sanitized isolated-world bridge;
- public X identity resolver (`xIdentities` by `twitterId`) with explicit
  unresolved, pending, and conflict states;
- NIP-39 proof generation, verification, `already_proven` handling, and
  verified-claim persistence;
- replacement-reduced in-memory graph rebuilt from IndexedDB;
- deterministic bounded traversal and evidence-preserving trust query API.

These paths have fixture and unit coverage. Large-scale performance
characterization and manual compatibility verification against live X have not
been completed or claimed.

### Phase D — frontend integration: implemented for the guarded proof workflow

Implemented:

- visible-post identity observation batches;
- stable profile and post descriptors with global default context;
- Signer, Avatar, and Post publishing, Delete, and local evidence
  display with path counts and truncation hints;
- centered trust dialog with optional sanitized note (~144 chars), demo notice,
  and Outbox Manager link;
- Outbox Manager (Application tab) with 5-minute relay hold, publish-now, and
  local remove;
- local-only question state;
- Shadow DOM mounting, SPA rescanning, accessibility labels, and English/Danish
  strings;
- active-account detection and reporting;
- proof-composer preview, active-account gate, explicit confirmation,
  `already_proven` refresh, intent-based compose open, session-scoped
  CreateTweet capture, manual post-ID capture, and kind `10011` publication;
- popup sync start/stop and proof-linking controls.

Remaining:

- richer context selection UI beyond the default contexts;
- manual end-to-end testing on current live X layouts and responses.

## 10. Backend definition status

Implemented in source and covered by automated tests:

- canonical X account/post identifiers and default contexts;
- kind `32009`, `32010`, `32011`, `32014`, and supported kind `10011` validation;
- durable current-winning events, reducer indexes, cursor state, identity data,
  and outbox state in IndexedDB (minimal; no superseded addressable history);
- overlap-based relay synchronization and event-ID deduplication;
- minimized, bounded identity extraction with no raw page payload persistence;
- bounded graph expansion reproducible from reduced stored events;
- evidence results with paths, source event IDs, and truncation state.

The proof-post safety boundary requires preview, explicit confirmation, and
active-account verification before a proof session can capture a post ID and
publish kind `10011`. Automated passing status does not establish live-relay or
live-X compatibility; those require separate manual verification.

## 11. Current implementation gap

The backend described in sections 3 through 7 is now present: kind `32009`,
`32010`, `32011`, and `32014` publishing and validation, kind `10011` merge
and verification, IndexedDB raw
event storage, reducer indexes, cursor synchronization, outbox retry, bounded
local WoT traversal, identity resolution, and the minimized page-world observer
are wired into the service worker and content adapter.

The primary remaining gap is live product validation, not the guarded
proof-post workflow itself. The extension now has preview, active-account
matching, explicit confirmation, post-ID capture, and identity-linking
publication paths. It still needs clearer outbox delivery detail and
manual end-to-end verification against live X and real relay failure modes. No statement in this document should be read as
evidence that current live-X behavior has been manually verified.

UI and workflow inspiration:

https://github.com/nostr-wot/nostr-wot-extension















