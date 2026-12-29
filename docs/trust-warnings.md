# Trust warnings

**Status: partly built.** The rule runs in the worker, and the warning shows in
both score popups and in the trust dialog on X. What is still missing is listed
under [Where it shows](#where-it-shows).

A trust warning tells you that people you trust have come to disagree with a
statement you made yourself.

> **You trust this account.** 3 people you trust have distrusted it since.

It is a reason to look again. It never changes your statement, your score, or
what you see.

## Why it is needed

DTP does not prevent anything by itself. An X account can be sold, hacked, or
simply change, and no rule can stop that. The correction comes from people:
they notice, they distrust the account, and those who trust them see it.

That correction does not reach everyone. The trust walk stops at the nearest
answer ([ResolverRules.md § One degree](ResolverRules.md#one-degree)). When you
trusted the account yourself, your own statement is that answer, at degree 1.
Ten people you trust can distrust the account and you still read "Trusted".

So the people who trusted the account directly are the last to find out, and
everyone who follows them keeps seeing their old trust.

Your own statement should still win. The warning only makes sure you hear the
others.

## You against your degree 1, and nobody further out

The comparison is always between **you** and **the people you trust directly**.
When degree 2 disagrees with degree 1, that is not a warning. It is their
disagreement, and the normal score already settles it.

For the same reason, the score popup on a subject you trust or distrust yourself
shows the **degree 1 score**: what the people you trust directly say. Your own
answer alone would always read 100% or 0%, which tells you nothing. The heading
stays "Trusted by you". When nobody you trust has said anything, it says that.

## When it shows

Four terms:

| Term | Meaning |
| --- | --- |
| Your statement | Your active Trust or Distrust on this subject, and its date |
| Your circle | The people you trust directly with Delegate on, and whose key is known. Not you, and not the subject itself |
| Opposite | A statement on the same subject and context with the other value |
| New | Dated later than your statement |

Show the **warning** when both are true:

1. At least **2** people in your circle have a **new opposite** statement.
2. More of your circle hold the opposite value than hold yours, counting old
   and new.

If there is a new opposite statement but the warning rule is not met, the panel
shows a **quiet line** instead: "1 person you trust has distrusted this account
since."

Details that follow from this:

- **You need a statement of your own.** Without one, the normal score already
  shows what your network thinks.
- **People with no opinion do not count.** Neutral, expired, and retracted
  statements are no opinion.
- **Not "all".** One person who never updates an old statement would otherwise
  silence the warning for good.
- **What you already knew does not count.** If they distrusted the account
  before you trusted it, you made your choice with that in view.
- **Delegate off means you did not ask for that person's advice,** so they do
  not count here either.
- **Each key counts once,** even when it has several X accounts.
- **Strangers cannot trigger it.** Only people you chose are counted.

The number 2 is a starting value. Tune it with the first community.

### Examples

You trusted the account in January. Dates below are your circle's statements.

| Your circle | Result |
| --- | --- |
| Distrust in March, distrust in April | **Warning.** 2 new, 2 against 0 |
| Distrust in March | Quiet line. Only 1 new |
| Distrust in March and April. Trust from three others | Quiet line. 2 new, but 2 against 3 |
| Two distrusts from last year | Nothing. Neither is new |
| Distrust in March, distrust last year | Quiet line. Only 1 new |
| Neutral in March and April | Nothing. Neutral is no opinion |

## It works both ways

The rule is the same when you distrust an account and your circle has since come
to trust it:

> **You distrust this account.** 3 people you trust have trusted it since.

Without this, the system would only push towards distrust, and nobody would get
a second chance.

## Answering it

| You choose | What happens |
| --- | --- |
| **Change your statement** | Trust, Neutral, Distrust, or retract, as usual. The warning no longer applies |
| **I checked, I still trust it** | Your statement is issued again with today's date. The warning disappears |
| Nothing | The warning stays. Your statement still counts |

**Re-issuing is the reset.** Your statement is now newer than theirs, so nothing
is "new" any more. The warning returns only when 2 more people disagree after
that date and they are still the majority.

This needs no new event kind and no "dismissed" flag:

- Re-issuing publishes the same statement to the same slot. It must keep the
  value, Delegate, labels, and note. The note can be edited first.
- It is **public**, like every trust statement. People who follow you can see
  that you looked again, which is useful to them.
- Any new statement from you on this subject has the same effect.
- The warning itself is private. It is computed on your device and is never
  published.

## Show the reasons

A number puts pressure on people. A reason helps them check. The warning lists
who disagrees and what they wrote, newest first:

> **Anna** · Distrust · March 14
> "Sold in March. Now posts crypto ads."

People without a note are listed with their statement alone. Notes are other
people's text. Show them as plain text, exactly as the statement list does.

## Where it shows

| Place | What | Status |
| --- | --- | --- |
| Score popup, on X and in the panel | The degree 1 score, a sign beside "Trusted by you", and one line that says why | Built |
| Beside "Trusted by you" in the X user panel and the Nostr user panel | The sign. The popup on it has the words | Built |
| Trust dialog on X | The sign and the line, where you can answer it | Built |
| X user panel and Nostr user panel | The quiet line, the reasons, and "I checked, I still trust it", directly above the trust button | Not built |
| Timeline, wide user lists, and profile header | The sign takes the place of the check mark beside "Trusted by you". The words are in its tooltip and label. Warning only, never the quiet line | Built |
| Notifications, badges, sounds | **Never.** An app that protects attention does not compete for it | |

The mark must differ from the Distrust color, or it reads as a verdict. It also
needs a text label for screen readers. Every new string goes in every locale.

Post ratings have no warnings. A rating is about one post and is not trust.

## For implementation

The rule is a plain comparison of statements. It is not a walk and does not
produce a score.

- **The walk asks one more degree.** On a subject you answered yourself,
  `BindingResolver` goes on to the people you trust directly, records their
  statements (`score.circle`), and stops. The score and the degree do not
  change. This also settles how a trusted X account leads to its key: by the
  same bindings as every other hop.
- **The rule is one function,** `trustCircle` in
  [`circle.ts`](../src/graph/circle.ts). The result carries it as the optional
  field `circle`. The UI does not decide the rule.
- **Not in Server mode.** The server's answer has no `circle`, so the popup
  shows the score as before.
- **No timeline cost.** The chip mark travels with the batched trust query that
  runs today. No new request per post. See
  [architecture.md § Timeline CPU](architecture.md#timeline-cpu-and-responsiveness-product-rule).
- **The nearest-answer rule stays as it is.**

**A renewed old opinion looks new.** Only the newest statement in a slot is
kept. Someone who distrusted the account for years and re-issues it today counts
as new. This is a known choice: they did look again.

## Limits

- **Only linked people can warn you.** An X account you trust that has no known
  key cannot sign anything. The warning is as good as the number of linked
  people in your circle, which makes linking part of onboarding.
- **Your circle can be wrong together.** The warning says they disagree with
  you, not that they are right. This is why the reasons matter.
- **Dates come from the author.** Someone can backdate a statement and go
  unnoticed as new. It still appears in the statement list.
- **It takes people.** In a very small network, 2 people may never react.

## Someone who publishes unusually much

A second kind of notice, about a person in your network and not about your
statement:

> **Publishes unusually much**
> At least 2,000 claims in one day. Attention keeps the newest 2,000 of each kind. Older
> ones may be missing. In your network through Alice.
> *Keep everything · Only the newest · Distrust*

**Many claims are not wrong in themselves.** Someone may publish a whole
database at once, and it may be the best data you have. A relay or an app cannot
tell that from spam. A person can. So the notice states a fact, never says
"spam", and never changes a score.

It shows when one of these is true:

- **A busy day** in the last 30 days: 1,000 claims or more, by the dates on them.
  Dates come from the author, so the day the claims **arrived** counts too. The
  day a person was first read does not, since that brings everything they ever
  wrote.
- **A kind at the limit.** Sync takes the newest 2,000 of each kind from one
  person, so that nobody uses up the room of everyone else
  ([architecture.md § Local WoT](architecture.md#local-wot-and-synchronization)).
  Hidden must never mean secret, so the notice says it.

| You choose | What happens |
| --- | --- |
| **Keep everything** | The limit no longer applies to this person, and they are read again from the start. Their claims still count towards the size of your network |
| **Only the newest** | Nothing changes. You know, and it is fine |
| **Distrust** | Opens the trust dialog. Attention stops fetching from them, also when people you trust still trust them. Your distrust is public, so it helps those who trust you |

An answer can be changed in the same place. The notice returns only when a day is
more than twice as busy as the one you answered about, for example when a key is
stolen.

| Place | What |
| --- | --- |
| Nostr user panel | The notice and the choices |
| X user panel | The notice, for the key that belongs to the account. It leads to the Nostr user panel |
| Start panel | Up to three people you have not answered about |
| Notifications, badges, sounds, timeline | **Never** |

The rule is `claimVolume` in [`signer-volume.ts`](../src/shared/signer-volume.ts).
It counts on your device, only in Live mode, and only when a panel asks. Nobody
else learns about it.

**Distrust of an X account does not stop the download yet.** The network for sync
follows distrust of a key only
([binding-design.md § Known gaps](binding-design.md#known-gaps)).

## Rejected

| Idea | Why not |
| --- | --- |
| Let enough distrust override your own statement | Your own word decides. The network advises |
| Pause trust when an account's key changes | It puts a fixed rule where your network should judge |
| Update other people's statements automatically | Their key would sign something they never decided. One stolen key could move a whole network |
| Warn only when everyone disagrees | One inactive person would silence it |
