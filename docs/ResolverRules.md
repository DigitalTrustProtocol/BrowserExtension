# Trust walk rules

Rules of the local walk in `src/graph/trust/BindingResolver.ts`, exported as
`StepResolver`.
This is the list to check. Other documents that describe the same walk are at the end.

The asking user is degree 0. A subject’s degree is the step that matched an author to it.

## Kinds

| Kind | Role in the walk |
|------|------------------|
| `37909` | Signer trust. Evidence when the score kind is `37909`. A hop when the signer is kept. |
| `37910` | Avatar trust. A hop only through a linked signer. |
| `37911` | Avatar bind. Recorded onto the avatar it names when its author is allowed to speak. Not a hop and not a degree. |
| `37914` | Rating evidence when the score kind is `37914`, from people who pass the follow threshold. Never a hop. |

The score kind defaults to `37909`. Hops still walk `37909` and `37910`.

## One degree

`next` does this, in order, for the layer already opened:

1. Drop signers that are not allowed to speak. You are always allowed.
2. Record the kind `37911` claims of the signers who are still allowed. Each claim is pushed onto the avatar it names.
3. Bind avatars in this layer, and avatars a claim woke, to signers. A newly linked signer's claims are recorded too, and may bind another avatar (see Sideways passes).
4. Match those signers to subjects that are still waiting.
5. Stop the walk when every waiting subject has trust or distrust evidence. An avatar whose key is not settled yet can keep the walk going (see [One person](#one-person)). With `stopWhenFound: false` the walk goes on to `maxDepth`.
6. Otherwise expand the allowed signers, and expand each linked avatar through its signer, into the next layer.

Binding finishes before the next layer is built.

## Degree

- The walk starts at degree 0. You are the only node in that layer.
- Each `next` that is allowed to run increases the degree by one, before matching.
- A matched trust or distrust edge sets the subject’s degree to that number.
- A subject with no trust or distrust evidence ends at degree 0. Neutral does not count.
- An avatar that is asked about takes the degree of the nearest author with trust or distrust about the person.
- Linking an avatar to a signer does not increase the degree. The signer is matched in the degree the avatar is already in.
- An avatar the walk met unbound waits (sideways above `0`). When a later claim binds it, it joins that degree's layer through its signer.

Alice publishes both the avatar trust and the bind. The target Bob signs is degree 3, not 4:

1. You expand to Alice.
2. Alice’s edge places the avatar on the next layer.
3. The avatar is in the layer. It binds to Bob, and Bob’s edge matches the target at degree 3.

The same shape, one degree earlier, when you expand to Alice and the avatar together: the target is degree 2. When the bind author is one signer hop past Alice, the target is degree 3.

## Who may be expanded

You are expanded.

Another signer is expanded when both are true:

- the trust percent is at least the follow threshold (default 75);
- `delegated` is greater than 0.

`delegated` increases by one for a `+1` edge that has `delegate` set. A `+1` without `delegate` does not open that signer. Distrust and Neutral do not increase `delegated`.

A signer who fails that test is refused and is not expanded.

**Trusted without `delegate`.** When ratings are asked for, a signer who passes the threshold and only lacks `delegate` is heard: its own ratings of the subject count, at its own degree. It is still not expanded, its claims about keys are not recorded, and its trust or distrust of other people is not evidence. An avatar trusted without `delegate` lets its signer be heard in the same way. See [context.md § Rate information](context.md#rate-information).

An avatar is expanded only when it is linked to a signer that has not already been expanded, and the same test passes for the person, with one vote per author (see [One person](#one-person)). A signer refused by its own statements can still be expanded through its avatar: one author's `+1` without `delegate` on the key does not take back another author's delegated trust of the avatar. The walk then follows that signer’s outgoing edges. An avatar with no signer is not expanded. A second avatar that names a signer already expanded does not open that signer again.

## Evidence

Evidence is incoming edges of the score kind, in the score context. The first valid in-scope edge from each author is kept. An edge from a node to itself is not evidence.

Trust (`+1`) and distrust (`-1`) increase `count`. Neutral (`0`) does not. The first Neutral-only pass is kept when no later degree scores trust or distrust. A later trust or distrust replaces it.

Subjects remember edge indexes. The same edge added again does not increase the count.

## One person

An avatar and the key it is bound to are one person. An author can have a kind `37909` about the key and a kind `37910` about the avatar. Only the current one of the two is used, for its value and for its `delegate`:

1. The most specific context wins, within a kind and between the two.
2. With the same context, the newest `created_at` wins, whatever its value. A later Neutral on the key overrides an older trust of the avatar.
3. In the same second, the key wins, so every reader gets the same answer.

| Older | Newer | The avatar reads as | A hop? |
|-------|-------|---------------------|--------|
| Avatar: Trust | Key: Trust, delegated | Trust | Yes |
| Avatar: Trust, delegated | Key: Trust, not delegated | Trust | No |
| Avatar: Trust, delegated | Key: Neutral | Neutral | No |
| Avatar: Trust, delegated | Key: Distrust | Distrust | No |
| Key: Trust, delegated | Avatar: Distrust | Distrust | Not through the avatar. The key's own trust still leads there |
| Key: Neutral | Avatar: Trust, delegated | Trust | Yes |
| Key: Distrust | Avatar: Trust, delegated | Trust | No |

- One author counts once. The two statements are never added together.
- A deleted statement, or one outside its time window, does not take part. The other one is then used.
- The last row is a rule of its own: a statement about an avatar never reopens a key that the same author distrusts. Only a new statement about the key does.
- A question about the key reads kind `37909` only.
- An avatar with no binding, or with a tie, reads kind `37910` only.
- For the hop, authors who met the key at another degree than the avatar have no vote in it.

**Which key.** The binding the walk itself resolves, under `bindings.follow`. There is no second, stricter rule. A binding can be wrong. The asker's network decides, and the asker can overrule it.

**A key that is found later.** The nearest claims decide the binding, as always. Once it is known, it is applied to everyone who has spoken, nearest author first. Otherwise the asker's own statement about the key would not show on the avatar when only the network names that key. So the walk goes on past a first answer, within `maxDepth`, only while both are true: the binding is not settled, and an author at least as near as the answer has a statement about a key that some claim names.

**Publishing.** The user sees one person and one trust, and is not told which statement is written. The service worker (`#publishTrustStatement` in `src/background/backend.ts`) writes to the key when the avatar has one, else to the avatar. It leaves an older avatar statement as it is, and dates the new one so that it is the newest. Delete takes back both, on the panel of the X user and on that of the Nostr user, or the older avatar statement would come back. When the key is the user's own, the avatar is written. In Server mode the worker does not know the binding, so the avatar is written.

**Lists.** "Trusted by" and "Trusts" show the current statement and not the other one.

## Scope, time, and context

An omitted scope list keeps every edge. An empty scope list matches no edge that lacks a scope. An edge with a scope must be in the list.

An edge outside its `activate` / `expire` window at `now` is ignored. The default `now` is the current unix second.

Traversal uses `trustContext`. Evidence uses `scoreContext`. Both default to the empty context. A longer context also sees its parent buckets, then the bare kind bucket. For one author and one subject the most specific valid statement counts and the others do not, for evidence and for hops.

## Bounds

`maxDepth` is capped at 7. When the option is omitted, the cap is 7. The product slider default is 4; that default is applied by the caller, not by this class.

`maxDepth` is the degree of the subject. The people who are heard are one step nearer: with 4, what people up to three steps away say. The walk ends there. It does not look up whom the last ones trust, because nobody asks those, and they are more people than all the others together.

In Attention every walk goes as far as the setting Max degree: scores, ratings, notes, and which key belongs to an account (`#walkBounds` in `src/background/backend.ts`). With 1 only the user's own answers count.

`deadline` is how many degrees may start. `0` stops before degree 1. Passing the deadline sets `timeStop.truncated` to `time`. A hit from a degree that was allowed to start still stands.

A missing observer, or a subject list with no known nodes, returns no scores. Unknown subject ids are omitted.

## Your own answer and your circle

With `circle: true`, a subject the asker trusts or distrusts itself is asked about once more, at degree 2, against the layer the asker trusts directly. Those edges are stored on `score.circle`. They do not touch the score, its degree, or its edges, and no later degree is asked. A person counts only when the walk would hop through them: trusted enough, and delegated. A key that is both trusted and bound counts once. The asker and the subject's own key do not count. The other subjects of the same walk are not affected. See [trust-warnings.md](trust-warnings.md).

## What others said

`nearestOthers` finds people with a statement about one subject, whether the asker made one or not. It never changes a score. The same people may speak as for the score, in the same walk, but it does not end at the nearest answer: it goes on until it has as many as wanted, or `maxDepth`. It returns the nearest first. At the same distance those whom most people one step nearer trust come first, then the newest.

- The caller says which statements it takes, for example only those with a note. When nobody made one, no degree is opened.
- An account and its key are one person here too, so only the current statement of an author counts, and a later one without a note hides an earlier one with a note.
- The asker, the subject, and the subject's own key are left out.
- `distance` is that of the person: 1 for somebody the asker trusts directly. The degree of the subject is one more.
- Only one subject at a time. It is for a card or a panel that opens, not for a timeline.

## Path

`format: 'path'` backtracks each found subject through stored edge authors, as kind `37909`. When the walk reached a signer through its avatar, the trust edges point at the avatar, so the path goes signer, avatar, then the authors that trust the avatar. An avatar the walk did not go through (not trusted enough, met later than its signer, or reached only by trust in its key) is left out. The walk stops at you, at a score with no edges, or at a score already recorded for an earlier subject. A subject with no evidence stays as its own score at degree 0.

## Which bindings are hops

`bindings.follow` is the weakest evidence that lets an avatar lead to its npub: `confirmed`, `own`, `network` (default), or `bio`. The caller passes the user's setting. See [binding-resolution.md](binding-resolution.md#how-one-avatar-resolves).

The asker's own kind `37911` comes before a verified pair when it is newer than the claim of the key in the bio. With `v = "0"` it says that the avatar has no npub, and then the avatar leads nowhere. See [binding-resolution.md](binding-resolution.md#the-askers-own-statement).

## Sideways passes

`bindings.expand.sideways` is how deep a chain of binds may go inside one degree. Claims of the layer's signers are depth `0`. A signer bound from those claims records its own claims at depth `1`, and so on. A claim deeper than `sideways` binds its avatar when the next degree opens. `0` binds from the claims recorded when the degree opens and nothing else, and an unbound avatar does not wait. The product default is `1` (`WOT_BINDING_SIDEWAYS_DEFAULT`), for every local trust and rating walk. This is not the context-path rule. Context paths never move sideways to a sibling segment.

## Other documents

These describe the same walk, or a piece of it. They are not copies of this file.

| Document | What it says about the walk |
|----------|------------------------------|
| [architecture.md § Local WoT](architecture.md#local-wot-and-synchronization) | Bounded breadth-first walk. `p` subjects are traversable. An avatar is traversable only as the pubkey it resolves to for the asker, when the kind `37910` delegates. Post `i` subjects stay terminal. Ratings never expand traversal. |
| [context.md § Walk](context.md#walk) and [§ Delegation](context.md#delegation) | Context lookup walks left: exact path, then parents, then omitted `c`. Neutral occupies a slot. Kind `37910` `delegate="1"` enters the pubkey the avatar resolves to for the asker. Without one the statement is an endpoint. `delegate` is read only when `v` is `"1"`. The sentence “the walk never moves sideways” is about context segments, not avatar bind passes. |
| [NIP-37909.md](NIP-37909.md) | Wire format of Signer trust. `v` is `1`, `0`, `-1`, or empty. |
| [NIP-37910.md § The current statement](NIP-37910.md#the-current-statement) and [§ Delegation](NIP-37910.md#delegation-delegate) | `v="1"` with `delegate="1"` is a hop through the pubkey the avatar resolves to for the asker. No accepted pubkey, or `delegate` omitted or `"0"`, is an endpoint. Of one author’s statements about an avatar and its key, the most specific is used, and then the newest. |
| [NIP-37911.md](NIP-37911.md) | Wire format of the avatar bind. No `c`. `v` is `"1"` with a `p`, `"0"` for "no binding", or empty to withdraw. Not a hop. |
| [wot-bindings.md](wot-bindings.md) | How the asker records avatar ↔ npub pairs by degree. Kind `37911` is read from visited nodes and does not add hops. Identifying a pair merges that avatar and that npub into one score at the current degree. |
| [binding-resolution.md § What the resolver does](binding-resolution.md#what-the-resolver-does-with-a-result) | A resolved avatar and its npub are one subject for the score at this degree. A slot whose degree is above the current degree is invisible. |
| [wot-questions.md](wot-questions.md) | Signer, Avatar, and Post are three questions. Ratings are not hops. |
| [NIP-37914.md](NIP-37914.md) | Rating wire format. The walk uses these events as evidence only. |
| [data-layers.md](data-layers.md) | Which `s` and context the product asks the walk to use on X. |
| [src/graph/trust/README.md](../src/graph/trust/README.md) | The trust package is the only walk. `BindingResolver` is that walk, including path backtrack. |
| [architecture.md § Digital Trust Protocol](architecture.md#digital-trust-protocol) | Names the four kinds and points here for the degree rules. |
