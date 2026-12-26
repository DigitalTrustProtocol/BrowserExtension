# Binding resolution

How a walk turns kind 32011 claims into avatar ↔ npub results.
Product rules stay in [wot-bindings.md](wot-bindings.md). This document is
the procedure and the scenarios.

## Rule

Resolve one avatar at a time.

A verified pair is checked first: the identity-link column on `avatars` names an
npub, and that npub has a kind `32011` for this avatar. Other claims are then not
part of the contest. Only the asker's own statement can overrule it, when it is
newer than that npub's claim. Otherwise the procedure below is the winner. An npub that
only the identity-link column names is the answer when there are no claims. The
three cases are in [design.md § Identity link](design.md#35-identity-link) and
[wot-bindings.md](wot-bindings.md).

One npub may have many avatars. Each avatar has its own tally. The winner
of avatar i1 does not change the tally of avatar i2, and it does not remove
that npub from any other tally.

An avatar names one npub, or it names none. From the npub side, the result
is every avatar whose tally chose that npub.

There is no second pass, no global sort of pairs, and no deletion of
losing combinations.

## What is stored

Verified, checked first. One avatar, one npub. No degree. The walk does
not build this list.

Unverified slots, one per avatar–npub pair:

| Field | Meaning |
| --- | --- |
| Avatar | `i` node index |
| Npub | `p` node index. A different node from the avatar. |
| Degree | Degree of the authors on this slot. `0` is the asker. |
| Count | Authors at that degree who assert this pair. |

A claim is one visited author's active kind 32011 (non-empty `p`). An
unbind adds nothing. The same author is recorded once.

Recording:

```text
record(avatar, npub, degree):
  slot = slots[avatar][npub]
  if slot exists and slot.degree < degree:
    return
  if slot is missing:
    slot = { degree, count: 0 }
  slot.count += 1
```

The first degree that opens a pair owns that slot. A later degree does not
add to it. A different npub for the same avatar is a different slot and
keeps its own degree.

Nested maps are the key. Avatar index and npub index are different nodes,
and each index can be larger than 32 bits. `slots[avatar].get(npub)`.

## How one avatar resolves

```text
resolve(avatar):
  verified = identityLink(avatar) is set and that pubkey claims this avatar
  own = the asker's kind 32011 for this avatar: a claim, or "no binding"
  ownDecides = own exists and (not verified or own.created_at > claim.created_at)
  if ownDecides and own says "no binding":
    return none
  if verified and not ownDecides:
    return that pubkey    # verified
  slots = slots[avatar]
  if slots is empty:
    return identityLink(avatar), or none    # a bio alone
  nearest = minimum slot.degree
  tally = counts of slots whose degree is nearest
  if one npub has a strictly higher count:
    return that npub
  return none    # a tie. The bio does not settle it
```

### The asker's own statement

The asker's claim is recorded at degree 0, so it is the nearest there can be. It
needs a date only against a verified pair. Equal dates keep the verified pair.
The date compared is that of the kind `32011` by the bio's key. The bio itself
has no date.

"No binding" is a kind `32011` with an empty `p` and `v = "-1"`. It is read only
from the asker. By anyone else it adds nothing, as an unbind does. A plain unbind
is not a statement, so a verified pair is used again after it.

Whether the walk may hop through that answer is a separate question, asked with
`bindings.follow`:

| `follow` | Hops through |
| --- | --- |
| `confirmed` | A verified pair |
| `own` | Also a claim at degree 0, the asker's own |
| `network` (default) | Also the winner at the nearest degree |
| `bio` | Also a bio alone |

Degree 0 is a real degree. The test is `slot.degree < current`, including
when the stored degree is 0.

The nearest degree is the whole contest. Farther slots stay stored and
add no votes. Counts from two degrees are never added together.

A tie at the nearest degree returns no npub. The tally can still be shown.
The resolver does not merge that avatar into an npub.

## How an npub resolves

```text
avatars(npub):
  result = []
  for each avatar in slots:
    if resolve(avatar) == npub:
      result.add(avatar)
  return result
```

This is a read of decisions already made. It is not another vote, and it
does not drop an avatar because the npub was chosen elsewhere.

## Scenarios

Pairs are `p ↔ i` with a vote count. Unless a scenario says otherwise,
every claim is at the same degree and nothing is verified.

### 1. Two avatars, one strong npub

| Pair | Votes |
| --- | --- |
| p1 ↔ i1 | 4 |
| p1 ↔ i2 | 2 |
| p2 ↔ i1 | 2 |
| p2 ↔ i2 | 1 |

i1's tally is p1: 4, p2: 2. i1 resolves to p1.

i2's tally is p1: 2, p2: 1. i2 resolves to p1.

p1's avatars are i1 and i2. p2's avatars are empty.

p2 ↔ i2 remains stored with 1 vote. It loses because i2's own tally prefers
p1. p1 ↔ i1 winning is not what removes it.

### 2. Two avatars, two npubs

| Pair | Votes |
| --- | --- |
| p1 ↔ i1 | 4 |
| p2 ↔ i1 | 2 |
| p1 ↔ i2 | 2 |
| p2 ↔ i2 | 5 |

i1 resolves to p1. i2 resolves to p2.

p1's avatars are i1. p2's avatars are i2. Neither result reads the other
avatar's tally.

### 3. Tie

| Pair | Votes |
| --- | --- |
| p1 ↔ i1 | 2 |
| p2 ↔ i1 | 2 |

i1 resolves to none. p1 and p2 gain no avatar from i1. Both slots stay
stored so the tally can show the disagreement.

### 4. Degree 0 beats a larger later tally

Degree 0, the asker's own claim: p1 ↔ i1, count 1.

Degree 2: p2 ↔ i1, count 8. Also p1 ↔ i2, count 8.

i1's nearest degree is 0. Tally is p1: 1. The eight degree-2 claims stay
on their slot and add nothing. i1 resolves to p1.

i2 has no degree-0 slot. Its nearest degree is 2. Tally is p1: 8. i2
resolves to p1.

p1 now has i1 and i2. The degree-0 link did not block p1 from winning i2.

### 5. A later claim for a new npub stays unused

Degree 0: p1 ↔ i1, count 1.

Degree 1: p2 ↔ i1, count 1. New slot, degree 1.

resolve(i1) uses degree 0 only. Result p1. The degree-1 slot is kept and
does not vote.

### 6. Same degree, several authors, one npub

Degree 1: two authors assert p1 ↔ i1. One slot, degree 1, count 2.

i1 resolves to p1.

### 7. Verified

Verified: i1 ↔ p9.

Degree 0: p1 ↔ i1, count 1. Degree 1: p2 ↔ i1, count 4.

When the claim at degree 0 is not newer than p9's own claim, resolve(i1) returns
p9 before any slot is read. When it is newer, resolve(i1) returns p1. If the asker
says "no binding" later than p9's claim, resolve(i1) returns none. Other avatars
still use their own slots. p9 can also be the result of another avatar's tally.

### 8. Farther self-bind

A self-bind is one claim, at the degree where its author was visited. It has no
vote at any other degree.

Nearest degree for i1 is 1: p1 count 1, p2 count 1. p1's own kind 32011 for i1
was visited at degree 2. It is stored and adds nothing. i1 stays a tie.

The asker claims p1 at degree 0. p2 claims i1 for itself at degree 3. i1 resolves
to p1.

If the only claim is a self-bind, its degree is the nearest degree and the
ordinary rule applies.

### 9. A bio alone

i1's bio names p9, and p9 has no kind 32011 for i1.

With no claims, resolve(i1) returns p9, not verified. With the default `follow`
the walk does not hop through it. With one claim for p1 at any visited degree,
i1 resolves to p1.

## What the resolver does with a result

When resolve(avatar) returns an npub, that avatar and that npub are one
subject for the score at this degree. Each author has one vote in it
([ResolverRules § One person](ResolverRules.md#one-person)). The tally travels with the score.
A verified result is the same join. An empty result joins nothing.

While the walk is at degree D, a slot with degree above D is invisible.
A list built ahead of the walk still answers that way.

## In the walk

`BindingResolver` runs this procedure inside the degree loop. Nothing scans
a layer for claims, and no avatar searches.

- **Recording is a push.** When a signer is allowed to speak at degree D,
  each of its active kind `32011` is recorded onto the avatar it names, as
  `record(avatar, npub, D)` above. D is the signer's own degree. The asker
  is `0`. A signer is recorded once per walk, including when an avatar
  binds it in the same degree it already stands in the layer.
- **Resolving is a lookup.** An avatar in the layer reads its own slots.
  The tally is redone only after a claim changed one of its rows.
- **Self-bind.** A row holds `external`, the authors at the row's degree,
  and `self`, the npub's own claim, met at `selfDegree`. Only claims at the
  avatar's nearest degree vote.
- **Sideways.** A signer bound in this degree is recorded after the first
  pass, at depth 1. Each claim wakes the avatar it names when that avatar is
  waiting. `bindings.expand.sideways` is the depth allowed inside one
  degree. `0` binds from the claims recorded when the degree opened and
  nothing else. A claim that is too deep for this degree binds at the next.
- **Waiting.** With sideways above `0`, an unbound avatar waits. A claim at
  a later degree binds it, and it joins that degree's layer through its
  signer. Its own trust stays at the degree where it was met.
- **First resolution stands.** A claim recorded sideways after an avatar
  bound does not reopen that avatar in the same degree. The stored tally
  still shows every row.
- **Bio last.** With `follow: 'bio'`, an avatar that no claim could bind in this
  degree is bound to its bio key after the sideways step.
- **Subjects.** An avatar subject resolves when the walk ends, from the
  strongest evidence recorded, whatever `follow` is. Trust in its key counts for
  the avatar only when `follow` accepts the binding. `stopWhenFound: false` walks on to `maxDepth`, so
  claims out to that depth are recorded first.
- **Product default.** Every local trust and rating walk passes
  `sideways: 1` (`WOT_BINDING_SIDEWAYS_DEFAULT` in
  `src/shared/wot-binding-sideways.ts`). The Binding panel query
  (`QUERY_BINDING`) and the Signer panel query (`QUERY_SIGNER_BINDINGS`) pass
  `stopWhenFound: false`, so they read claims out to `maxDepth`. The
  timeline batch still stops at the first hit.

The scenarios above also run through the walk in
`src/graph/resolver-bindings.test.ts`, on every resolver in
`src/graph/resolver-suite.ts`, with the events inserted in two orders.

## Leave out of the implementation

- A sorted chain of pairs per node, and one link object in two chains.
- Choosing the strongest pair in the whole degree, then deleting both
  nodes and repeating.
- Blocking an npub at degree 2 because some other avatar resolved to it
  at degree 0.
- A lookup that walks downward until two tops are the same object.

Those steps are what make one winner invalidate another combination. The
scenarios above are settled without them.

## References

- [wot-bindings.md](wot-bindings.md) — verified list, unverified elements, tally on the score.
- [NIP-32011.md](NIP-32011.md) — the bind event. No `c`, no `v`, not a hop.
