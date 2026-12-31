# Demo WoT data construction

Local **Demo** mode seeds a bounded Web-of-Trust graph for the panels and the
graph. `SEED_DEMO_WOT` clears the local demo rows and writes them again. It
does not publish to relays and it does not put demo ids in the outbox.

Demo does not remove Live `posts` rows. Leaving Demo clears every
`identityLink` that is the demo key derived for that account; links read from a
real bio stay.

The rows live in the current stores:

| Store | What the seed writes |
|-------|----------------------|
| `nEvents` | Kind `0`, `37909`, `37910`, `37911`, and `37914`. Columns `d`, `p`, `i`, `k`, `s`, `c`, `v`, `score`, `delegated`, `x`, `y`, `l`, `addressKey`, and `state` are filled before insert. `state` is `demo`. `addressKey` ends in `:demo`. |
| `avatars` | Chain chrome plus any observed X accounts. `identityLink` is 64 lowercase hex or `""`. `identityLinkAt` is when a non-empty link was written. |
| `signers` | Kind 0 display for every demo signer, including the tally witnesses. |
| `posts` | Observed post chrome only. The seed never invents a `post:id`. |

The heap load reads those columns. It does not read `tags`. GraphManager
streams `identityLink` with `setIdentityLink`. It does not bind an avatar to
`demoActorPubkey`.

## Three avatars the panels open

| Avatar | Id | `identityLink` | Kind `37911` |
|--------|----|----------------|--------------|
| Elon (verified pair) | `44196397` | `demoActorPubkey` of that id | One event from that signer: author = `p` = that key, `i` = `user:id:44196397`. The bio column and this self-bind are the verified pair |
| SpaceX (confirmed by a witness, not verified) | `34743251` | `demoActorPubkey` of that id | One claim, by the first witness, that names the bio key. No event by that key itself |
| NASA (tally winner) | `11348282` | `""` | Three claims from witness signers the root trusts at one degree. Two name `demoActorPubkey` of that id. One names a loser. That is a strict nearest-degree tally, not a tie |

Tesla (`13298072`) is a verified pair like Elon. The walk does not follow a key
that only a bio names, so every avatar on the way to NASA has a kind `37911`
behind it.

