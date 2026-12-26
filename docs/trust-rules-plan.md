# Trust rules plan

**Status, 2026-12-26: step 1 is built and waits for the user's test. Step 2 is
decided and not built.** The lasting rule for step 1 is in
[ResolverRules.md § One person](ResolverRules.md#one-person). Delete this file when
step 2 is built too.

## Decisions

1. **Trinary trust is the base.** `1`, `0`, and `-1` are resolved first. That
   finds the people whose word counts. Ratings, and any value type added later,
   are read only from those people and never influence trust.
2. **Bindings are part of the base.** A kind `32011` can change where the walk
   goes while it runs. A rating cannot.
3. **The latest statement wins, per author.** When one author has a statement
   about the key (`32009`) and one about an account bound to that key (`32010`),
   the newer one is used, whatever its value. A later Neutral on the key
   overrides an older trust of the account. This replaced the layer rule in
   [NIP-32010](NIP-32010.md#the-current-statement), where the account always won.
4. **One binding answer.** The rule uses the binding the walk itself
   resolves, under the user's `bindingFollow` setting. There is no second,
   stricter rule. The app cannot know the correct answer, so the trusted network
   decides, even when it is wrong.
5. **The follow threshold applies to everything.** Only people at or above it
   (default 75%) count in any calculation, ratings included.
6. **The most specific context wins**, for hops as well as for the subject.
   Trusting a person in general and distrusting them to drive a car are two
   statements, and the second one answers only the question about driving.
7. **Relay hints are accepted**, and suggested relays are stored per Nostr key.
8. **One person, one trust.** To the user, an account and its key are one
   person with one trust. When the account has a key, the statement is about the
   key and the account is left untouched. The user never sees two statements, and
   never sees a context. See [One trust in the UI](#one-trust-in-the-ui).

Not planned:

- Re-issuing account trust automatically to match the key.
- Asking the user to choose between "everywhere" and "only this account". Two
  visible trusts for one person confuse a casual user.

In practice the key decides, because the UI always writes to the key when there
is one. An account statement can be the newer one only when the key was not known
at the time, or when another app wrote it.

## The rule

For each author, and an account the walk has bound to a key, take the author's
active statements about the key and about the account:

1. The most specific context wins.
2. With the same context, the newest `created_at` wins.
3. With the same second, the key wins, so that every reader gets the same answer.

Use the winner's value and its `delegate`.

| Older | Newer | Result | Follow their advice? |
| --- | --- | --- | --- |
| Account: Trust | Key: Trust, `delegate="1"` | Trust | Yes |
| Account: Trust, `delegate="1"` | Key: Trust, `delegate="0"` | Trust | No |
| Account: Trust, `delegate="1"` | Key: Neutral | Neutral | No |
| Account: Trust, `delegate="1"` | Key: Distrust | Distrust | No |
| Key: Trust | Account: Distrust | Distrust for the account | Not through the account. The key's own trust still leads there |
| Key: Neutral | Account: Trust, `delegate="1"` | Trust | Yes |
| Key: Distrust | Account: Trust, `delegate="1"` | Trust for the account | No, see below |
| only one active statement | | That statement | Only for Trust with `delegate="1"` |

The table is about one author. The threshold is then applied to all authors at
the nearest degree, as today.

- One author counts once. The two statements are never added together.
- A deleted statement, or one outside its time window, is not active and does not take part.
- An account with no binding, or with a tie, uses the account statements.
- Every statement stays stored.
- A question about the key itself reads key statements only, as today.
- The nearest claims decide the binding. Once it is known, it applies to everyone
  who has spoken, also when it was found later than their statements. Changed while
  building: otherwise the user's own click on a key would not show on the account
  when only the network names that key.

**An account statement never reopens a key that the same author distrusts.** The
account can read as trusted, but that author's trust does not lead the walk
through the key. Only a new statement about the key changes that. A distrusted
key never speaks today either.

## One trust in the UI

The user presses Trust, Neutral, Distrust, or Delete on a person. The service
worker chooses what to publish. The UI does not.

| The account | Publish about |
| --- | --- |
| Has no key | The account (`32010`) |
| Has a key | The key (`32009`). The account statement is left as it is |

- The button shows one value: the author's effective statement by [the rule](#the-rule).
- Say that a statement about a key counts on all sites. Left out for now, because
  X is the only site. Add it with the second site.
- **Delete must clear both.** If an older account statement is active, deleting
  only the key statement would bring it back, and the trust would seem to return.
- An account trusted before its key was known needs no migration. The account
  statement counts until the user next presses a button.

"Has a key" means the binding the walk resolves (decision 4), including one that
only the user's network names. A stricter condition for the button was proposed
and not adopted: a wrong binding is an edge case. The cost is known. With a wrong
network binding, the user signs trust for the wrong key, and that statement stays
until the user changes it.

## Step 1: trust rules (built)

These belong in one step because all of them decide who counts.

| Change | Where | Before |
| --- | --- | --- |
| The latest of the two statements counts, per author | `AvatarScore` in `src/graph/trust/Score.ts`, `BindingResolver.ts` | The two scores are added. Trust in the key and distrust of the account reads as mixed |
| Trust in the key answers a question about the account | `trustWalkKind` in `src/graph/query.ts`, and the subject's incoming edges in `BindingResolver.ts` | Only kind `32010` is read, so the account shows no evidence |
| A newer key trust with `delegate="0"` stops that author's hop through the account | `tryBind` and `AvatarScore.delegated` | An account statement with `delegate="1"` still hops |
| Someone else's key trust without `delegate` does not block the hop | `filterSigners` marks a refused signer `visited`, and `expandAvatars` then skips the account | The hop is lost |
| Distrust of the key counts once | `AvatarScore.meetsThreshold` | It counts twice |
| Same answer alone and in a batch | `Score.ts`, `src/graph/score-read.ts` | The score can depend on what else is in the query |
| One button publishes about the key or the account, and Delete clears both | The trust publish handler in `src/background/backend.ts`, and the callers in content and popup | The button on an account always writes the account statement |
| Ratings use the follow threshold | `ratingResolveOptions` in `src/graph/ratings/ArtifactRatingResolver.ts`. Add the threshold to `ratingWalkKey`. Correct the comment "Hops stay at 1" in `src/graph/types.ts` | Fixed at 1% |
| The most specific context wins on hops | `expandNode` in `BindingResolver.ts`: keep the first valid edge per author and subject | Edges from every matching context are added |

Check these too, because they read the asker's own statement or the same edges:
`statementFromEdge`, `direct`, and `circle` in `query.ts`; `matchCircle`;
`backtrack` for paths; `src/graph/binding-query.ts`;
`src/content/trust-summary.ts`; `src/content/ui/trust-dialog.ts`.

### Tests

Add them to the shared resolver suite. Change an existing test only when it pins
a rule that this plan reverses, and say so in the hand-off.

- [x] Every row of the rule table, for the result and for the hop.
- [x] The same rows when the author is the asker, and when it is someone the asker follows.
- [x] Newer Neutral on the key over an older delegated account trust: Neutral, no hop.
- [x] Same `created_at`: the key wins.
- [x] Older Distrust on the key, newer delegated account trust: the account is trusted, no hop.
- [x] Deleting the key statement brings the account statement back.
- [x] Binding by each `bindingFollow` level, "no Nostr user", a tie, and a farther binding.
- [x] Two accounts bound to one key: one author counts once.
- [x] The same subject gives the same answer alone and in a batch.
- [x] Another author's non-delegated key trust does not block a hop.
- [x] A rating from someone below the threshold does not count, and one at the threshold does.
- [x] Specific Neutral over general delegated trust: no hop. Specific trust over general distrust: hop.
- [x] The button publishes the right kind with no key, a confirmed key, an own binding, and a network-only binding.
- [x] Delete with an older account statement: no trust is left.
- [x] `npm run check`, then the debug browser with `npm run ax`.

### Known effects

Report these in the hand-off, because they change who is trusted:

- Some accounts change color, and some people are followed who were not before, or the other way round.
- Some ratings disappear.
- Pressing a button on an account with a key now changes the person on all sites.

- Trust about a key does not move when a person changes key.
- In Server mode the button still writes to the account, and the server uses the
  old rule.
- Delete on a Nostr user panel takes back the key statement only. An older account
  statement by the same user then counts again.

Stop after step 1 and let the user test it.

## Step 2: relays

- Accept a kind `32011` whose `p` tag has extra elements, as
  [NIP-32011](NIP-32011.md) already says. The two checks are in
  `src/lib/nostr/kind-32011.ts` and `fillKind32011Columns` in
  `src/lib/nostr/nip32009.ts`.
- Add an optional column for suggested relays to `SignerRecord`
  (`src/storage/types.ts`, table `signers`).
  - Do not index it and do not raise `ATTENTIONX_DB_VERSION`. A new version
    deletes the local database.
  - The row is written and deleted together with the key's kind `0`, and
    `eventId` is required. The suggestions must survive both, and must also work
    for a key with no kind `0`.
- Feed the suggestions into `planAuthorRelays` (`src/relay/author-relays.ts`).
  Do not add a second path. Keep its limits: 2 relays per author, 8 in total.

Proposed limits, not yet confirmed by the user:

- The key owner's own kind `10002` list goes first. A suggestion is used only when there is none.
- Take suggestions only from the asker, the key's owner, or people at or above the follow threshold.
- Public addresses only (`isPublicRelayUrl`). A contacted relay sees the reader's IP address and who the reader asks about.

## Follow-ups, not part of either step

- **A hacked account.** With one trust, distrust would hit the whole person. The
  answer is to separate the account from the key: one action, "This account is no
  longer this person", that publishes "no Nostr user" and a distrust of the
  account. The key keeps its trust. "No Nostr user" counts only for the asker
  today, so followers would need a rule for it. Proposed, not confirmed.
- **People disagree about the signature.** Show a tie, and how many people stand
  behind each binding. Described in [binding-design.md](binding-design.md).
- **Other sites.** `youtube.com` and `github.com` need the scope in the graph
  node id, and YouTube ids must keep their upper and lower case.

## Documents to update

Done for step 1. Step 2 changes NIP-32011, architecture.md, and design.md again:

- [NIP-32009](NIP-32009.md), [NIP-32010](NIP-32010.md), [NIP-32011](NIP-32011.md): the layer rule, replaced by the current statement
- [ResolverRules.md](ResolverRules.md), [binding-resolution.md](binding-resolution.md), [wot-bindings.md](wot-bindings.md), [binding-design.md](binding-design.md)
- [context.md](context.md), [design.md](design.md), [architecture.md](architecture.md), [data-layers.md](data-layers.md), [nostr-protocol.md](nostr-protocol.md)
- [wot-questions.md](wot-questions.md), [NIP-32014](NIP-32014.md): the threshold for ratings, and that later value types use the same walk
- [README.md](README.md) in this folder: its line about the layer rule
- `.cursor/rules/attentionx-architecture.mdc` and `.cursor/rules/graph-wot.mdc`
