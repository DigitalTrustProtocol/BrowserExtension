# Attention architecture

## Security and privacy boundaries

Attention is a Chrome Manifest V3 extension that augments X's rendered
interface. X and every value received from page code, public pages, and Nostr
relays are untrusted.

- The Nostr secret key stays in the background service worker. Content and page
  code never receive it.
- The extension does not modify X requests. X responses are left unchanged except
  for the intentional timeline JSON rewrite in page-world
  (`json-trust-filter.ts` / shared `timeline-json-filter`): when user hide/trust
  filters are active, lists of posts in X's JSON may be filtered
  (hide-only) so X never mounts removed items. **Paid ads are X's business
  model: they are never hidden, changed, or relabelled**, also when nothing else
  is left on the page. Attention does not request another timeline page. That
  path exists to optimize timeline rendering; prefer fail-open on rewrite
  failure. The extension does not start X searches or other X account actions.
  A linking post is recorded only when that post is already in a
  response the page loaded. The signed-in numeric X user id
  may also be derived from the public `twid` cookie (`u=<id>`).
- The page-world observer handles copies of X's JSON answers for identity
  extraction, Bio npub candidates from `legacy.description`
  (`REPORT_X_BIO_CANDIDATES`), opportunistic post-proof candidates from tweet
  bodies (loose wording; recorded from that payload, with no follow-up request
  to X), and the optional
  timeline JSON rewrite above. It does not start a SearchTimeline query.
  It discards raw payloads after use and forwards only validated
  public tuples. An `avatars` row stores the identity link: the signer pubkey
  read from the bio. A newer bio observation replaces an older one. Kind
  `37911` stays in `nEvents`.
- Account and post trust use stable numeric subjects. A mutable handle alone
  cannot be used to publish profile trust.
- Linking an X account uses the bio workflow. It never needs an X post.
- Trust results are subjective to the local Nostr root, context, and graph
  bounds. They are evidence summaries, not objective scores — a decentralized
  Community Report rooted in each user’s WoT, not a global platform ranking.

## Runtime components

### MAIN-world identity observer

A manifest-declared script starts at `document_start` on `x.com` and
`twitter.com` in the page's `MAIN` world. It wraps `fetch` and
`XMLHttpRequest` without changing requests. Copies of successful JSON responses are
inspected for identity tuples, and so is the JSON in the scripts of a page that X drew
on its server. **What an answer holds decides, not what it is called**
(`src/shared/x-data-source.ts`): X renames its requests and repacks its data. The
address is used only to stay out of what is private, such as messages and bookmarks.
Separately, when timeline hide filters are active, lists of posts, known by their
content too (`isFeedPayload`), may be rewritten (hide-only) so filtered items never
enter X's renderer. Attention does not request another timeline page.