Every other demo author gets two kind `37911` rows for its own X user: one by
its own key and one by the first witness. So the lists and the graph show X
users. The three witnesses have none, and stay as the examples of a Nostr user
without an X user. With Settings → Graph on "Only when the X bio and the key confirm each
other", the walk stops at SpaceX. The signed-in X, when it is not NASA, gets
`identityLink` set to its derived key, plus the same two rows. Witness ids
`880001`, `880002`, and `880003` are signers only. They are not avatar rows.
The tally winner is NASA's own demo key. The loser is the third witness key. The
winner cannot be a witness: the root trusts the witnesses, and trust in a
person's key is trust in the person
([ResolverRules § One person](ResolverRules.md#one-person)), so NASA would be at
degree 1.

## What the panels show

The live walk gives this after a seed. `expectDemoPanels` in
`src/background/backend.test.ts` checks it.

| Panel | Result |
|-------|--------|
| Avatar trust | Elon at degree 1, SpaceX 2, Tesla 3, NASA 4. NASA has 3 trust and 1 distrust |
| Binding panel | Elon is verified. SpaceX resolves to its bio key with 1 claim and is not verified. NASA resolves to its own key with 2 claims; the loser is listed with 1 |
| Nostr user panel, Connected on X | Elon's key lists Elon, Verified with 1 claim. SpaceX's key lists SpaceX with 1 claim. NASA's key lists NASA with 2 claims. The loser lists nothing |
| Signer trust of a chain key | `none`. No kind `37909` names it; the walk reaches it through the avatar |

## Authors and subjects

Each author slot is `demoActorPubkey(twitterId)`. The key is derived when
the event is built. It is not a second column on `avatars`. The seed writes
a kind 0 signer for every chain author and every tally witness. Kind 0
`name` / `display_name` come from the avatar chrome, so Elon's signer is
named Elon Musk. There is no `picture`, so the UI shows the generic Nostr
photo. That same signer key is
what `identityLink` stores, and it is the author of a kind `37911` when the
avatar is verified.

Graph You is `demoActorPubkey(signed-in X)`, or `demoOperatorPubkey()` when
nobody is signed in. That sentinel is not a vault key and is not Browser
Sync `GET_STATE.pubkey`. Re-reporting the same X id does not re-seed.

| Handle | Twitter id | Hop |
|--------|------------|-----|
| `elonmusk` | `44196397` | 1 |
| `spacex` | `34743251` | 2 |
| `tesla` | `13298072` | 3 |
| `nasa` | `11348282` | 4 |

Kind `37910` (`i` = `user:id:…`, `s=x.com`, `c=rate:information`) is trust
of an avatar. The positive spine is root → Elon → SpaceX → Tesla → NASA.
Root does not trust SpaceX, Tesla, or NASA directly. Kind `37909` (`p`, no
`s`) is trust of a signer: the hop mesh between extras, plus root's three
witness trusts. A `user:id` statement is not rewritten into a `p` statement.
One person gets one opinion: an author that the mesh already trusts or
distrusts by key gets no second statement about its X user.

Kind `37914` rates only the latest observed post of each chain account.
Elon and SpaceX posts are rated from hop 1. Tesla's latest is hop 2. NASA's
latest is hop 3. Missing posts stay missing.

Statements carry the `test:attentionx-demo` tag and a note of placeholder text
(`demoWotNote`: "Lorem ipsum dolor sit amet …"). The accounts are real ones from the
timeline. Who trusts whom is random and only a picture, but a readable note would put
words in their mouths. The rule: people we invented may write something readable, as
on the website and in the store pictures. Accounts we do not control get placeholder
text, also where it is clear that it is Demo. Demo itself has no invented people: it gives
accounts of the timeline an invented signer. The same author always writes the same note, and no two in one
list are the same.

On X each mark next to a name has a blue "DEMO" tag, on posts, in lists, and on profiles
(`demoStyleText` in `src/content/ui/signals.ts`), so a picture cut out of the page shows
it too. It is only style: it comes and goes with the mode, and nothing of X moves.

"Demo: made up. Nobody really said this." (`content.demoMadeUp`) is on the user card,
the score card, and the star card on X, and on Path and Graph. The windows to trust and
to rate say it in their own notice, and the side panel has "Demo mode" at the top.
Signatures are the unsigned demo sentinel (`sig` of 128 zeros). Ingest does
not verify that signature.

One recent account is the example for [trust-warnings.md](trust-warnings.md):
You trust it, and afterwards two of three hop-1 authors distrust it. It is an X
user that is neither an author nor on the chain. With too few observed accounts
there is none.

## Growth

After the seed, a newly observed X account is woven in the background. The
current demo key authors one kind `37910` onto that account. That account's
derived key authors kind `37910` toward Elon and up to two peers. Growth
writes the two kind `37911` rows for a new author, does not write a `p` row for
the same person, does not run in Live, and
stops when one more account could go over `DEMO_WOT_MAX_STATEMENTS`
(`isDemoWotFull`). It must not wait for exactly that number: every account brings
at least two statements, so at 1,999 it once tried every account ever seen, at each
start of the worker, and a click of the user waited up to 20 seconds behind it.
`trustGraph` is published on a trailing debounce.

Everything that grows with the number of accounts seen stays out of the way of a
click. `DemoEdges` looks up who said something about whom, instead of reading the
whole network for each account, and a start of the worker queues no more accounts
than there is room for.

Switching the signed-in X does not delete events already stored. The account
you are on trusts the one you left, unless that pair is already a kind
`37910`.

## Source files

| Area | Location |
|------|----------|
| Plan, identity rows, growth plan | `src/shared/demo-wot.ts` |
| Planner tests | `src/shared/demo-wot.test.ts` |
| Seed | `src/background/backend.ts` (`#seedDemoWot`) |
| Seed and panel tests | `src/background/backend.test.ts` (`expectDemoPanels`) |
| Growth queue | `src/background/demo-wot-grow.ts` |
| Who said something about whom | `src/background/demo-edges.ts` |
| Signed relay-shaped copy | `scripts/test-relay/sim/events.ts` (`presetDemoEvents`) |

The relay script signs the same kinds for the local test relay. `identityLink`
is not a relay field, so on a relay-only import Elon's avatar has no signer
and the walk stops at Elon. NASA still resolves to the tally winner. That
script does not replace `SEED_DEMO_WOT`.

## Do not reintroduce

1. Notes that say something about a real account or post.
2. Anonymous author grids that never sign as Elon.
3. A root trust of SpaceX, Tesla, or NASA that collapses their hop.
4. Invented `post:id` values.
5. `bindIdentity` / `demoActorPubkey` aliasing inside `putIdentityChrome`.
6. Writing `eventNpub`, `postNpub`, or `proofSource` onto `avatars`.
7. Signing demo ingest with the vault, or enqueueing demo events to relays.
