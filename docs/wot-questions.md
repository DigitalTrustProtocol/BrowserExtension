# Asking the right questions

Attention is a Web of Trust for **attention**. The protocol only works if
each kind answers one question. Mixing the questions produces likes that
pretend to be trust, or trust that pretends to score a post.

```text
37909  Signer   →  Is this key worth my trust?
37910  Avatar   →  Is this platform account worth my trust?
37914  Post     →  Is this artifact worth my time?
```

Kind `37911` does not ask a fourth question. A binding element joins an
avatar to a Signer. It is not a degree. See
[wot-bindings.md](wot-bindings.md) and
[binding-resolution.md](binding-resolution.md). The Avatar, Signer, and
Binding panels are specified in [design.md](design.md).

An avatar and its Signer are one person. The two questions have one answer when
the avatar resolves to a key: each author counts once, with their newest
statement ([ResolverRules § One person](ResolverRules.md#one-person)).

Answer **trust first** (Signer and Avatar). Then consume ratings only from
people who passed the follow threshold (default 75%). Any kind of value added
later is read the same way: it adds to the trust answer and never changes who is
trusted. Without that walk, a rating is a crowd score (platform
likes, public review sites). With it, the rating is **your network’s advice
on attention**.

```mermaid
flowchart LR
  signerQ["37909: worth trusting this key?"]
  avatarQ["37910: worth trusting this account?"]
  walk["BindingResolver"]
  postQ["37914: worth my time?"]
  signerQ --> walk
  avatarQ --> walk
  walk --> postQ
```

The kinds are specified in [NIP-37909.md](NIP-37909.md),
[NIP-37910.md](NIP-37910.md), [NIP-37911.md](NIP-37911.md), and
[NIP-37914.md](NIP-37914.md). The walk is in
[ResolverRules.md](ResolverRules.md).

## Hard vs soft

| | Signer (`37909`) and Avatar (`37910`) | Post (`37914`) |
| --- | --- | --- |
| Question | Is this subject worth my trust? | Is this artifact worth my time? |
| Value | `v` = `1` / `0` / `-1` / `""` (Delete) | `score` = `""` (Delete) or `0`–`100` |
| Graph | A hop only when `delegate` is `"1"`. An Avatar hop also needs a Signer the avatar resolves to. | **Never** a hop; never grants access |
| Feel | Hard, controllable | Soft, familiar (stars) |

A named context can open a door (`c=security:access:…`) or expand whose
judgments you read. A four-star review must never do either. Product trust
on X uses `c=rate:information`. Publishing trust and a rating about
related subjects is allowed; they mean different things.

## Who signs

A Signer signs every statement. An avatar is a subject. The walk expands an
avatar only through the signer it resolves to for the asker. A post is an
artifact: a post, product, or page. It cannot issue trust.

Binding elements belong with the Avatar and the Signer. A rating may target a
Signer or an Avatar as a statement. It still does not expand the graph. For
people, the default action remains Trust / Distrust. Rating a person is a
soft review of whether to give them time.

## One scroll indicator

While scrolling, show **one** number: the average of active `37914`
scores at the **nearest hitting degree** — the same stop rule as
the trust walk. If you have rated the post, that score is the indicator.
If not, average only the closest trusted cohort (people you trust, then
the next hop, and so on). Farther ratings do not dilute nearer ones.

- **High** → the network would invest time → read
- **Low** → spam, slop, noise → skip
- **None** → no signal yet → you decide

Who rated, which labels, and any comment belong behind a tap. The timeline
is not a review thread.

Product policy (not a protocol MUST): labels such as `spam` or `ai-slop`
MAY hide an item even when another trusted rater scored it high.

## Do not duplicate the host

Hosts already have social gestures. Attention adds the missing **score**.

| Surface | What to offer | Why |
| --- | --- | --- |
| X post (likes + replies exist) | Stars + labels + optional collapsed comment. | Discussion stays in X replies; `content` is the claim note, not a second reply timeline. |
| Product / page with no review | Stars + optional comment + optional labels | The host has no review. You are the review. |

`content` stays optional on the wire. Empty `content` is a complete rating.
On an X post, the composer is collapsed; inbound comments are shown on
tap-through.

A public Like is not a rating: it has no dislike, it is not filtered by
*your* web of trust, and it does not answer “worth my time.”

## Labels are shortcuts, not a second protocol

Optional `l` tags (`insightful`, `genuine`, `funny`, `ai-slop`,
`misleading`, `spam`, …) are the *why*. They live on the same
replaceable rating event. Clients MAY map them onto whole stars
(insightful → `100` / 5★, genuine → `80`, funny → `60`, AI slop → `40`,
misleading → `20`, spam → `0`). One author, one subject, one site, one
purpose context: **one review**.
