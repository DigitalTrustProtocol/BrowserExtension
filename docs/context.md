# Context

`c` names the duty a trust statement is about. The same pubkey can be trusted
for one duty and not for another. Kind `32009` and kind `32010` both carry
`c`. Kind `32011` does not: a bind is not a duty.

Omit `c` for a general statement. A named duty falls through to that empty
statement when no slot on the path is occupied. Empty `c` is the last step
of the walk.

## Scheme

One verb, then nouns. The walk moves left, so the first word is the broadest
delegation of that duty.

```text
verb
verb:realm
verb:realm:object
verb:realm:object:part
```


| Segment  | Role                         | Rule                                                               |
| -------- | ---------------------------- | ------------------------------------------------------------------ |
| `verb`   | The duty                     | Exactly one. A second duty is a second context, not a second word. |
| `realm`  | The whole pile of that duty  | Required once an object follows.                                   |
| `object` | One thing you might withhold | A noun. Not a platform, not an id.                                 |
| `part`   | A piece of that object       | Optional. Add it only to withhold it from the object.              |


A realm is a pile you would hand over in bulk. An object is one item you
might withhold. `collection` is a realm. `stamps` is an object.

Tokens are lowercase. One word each. The platform stays on `s` (`x.com`).
It is not part of `c`.

Words to the right of the verb are nouns. `access:door:front` is the door
duty. `grant:access:door` is rejected: `grant` would make doors, licenses,
and spending one inheritance.

## Walk

A client asks for one path. The first occupied slot wins:

1. The exact path.
2. Each shorter parent, down to the verb.
3. The omitted `c`, when nothing above it is occupied.

Neutral (`v = "0"`) occupies the slot. A Delete does not: the walk continues.
The walk never moves right, and it never moves sideways to a sibling.

A grant of `rate` covers every rating pile. A grant of `rate:information`
does not cover `curate` or `access`. A grant of `curate:information:email`
does not cover the feed.

## What the path cannot say

A longer path is a stricter right. When a wider right is not a shorter path,
the issuer publishes a separate event for each right.

A category C license includes the cars in category B. `license:vehicle:c` is
not a parent of `license:vehicle:b`, and storing C under B hides it from a
client that asks for B, because that client does not look at children. The
State publishes both `license:vehicle:b` and `license:vehicle:c`. A car check
asks for `b` only. Revoking the truck deletes `c` and leaves the car.

Two independent limits are two events, or a list the checker requires
together. They are not another parent. Class B, glasses, and daylight do not
fit in one chain.

## Delegation

Kind `32009` and kind `32010` both carry `delegate`. On kind `32010` the
walk enters the pubkey the avatar resolves to for the asker.
Without one the statement is an endpoint.

The most specific context also decides for a hop. A general Trust with
`delegate="1"` and a Neutral for one duty is no hop when the question is about
that duty. An avatar and its pubkey are one person: the context walk is done for
each of the two, and the newer result is used
([NIP-32010](NIP-32010.md#the-current-statement)).

`delegate` is not part of `d`. Changing it replaces the same slot. Read it
only when `v` is `"1"`. Otherwise ignore it. A missing tag means the same
as `"0"`.


| `delegate` | Meaning                                                     |
| ---------- | ----------------------------------------------------------- |
| `"1"`      | The walk may continue through this subject.                 |
| `"0"`      | Endpoint. The subject holds the duty and cannot pass it on. |


A check always needs the endpoint event. A filter for delegations alone is
not enough.

One exception to the single verb: `issue:` followed by a whole context means
"may issue that right." `issue:license:vehicle:b` lets an officer issue
class B. It does not make the officer a class B driver. `issue:license:vehicle`
covers every class under it.

## Examples

### Rate information

People rate information for you, on the timeline or somewhere else. You get a
rating on that information and decide what to do with it. Trusting someone
to rate is not a door, a license, or the right to act as you.

```text
rate
rate:information
```

`rate:information` means "I accept this person's ratings of information."
`rate` means every kind of rating. Neither one inherits `access` or `license`.
A plain `v = "1"` with no `c` rates the feed only when no `rate` slot is occupied.

The trust control has a delegate checkbox.


| Checkbox  | Tag            | Whose ratings count                        |
| --------- | -------------- | ------------------------------------------ |
| Checked   | `delegate="1"` | Theirs, and the people they trust to rate. |
| Unchecked | `delegate="0"` | Theirs only. The walk stops.               |


Trust Bob at `rate:information` and distrust him at `rate:information:mail`.
He still rates the feed. A client that asks about mail reads the distrust.

### Curate a pile

Curation is a harder duty: the person decides what is kept or dropped.

```text
curate
curate:information:email
curate:collection:stamps
```


| Statement                  | Email | Stamps          |
| -------------------------- | ----- | --------------- |
| `curate`                   | yes   | yes             |
| `curate:information:email` | yes   | no              |
| `curate:collection:stamps` | no    | only the stamps |


`curate:information:email` does not make Bob a rater of the feed. `rate` and
`curate` are different verbs.

### Verify senders, not the message

A person can delegate sender checks to a trusted party. That party reads the
From line and accepts or rejects the sender. With `delegate="1"`, the party
can use its own trusted network: a sender approved by someone that party
trusts for this same duty is approved. With `delegate="0"`, only the party's
own decision counts. Unlisted senders stay in quarantine. The party cannot
read the message.

```text
curate:information:email:sender
```

The grant is that path and nothing above it. A grant of
`curate:information:email` would satisfy the sender check, because the walk
moves left, and it would also allow reading the mail.

The allow list is a separate set of events, one per sender. Quarantine is
what the mailbox does when no entry matches. It is not a context.

### A door

```text
access
access:door
access:door:front
```

`access` is every opening. `access:door:front` is one door. A license does
not inherit from `access`. A client asks for the front door, not for `access`.

### A driving license

The State is the author. The driver is the subject.

```text
license:vehicle:b
```

`b` is category B, cars up to 3.5 t. A truck is `license:vehicle:c`. An
automatic-only restriction is narrower:

```text
license:vehicle:b:automatic
```

A full B license satisfies an automatic ask, because that ask walks left to
`b`. An automatic-only license does not satisfy a plain `b` ask.

### The DMV

The State delegates `license:vehicle` to the DMV with `delegate="1"`, so a
checker may continue from the State to the DMV.

The DMV gives an officer `issue:license:vehicle:b` with `delegate="0"`. The
officer may ask the signing server to issue class B. The officer cannot pass
that job on: the walk stops on this event. The signing server checks that
this issue right is live, then the DMV key signs the driver's
`license:vehicle:b`, also with `delegate="0"`. The driver holds a license and
cannot issue one.

The police trust the State's npub and read the DMV's statement about the driver.   
The DMV officer is not on that path. When the officer's issue right expires or is   
replaced, licenses already signed stay valid. Revoking the DMV key does void   
them: that withdraws the authority that signed every license.

The DMV key is the single signing key for those licenses. A leak lets an
attacker license anyone until the State cuts the DMV.

### Same person, two duties

Dana rates information (`rate:information`) and is not trusted with the front
door (`access:door:front` absent, or `v = "-1"`). One statement cannot do both
jobs. The feed client and the door client ask different paths.