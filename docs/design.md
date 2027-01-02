# Attention design

Product surfaces, trust behavior, and the local database. Wire formats stay in
the NIP drafts. Runtime boundaries stay in
[architecture.md](architecture.md). The code that still implements the previous
schema and panels is listed in [panel-rewrite.md](panel-rewrite.md).

## 1. Purpose

Attention is a TypeScript Chrome Manifest V3 extension that adds a
decentralized trust and context layer to X timelines, profiles, search results,
and post pages.

The ideas behind it, beyond X, are in [principles.md](principles.md).

**Product analogy:** Attention is a decentralized Community Report. People
mark accounts and posts they trust or distrust, optionally with a short human
reason, and others see that evidence through their own web of trust. Each
user roots the filter in their Nostr identity. Signed Signer, Avatar, and
Post events travel on public relays. X is the bootstrap surface (stable
avatar and post subjects, plus the identity link on each avatar), and X is not
the authority.

The backend is responsible for:

- Nostr identity and signing;
- relay synchronization and publishing;
- stable X account and post identification;
- kind `37909`, `37910`, `37911`, and `37914` validation and replacement;
- durable local event storage;
- construction and bounded traversal of a local Web-of-Trust (WoT) graph;
- fast query results for the content-page UI.

A standing product constraint: take as little CPU as possible so X's timeline
stays responsive. New work must be checked for timeline cost. If the feed
gets slow, nothing else matters. See
[architecture.md § Timeline CPU](architecture.md#timeline-cpu-and-responsiveness-product-rule).

The system is local-first. Nostr relays provide public transport and storage.
IndexedDB provides the local event database. No central Attention service is
required. A specialized service may be added later, and its output must remain
independently verifiable from signed source events.

## 2. Architectural boundaries

X is an untrusted and frequently changing host page.

- The extension may read rendered semantic page data.
- A dedicated page-world observer may passively inspect X's JSON
  responses, except private ones, to extract public post IDs, handles, and numeric user `rest_id`
  values that X uses to render the current page.
- The observer clones responses for identity extraction. It does not modify X
  requests. The only intentional response rewrite is the timeline JSON trust
  filter (hide-only on lists of posts) so filtered items
  never mount. That path exists for timeline render performance.
- Only normalized identity observations are forwarded to the isolated content
  script. Raw response bodies, request headers, cookies, authorization tokens,
  and unrelated fields are never forwarded or stored.
- Interception is an extraction adapter, not a protocol dependency. X response
  shapes and operation names are undocumented, so semantic DOM already on the
  page and unresolved states remain required fallbacks.
- The extension does not fetch public X profile pages or call the X API.
  The npub is read from a bio already present in a loaded timeline.
- Linking an X account uses the bio and kind `37911`. It never needs an X post.
- The Nostr secret key never enters the content script or page context.
- Signing, relay access, storage, identity verification, and graph computation
  run in the background service worker.
- The service worker can be suspended at any time. Durable state belongs in
  IndexedDB. The in-memory graph is rebuilt from that store by the load path
  in [§ Load path](#load-path).

Although X account IDs and public posts are public identifiers, intercepted
responses can also contain personalized, protected, or unrelated data. The
implementation stays out of private areas (`x-data-source.ts`), takes only the fields it
knows, and immediately discards everything except the minimum public identity tuple.

## 3. Protocols and identifiers

### 3.0 Event kinds

Attention uses these Nostr kinds:

| Kind | Role |
|------|------|
| `0` | Signer display profile (name, picture, banner). Cached on `signers`. |
| `37909` | Signer trust (`p`). Neutral, distrust, and Delete. A hop only when `delegate` is `"1"`. |
| `37910` | Avatar trust (`i` + `s`). On X, `user:id` and `s=x.com`. |
| `37911` | Avatar bind. Joins an avatar to a Signer. Not a hop. |
| `37914` | Post and other artifact ratings. Never a hop. |

Optional `l` tags on kind `37909`, kind `37910`, and kind `37914` augment the
statement with further human clarification. They are not hops and are not
part of `d`.

See [NIP-37909.md](NIP-37909.md), [NIP-37910.md](NIP-37910.md),
[NIP-37911.md](NIP-37911.md), and [NIP-37914.md](NIP-37914.md). The subjects are in
[architecture.md § Digital Trust Protocol](architecture.md#digital-trust-protocol).

### 3.1 Nostr identity

The extension uses a Nostr public key as its local identity. Secret keys live
in an encrypted vault (AES-256-GCM, PBKDF2 210k iterations) in
`chrome.storage.local`. Keys are decrypted only in the background service
worker while the vault is unlocked. Content and page-context code never
receive them. Supported account types include BIP-39 generated keys, imported
nsec / mnemonic / ncryptsec, and watch-only npub. A NIP-46 bunker can be
connected in code but is not offered: it cannot sign trust statements yet. Attention
does not expose `window.nostr` to other sites.

A recovery phrase always has 24 words (256 bits). Today's signatures are not
quantum-safe, and no replacement is chosen, but a key for it can be made from the
same words later. The length cannot be changed afterwards without changing the
key, so shorter phrases are refused.

Easy onboarding (“Use this browser account”) hides key handling for casual
users. The key exists only in that browser, so the user is asked to save a
[recovery file](recovery-file.md). Advanced wizard methods stay available.

Onboarding is as short as it can be, and has no summary page:

1. **Key.** Make one with a click, or bring one back.
2. **Live or Demo.** Demo has made-up data and publishes nothing.
3. **People to start with**, only in Live. Built, but switched off for now.

The main page shows the two as cards (`ModeCard.tsx`), always in the same order. The one the app
is in has a filled top and **Active now**: green for Live, blue with stripes for Demo, like the DEMO
tag on X. The other one says what it is, has the button to switch, and tells what happens to the
data. A switch takes seconds when the user has seen many accounts. Until it is done the card says so,
with a spinner and two steps, and the numbers of both modes are gone. The worker stores the new mode
between the two steps, so the tick on the first one is real. The question in step 2 shows the same card.

Step 3 is off because its list is empty. Whom everybody can trust is not known
before the app has been tested and used for a while. Until then the wizard ends
after step 2. The rest of this section says how the step works when it is on.

Meanwhile the first page in Live says what to do (`FirstStepCard.tsx`): **Start here: trust
someone you know**, with the button to look for on X. It goes with the first trust. When nobody
in the user's network has a connected key two minutes later, it says that nobody they trust uses
Attention yet, that this is normal, and to trust a few more people. Otherwise the first trust
looks as if it had done nothing.

A new user trusts nobody, so Attention would have nothing to show. Step 3
therefore offers one to three people, ticked from the start. The
user may remove any of them, or skip the step. *Trust and finish* publishes ordinary trust in the keys that
are still ticked, so the choice is the user's own statement, and it can be changed
like any other. The step says that this is public. Restored keys skip it,
because they come with the trust they already have. Whoever starts in Demo, or
closes the panel first, gets step 3 the next time they are Live. The same people
are under Settings → Graph, where a tick is the user's present trust.

The list is `src/shared/starter-accounts.ts`. It is Attention's choice, not a part
of the protocol. Each entry is an X account, with the person's key when they have
one. Give the key: trust in a key is what makes sync fetch that person's
statements. An empty list hides the step and the part in Settings, and adding
somebody shows both again. Choose people for what they do
here, such as spotting scams and bots, and not for their opinions. They must rate
often, or the new user still sees nothing.

### 3.2 X accounts

An X handle is mutable and is never the canonical identity of an account.
The canonical X account identifier is the decimal numeric user ID:

```text
i = user:id:11348282
s = x.com
```

That pair is the avatar subject for kind `37910` and kind `37911`. Publishers
use `c=rate:information` on kind `37910`. Signer trust is kind `37909` on a
pubkey and has no `s`. A post rating is kind `37914` with `s=x.com` and omits
`c`.

Rules:

- Accept only non-empty decimal digits.
- Preserve the decimal string exactly. Do not convert it to a JavaScript
  `number`.
- Store the current lowercase handle only as a mutable display value on the
  `avatars` row (keyed by `twitterId`).
- A handle change updates that column and leaves the canonical subject unchanged.
- If the numeric ID cannot be resolved, avatar trust publishing is disabled.
  Attention does not publish a durable profile statement keyed only by handle.

The numeric id comes from an `avatars` row already stored, or from a sanitized
observation in a response that contains both `rest_id` and the
username, or from semantic metadata already rendered on the page. Timeline
post DOM normally contains the handle and post ID, and it does not contain the
numeric user ID. Avatar asset IDs, React IDs, generated classes, and
accessibility IDs are not account IDs. An intercepted `rest_id` is accepted
only when it occurs in a recognized user object together with the matching
username. A missing id stays unresolved.

### 3.3 X posts

The numeric status ID is stable across handle changes. The normalized post
subject is kind `37914`:

```text
i = post:id:2080659774136291424
s = x.com
```

Publishers omit `c`. A post rating is not a hop. The canonical link is
`https://x.com/i/status/<postId>`.

### 3.4 Operator binding

Local operator binding is 1 X → 1 Nostr. One Nostr key may bind many X
accounts. The cap of 10 counts distinct `twitterId`s per browser profile.
Settings **Nostr Keys** lists vault keys. Settings **My X accounts** lists the
operator's X accounts and the two setup steps: recovery file saved, and the key
in the X bio. When the bio names the key, Attention asks whether the key may confirm
the account with a public kind `37911` self-bind. A setting does it by itself. That settings
surface is the operator's own setup. The public Binding panel in
[§ Binding panel](#binding-panel) is a different screen.

### 3.5 Identity link

`avatars.identityLink` is the signer pubkey read from that X account's bio.
It is 64 lowercase hex, or empty when the bio has no npub.
`avatars.identityLinkAt` is the time that value was observed. Kind `37911`
stays in `nEvents`. One avatar resolves to one signer. One signer can resolve
to many avatars.

A newer bio observation replaces an older one. When a later bio no longer
contains the stored pubkey, both fields clear. Several npubs in one bio keep
the current `identityLink` when that pubkey is still in the bio. Otherwise
the column stores the first parsed npub. One column, one pubkey.

The same ingest that records a bio npub writes `identityLink`. `postNpub`,
`eventNpub`, and `proofSource` are not columns on `avatars`.

The walk applies the order below inside
[`src/graph/trust`](../src/graph/trust) (`Bindings.ts`). The column is
stored and streamed onto the heap as data. GraphManager does not tally these
claims again, and it does not pick a second winner beside the walk.

A binding event is a kind `37911` in memory that names a signer for this
avatar. The strongest evidence is used:

1. **Verified.** `identityLink` is set, and that signer has a binding event of
   its own for this avatar. That signer is the one used. Every other binding for
   this avatar is ignored, except a newer statement by the asker: a claim for
   another signer, or "no binding" (`v = "0"`).
2. **Claims.** Otherwise the winner is the current binding resolution: nearest
   degree, a strict higher count, and a tie that names no signer. The asker is
   degree `0`, so the asker's own claim comes first. See
   [binding-resolution.md](binding-resolution.md).
3. **Bio alone.** `identityLink` is set, and no recorded claim names a signer for
   this avatar. That signer is shown, marked as not confirmed.

How much of this the walk may hop through is the `bindingFollow` setting:
`confirmed` (1), `own` (1 and the asker's own claim), `network` (1 and 2, the
default), or `bio` (all three). Anyone can write any key in a bio, so `bio` is
off until the user picks it. It limits hops only. The panels still name the
signer. Why: [binding-design.md](binding-design.md#how-strong-a-binding-is).

The operator publishes, replaces, and clears
their own kind `37911` from the Binding panel. On the operator's own avatar
the default pubkey is the vault key.

### 3.6 Trust statements

Direct trust inputs are kind `37909` (Signer) and kind `37910` (Avatar),
defined in [NIP-37909.md](NIP-37909.md) and [NIP-37910.md](NIP-37910.md).
Kind `37911` joins an avatar to a Signer and carries no trust value. Kind
`37914` rates a Post and is not a hop. Optional `l` labels augment a trust
or rating statement. They are not hops and they are not part of `d`.

- `v = "1"` means trust. It is a hop only when `delegate` is `"1"`. On kind
  `37910` the hop enters the pubkey the avatar resolves to for the asker
  ([§ 3.5](#35-identity-link)).
- `v = "0"` means Neutral (active; not a hop; may carry a reason).
- `v = "-1"` means distrust.
- An empty `v` Deletes the slot.
- `c` optionally scopes trust. Product trust uses `rate:information`.
- One newest valid event is resolved per `(author pubkey, d)`.

An X account and the key it is bound to are one person with one trust. A
statement about an X user is published about the key (kind `37909`) when there is
one, and about the account (kind `37910`) when there is none. The account
statement is then left as it is. When one author has both, the newest is used.
Asking about the Signer reads kind `37909` only. The rule, with a table, is
[ResolverRules.md § One person](ResolverRules.md#one-person).

Avatar trust on X:

```json
{
  "kind": 37910,
  "tags": [
    ["d", "<sha256 of the kind 37910 material>"],
    ["i", "user:id:11348282"],
    ["s", "x.com"],
    ["v", "1"],
    ["delegate", "1"],
    ["c", "rate:information"]
  ],
  "content": "Maintains the library and reviews security reports."
}
```

A post rating:

```json
{
  "kind": 37914,
  "tags": [
    ["d", "<sha256 of the kind 37914 material>"],
    ["i", "post:id:2080659774136291424"],
    ["s", "x.com"],
    ["score", "20"]
  ],
  "content": ""
}
```

Signer trust names a `p` tag and has no `s`. A post does not create a
traversable edge. An avatar creates a traversable edge only when `v` is
`"1"`, `delegate` is `"1"`, and the avatar resolves to a pubkey that the
`bindingFollow` setting accepts.

#### Trust statement content (human reasons)

Kind `37909` and kind `37910` `content` is an optional human-readable reason.
The `v` tag remains the only machine-primary trust input. Prose is
augmentation for humans, not structured protocol data, and it is not part of
graph scoring.

- Empty `content` is a complete statement.
- Timeline chips and quick actions show polarity and the evidence summary,
  not the reason text.
- Reasons appear in path and detail views. The signed event keeps `content`.
  The in-memory edge may carry that column. The hot path does not parse tags
  to find it.
- Signer and Avatar statements may offer an optional short reason. Post
  ratings prefer one-tap publish. Post-level reasons overlap X replies.
- The composer cap is about 144 Unicode characters. Validation may still
  allow up to 1024 for interop.
- Plain text only. Trim, normalize whitespace, and strip control characters
  and injection shapes via `sanitizeTrustContent` before the event is built
  and signed. Display as escaped text.

After local store, relay publish waits 3 seconds, or the time set under Data
Synchronization (1 to 300 seconds). A new statement in the same slot replaces
the waiting one and starts the wait again, so only the last click is published.
Taking back a statement that no relay was offered publishes nothing. The local graph
updates immediately. A replaced addressable winner drops the prior outbox row.

## 4. Product surfaces

Four surfaces. The side panel picks one from the selected subject.

A person must see at a glance which kind of thing a panel is about. The code
and the protocol say Avatar and Signer. **The UI never does.** It says
**X user**, **Nostr user**, **Binding**, and **X post**.

| Panel | Label | Look |
| --- | --- | --- |
| Avatar | X user, person mark | X banner (half as high when there is none), **round** photo |
| Signer | Nostr user, key mark | No banner, **square** photo, purple. Without a kind 0 picture: the generic Nostr picture, never an initial |
| Binding | Binding, link mark | A question with both sides next to each other. No banner, trust score, or trust button |
| Post | X post, post mark | The post itself, small, in a card. No banner, no large photo, no title |

All four have the same three places (`PanelFrame`), so a person always looks for the same
thing at the same spot:

1. **What it is**: the label, at the top left.
2. **The thing itself**: a card over the full width.
3. **The answer**: a pill below the card at the left. **Path** and **Graph** are at the
   right of it, where the panel has them. The button to answer comes next.

The pill next to a name on X's own page stays next to the name.

Round is always an X user and square purple is always a Nostr user, in lists
and in the graph as well.

**X user first.** A key is shown as its X user wherever people are listed or
drawn, and as a Nostr user only when no X user stands in for it. An X user
stands in for a key when the pair is verified, when someone in the viewer's
network has confirmed it, or when the viewer follows a bio alone (Settings →
Graph). Otherwise a bio alone does not count: anyone can put another person's
npub in a bio. The same rule names the key behind an X user.
`GET_SIGNER_AVATARS` answers it for a list of keys in one walk
(`executeSignerAvatarsQuery`). Every row opens the panel of the person it
shows.

```mermaid
flowchart LR
  xChrome[X user chrome] --> avatarPanel[Avatar panel]
  avatarPanel --> bindingPanel[Binding panel]
  bindingPanel --> signerPanel[Signer panel]
  signerPanel --> avatarPanel
  postPanel[Post panel] --> avatarPanel
```

Avatar is the primary trust target. An X user is `user:id:<digits>` with
`s=x.com`. Chrome is the X name, photo, and banner. An avatar has no key and
cannot author events. A Signer is a Nostr pubkey. Its chrome is kind 0 name,
picture, and banner. Trust of a signer is a visit to the Signer panel. A Post
is a rating subject. Binding is not a fourth trust question.

On-page mounts (UserHero, UserAuthor, UserRow, UserRail, UserHover) present
the Avatar. They open the Avatar panel. The trust dialog on those mounts
publishes about the person ([§ 4.5](#45-trust-popup)). The timeline shows one
avatar indicator. See [x-page-chrome.md](x-page-chrome.md).

Operator chrome (AccountBar, Settings) stays the signed-in X user. The header
is not a Nostr switcher. The Signer panel is the place a pubkey is shown as
kind 0.

### 4.1 Avatar panel

The subject is `user:id:<digits>`. The header is X chrome: banner, round
photo, display name, and @handle in the card.

- **Connected on Nostr** is one row: the Nostr user in use, its photo and
  name, and why it is shown (Verified, From X bio, or how many confirmed it).
  With no binding it says so. The row opens the Binding panel. Choosing and
  searching for a Nostr user happens there, not here.
- **Trusted** lists the statements about this X user, and those about the key
  behind it.
- **Trusts** lists what the key behind this X user has said. Without such a
  key it says that outgoing trust is unavailable.
- **Trust or distrust…** (after an answer **Change your answer…**) opens the dialog. The
  button has no color of an answer, as it is not one yet. The answer is about the key when
  there is one, else about the account. The panel shows one trust and does not say which.

An avatar still authors nothing. The list is the key's statements, shown under
the person who made them.

### 4.2 Signer panel

The subject is a pubkey. The card is purple: kind 0 picture and display name, and
the npub on the identity line. It has no @handle and no X chrome. One line says that the name
and photo come from Nostr and can differ from X. A missing kind 0 profile still
shows the npub inside that Signer frame.

- **Connected on X** lists every avatar whose resolution is this pubkey, below
  the trust button. Each row opens that Avatar panel. Losing and contested claims are omitted. A row
  shows **Verified** when the identity link names this pubkey and the pubkey
  binds the avatar, and the claim count when it has claims.
- **Trusted by** lists incoming kind `37909` statements.
- **Trusts** lists the statements this key authored.
- **Trust or distrust…** publishes kind `37909` only.

### 4.3 Binding panel

The direction for this panel, and for how much of the key people see, is
[binding-design.md](binding-design.md). This section is what runs today.

Opened from the **Connected on Nostr** row. It asks whether this X user and
this Nostr user belong to the same person. Each side opens its own panel.
Back returns to the X user. It is not a third profile. The card has the question and
both sides. The answer is in words (`connectionAnswer`): Verified, Confirmed by you,
Confirmed by a number of people (amber when as many name another Nostr user), From X bio,
Not in use, Not confirmed, Removed by you, or Not connected.

- **Resolved status** follows [§ 3.5](#35-identity-link). A verified binding
  shows that signer and marks the pair verified. Otherwise the tally winner is
  shown, or contested when the tally ties. A bio pubkey is shown as the winner
  only when nobody the walk visited has claimed this avatar. A verified pair has
  its own green box, **Confirmed by both sides**. For any other pair, two lines say
  whether the bio names the signer and whether the signer names the avatar.
- **Confirm this pair** publishes the operator's kind `37911`. On a pair the
  operator already confirmed it is **Withdraw my confirmation**. On the operator's own avatar the default pubkey is the vault key.
  When another pair is verified it is **Use this one instead**. Every claim gets
  a new date, later than the claim of the key in the bio, so it overrules that pair.
  When the account confirmed after the operator's statement, the panel says so and
  offers to publish it again.
- **Remove binding** publishes "no binding" for this avatar. **Undo** withdraws it.
- **Choose another Nostr user** opens a dialog. It offers the pairs, the
  operator's network, and every stored profile (`SEARCH_NOSTR_USERS`). A pasted
  npub that is not stored is looked up as kind `0` on the operator's relays, also
  when loading of external profiles is off. It can be chosen without a profile.
  Choosing only shows the pair. Nothing is published before it is confirmed.
- Two tabs. **Confirmed by** lists the authors of the kind `37911` claims on this
  pair. **Other bindings** lists every other signer the walk recorded for this
  avatar. Each opens to the people who named it.

### 4.4 Post panel

A post has no title and no face, so its panel shows the post itself, small, like X shows
one that is quoted (`PostHeader`): author, date, whom it answers, nine lines of text
or all of it, and its pictures. The author opens the Avatar panel, the rest opens the post on X.
A quoted post is a small card inside. It opens in the panel, where it can be rated.
While the panel is open the post has corner marks in the timeline (`SIDE_PANEL_STATE`,
`PANEL_POST_CHANGED`).

The text (1,000 characters) and the addresses of up to four pictures are stored in the `posts` row
(`XPostDetails`), only for posts the user opens or rates. Every other row has the first 40
characters, for the graph and the lists. All of it is local: no event has a word of a
post, so none of it goes to a relay. The picture stays on X. A picture that X hides
behind a warning is not taken.

The post panel rates the artifact with kind `37914`. Stars, labels, and an
optional collapsed note stay as they are. The list of ratings has those with a note first,
then the others, each by name. The list about a person is by name only: it also has
strangers, and a note must not lift them to the top. The author control opens the Avatar
panel of the post's author.

### 4.5 Trust popup

The Avatar panel, the Signer panel, and the x.com trust dialog share one
popup:

- Polarity is Trust, Neutral, Distrust. Delete is available when a direct
  statement exists.
- A **Delegate** checkbox appears only for Trust. The default is on. Checked
  writes `delegate="1"` (the walk may continue). Unchecked publishes Trust as
  an endpoint. Neutral, Distrust, and Delete omit the tag.
- Trust on an X user writes kind `37909` about the key the walk goes to for that
  X user, and kind `37910` when there is no key or the key is the user's own.
  Trust on a Signer panel writes kind `37909`.
- The user never sees two trusts for one person, and is not asked which of the
  two to write. Delete on an X user takes back both statements.
- In Server mode the worker does not know the key, so an X user writes kind
  `37910`.

`PUBLISH_TRUST_STATEMENT` carries `delegate?: boolean`. When `value` is `"1"`
and the field is omitted, the publish writes `delegate="1"`.

- When a key is known behind the X user, the dialog has a link, **Go to the
  Nostr user**. It opens the Signer panel, where the key can be trusted by
  itself.

The dialog on x.com lists what the others said, with their notes, above the field for your
own. The cards on the timeline have the same list: see
[x-page-chrome.md](x-page-chrome.md). Your own answer decides the score, the color, and what
is hidden, but it does not take away what others wrote. After your own rating the panel of a
post lists them too.

On a subject you trust or distrust yourself, the score popup shows the degree 1
score: what the people you trust directly say. When they have come to disagree
with you, a warning sign stands beside "Trusted by you". See
[trust-warnings.md](trust-warnings.md).

### 4.6 Graph

The cockpit graph and the path view are the surfaces. Nodes are labeled
**X user**, **Nostr user**, or **Post**.

```mermaid
flowchart TD
  signerNode[Signer] --> resolved{Does an X user stand in for this key}
  resolved -->|no| showSigner[Draw the Signer with kind 0 chrome]
  resolved -->|yes| showAvatars[Draw each resolved Avatar and omit the Signer]
```

- A signer with one or more resolved avatars is omitted. Each of those
  avatars is its own node. Edges incident to that signer are drawn on each of
  those avatars, matching `AvatarScore` adding the signer's counts onto the
  avatar.
- A signer with no resolved avatar stays a Signer node, with kind 0 chrome.
  The label is Nostr user. It is a smaller, square purple node. X users are
  round.
- The view asks `GET_SIGNER_AVATARS` before it draws, so a key is not drawn and
  then swapped for its X user.
- Opening an X user's node draws what the key behind it has said.
- When the signed-in X avatar resolves to the vault key, that avatar is the
  **You** node. The vault pubkey is not a second node.
- An avatar node opens the Avatar panel. A signer node opens the Signer
  panel. A post node opens the Post panel.

## 5. Database

Development only. Bump the Dexie version so the existing `attentionx` database
is deleted and recreated empty. Relays refill events. There is no import of
the old rows and no row migration.

The graph heap is the runtime source of truth. IndexedDB is the durable copy
used to rebuild that heap and to paint chrome. Panel and timeline reads do
not query IndexedDB per row.

### 5.1 Domain tables

**`nEvents`** replaces `events`. One current winner per addressable slot.
The signed event stays intact: `id`, `pubkey`, `created_at`, `kind`, `tags`,
`content`, `sig`. The heap load does not read `tags`. Every value that load
needs is its own column, filled before insert:

| Column | Written at ingest |
|--------|-------------------|
| `d`, `p`, `i`, `k`, `s`, `c`, `v` | The tag values. `k` is the optional `k` tag (`class:property`), not the event kind. `p` is the signer subject on kind `37909` and the bound pubkey on kind `37911`. `i` is the avatar or post subject. `v` is `1`, `0`, `-1`, or empty for Delete. Kind `37911` has no `-1`. |
| `score` | Kind `37914` score (`0`–`100`, or empty for Delete). That kind has no `v`. |
| `delegated` | True only when trust is `v = 1` and the `delegate` tag is `"1"`. |
| `x`, `y` | Activation and expiration. |
| `l` | Label list. |
| `addressKey` | `kind:pubkey:d`. |
| `state` | Local `demo` marker, when set. |
| `firstSeenAt` | Local bookkeeping. |

Indexes: `id`, `kind`, `pubkey`, `created_at`, unique `addressKey`, `state`.
Kind `0`, `37909`, `37910`, `37911`, and `37914` all live here.
Kind `0` display fields are copied into `signers` at the same write.

**`avatars`** replaces `xIdentities`. One row per X account, keyed by
`twitterId`. Display chrome: handle, display name, icon, banner, verification
badge, affiliation, `lastSeen`, `seenDays`. `identityLink` is the signer
pubkey from the X bio (64 lowercase hex, empty when the bio has no npub).
`identityLinkAt` is when that value was observed. See
[§ 3.5](#35-identity-link) for replace, clear, and several npubs in one bio.
Kind `37911` stays in `nEvents`. There is no second binding
table.

**`signers`** is the kind 0 display cache, keyed by pubkey: name, display
name, picture, banner, and the kind 0 event id. Written when a kind 0 event
is stored. The signed event stays in `nEvents`. A pubkey with no kind 0 yet
has no row. The Signer panel then shows the npub. The signer stream does not
parse kind 0 `content`.

**`posts`** replaces `xPosts`. Chrome only, keyed by `postId`: author avatar
id, handle, capped headline, role, parent id, `lastSeen`, `seenDays`,
`prunedAt`. The rating stays a kind `37914` event. The post row has no score
column.

There is no binding table. Kind `37911` claims are the winning rows in
`nEvents`. `i`, `p`, `s`, and `d` are already columns. They stream into the
heap with the other events. `identityLink` is stored and streamed with the
avatar row. The walk inside `src/graph/trust` is what applies it as the
verified list. See [§ 3.5](#35-identity-link).

### 5.2 Operational tables

These stay, under their current jobs. They are not identity or trust tables,
and they are not part of the graph stream.

| Store | Key | Value |
|-------|-----|-------|
| `outbox` | event id | Per-relay publish status and retry state |
| `syncCursors` | `relayUrl:scopeHash` | `lastSeenCreatedAt`, `lastEoseAt`, retry state |
| `relayObservations` | `relayUrl:eventId` | `firstSeenAt`, `lastSeenAt` |
| `relayHealth` | relay URL | Up, down, or unknown, plus last check |
| `relayErrorLog` | id | Bounded recent relay failures |

`chrome.storage.local` remains the small settings object and the encrypted
vault. It is not the WoT event database.

### 5.3 Load path

Database rows stream into the Graph heap. The requirement is the smallest CPU
cost on that path.

Checks run when an event arrives from a relay or from the user, before the
row is written. That pass validates the signature and the kind, reduces the
slot to the current winner, fills the columns in [§ 5.1](#51-domain-tables),
and copies kind 0 display fields onto `signers`. A row that fails does not
enter the database. An older event for a slot that already has a newer winner
is discarded.

The load into the heap does not check again. It does not verify a signature,
re-check the kind schema, walk `tags`, parse JSON, or run the reducer. `tags`
stays on the row for republish and is not read. The visitor copies columns
onto the heap. The row is already the winner.

The load is one cursor stream per table: `nEvents`, `avatars`, `signers`,
`posts`. Dexie `each` hands the row to `applyTrustEvent`, `applyBinding`, or
the chrome put. The streams do not join tables to build one graph record.
The rehydrate path does not `toArray` a table and then walk it again. An
index range is allowed when it selects the stream (`kind`, `state`). The
avatar stream copies `identityLink` and `identityLinkAt` onto the heap with
the chrome. Kind `37911` rows arrive on the event stream. The load does not
join the tables, and it does not choose the winner. The walk applies
[§ 3.5](#35-identity-link) inside `src/graph/trust`.

After the streams finish, trust, binding, and chrome reads come from the
heap. A heap miss may read one row by primary key and apply it the same way,
still with no check. It does not search other tables to invent the missing
piece.

Outbox, cursors, relay observations, and relay health are not part of these
streams.

## 6. Backend components

### 6.1 Page-world observer and content adapter

The page-world observer starts before X initializes its network clients. It
wraps `fetch` and `XMLHttpRequest` only to inspect cloned successful JSON
responses for accounts and posts. The content decides, not the name of the request, as X
renames them; private areas are never opened (`src/shared/x-data-source.ts`). Original requests
and responses continue unchanged, except the timeline JSON hide filter.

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

The isolated content script validates the bridge source and schema, combines
observed and rendered post IDs, and forwards bounded sanitized batches to the
background. The bridge never receives extension secrets and never gives page
code direct access to extension APIs.

Values received from the page are untrusted and validated again in the
background before they are stored. Unknown response shapes are
ignored. Parsing has strict byte, depth, object-count, and rate limits.

### 6.2 Identity records

- Normalize handles for URLs.
- Ingest sanitized `rest_id` and username observations into `avatars`.
- Keep one current `handle`, `displayName`, and icon per row.
- Bump `lastSeen` on ingest. Set `updatedAt` only when row data changes.
- Store the observed bio npub on the avatar row. Leave kind `37911`
  in `nEvents`.
- Look up avatars by `twitterId`. The handle column is mutable.

### 6.3 Event validator and reducer

On the way in, before the row is written:

- verify the Nostr id and signature;
- enforce kind `37909`, `37910`, `37911`, `37914`, and kind `0`
  rules;
- calculate and verify the deterministic `d` tag;
- resolve addressable replacement by `created_at`, then lexical event id;
- keep a Delete (empty `v` or empty `score`) or Neutral winner, and do not
  revive an older event;
- fill the `nEvents` columns from the tags;
- preserve the signed `tags` array on the row for republish.

Invalid events may be counted for diagnostics. They never enter `nEvents` or
the graph.

### 6.4 Relay synchronizer

The synchronizer uses user-configured relays and stores relay provenance.

Bootstrap:

1. Start from the user's configured root Nostr pubkey or pubkeys.
2. Query kind `37909` events authored by the roots. Do not send `#s`.
3. Validate, fill columns, and store the events.
4. Follow kind `37909` hops (`v` is `"1"` and `delegated` is set) up to the
   configured bounds. Kind `37910` does not expand the pull.
5. Pull kinds `37910`, `37911`, and `37914` for the same authors with
   `#s: ["x.com"]`. Trust in an X account leads to its key when the binding rules
   accept it. Then repeat with the newly discovered authors, nearest first.
6. Kind `0` is fetched for signer
   chrome, and it does not expand the frontier.

Incremental synchronization:

- Store a cursor per relay and query scope.
- Use `since = lastSeenCreatedAt - overlapSeconds` to avoid missing events
  that share a timestamp or arrive late, but reach back no more than two days
  before the last complete answer.
- Deduplicate by event ID.
- Advance a cursor only after end-of-stored-events (EOSE).
- Periodically re-query current addressable slots to detect replacements.
- Retry relays independently with exponential backoff and jitter.
- Absence from one relay is not deletion and it is not distrust.

```ts
interface TrustNetworkLimits {
  maxDepth: number
  maxTotalAuthors: number
  maxEvents: number
}
```

The user sets the last two. People the user trusts directly always count in. See
[architecture.md § Local WoT and synchronization](architecture.md#local-wot-and-synchronization).

### 6.5 In-memory graph

The heap is built by the [load path](#53-load-path), then updated as each
accepted row is written. Relay results do not enter the heap until they have
passed the validator and been stored.

Node types:

- Signer pubkey: traversable when a kind `37909` hop is delegated;
- X avatar (`user:id`): traversable only as the pubkey it resolves to for the
  asker, when the current statement delegates;
- X post ID: terminal rating evidence.

Edge and statement rules:

- a hop is `v = "1"` with `delegated` on kind `37909`, or the same on kind
  `37910` through the pubkey the avatar resolves to for the asker;
- `v = "-1"` is evidence about a subject, not a negative traversal edge;
- `v = "0"` is Neutral: stored in the graph, shown in evidence lists, not a hop;
- an empty `v` or an empty `score` Deletes the slot and contributes no active
  statement;
- kind `37914` never expands traversal;
- context resolution for trust follows exact context, nearest parent, then
  omitted `c`; of one author's statements about an avatar and its key, the newest
  is used;
- expired or not-yet-active newest events contribute nothing;
- path depth, authors, and total events are capped;
- every result retains source event IDs, and path format retains the path view.

The service worker rebuilds the heap from the streams after startup. A write
updates the heap from the row just stored. Correctness does not assume the
heap survived in memory across a worker restart.

### 6.6 Trust query

The panels read one result. Counts are the hitting-degree edges. An avatar
result counts each author once, with the current of their statements about the
avatar and its key.
The percent is the asker's share of trust among scored statements at that
degree: `trust / (trust + distrust)`, as a percentage. Neutral is excluded.
The result is evidence for this asker, this context, and these bounds.

```ts
interface TrustQueryResult {
  subject: TrustSubject
  /** Avatar, signer, or the post's author role on a rating query. */
  subjectRole: 'avatar' | 'signer'
  context: string
  resolution: 'trusted' | 'distrusted' | 'mixed' | 'none'
  trust: number
  distrust: number
  neutral?: number
  trustValue: number
  degree: number
  connected: boolean
  /** Set when this avatar resolved to one signer. */
  resolvedSigner?: string
  /** Avatars whose resolution is this signer. */
  boundAvatars?: string[]
  direct?: ResolvedStatement
  statements: ResolvedStatement[]
  pathView?: GraphPathView
  sourceEventIds: string[]
  computedAt: number
  graphVersion: number
  truncated: boolean
  followTrustThreshold: number
  followTrustRed: number
}
```

`QUERY_RATING` stays the post result: claims, average score at the nearest
hitting degree, the operator's own score when present, and degree. A rating
is never a hop.

The Binding panel reads one payload for an avatar: the identity-link pubkey,
whether the pair is verified, the resolved signer, and, when the pair is not
verified or is overruled, the tally rows (pubkey, count, whether one claim is a
self-bind, degree) plus the operator's kind `37911` and the other authors' claims.
`overruled` and `none` tell when the operator's own statement decides, and
`selfClaims` lists the keys that claim the avatar themselves. A tie
in that tally has no owner. The message is `QUERY_BINDING` with the avatar
subject. It runs the walk for that avatar on to `maxDepth`
(`stopWhenFound: false`). The pairs are every pair that walk recorded: one row
per named pubkey, counting the authors at the degree that opened the row plus
the pubkey's own claim, highest count first. The nearest degree still decides
the resolved signer, so a farther pair can outnumber it. The inverse list on a Signer panel is the avatars whose resolution
is that pubkey, including avatars whose identity link names it. The message
is `QUERY_SIGNER_BINDINGS` with the pubkey subject, sent when the Bindings tab
opens. Candidates come from the heap: the avatars whose identity link names
the pubkey and the avatars a kind `37911` names it for. A bio that no kind
`37911` speaks about needs no walk. For the others, one walk runs on to `maxDepth` with those avatars as subjects, and
the list keeps the ones that resolve to it. With no claim there is no
walk. The request is not timed and not memoized with `QUERY_TRUST`.

### 6.7 Publisher and outbox

Publishing is local-first with a relay regret hold:

1. validate, fill columns, sanitize optional `content`, and sign in the
   service worker;
2. atomically store the event and the per-relay outbox entry with
   `nextAttemptAt = now +` the publish delay (3 seconds by default);
3. update the address winner and the local heap immediately;
4. after the hold, or when Outbox “Publish now” is used, publish independently
   to the configured relays;
5. retain per-relay success and retry status. A worker timer releases a short
   hold, because Chrome alarms cannot be shorter than 30 seconds. One
   `chrome.alarms` entry covers longer waits and a worker that stopped.

Local success does not imply relay delivery. Replacing an addressable slot
deletes the superseded event and its outbox row so the replaced event is not
published. The Application **Outbox** tab (`?page=outbox`) lists held and
queued items. It can publish now, or remove the local row. Removal does not
recall a copy a relay already accepted.

The UI receives the event id, delivery status, and optional `heldUntil`.

## 7. Background messages

The frontend depends on background messages. It does not read IndexedDB or
relays itself. Versioned requests use schema version `1`. Responses identify
version `1`. The groups below are the API. Names match
[src/shared/contracts.ts](../src/shared/contracts.ts).

| Group | Messages |
|-------|----------|
| Session | `GET_PANEL_SESSION`, `GET_STATE`, `SELECT_SUBJECT`, `OPEN_SIDE_PANEL`, `CLOSE_PANEL_NOTES`, `ENSURE_ACTIVE_X_ACCOUNT` |
| Avatar chrome | `INGEST_X_IDENTITIES`, `GET_X_IDENTITY`, `GET_X_IDENTITY_DISPLAYS`, `REPORT_X_BIO_CANDIDATES`, `PREPARE_X_BIO_EDIT`, `INGEST_SAVED_X_BIO` |
| Operator setup | `GET_OPERATOR_X_BINDINGS`, `PUBLISH_X_BINDING`, `MARK_X_BINDING_SETUP`, `GET_KIND0_PROFILES` |
| Trust | `PUBLISH_TRUST_STATEMENT`, `CANCEL_TRUST_STATEMENT`, `QUERY_TRUST`, `QUERY_TRUST_BATCH`, `QUERY_INCOMING_TRUST`, `QUERY_OUTGOING_TRUST` |
| Ratings | `PUBLISH_RATING_STATEMENT`, `CANCEL_RATING_STATEMENT`, `QUERY_RATING`, `QUERY_RATING_BATCH` |
| Graph | `GET_GRAPH_SNAPSHOT`, `GET_GRAPH_NEIGHBORHOOD`, `GET_SIGNER_AVATARS`, `OPEN_GRAPH_PAGE` |
| Sync and outbox | `START_WOT_SYNC`, `STOP_WOT_SYNC`, `GET_WOT_SYNC_STATUS`, `GET_OUTBOX`, `PUBLISH_OUTBOX_NOW` |

This specification adds two fields the panels require:

- `PUBLISH_TRUST_STATEMENT` accepts `delegate?: boolean`, default on for
  Trust, as in [§ 4.5](#45-trust-popup). A `user:id` subject publishes about the
  key when there is one (kind `37909`), else kind `37910`. A `p` subject
  publishes kind `37909`.
- `QUERY_SIGNER_BINDINGS` returns the Signer panel Bindings list in
  [§ 6.6](#66-trust-query).
- `QUERY_BINDING` returns the Binding panel payload in
  [§ 6.6](#66-trust-query).

Messages carry serializable data. The background rejects other extension
origins and validates lengths, numeric ids, contexts, and Nostr identifiers.

## 8. Startup

1. The service worker opens IndexedDB. A version mismatch deletes the
   development database and creates the empty schema.
2. It loads settings and the vault metadata. It does not decrypt a secret
   until unlock.
3. It streams `nEvents`, `avatars`, `signers`, and `posts` into the heap by
   the [load path](#53-load-path).
4. Startup and the 15-minute `chrome.alarms` maintenance run bounded
   incremental relay synchronization when an identity is configured, and they
   retry due outbox entries.
5. The page observer reports sanitized avatar and post observations in
   batches. Those writes update `avatars`, `posts`, and the heap chrome.
6. Trust and rating queries read the heap, including truncation and the
   computation metadata on the result.

## 9. Security, privacy, and abuse controls

- Treat page messages, relay events, and profile text as untrusted. Validate
  them before they are stored.
- Apply strict size limits before parsing or storing data.
- Never expose secret-key material to content scripts.
- Open no X response from a private area (`isPrivateXPath`), and take only public users
  and posts from the others.
- Copy only the public identity tuple from intercepted data. Discard raw
  payloads immediately.
- Never collect request headers, cookies, authorization tokens, direct
  messages, protected-post bodies, or unrelated personalized timeline data.
- Never modify X requests. The only response rewrite is the timeline JSON
  hide filter.
- The own key's kind `37911` follows the bio the user saved. The bio edit assist
  shows a preview and waits for the user. Attention does not submit other X
  posts or account actions.
- Verify the active X account before publishing a claim for that numeric id.
- Use multiple relays. Record provenance and partial failures.
- Preserve evidence for every displayed conclusion.
- Trust results are subjective to the selected root and context.
- Provide local deletion and export controls.

## 10. Optional future services

A future Attention service may provide relay aggregation, precomputed graph
snapshots, and availability for constrained clients. Such a service is an
optimization. Responses include signed source event ids, graph parameters,
and enough provenance for local verification. A mutual npub-to-npub
association is not part of this design. The identity link in
[§ 3.5](#35-identity-link) is the avatar-to-signer column.

## 11. What the running code still owes this specification

The behavior in this document is the specification. The current code is inspiration for the rewrite. Read it for a pattern that already does what this document says, and keep that pattern. Where the current code disagrees with this document, follow this document. A function, column, or screen survives only when it still fits.

The order of the work is:

1. **Data architecture.** Replace the stores, fill the `nEvents` columns before insert, and stream rows into the heap. This is [panel-rewrite.md](panel-rewrite.md) step 1.
2. **Test data and demo data.** After that schema is in place, and before any panel or graph UI work, rewrite the fixtures and the Demo seed so they use `nEvents`, `avatars`, `signers`, and `posts`. The demo must be loadable in Demo mode and must include an avatar with `identityLink` only, a verified pair, and an avatar whose signer comes from the kind `37911` tally. That is the data the UI is built against.
3. **Remove unused code.** Once the new stores are the ones tests and the demo call, delete the old data path. No compatibility shim and no second writer.
4. **Panels and graph labels.** Avatar, Signer, Binding, Post, and the graph filter. They start only after the rewritten demo loads. Each of those increments deletes the screen or branch it replaces.

Modules that still implement the previous schema, the single user panel, or the previous publish routing are listed in [panel-rewrite.md](panel-rewrite.md), in that order. Live X and live relay behavior still need manual verification. Passing automated tests do not establish that.
