# WoT bindings

How the asking user decides that a platform avatar and an npub are the same
person.

Kind [37911](NIP-37911.md) is one author's acceptance that an avatar is an
npub. This document is how those events are gathered for the user who is
asking. The wire format stays in [NIP-37911](NIP-37911.md). Trust of the
Signer stays kind [37909](NIP-37909.md). Trust of the avatar stays kind
[37910](NIP-37910.md).

## Rule

A binding counts inside the asking user's web of trust.

Two lists answer. A verified pair is checked first, then the unverified list.
The asker's own statement overrules a verified pair when it is newer
([binding-resolution.md](binding-resolution.md#the-askers-own-statement)).
A key that only the bio names comes last.

## Verified list

`avatars.identityLink` is the signer pubkey read from that account's bio.
The walk does not build this list. It checks it first, in
`src/graph/trust/Bindings.ts`.

The pair is verified when that signer also has a kind `37911` for this avatar in
memory. Every other claim is then ignored, except a newer statement by the asker.
Without it, the bio is only a hint:
any claim in the unverified list is used before it.
The product rules are in [design.md § Identity link](design.md#35-identity-link).

One npub may have several avatars, including several on the same scope. One
avatar has one identity-link npub. When the pair is not verified, the
unverified list below is the resolution.

## Unverified list

The unverified list resolves avatar to npub and npub to avatar from the
asking user's web of trust.

It is a list of binding elements. The same element answers both directions.

### Binding element

A binding element is one avatar–npub pair. It has a degree, and it stores
every binding of that pair recorded at that degree. A binding is one
author's kind `37911` with `v = "1"`. The other values add nothing.

| Field | Meaning |
| --- | --- |
| Avatar | `i` + `s` |
| Npub | `p` |
| Degree | Walk degree of the authors recorded on the element. `0` is the asker. |
| Bindings | Each author at that degree who asserts this pair |

Degree `0` is a recorded degree. A missing element is the only "no degree"
case.

A **self-bind** is a binding whose author and npub are the same key. Every
other author on that element is an external claim. A self-bind counts as
one claim, the same as an external claim. Anyone can sign one. It is
recorded at the degree where the walk visited that signer. The asker's own
event is one author, so degree `0` names at most one npub for an avatar.

### Recording

Recording follows the score rule. The first degree that opens a pair owns
the element. Authors at that same degree all record on it. A later degree
leaves the element as it is.

The list starts with the asking user's own kind `37911` events. Each active
pair becomes a binding element at degree `0`.

The trust walk then visits nodes from the asker toward a target, or out to
a chosen degree. Kind `37911` is read from nodes the walk visits. It does
not add hops. The walk still expands on kind `37909`.

At degree D, for each active kind `37911` of a visited node:

1. The pair has an element whose degree is below D. Leave that element as it is. A degree-2 node does not record on an element at degree `0` or `1`.
2. The pair has an element at degree D. Record this author's binding on it.
3. The pair has no element. Create one at degree D and record the binding.

```text
record(author, avatar, npub, degree):
  element = unverified[avatar, npub]
  if element exists and element.degree < degree:
    return
  if element is missing:
    element = new element(avatar, npub, degree)
  element.bindings.add(author)
```

A prebuilt list uses this same function. Building early changes when the
element is created. It does not change the degree stored on it.

On a score, `if (degree && degree < current)` treats degree `0` as missing,
because `0` is falsy. Binding elements treat degree `0` as a real degree.
The test is `element exists and element.degree < current`.

### Where it is built

| Runtime | When |
| --- | --- |
| Extension | Up front, for the asking user, out to the degree the client keeps. |
| Personal server | Up front, on that user's graph. |
| Global server | In parallel with the walk. Each degree records its elements as the walk reaches that degree. |

An element is visible at degree D when its degree is D or lower. A list
built up front still answers that way, so a degree-5 element stays unused
while the walk is at degree 2. On the global server the farther element
does not exist yet.

## One avatar, one npub

One npub may have many avatars on the same scope. Each avatar resolves on
its own. That is not a conflict.

One avatar resolves to one npub. Several npubs for that avatar are a
conflict. The list keeps every element. Identification returns one npub, or
no binding.

## Identifying a pair

During the walk, resolve one avatar at the current degree. The nearest
degree is the lowest degree among elements for that avatar with degree ≤
current.

Each author at the nearest degree counts once, on the one npub their kind
`37911` names. A self-bind is one of those claims when its signer was
visited at that degree. A claim from a farther degree stays unused, and a
self-bind is no exception.

The score carries the tally. Each row is an npub, its vote count, and
whether one claim is a self-bind. More than one npub in the tally is a
conflict. The client shows that disagreement when a winner was chosen and
when the count was tied.

1. The identity-link column names this avatar's signer, and that signer's kind `37911` for this avatar is in memory. That npub is the result. The other claims are ignored.
2. The tally is empty. The identity-link npub is the result, not confirmed. Without one there is no binding.
3. One npub has strictly more votes than each other npub. That npub is the result.
4. Two or more npubs share the highest count. There is no resolution. The avatar joins no npub, and the resolver does not merge scores for it.

From the npub side, collect every avatar whose result is this npub. An
avatar with no resolution adds nothing.

The walk hops through a result only when the `bindingFollow` setting accepts its
evidence. A key that only the bio names is not accepted by default. See
[binding-design.md](binding-design.md#how-strong-a-binding-is).

When the avatar resolves, that avatar and that npub are one subject for the
score at this degree. Each author has one vote, their
[current statement](ResolverRules.md#one-person) about either of the two. The verified answer is the global list. The tally stays on the score.

## Context

A binding has no context. Kind `37911` carries no `c`. Both lists ignore
`c`. The same pair holds in every trust context the resolver is walking.
Scope `s` stays on the avatar. It names the platform.

## Example

Asking user U.

Verified: avatar A ↔ npub P. Lookup of A returns P. An unverified element
for A does not replace it.

U's own kind `37911`, recorded at degree 0: avatar B ↔ npub Q.
Element (B, Q), degree 0, author U.

| Degree | Author | Binding | Result |
| --- | --- | --- | --- |
| 0 | U | B ↔ Q | Create (B, Q) at degree 0 |
| 1 | N1 | B ↔ Q | Degree 0 is below 1. (B, Q) stays as it is |
| 1 | N2 | B ↔ R | Create (B, R) at degree 1 |
| 1 | N1 | C ↔ S | Create (C, S) at degree 1 |
| 1 | N2 | C ↔ T | Create (C, T) at degree 1 |
| 1 | N1 | E ↔ S | Create (E, S) at degree 1 |
| 1 | N3 | E ↔ S | Same degree. Record N3 on (E, S) |
| 2 | N4 | C ↔ S | Degree 1 is below 2. (C, S) stays as it is |

Each author has one active kind `37911` per avatar. At degree 1 the walk
identifies:

- A ↔ P from the verified list.
- B ↔ Q from degree 0. (B, R) stays in the list at degree 1. Q remains the pair.
- C ↔ S and C ↔ T, one claim each. No resolution. C joins neither. N4 at degree 2 is an external claim, so it adds no vote. The tally is S: 1, T: 1.
- E ↔ S. One npub at degree 1, with N1 and N3 both recorded. The tally is one row.

Three nodes at degree 1 bind avatar T to npub X. Y's self-bind, visited at
degree 2, names T. It is farther away, so it adds no vote. X wins with 3. The
tally has one row, X. The pair with Y stays in the list, so the client can show
that Y was also claimed.

| Claims | Result |
| --- | --- |
| Three nearer claims T ↔ X, self-bind T ↔ Y one degree farther | X. Votes 3 and 0. The farther claim adds no vote. |
| Self-bind for P1, four external claims for P2, same degree | P2. Votes 1 and 4. Tally shows P1. |
| One external for P1, one external for P2, plus P1's self-bind, same degree | P1. Votes 2 and 1. |
| Three claims for P1, one claim for P2 | P1. Votes 3 and 1. |
| One claim for P1, one claim for P2 | No resolution. Tally shows both. |
| P1 self-bind plus one external, P2 self-bind plus one external | No resolution. Votes 2 and 2. |
| Degree 1 is one claim each for P1 and P2, and P1's self-bind is at degree 2 | No resolution. The farther self-bind adds no vote. Votes 1 and 1. |

## Relation to kind 37910

The lists here answer the asker's question during the walk: which avatar and
which npub are one subject. Kind [37910](NIP-37910.md#the-current-statement) then
says which statement of each author is used about that subject. That npub is also the hop target of an active kind `37910` with `delegate="1"`,
when the `bindingFollow` setting accepts its evidence.

## In this repository

The pair check sits in `BindingResolver`, on the degree loop. Each claim is
pushed onto the avatar it names in `Bindings.ts`. Verified list first, then
the vote count. A bound avatar's score keeps the winning row.

`Graph.iToP` and `Graph.pToI` are one map from avatar to pubkey. They are
not the verified list or the unverified list.

Each active kind `37911` is indexed twice on the heap: on its author's node
(`Node.bindings`, the from list) and on the npub it names
(`Node.incomingBindings`, the to list). `Graph.identityAvatars` is the reverse
of `identityLinks`: pubkey to the avatars whose identity link names it.
These tell which avatars could resolve to an npub. They do not tell which
claims count for the asker; the walk decides that.

## References

- [NIP-37911](NIP-37911.md) — the bind event. No `c`, not a hop.
- [NIP-37910](NIP-37910.md) — one author's avatar trust and the current-statement rule.
- [NIP-37909](NIP-37909.md) — trust of the Signer. The walk expands here.
- [context.md](context.md) — `c` is a duty. A bind is not a duty.
- [wot-questions.md](wot-questions.md) — trust and rating stay separate questions.
- [binding-resolution.md](binding-resolution.md) — the degree procedure and the scenarios.