The parser has byte, depth, object, key, array, queue, rate, and batch limits.
A text without a username is not even parsed. The parser recognizes
user objects that pair a number (`rest_id`, `id_str`, or X's typed id `User:42`) with a
username, takes none when two numbers disagree, and may associate
numeric post IDs, including reply authors nested under
`VerticalConversation` modules. It posts only normalized
`{ twitterId, handle, postIds?, observedAt, sourceOperation }` records to the
isolated world. The last one is only a label for people who look for a fault. Malformed
shapes and oversized responses are ignored.

### Isolated content script

The content script:

1. observes SPA navigation and inserted timeline articles;
2. discovers post IDs and handles from semantic attributes, Schema.org
   metadata, and stable status links, with `data-testid` as a compatibility
   fallback;
3. validates page-world messages, associates observed identities with rendered
   posts, and forwards bounded sanitized batches to the service worker;
4. mounts an idempotent Shadow DOM panel at the article boundary;
5. queries and publishes through the versioned background message API.

X subjects are stable. An avatar is `user:id:<numeric-id>` with `s=x.com`
on kind `37910`. A post is `post:id:<post-id>` with `s=x.com` on kind `37914`.
Signer trust is kind `37909` on a pubkey and has no `s`. Product trust on kind
`37909` and kind `37910` uses `c=rate:information`. Kind `37911` has no `c`.
Kind `37914` omits `c`. See
[§ Digital Trust Protocol](#digital-trust-protocol) and
[§ Scope policy](#scope-policy-attention-on-xcom).
Trust and misleading actions publish values `1` and `-1`; question is card-local
state and publishes no Nostr event.

### Background service worker

The service worker owns:

- key generation/import, public-key derivation, and signing;
- kind `37909` Signer trust, kind `37910` avatar trust, and kind `37914`
  ratings: building, validation, replacement reduction, Neutral (`v` or a
  real `score` of `0`), and Delete (empty `v` or empty `score`);
- kind `37911` avatar binds: building, validation, and replacement;
- public X avatar chrome and the identity-link pubkey on `avatars`;
- IndexedDB persistence and GraphManager load/apply into the Trust Graph heap;
- relay queries, overlap cursors, provenance, bounded graph synchronization,
  and durable per-relay outbox retries;
- evidence-preserving local trust queries (backend asks GraphManager; GraphManager
  reads the heap).

`chrome.alarms` schedules maintenance every 15 minutes and after install or
startup. Maintenance retries due outbox entries and starts bounded incremental
WoT synchronization when a local identity is configured. A worker start inside
the chosen interval does not start another full sync. Demo mode neither syncs
nor sends: entries wait until Live. Only a refusal of the statement uses up one
of a relay's attempts. A relay that cannot be reached, that answers
`rate-limited:`, or that answers `error:` within the first day is tried again
after 5 to 60 minutes. While
an entry is held, it keeps the statement it replaced (`replaced`), so Remove
puts that statement back. The manifest includes
the `alarms` permission. The `sidePanel` permission and
`side_panel.default_path` configure the Chrome Side Panel UI (Chromium MV3
Side Panel API). The toolbar action has no
`default_popup`; the service worker calls
`chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` so the
extension icon opens the panel.

### State broadcast topics

State-changing actions go through the background service worker. After a
successful mutation, the worker publishes the existing wire message through
the registry in `src/shared/state-topics.ts`. `publishStateChange` is the
single fanout: every topic reaches extension pages, while only topics marked
`tabs` reach X content scripts. Consumers use `subscribeStateTopic` so
filtering, payload validation, and cleanup stay consistent.

Viewer, profile-metadata, activity, and page-fault topics are runtime-only because
content scripts must remain identity-blind (activity is Logs/outbox
freshness, not timeline). Trust-graph, X-identity, app-mode, WoT degree, and
selected-subject topics may reach X tabs. This is notification-only:
consumers request the current state they need rather than treating a
broadcast payload as their application store.

Application pages show a “new data available” banner on trust-graph,
activity, viewer, identity, profile-metadata, app-mode, and WoT-degree
notifications. Header Refresh clears the banner and reloads the current
page. Users stays live on identity (the table refreshes immediately) and
still shows the banner for other topics. Fullscreen Graph keeps its own
overlay banner on trust-graph, viewer, and identity. `GRAPH_VIEW` /
`GRAPH_FOCUS` stay as dedicated messages, not state topics.

### Side panel (extension UI)

The React side panel (same `index.html` entry as the former popup) configures
Nostr identity and relays. The UI presents a single active account (multi-account
vault logic remains in the background). Trust and rating events are signed in
the service worker for the active account. **Attention X tools** appear only when the
focused browsing tab is x.com / twitter.com with a known numeric signed-in
`twitterId`.

### Operator binding (X ↔ Nostr)

Local **soft bind** (vault + Sync index, not the identity link):

- **1 X → 1 Nostr.** Each numeric `twitterId` has at most one bound vault
  pubkey. Auto-follow uses that.
- **1 Nostr → N X is allowed.** Reusing the same key on another X does not
  require Unbind first and does not drop the previous X from the index.
- **Cap 10** counts distinct X twitterIds per browser profile, not vault rows.
- On an X tab / `ENSURE_ACTIVE_X_ACCOUNT`, auto-select the Nostr bound to that
  `twitterId`. The popup header is **not** a Nostr switcher: it shows this X
  user. Clicking the avatar opens **this X user’s Bindings detail**. Off X,
  the panel does not target another website.
- Only the first setup connects by itself: while no key has an X account and
  none was ever disconnected (`connectsFirstX`).
- Later, if this X has no binding: **do not silent auto-bind** a leftover unbound
  account. Home offers **Create new**, **bind an existing key** (including a
  key already bound to another X), or open Settings **Bindings**.
- Settings **Nostr Keys** lists vault Nostr keys (npub, kind 0 title, type
  nsec / readonly / derivative / NIP-46, backed up or not, bound X) and saves
  the [recovery file](recovery-file.md). Each key’s
  submenu is bound-X jump(s), **Profile (kind 0)**, and **Security**. Vault
  password / auto-lock live in that nested Security screen.
- Settings **My X accounts** (`BindingsSection`) lists known operator X users (vault bindings + the
  signed-in X — not the timeline `avatars` catalog)
  with X chrome. Each card has a Nostr dropdown, Bind, and a **missing
  summary**. The per-X detail page has two setup steps: recovery file saved, and
  the key in the X bio. A bio alone proves nothing, since anyone can put any key
  in one. So the key answers with a kind `37911` self-bind. That is public, so the
  bio guide and step two ask first. With the setting "Confirm my X account
  automatically" (off for new users) it happens as soon as the bio of the user's own
  account is seen to name the key (`#confirmOwnAccount`).
  The header avatar shows a check when backup, bio, and self-bind are all there,
  otherwise a warning.
- Bind / change / unbind is per X. Unbind removes this twitterId only; other X
  on the same key remain.
- Keys and bindings are not copied to Chrome Sync. The code for it
  (`xNostrBindings`, `easyAccountBlobs`) is dormant behind
  `GOOGLE_KEY_COPY_ENABLED`; see
  [recovery-file.md § Google copy](recovery-file.md#google-copy-off).
- The identity link on `avatars` stays separate from this operator session
  binding. See
  [design.md § Identity link](design.md#35-identity-link).

### Panel session machine

The side panel’s first paint is routed by a service-worker
`PanelSessionController`, not by React or `GET_STATE`. This is **operational
state** (current user, vault, focused tab, route). It is not Trust Graph data
and does not live on the Graph heap.

- **Fast path:** `GET_PANEL_SESSION` is handled in the service worker **before**
  IndexedDB / backend startup. It reads `chrome.storage.local`,
  `chrome.storage.session`, and cheap tab/window APIs only — no graph rebuild,
  cookies, or relays.
- **Snapshot:** a versioned `PanelSessionSnapshot` (integrity, vault, lifecycle,
  focused site, tab-scoped X session, binding, intents, derived `route`) with a
  monotonic `revision`. React ignores a lower revision. The latest snapshot is
  also kept in `chrome.storage.session` so a sleeping worker can answer
  immediately. A restarted worker continues from the stored revision. Starting
  again at 1 would make an open panel ignore every later click.
- **X session is tab-scoped.** Reports and logout are attributed to the sender
  tab. Panel routing and operator auto-follow use the **focused** product tab
  only. A background tab cannot pair or clear the focused tab’s identity. Cold
  start with no observation is first paint `xUnknown`; the worker then runs
  **one automatic `ENSURE_ACTIVE_X_ACCOUNT` per `(tabId, navigationEpoch)`**
  after paint (fire-and-forget, no retry timers). The panel does not poll.
  Manual Retry is the extra kick. The panel never claims logged out without an
  explicit tab observation.
- **Operator lifecycle** (`attentionxOperatorLifecycleV1`) is device-local:
  first persist sets `everHadAccounts`; last-key delete / logout / Forget vault
  keeps that flag and sets `restoreSuppressed` so a Sync copy cannot
  recreate an empty vault. Delete All removes the lifecycle record (true
  first-run). `changedAt` is audit-only.
- **ENSURE_ACTIVE_X_ACCOUNT** runs after first paint as the worker identify
  path for `xUnknown`. It may commit
  only when `{ tabId, navigationEpoch }` still match, so a slow result for
  account A cannot overwrite a newer observation of account B.
- **Consent comes first** (`consent`, `src/shared/data-consent.ts`). On an X tab the
  panel says what Attention reads and sends, before it asks who is signed in. Until
  the user agrees the content script starts nothing, the page script looks at no
  answer of X (`data-attentionx-agreed` on `<html>`), and the worker asks no relay.
  *Agree and create my key* is one click. Users with a key from before are asked once.
  Raise `DATA_CONSENT_VERSION` when Attention reads or sends more.
- **Relays also wait for Live or Demo** (`src/shared/mode-question.ts`). The write that
  stores a first key sets `attentionxModeQuestion` in `chrome.storage.local`; `SET_APP_MODE`
  removes it, and in Live starts the sync. `mayAskRelays()` is the one rule for both the
  yes and this answer. The question has no close button, and a panel that was closed on it
  asks again. Users with a key from before are not asked.
- Timed lock shows Unlock. Marks on X stay: reading trust needs only the public key,
  which the worker takes from the account list. Never-lock service-worker startup is vault
  `starting`, then `ready` after empty-password unlock — not the Unlock
  surface.
- **Start screen.** An empty vault (`demoChoice`) and a cleared one
  (`afterKeyClear`: logout, last key deleted) show the same screen,
  `StartPanel`. *Create my key* is one click: it opens the wizard on its
  `easy` step, which makes the key and links it to the signed-in X user.
  *I already have a key* opens the list of ways to bring one back. After a first
  key the wizard asks Live or Demo (`mode`), then in Live whom to trust first
  (`starter`, only when `src/shared/starter-accounts.ts` lists somebody, and nobody is listed yet), and
  closes. `attentionxStarterPending` in `chrome.storage.local` marks an
  unanswered `starter`; the panel opens it at the next Live home, and an unanswered `mode`
  at the next home. Apart from that the wizard does not open by itself. Signing out in Demo also leaves Demo, so the user meets
  this screen and not the Demo home.
- **Supported-site and signed-in gates** sit immediately after integrity.
  A focused tab on a readable non-X http(s) page is `site.kind =
  unsupported` and route `unsupportedSite`; X product hosts are `x.com` /
  `www.x.com` / `twitter.com` / `www.twitter.com`. Tabs whose URL the
  extension cannot read — a new tab / NTP, `chrome://`, or a
  permission-stripped page without a host grant — are not a browsing
  domain: like extension application pages (Advanced Zone, WoT Graph, WoT
  Path, prompt), they keep the last X product tab that still exists so the
  side panel stays on that signed-in user. The panel only locks with the
  unsupported-site message on a readable external http(s) page.
  On an X host, `x.kind === 'loggedOut'` is `xLoggedOut`
  and `unknown` is `xUnknown` (identify only). A newly opened X tab is
  `xUnknown` until ENSURE identifies it; while a full panel is mounted the
  controller holds the previous snapshot instead of broadcasting
  `xUnknown`, so opening a new x.com tab does not reset the panel (cold
  start still shows `xUnknown` + Retry). Vault routing (`unlock`,
  `justWorks`, `firstRun`, `demoChoice`, `afterKeyClear`, bind, home) runs
  only after an identified X user. **Demo needs no vault key.** While
  `appMode === 'demo'`, Graph You is `demoActorPubkey(signed-in X)`, or the
  in-code sentinel when nobody is signed in. After the demo seed, newly
  observed X accounts are woven in the background up to 2000 kind-37909
  statements; a switch leaves events already written in place. That satisfies the "is there an
  operator?" gates and `GET_GRAPH_SNAPSHOT.rootPubkey`. The derived hex is
  never persisted (a stored demo binding would look like a
  duplicate-local-binding). Live uses the
  real vault binding. Empty vault
  routes to the start screen (`demoChoice`); restore-only `justWorks`
  is dormant with the Google copy. Demo
  home is selected before lifecycle, so Demo works without a key. The popup mounts only
  `PanelSessionProvider` plus a message on `unsupportedSite`, `xLoggedOut`,
  and `xUnknown` (legacy `noSite` / `offXHome` snapshots render the same
  message). TopBar, vault, wizard, and approvals stay unmounted until the
  X user is identified. `maybeKickJustWorks` therefore cannot provision a
  key off X or while logged out.

`GET_STATE` remains for graph, settings, and cockpit data. It is not the
initial panel router. Locked-vault compatibility fields (`xBoundAccountId` /
`needsNostrForX`) use the local account mirror so a timed lock still sees a
local X binding.

### Identity link

`avatars.identityLink` is the signer pubkey from that account's bio
(64 lowercase hex). `identityLinkAt` is when it was observed. The three
cases are in [design.md § Identity link](design.md#35-identity-link). A bio
alone does not verify a pair. The walk applies the order in
[`Bindings.ts`](../src/graph/trust/Bindings.ts). GraphManager streams the
column onto the heap and does not pick a second winner.

A mutual npub-to-npub association is a separate deferred idea. It is not this
column, it is not a WoT degree, and it does not replace 1 X → 1 Nostr operator
binding.

The React side panel does not show or export a generated key by default. The raw key
in browser storage remains a PoC limitation for Advanced paths; Easy mode uses
an encrypted vault plus optional Sync backup.

## Digital Trust Protocol

Kinds `37909`, `37910`, `37911`, and `37914` are the first version of the
Digital Trust Protocol. Tag grammars and `d` formulas stay in the NIP drafts.
The walk stays in [ResolverRules.md](ResolverRules.md). This chapter names
the subjects Attention asks about.

- **Signer** — kind [`37909`](NIP-37909.md). One `p`. No `s`. A hop only when
  `v` is `"1"` and `delegate` is `"1"`.
- **Avatar** — kind [`37910`](NIP-37910.md). One `i` and one `s`. On X that is
  `user:id:<digits>` and `s=x.com`. A hop only when `delegate` is `"1"`,
  through the pubkey the avatar resolves to for the asker. The avatar and that
  pubkey are one person: each author counts once, with the most specific and
  then the newest of their statements ([ResolverRules § One person](ResolverRules.md#one-person)). The UI
  shows one trust, and publishes about the pubkey when there is one.
- **Post** — kind [`37914`](NIP-37914.md). A rating of an artifact. On X that
  is `post:id:<digits>` and `s=x.com`. Never a hop. `"0"` is a rating; empty
  `score` Deletes.
- **Binding element** — kind [`37911`](NIP-37911.md), gathered in
  [wot-bindings.md](wot-bindings.md) and resolved in
  [binding-resolution.md](binding-resolution.md). It joins an avatar to a
  Signer. It is not a fourth trust question and not a degree. The Avatar panel,
  Signer panel, and Binding panel are specified in
  [design.md](design.md).

Product trust context for kind `37909` and kind `37910` is
`rate:information`. Kind `37911` has no `c`. Kind `37914` omits `c`.
[`BindingResolver`](../src/graph/trust/BindingResolver.ts) is the only walk
(exported as `StepResolver`).

```mermaid
flowchart LR
  signer["Signer 37909"]
  avatar["Avatar 37910"]
  bind["Bind 37911"]
  post["Post 37914"]
  walk["BindingResolver"]
  signer --> walk
  avatar --> bind --> walk
  post -->|"evidence only"| walk
```

Which npub is stored on an X identity row (the X bio) is the identity-row source order in
[x-identity.mdc](../.cursor/rules/x-identity.mdc). Those sources are not
walk hops.

## Protocol and reducer

Each of the four addressable kinds keeps one newest event per `(author, d)`.
`d` is defined in that kind's NIP. Do not reuse one material string across
kinds. Empty `v` on kind `37909` or `37910`, and empty `score` on kind
`37914`, Delete the slot and do not revive an older event. `"0"` is Neutral
on the trust kinds and a real rating on kind `37914`. Kind `37911` replaces
the pubkey in the same slot, says that there is none, or takes the statement back.

The newest valid event per `(author, d)` wins by `created_at`, then lexically
lower event ID. Signature, event ID, deterministic `d` tag, primary subject,
optional context and labels, value, activation, expiration, and content
limits are validated before an event enters indexes or the graph.

### Scope policy (Attention on x.com)

Attention on x.com publishes and ingests the subjects in
[§ Digital Trust Protocol](#digital-trust-protocol). Kind `37909` has no `s`
tag. `s=nostr` means nostr-ecosystem only. Attention does not publish it and
does not query it.

**What counts on x.com**

- Kind `37909` Signer trust. It has no `s` tag.
- Kind `37910` avatar trust with `s=x.com` and `i=user:id:<digits>`.
- Kind `37911` avatar bind with the same `i` and `s`. A self-bind is `p` equal to the author.
- Kind `37914` ratings with `s=x.com`. `e` subjects stay on this kind.

Product trust on kind `37909` and `37910` uses `c=rate:information`. Kind `37911` has no `c`. Kind `37914` omits `c`.

**Relay sync**

Kind `37909` pulls are by author and do not send `#s`. Kind `37910` and `37911` pulls use `#s: ["x.com"]` and do not expand hops. Kind `37914` pulls use `#s: ["x.com"]`.

**Local graph**

The in-memory trust graph does **not** key or store scope. That is intentional
for Attention: resolve stays subject + context (`c`) only. Scope is handled at
**publish**, **relay filter**, and **ingest / eligibility** — not inside graph
slot identity.

**Future / generic servers**

A larger multi-site server may need richer scope handling. If Attention ever
needs scope in resolve without expanding graph slots, prefer treating scope as
the **first segment of context** (resolver-side) rather than changing graph
reduction. That path is **not** required now.

The identity link lives on the `avatars` row: the signer pubkey from the bio.
The heap winner for that
avatar follows [design.md § Identity link](design.md#35-identity-link). See
[§ Digital Trust Protocol](#digital-trust-protocol).

## Durable storage

`chrome.storage.local` contains only the small `attentionx-state-v1` settings
object: relay URLs and, when configured, the PoC secret key.

IndexedDB database `attentionx` stores the tables in
[design.md § Database](design.md#5-database):

- `nEvents`: the signed event plus the columns the heap load reads (`d`, `p`,
  `i`, `k`, `s`, `c`, `v`, `score`, `delegated`, `x`, `y`, `l`, `addressKey`,
  `state`). `tags` stays on the row for republish and is not read on load;
- `avatars`: X display chrome and the bio npub hint, keyed by `twitterId`;
- `signers`: kind 0 display cache, keyed by pubkey;
- `posts`: post display chrome, keyed by `postId`;
- operational rows: relay observations, sync cursors, outbox, relay health,
  and the relay error log.

A Dexie version mismatch deletes the development database and recreates empty
tables. Relays refill events. The encrypted vault in `chrome.storage.local`
is not touched. There is no row migration.

On startup the service worker streams those four domain tables into the Trust
Graph heap. The load does not validate or deserialize `tags`. See
[design.md § Load path](design.md#53-load-path).

**IndexedDB is the durable source of truth** (survives worker death). **The
Graph heap is the runtime source of truth** for queries and UI — see
[§ Trust graph heap](#trust-graph-heap-runtime-source-of-truth).

Identifier rules for users, posts, and trust connections (React keys =
numeric X id; npub only at the Nostr boundary) are in
[data-layers.md](data-layers.md).

### X content first (display chrome)

Attention shows trust **when a subject is visible on X** (timeline, TweetDetail,
and related surfaces). Display chrome for users and posts is
captured from that X content path — not by taking an arbitrary Nostr event and
looking up what it means on x.com. Which **on-page** user/post chrome mounts
where (UserHero, UserAuthor, UserRow, UserRail, UserHover, PostFeed) is in
[x-page-chrome.md](x-page-chrome.md). Those user mounts present the Avatar and
open the Avatar panel. X’s display-name/handle layout differs by
surface; each chrome keeps its own mount slot (Who to follow is not timeline
author chrome).

Principles:

1. **Subjects appear on X first.** `avatars` and `posts` rows are written
   from observations in X's answers (and DOM headlines for
   posts) when the subject is in view. The local event store answers trust
   *resolution* for those subjects; it is not a catalog that drives reverse
   lookups on X.
2. **No bulk Event → X fetches.** Do not issue GraphQL, oEmbed, or other X
   backend calls to decorate Application event lists or Graph nodes for unknown
   subjects. Do not start an X search. Linking uses the bio already on a loaded
   profile and kind `37911`.
3. **`posts` is trust-gated.** Persist a post chrome row when the post was
   observed on X **and** local WoT evidence exists for `post:id:<digits>`
   (resolution not `none`, or a direct statement). A row with `prunedAt`
   (storage pruning removed its events) stays as a skeleton without evidence:
   orphan cleanup keeps it (and keeps it while a reload is in flight), ingest
   drops events for it, and the next sighting on X — a `QUERY_RATING_BATCH`
   for that post — queues a targeted relay reload. The row loses `prunedAt`
   only after that reload completes. Do not store every scrolled post or an
   unvalidated GraphQL candidate. Rows may include a capped `headline`, author
   id/handle, optional GraphQL `role` (`root` / `reply` / `quote` / `repost`)
   and `parentPostId`. Omit `role` when classification is unknown. Delete rows
   when trust evidence is gone. Bare `post:id` from
   events is fine when chrome is missing.
4. **Forward only small normalized fields** across the content boundary — never
   raw GraphQL bodies, cookies, or bearer tokens.

### The presented user

Operator chrome shows the current signed-in X user. Popup AccountBar, Home
bind copy, permissions and activity labels, and Settings Bindings rows use
that X account’s `avatars` row (`displayName`, `@handle`, `iconPath` /
`bannerPath`).

- The header is not a Nostr account dropdown. Nostr keys are managed under
  Settings **Nostr Keys**. Operator pairing is Settings **Bindings**.
- The Avatar panel uses the same X chrome. The Signer panel is the surface
  that shows kind 0 name, picture, and banner for a pubkey. See
  [design.md § Product surfaces](design.md#4-product-surfaces).
- Off X: if the active account has exactly one bound X, that X’s chrome is
  the operator chrome. If several are bound, show the npub until an X session
  exists.
- Kind 0 editing for the operator’s key stays in Settings. Nostr Keys → key →
  Profile offers Create if missing, or Sync toward the signed-in X (explicit
  previewed kind 0 publish). Mapping is one-way X → kind 0 (`name` /
  `display_name` / `picture` / `banner`; `about` only from ephemeral
  `READ_ACTIVE_X_BIO` at publish time — the bio text is not persisted). Merge
  the profile: leave nip05, lud16, and website in place. A shared key has one
  kind 0; syncing toward a second X overwrites a profile previously synced
  from the first.
- Operator completeness (recovery file + bio key + kind `37911` self-bind) uses
  the saved-keys list, the identity link on `avatars`, and the event. The AccountBar
  avatar shows a check when all three pass, and a warning otherwise. The click
  opens this X user’s Settings Bindings detail.
- An X id without chrome is an Unknown stub on the Avatar panel. A pubkey
  with no resolved avatar is a Signer node, with kind 0 chrome when that row
  exists, and the npub when it does not. Kind 0 chrome is never drawn as X
  chrome for an avatar.

### Timeline CPU and responsiveness (product rule)

Attention shares the tab with X's own renderer. **The timeline must stay
responsive.** CPU time spent in the extension is time stolen from scrolling,
video, and X's SPA. If Attention makes the feed janky or unresponsive,
nothing else the product does matters.

This is a first-class product goal, not an afterthought. Disk and memory
minimization ([§ Minimal data and memory](#minimal-data-and-memory-product-rule))
and the hot-graph query path
([§ Hot trust graph](#hot-trust-graph-and-scroll-performance)) are parts of
the same constraint.

Guidelines for contributors and AI assistants:

1. **Check every change for timeline cost.** New features, observers,
   parsers, messages, UI mounts, and background work must answer: will this
   run on or contend with the timeline hot path? If yes, is the work batched,
   deferred, bounded, and skippable? If it cannot be shown to be cheap, do
   not ship it.
2. **Content and page-world CPU is the scarcest resource.** Work on `x.com`
   (MAIN-world fetch wrapping, JSON clone/parse, MutationObserver, article
   scans, Shadow DOM mounts) competes with X for the same main thread.
   Prefer idle or coalesced scans, fail-open rewrite, and no per-article
   RPCs.
3. **Do not add per-cell or per-mutation work.** Batch visible IDs, debounce
   with the existing scan timer, and answer trust from the in-memory service-
   worker Graph heap. Do not mount React on X. Do not re-parse or re-query on
   every DOM mutation.
4. **Keep the service worker off the scroll critical path.** Heavy sync,
   graph rebuild, identity checks, and IndexedDB belong off the paint
   path. Scroll queries must be in-memory lookups on the heap. See
   [§ Trust graph heap](#trust-graph-heap-runtime-source-of-truth) and
   [§ Hot trust graph](#hot-trust-graph-and-scroll-performance).
5. **Popup and cockpit may be richer; the timeline may not.** Settings and
   Application can pay more CPU. The feed cannot.
6. **When in doubt, skip or defer.** A missing chip for a frame is better
   than a stuck timeline. Prefer fail-open, bounds, and dropping work over
   catching every edge on the hot path.

### Minimal data and memory (product rule)

Attention is a browser extension: **keep only the minimum durable and in-memory
state required for trust queries, identity binding, sync, and publish.** Prefer
an optimized design over accumulating history “just in case.” Relays and other
clients remain the archive for superseded events.

Guidelines for contributors and AI assistants:

1. **Addressable / replaceable slots keep one winner.** For kinds `37909`,
   `37910`, `37911`, and `37914` (`kind:pubkey:d`), and kind `0`, persist only the current winning event on the `nEvents`
   row (`addressKey`). When a newer replacement is accepted, delete the
   superseded event and related `relayObservations` / outbox rows.
2. **Do not store losers for local history.** Local history of replaced
   statements is a minority need; do not grow IndexedDB or rebuild cost for it.
3. **Delete (empty `v`) is current state, not junk.** Keep the Delete event
   as the slot winner so older trust is not revived. Neutral (`v=0`) is also
   current state — an active statement, not a tombstone. NIP-37909 forbids
   resurrecting replaced events when the winner is inactive or deleted.
4. **Ingest older-than-winner events by discarding them.** “Not in the DB”
   must not mean “store again” if an address winner already exists and is
   newer.
5. **Validate once on write; stream rows into the heap.** Signature and kind
   validation run when an event arrives from a relay or from the user, before
   the row is stored. That pass fills `nEvents` columns (`d`, `p`, `i`, `k`,
   `s`, `c`, `v`, `score`, `delegated`, `x`, `y`, `l`, `addressKey`, `state`).
   Service-worker rehydrate is one Dexie `each` per domain table
   (`nEvents`, `avatars`, `signers`, `posts`) into GraphManager. The visitor
   copies columns. It does not walk `tags`, parse kind 0 JSON, or re-validate
   signatures. The heap may stamp runtime fields (`index`) on the in-memory
   object. Persist paths omit them. Events are written from relay ingest or
   local publish, not from putting heap objects back. Demo loads
   `state === 'demo'`. Live loads kinds `37909`, `37910`, `37911`, and `37914`
   except demo, plus kind `0` on the same stream. Tombstones
   (empty `v` or empty `score`) are applied as the slot winner. Ingest and
   publish apply the stored row into GraphManager without a Dexie rescan.
   Full `load()` runs on worker start, mode flip, or wipe. Kind `37911` rows
   carry binding claims. An `avatars` row carries chrome and the identity-link
   pubkey. When that column is set, the heap binds the avatar to that signer.
6. **Signed fields are enough for re-publish.** Store and relay the seven
   NIP-01 fields; canonical serialization preserves signatures. Do not keep
   raw wire JSON solely for republish fidelity.
7. **Optimize before adding stores or caches.** New IndexedDB tables, in-memory
   indexes, or retained event copies need a clear hot-path or correctness
   reason. Default to pruning, bounds, and write-through reduction — not
   indefinite accumulation.

### Storage budget and retention

Stats and knobs report storage; automatic pruning (off by default) removes
events only while `navigator.storage.estimate().usage` is above the soft
budget. `avatars` rows are never pruned, and neither are statements
authored by any local key. A pruned post seen again is reloaded from relays
with a "rebuilding" indicator (see Reload below).

**What can be pruned.** Trust about an X user is not pruned for being
unseen: `lastSeen` only records when the profile scrolled past on X, and
statements by people inside the web of trust can still be hops. Two things
are prunable:

- **Post events** (toggle *Prune post events*): kind `37914` whose subject
  is a `post:id` not seen on X for `postIdleDays`. These are leaves;
  dropping them loses evidence about that post only. The `posts` row stays
  as a skeleton with `prunedAt`.
- **User events** (toggle *Prune user events*): stored winners whose
  **author** cannot be reached through positive trust within Max degree
  from **any** local key (vault accounts, the local account mirror, and X
  bindings), held locally at least 30 days (`firstSeenAt`). Such an author
  cannot change any score for those roots. That is one step more than what is
  fetched, as the last ones' word on their X account is needed. The walk is
  `GraphManager.reachableAuthors`: the sync walk (`trustNetwork`) without a
  limit on its size. Other users'
  perspectives (viewer overlay) may lose data; that is the accepted line.
  With no local keys, nothing is pruned.

**Throttle.** `StoragePruner` (`src/background/storage-pruner.ts`) runs one
slice per `attentionx-storage-prune` alarm (every 2 minutes; the alarm
exists only while a toggle is on). A slice skips in demo mode, while a batch
sync run is active, and under the soft budget. Otherwise it does one WoT
walk, scans heap edges in chunks of 250 with a yield between chunks, and
stops after about 40 ms or 500 deletions, resuming from a RAM cursor.
Out-of-WoT events go first (they affect no local score), then idle posts.
Deletes go through `deleteEvents` and `GraphManager.removeRecord` together.

**Refill rules.** Pruning a user's events also deletes that author's
per-author sync cursors, so if they come back into reach, sync fetches them
in full. Post events would otherwise return on the weekly full read, so
`RepositorySyncAdapter` drops events for `prunedAt` posts until the post is
seen on X again. Under *Subscribe all*, new events from pruned authors keep
arriving live and are pruned again after 30 days. `estimate()` can lag
because IndexedDB compacts lazily, so a pass may overshoot the soft budget
slightly, bounded by the candidate pool and the per-tick cap.

**Reload.** Content already sends `QUERY_RATING_BATCH` for every visible
post, so that query is the sighting; content sends no new message and knows
nothing about `prunedAt`. For a `post:id` whose Graph chrome has `prunedAt`,
the worker hands the id to `PostReloadQueue`
(`src/background/post-reload-queue.ts`) and sets `rebuilding: true` on the
`RatingQueryResult` while the id is queued or running — a RAM-only check on
the hot path. The queue debounces 1.5 s, runs batches of up to 20 ids (one
relay `#i` filter) one at a time with 2 s between batches, and aborts a batch
after 15 s. Each batch:

1. lifts the pruned mark on the Graph chrome only, so the ingest check lets
   the events in while IndexedDB keeps `prunedAt`;
2. calls `RelaySynchronizer.refreshXPostSubjects`: kind `37914` with
   `#i=post:id:<digits>` and `#s=x.com` through
   the normal paged ingest, with no `since` and no stored cursor so old events
   come back. It reports `complete` only when every post batch finished on at
   least one relay without hitting the event cap, an error, or an abort;
3. on `complete`, rewrites the row without `prunedAt` (`upsertXPostChrome`,
   which also counts the sighting); otherwise restores the Graph chrome from
   IndexedDB (still pruned) and backs the post off for 10 minutes, so a dead
   relay is not hammered and no spinner sticks.

`prunedAt` in IndexedDB is the retry marker: a failed, truncated, or
interrupted reload (including a worker restart mid-fetch) leaves it set, and
the post reloads again the next time it is on screen after the backoff. The
weekly full read is not a fallback: it only re-pulls frontier authors under
per-author caps, so old statements about a post rarely come back that way.
When a batch ends it publishes `trustGraph`; content's `invalidateAll`
re-queries and the star's spinner — labelled "Rebuilding web of trust for
this post" — clears. Popup Notes shows the same state. Demo mode completes
without fetching. Users need no reload: their events are pruned by author,
and that author's deleted cursors make normal sync refetch them when they
come back into reach.

- **Seen days.** `posts.seenDays` and `avatars.seenDays` (optional, no
  index) count distinct UTC days a subject was observed, next to `lastSeen`.
  They advance only in the two writers that already bump `lastSeen`
  (`upsertXPostChrome`, `buildXIdentityFromObservation`), so repeated scrolls
  on one day do not inflate them and no extra write happens on the timeline.
  Rows written before the field existed count as seen once.
- **Knobs.** `StoredBackgroundSettings.storageRetention` in
  `chrome.storage.local`: `softBudgetMb` (default 500), `hardBudgetMb`
  (default 2000, never below soft), `postIdleDays` (180), `prunePostEvents`
  and `pruneUserEvents` (both default off). There is no user idle knob.
  Clamped on write by `normalizeStorageRetention`. Edited in popup
  Settings → Data synchronization (`GET_STORAGE_RETENTION` /
  `SET_STORAGE_RETENTION`).
- **Stats.** Computed on demand when the popup section or the cockpit opens,
  never on the scroll path. `getStorageStats` uses index counts (events per
  kind, `lastSeen` idle buckets at 30/90/180/365 days) and a 200-row event
  sample for average size; it never loads the event table. The worker adds
  `navigator.storage.estimate()`, heap counts of events whose subject is an
  idle `post:id` (`GraphManager.incomingRecords`, excluding the operator's
  own statements), and a budget status. `incomingRecords` keeps only records
  whose stored subject is a requested id, because a bound `user:id` and its
  pubkey share one heap node. It also counts outside-WoT events with the
  pruner's own rule, and reports the pruner's RAM-only run status. All byte
  figures are estimates. Idle user rows appear only in the idle buckets, as
  information.
- **Browser quota and eviction.** Extension IndexedDB lives under the
  `chrome-extension://<id>` origin. `navigator.storage.estimate()` reports
  the quota Chrome grants (10 GB was observed on a dev profile without
  `unlimitedStorage`); the budget knobs stay well below it. Without `unlimitedStorage` or persistent storage, Chrome may
  evict the whole origin under disk pressure, which would wipe events,
  identities, posts, and the outbox of unpublished own events together
  (`chrome.storage.local` is not affected). The worker calls
  `navigator.storage.persist()` once at start when `persisted()` is false;
  Chrome grants or denies silently and the stats report the result. No
  manifest permission is added.

## Trust graph heap (runtime source of truth)

The Trust Graph heap — the `Graph` class in [`src/graph/trust`](../src/graph/trust) —
is the **single in-memory point of truth** for everything connected to trust.
Do not keep trust-graph data points, event lists, or identity/chrome catalogs
beside it. If you can inspect the Graph instance, you should be able to tell
whether the live picture is complete.

`src/graph/trust` started as a copy from DigitalTrustProtocol/Trust and is
maintained here. **Do not write compensation code around it.** If the heap, the
walk (`BindingResolver`), or `Graph` is missing a capability the product needs,
add it in that folder, with a test on the shared resolver suite and
[ResolverRules.md](ResolverRules.md) updated. Wrappers (`src/graph/graph.ts`, `adapter.ts`, `query.ts`,
`ratings/`, [`graphManager.ts`](../src/background/graphManager.ts)) map
heap/`Score[]` onto Attention DTOs, attach chrome caches on the Graph
instance, and compose one round-trip payloads. They are not a second graph.

**Do not invent a Trust Graph resolver outside `src/graph/trust`.**
`BindingResolver` is the walk, including path backtrack. It is complex and special
on purpose. When scores or hops look wrong, the fix is in Trust — a custom
resolver outside that folder cannot be diagnosed or repaired as the heap.
Mapping `Score[]` to `TrustQueryResult` in `query.ts` is allowed; cloning
the walk (including growing `identity-index-resolver.ts`) is not. The
degree rules are in [ResolverRules.md](ResolverRules.md).

Identity maps and chrome caches belong **on the Graph instance** (the same
place `bindIdentity` already keeps twitterId/`user:id` ↔ npub). Prefer
decorating that instance from Attention code over a second map on
`RuntimeContext` or `AttentionXBackend`.

### Durable vs runtime

| Layer | Role |
| --- | --- |
| IndexedDB (`nEvents`, `avatars`, `signers`, `posts`) | Durable source of truth. Survives service-worker death. Write-through on ingest and publish. |
| Graph heap | Runtime source of truth. What queries, the timeline, Path, Graph, and the Avatar, Signer, and Post panels read. |

**Write path:** a data source updates IndexedDB **and** the heap in real time
(GraphManager `applyRecord` / identity bind / chrome cache on Graph). Do not
persist then wait for a full `load()` before the next query can see the change.

**Read path:** look at the Graph heap first. If one row is missing, read that
row by primary key and apply its columns. Do not join tables to build the
record, and do not deserialize `tags` on that read. Frontend and content-script
code do not query IndexedDB for trust, chrome, or relations the heap should
already hold.

### What lives on the Graph

- Heap nodes, edges, and context indexes (`nodesList`, `edgesList`,
  `bindIdentity` / `iToP` / `pToI`).
- **Person identity is the node index**, not the current `Node.id` string.
  Edges store peer indexes. `iToP` / `nodesIndex` look up `user:id` or pubkey
  hex → that index. The graph drawing follows
  [design.md § Graph](design.md#46-graph): a resolved avatar is the node that
  is shown, and the signer is omitted. `post:id` and `e` stay their own ids.
  In **demo**, `identityBindPubkey`
  uses `demoActorPubkey(twitterId)` for every row, including the signed-in X
  (unsigned local events). The sentinel is only the viewer root when no X is
  signed in. Production
  binds from the kind `37911` stream and ignores a leftover demo-actor key.
- **No event lists outside the Graph.** Winning kind `37909`, `37910`,
  `37911`, and `37914` rows that are in RAM are the heap edges and binds.
  Do not keep a second array of trust events on Backend, RuntimeContext, or
  a helper cache.
- **twitterId ↔ npub** (and `user:id` ↔ pubkey) on the Graph, as identity bind
  already does. Do not grow a sibling `twitterIdToPubkey` map as the source of
  truth.
- **`avatars` / `signers` / `posts` chrome**, when needed, on the Graph instance
  so Graph View and the panels can decorate nodes without a second catalog.

### What may live outside the Graph

Operational memory that is **not** graph data, including:

- active relay servers and outbox retry state;
- vault unlock and alarms;
- tab focus;
- **current user / operator session** and the **panel director**
  (`PanelSessionController`, `GET_PANEL_SESSION`, signed-in X routing). That
  is an operational pattern. It does not belong on the Graph.

Derived query memos (if any) belong in GraphManager and must invalidate on
`graphVersion`, not as a second event store in Backend. `graphVersion` also rises
when an identity link or the user's own account binding changes, and not when the
same bio is seen again. While `Graph.hasTimedStatements` is true, an answer can
change with time alone.

### How surfaces read the heap

[`BindingResolver`](../src/graph/trust/BindingResolver.ts) provides the data
needed to **resolve a trust score** for a Signer, an Avatar, or a Post —
timeline chips and WoT Path View. Attention `query.ts` maps `Score[]` onto
`TrustQueryResult`. If resolve is incomplete, change the walk —
do not add a second walk. The rules are in [ResolverRules.md](ResolverRules.md).

The **Avatar, Signer, and Post panels** and **WoT Graph View** walk the heap
for relations (`Graph.out` / `Graph.in`, neighborhood). They decorate from
the chrome on the Graph. They do not build their own edge lists from
IndexedDB.

**What others said** (`QUERY_OTHERS`, `src/graph/others.ts`) is a walk of its own for one
subject, when a card on X or the panel of a rated post opens. A score ends at the nearest
answer, and after your own that is yours alone. It takes less than a millisecond when the
people you trust directly wrote something, and as long as one full walk when only people far
away did. It is never asked for a whole timeline.

The **Binding panel** (`QUERY_BINDING`) runs the walk for one avatar with
`stopWhenFound: false`, out to `maxDepth`, and lists the pairs that walk
recorded. Its picker reads stored profiles with `SEARCH_NOSTR_USERS`, and
`GET_KIND0_PROFILES` with `lookup` asks the relays for one pasted key. The
**Signer panel** Connected on X block (`QUERY_SIGNER_BINDINGS`) reads
its candidates from the heap (`Node.incomingBindings`, `Graph.identityAvatars`)
and walks the same way only when a kind `37911` names that pubkey. Every local
trust and rating walk passes `sideways: 1` (`WOT_BINDING_SIDEWAYS_DEFAULT`) and
the user's `bindingFollow` setting (`src/shared/wot-binding-follow.ts`), the
weakest evidence that lets an X account lead to its key. It is set in Settings →
Graph (`SET_WOT_BINDING_FOLLOW`). Server mode does not send it.

### GraphManager is the query facade

[`src/background/graphManager.ts`](../src/background/graphManager.ts) is what
[`backend.ts`](../src/background/backend.ts) uses to query the heap.
Backend does not scrape `edgesList` or IndexedDB to assemble trust views.
GraphManager returns the object the frontend or content script needs in **one
round trip**.

Example: trusted users of a subject. GraphManager reads that subject’s trusted
edges from the heap, looks up each author in the Graph’s avatar and signer
chrome, and returns one payload. The UI renders from that payload. It does
not follow up with N identity RPCs.

Kind `37914` claims stay on the same heap (never hops). Queries still return
trusted, distrusted, mixed, or no evidence plus direct evidence, paths, source
event IDs, graph version, computation time, and truncation state. The percent
on a panel is the asker’s share of trust among scored statements at the
hitting degree. It is not a universal score.

## Local WoT and synchronization

Relay synchronization starts from the configured local pubkey (the unlocked
vault key, or the public local-account mirror when the vault is locked) and
expands on active kind `37909` trust and, for kind `37910`, through the key of the
trusted X account. That key is the one the trust walk goes to, under the same
`bindingFollow` setting (`NetworkAccounts` in `src/graph/network-accounts.ts`):
a bio alone puts nobody in the network by default. An account whose key becomes
known only through people farther out joins at their distance. Each author has one
vote about a person, so trust in an account does not follow a key the same author
distrusts.

**Who is in the network.** `walkTrustNetwork` (`src/relay/trust-network.ts`)
decides, for pulls, live subscriptions, and the counts in the settings. It goes
out from the user one hop at a time. Within one distance, the people trusted by
most of those one step nearer come first, and the pubkey settles the rest. It
stops one step before Max degree (`networkDepth`), or at one of two limits the user can
set under Data Synchronization: people (2,000, from 100 to 5,000) and the claims those people
made (50,000, from 1,000 to 250,000). The people the user trusts directly are
never left out. The people the user distrusts, as a key or as an X account, are
never in it, whoever else trusts them. `GET_NETWORK_SIZE` answers with the limits, what is in the
network now, and which limit left people out.

**One step less than Max degree.** Max degree is the degree of what is judged, and those who
judge it are one step nearer: with 4, only people up to three steps away are heard. So the
statements of the people at 4° are not fetched. They are the largest ring of a network, and
nothing they say can change a score. They are asked for one thing only, their kind `37911`:
which X account is theirs. Trust in a connected person is written to the key, so without
that answer the X account would have no pill. `TrustNetwork.beyond` holds them, and
`awaitedKeys` puts them beside the keys that a bio names. A higher Max degree starts a pull.
`resolver-random.test.ts` checks that one step more brings no other answer.

**Order of a pull.** All four kinds of the nearest people are read, 200 people
at a time, before anyone farther away. The network is walked again after each
group, since what they say decides who comes next, and open pages are told to
refresh. One person gives at most 2,000 claims of a kind per run, newest first,
unless the user keeps everything from them
([trust-warnings.md](trust-warnings.md#someone-who-publishes-unusually-much)). One group beyond the direct contacts cannot add more than the room that is
left (at least a tenth of the limit), so a flood stays small. A relay that does
not answer is left alone until the next run.

**A network settles in rounds.** People reveal people, and a claim about a key
turns a trusted account into one more person. So a pull goes on until a round
brings nobody new:

1. read everyone in the network who has not been read;
2. ask each key that only the bio of a trusted account names for its own kind
   `37911`, and nothing else (`TrustNetwork.unconfirmed`). Asking the key, and not
   everybody about the account, keeps strangers' claims out;
3. once per pull, ask what anybody says about the X accounts on screen;
4. read the other relays of the people read so far;
5. walk again, and start over if there is anybody new.

Until then trust results can change, and the panels say so (`settling` in
`GET_NETWORK_SIZE`).

**What is asked for again.** Each relay, kind, and author has a cursor. It
advances after EOSE and an unsaturated final page; failures persist
retry/backoff and remain partial. A page under 100 claims is the last one, since
some relays give no more than 100 at a time. The next query starts at the newest
of two times: the author's last claim minus a 15-minute overlap (the longest
publish delay a user can set, 5 minutes, plus 10 minutes for retries), or two
days before the last complete answer. Without the second, one author who has
been quiet for a year would make the whole group reach back a year. New authors
are asked for apart from known ones. Everything of an author is read again once
a week, on a day that depends on the pubkey. Event IDs deduplicate overlap and
multi-relay results.

Three mutually exclusive strategies live under Data Synchronization settings
(relay URLs stay in Network):

- **Automatic** (`frontier-interval`, the default) — a pull on the interval,
  and a live connection while X is on screen: the active tab of a window that is
  not minimized. `followX` decides. It runs when a tab or window changes, after a
  pull, and every 30 seconds while connected. The connection closes 5 minutes
  after X was last on screen, and then only the interval is left. Pausing the
  interval turns the connection off too. Stop ends a pull and holds the
  connection back only until the worker restarts or the next Sync now. The pull
  asks for kind `37909` by author without `#s`, and for kinds `37910`, `37911`,
  and `37914` with `#s: ["x.com"]`. See *A network settles in rounds*.
- **Continuous frontier** (`frontier-continuous`) — live subscriptions for
  the current heap-resolved pubkey frontier, kept open after EOSE. While this
  mode is selected, a 30-second `chrome.alarms` keep-warm (`attentionx-live-sync`)
  resets the MV3 idle timer so Chrome does not dehydrate the worker (and the
  Graph heap) between quiet relay events. Open WebSockets also extend lifetime
  on Chrome 116+. An explicit Stop clears the alarm. Chrome can still kill the
  worker under memory pressure; Attention then reconnects from durable cursors.
- **Subscribe all** (`global-continuous`) — author-unfiltered live
  subscriptions for kinds `37909`, `37910`, `37911`, and `37914`. Kind
  `37909` sends no `#s`. The other three use `#s: ["x.com"]`. Kind `0` stays demand-driven. First enable starts at now
  plus a small
  overlap, not full relay history. Uses the same keep-warm alarm as continuous
  frontier. The interval refresh dropdown applies only to interval frontier.

**New people.** A live subscription starts at about now. When the trusted
network grows, both frontier modes ask once for what the new authors, and the
people those authors trust, said earlier (`#followNewAuthors`), and then listen.
Continuous mode does this at its start for everyone, since it may be the first
that ever ran. New trust or distrust of a key or an account, a new kind `37911`, and
a bio that names another key all start this, a second later, so that a row of
clicks counts as one. Someone who left the network is no longer listened to. If they
come back they are read again. The keys whose claim is still awaited are in the kind
`37911` subscription only.

**Other people's relays.** Every strategy also runs
`RelaySynchronizer.syncAuthorSources` for the frontier authors: at the end of an
interval run, and when a live strategy starts and every 15 minutes after that.
It asks the user's relays for kind `10002`. An author who writes to none of the user's relays is then read
from their own list: at most 2 relays per author and 8 in total, `wss:` on public
host names only, one attempt each. A failure there does not make the run partial.
The socket is closed afterwards. These relays see the user's IP address and which
authors are asked for. New hops found this way are followed in the same run.
Attention publishes the user's own kind `10002` only from the button in Network
settings, because it replaces the list other Nostr apps use.
The rules are in [NIP-37909](NIP-37909.md#finding-statements).

Relay lists are dropped with their author when storage pruning removes someone
outside the web of trust. A kind `5` is not read: statements only move forward
([NIP-37909](NIP-37909.md#forward-only)).

Ratings never expand traversal. A rating counts only when its author passes the
follow threshold, like a hop. Kind `37909` has no `s` tag. Kind `37910`,
kind `37911`, and kind `37914` on x.com require `s=x.com`. X chrome stays
authoritative for
mapped users; unmapped Nostr `p` nodes may load bounded kind `0` display
fields when External Nostr profiles is on.

Ingest writes the slot winner to IndexedDB and applies it to the heap in the
same pass. The graph performs deterministic bounded breadth-first traversal.
`p` subjects are traversable. An avatar is traversable only as the pubkey the avatar resolves to for the asker,
when the kind `37910` delegates. Post `i`
subjects remain terminal evidence.

## Server mode

Server mode is a third app mode beside Live and Demo. The main page and
Settings do not offer it yet (`SERVER_MODE_OFFERED` in `src/shared/app-mode.ts`). Scores, ratings,
lookups, and graph neighborhood come from one [resolver protocol v1](https://github.com/DigitalTrustProtocol/TrustGraph/blob/main/specs/resolver-api.md)
WebSocket. The default is `https://graph.trust.dance`. `http://localhost:32009`
is the personal-server preset. Custom servers are `https` only, except
loopback `http`.

While Server mode is on, relay sync, outbox retry, and relay identity fetches
stay stopped. Stored events are not deleted and are not loaded into the heap.
`avatars` and `posts` still decorate server results. A signed judgment is
sent to the resolver with `EVENT` after the regret hold when that server
allows writes; a read-only server refuses the publish. Withdrawing a statement
already accepted by the server sends NIP-09 kind `5`, although the protocol gives
it no meaning for statements ([NIP-37909](NIP-37909.md#forward-only)).

The service worker needs host access for those fetches and sockets:
`https://graph.trust.dance/*`, `http://localhost/*`, and `http://127.0.0.1/*`,
and `https://*/*` as `optional_host_permissions`, so a custom server origin is
granted only when the user adds it. The manifest does not ask for them while the
mode is not offered. They are in `SERVER_MODE_HOSTS`, and a test compares the two.

## Hot trust graph and scroll performance

This section is the service-worker implementation of
[§ Timeline CPU and responsiveness](#timeline-cpu-and-responsiveness-product-rule)
and [§ Trust graph heap](#trust-graph-heap-runtime-source-of-truth):
scroll must stay an in-memory heap lookup. A slow graph rebuild or per-cell RPC
makes the timeline unresponsive; if that happens, nothing else matters.

Attention keeps one Graph heap in the service worker, shared by every `x.com`
tab. IndexedDB holds `nEvents`, `avatars`, `signers`, and `posts` so the heap
can stream back in after a worker kill. The load copies columns and does not
deserialize `tags`. Kind `37914` ratings sit beside trust edges and are never
hops. Kind `37911` binds are not hops.

```text
IndexedDB          nEvents + avatars + signers + posts                 durable
SW Graph heap      personal WoT + binds + chrome                       runtime truth
GraphManager       backend → one payload for UI / content
Content / panel    batched queries → heap lookup, not IDB
```

Chrome may terminate the service worker at any time. “Keep the graph in memory
while on X” is therefore a **keep-warm + fast-rehydrate** strategy, not a
guarantee of immortal RAM.

### Keep-warm while the user is on X

- Content scripts on active `x.com` tabs can send a periodic keepalive message
  (for example every 20–25 seconds) so incoming traffic resets the worker idle
  timer. Multiple tabs still share one worker.
- `chrome.alarms` help when tabs are briefly backgrounded but are weaker than
  real message traffic alone.
- **Live sync keep-warm:** while Data Synchronization is continuous (frontier
  or subscribe-all) and not Stopped, `attentionx-live-sync` fires every 30s
  (Chrome’s minimum period) and does a cheap `chrome.storage.local` read — the
  same pattern as `vault-keepalive`, scoped to open relay subscriptions. This
  is work in flight, not a dummy alarm. Automatic mode has this alarm only while
  it is connected. Otherwise it uses the user-chosen 5/15/30/60-minute
  maintenance alarm and may sleep between pulls.

### Fast rehydrate after worker restart

Rebuild cost is the main risk: reloading a large graph from every stored event
alone can take several seconds. Mitigations:

| Store | Role |
|-------|------|
| `nEvents` | Current winning signed events, with heap columns already filled |
| `avatars` / `signers` / `posts` | Durable chrome. Stream onto the Graph instance |
| Snapshot (optional) | Precomputed edges/adjacency for the active npub at sync depth (3–6 hops) |

On worker start: GraphManager streams each domain table into the Graph with
Dexie `each`. The visitor copies columns and does not deserialize `tags` or
kind 0 JSON. Queries then run from the heap. Newer events reconcile as they
are stored.

### Query path under heavy scroll

- Batch visible post/account IDs (roughly 20–50 per message), not one RPC per
  cell.
- Debounce/coalesce with the content-script scan timer (~180 ms).
- Answer from the Graph heap on the hot path — no IndexedDB reads per lookup.
- On a heap miss, read that one row by primary key, apply the columns, then
  answer. Do not assemble the row from several tables.

### What not to use

- `chrome.storage.session` / `chrome.storage.local` for the graph — too small and
  slow for a large personal WoT.
- Per-tab content-script graph caches — not shared, multiply RAM, inconsistent.
- Worker memory alone with no durable rehydrate — every kill pays a multi-second
  rebuild.
- Sidecar event lists, identity maps, or avatar/post catalogs on
  Backend / RuntimeContext — those belong on the Graph. See
  [§ Trust graph heap](#trust-graph-heap-runtime-source-of-truth).

### Optional escalation

If the in-memory graph is very large and the worker is evicted too often, an
offscreen document can hold the graph longer while `x.com` is open, with the
service worker as a thin router. Prefer heartbeat + IndexedDB snapshot first.

## Current limitations

The backend protocol, IndexedDB repository, reducer, cursor synchronization,
outbox, bounded graph, identity resolver, page observer, and proof
generation/verification paths are implemented and covered by automated tests.
The protocol surface is Signer (kind `37909`), Avatar (kind `37910`), Post
(kind `37914`), and binding elements (kind `37911`). Panels, the graph
filter, the `nEvents` columns, and the stream into the heap are specified in
[design.md](design.md). The modules that still implement the previous schema
and the single user panel are listed in
[panel-rewrite.md](panel-rewrite.md).

Manual verification against live X remains outstanding. X response and DOM
changes remain compatibility risks.
