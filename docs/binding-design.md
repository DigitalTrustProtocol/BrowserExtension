# Binding design

How people meet bindings in Attention: what they see, what the words mean, and
what a binding does to trust.

**Status: partly built.** See [Built and not built](#built-and-not-built).

**Agreed:** the seven rules below, a user setting for how strict to be, the order in
[How strong a binding is](#how-strong-a-binding-is), and showing the confirmed
state on the X user panel. **Proposed, not yet agreed:** the word "signature", the exact wording of
the states, moving the Nostr user panel to the background, linking as the normal
onboarding path, and the answers under [Open questions](#open-questions).

How a binding is *resolved* is specified elsewhere and is not repeated here:
[wot-bindings.md](wot-bindings.md), [binding-resolution.md](binding-resolution.md),
and the event format in [NIP-32011.md](NIP-32011.md). Where the screens described
here differ from [design.md § Product surfaces](design.md#4-product-surfaces),
this is the target and design.md is what runs today.

## The problem

X does not let anyone sign a statement. Attention needs signatures, so it uses
Nostr keys. A binding connects the two: this X account, that key.

It is necessary, and it is confusing. In our first usage test, people followed
the network easily as long as it was X accounts and the connections between
them. They got lost when a second account appeared, often with another name and
another photo.

## The idea

**One person, with a signature.**

The X account is who someone is. The key is how they sign. It is not a second
user, in the same way that a SIM card is not a second phone.

So the question is never "which of these two accounts am I looking at?" It is
"is this really their signature?"

## Rules

1. **People see X accounts.** Names, photos, and trust buttons belong to the X
   account.
2. **The key stays in the background.** It is shown only when it matters. See
   [When the key is visible](#when-the-key-is-visible).
3. **You trust the X account, not the key.** Trusting a key is a separate act,
   and you have to choose that key on purpose.
4. **Signed takes both sides.** The X bio names the key, and the key confirms
   the X account.
5. **Signed says who is speaking. It never says they are good.** An account can
   be signed and distrusted at the same time.
6. **Your network fills the gaps.** When the two sides have not confirmed each
   other, you or people you trust can say which key belongs to an account.
7. **Nothing is blocked.** People correct mistakes. See
   [trust-warnings.md](trust-warnings.md).

## How strong a binding is

To go from an X account to the next degree, the walk needs that account's key.
These are the ways it can learn it, strongest first.

| | Evidence | How safe | Followed by default |
| --- | --- | --- | --- |
| 1 | Your own statement, when it is newer than row 2 | It is your own decision | Yes |
| 2 | The bio names the key, and that key claims the account | Best proof that both have the same owner | Yes |
| 3 | Claims by people you trust | Reasonable, less safe than your own. Can carry a warning | Yes. The nearest degree decides |
| 4 | The bio names a key, and nothing else | Very unsafe. Anyone can put someone else's key in a bio | **No** |

**Stop at the first degree that has a claim.** The closer a person is to you, the
more their opinion counts. The walk does not look further out for more claims,
and claims further out never change the answer. Within that degree the key with
the most claims wins. If the top is shared, no key is used.

### Only you can overrule a confirmed account

When the bio and the key confirm each other, nobody in your network can change
that. You can, in two ways: choose another Nostr user, or say that the account has
none. Your statement counts when it is **newer than the key's own claim**. If the
account confirms again after that, its pair is used again. The panel then says so,
and one click makes your choice the newest.

We compare with the date of the key's claim, because X does not say when a bio was
written. A bio that changed later without a new claim by its key does not beat your
choice.

"This account has no Nostr user" is a statement and not a withdrawal. Withdrawing
only takes your word back, and the account then falls back to what the others say.
It speaks for you alone. It adds nothing for those who trust you.

### The user decides how strict

We do not know yet what people will need, so how much is enough is a setting, not
a fixed rule. It starts strict: a key that only a bio names is off.

Settings → Graph → **Follow X users through their Nostr key**. Each choice
includes the ones above it.

| Choice | Follows rows |
| --- | --- |
| Only when the X bio and the key confirm each other | 2 |
| Also when I confirmed the key myself | 1, 2 |
| **Also when people I trust confirmed the key (default)** | 1, 2, 3 |
| Also when only the X bio names the key (unsafe) | 1, 2, 3, 4 |

It is one ordered choice and not four switches, because the evidence is ordered:
accepting a bio alone while refusing your own claim makes no sense. On the first
choice, a confirmed account that you overruled is not followed at all.

The setting decides whom your trust reaches. It does not hide anything. The
panels still show the key with its state, also when it is not followed. It is
local, and it changes nothing for others.

## States

An X account is always in one of five states.

| State | When | X user panel says |
| --- | --- | --- |
| **Signed** | The bio names the key, and the key confirms the account | "Signed", as a mark beside the name |
| **Not confirmed** | The bio names a key. The key has not answered, and nobody you trust has named one | "Signature not confirmed" |
| **Suggested** | Not Signed. You or your network point to one key | "Signature suggested by 2 people" |
| **Disputed** | Not Signed. Two or more keys share the most claims at the nearest degree | "People disagree about the signature" |
| **None** | No key in the bio, and nobody has named one | "No signature yet" |

Only **Signed** gets a mark beside the name. The other states are one quiet line
that opens the signature view.

The mark is not a checkmark. X already has its own, and two checks side by side
would be read as the same thing.

A key that confirms an account whose bio does not name it is **not** signed.
Anyone can claim an account. It counts as one ordinary claim, at that key's own
degree, and only if you trust that key.

### Why both sides

| Alone | What it proves | How it is abused |
| --- | --- | --- |
| The bio | Someone who controls the X account wrote that key | A fake account puts a respected person's key in its bio |
| The key's confirmation | Someone who controls the key claims that account | Anyone claims to be NASA |

Together they show that whoever controls the account and whoever controls the key
agree. That is as close to "the same person" as Attention can get.

## What a binding does to trust

| You do this | It means |
| --- | --- |
| **Trust an X account that has a key** | You trust the person. The statement is about the key, and it shows on every X account of that key. With Delegate on, you also follow the advice signed with it |
| **Trust an X account that has no key** | You trust that account. When its key becomes known, your statement counts for the person until you say something newer |
| **Trust a key** | You trust the person, on every X account of that key |
| **Confirm a signature** | You say this key belongs to this account. It is not trust, and says nothing about whether they are good |

There is one person and one trust, and the panel never shows two. The rule is in
[ResolverRules.md § One person](ResolverRules.md#one-person).

If the account changes key, a statement about the old key stays with the old key.
The account then shows your older statement about the account when there is one,
else nothing, and you decide again.

An X account with no usable key can still be trusted and distrusted. It cannot
give advice or warn you, and the walk stops there. That includes an account whose
key is only named in the bio.

## When the key is visible

1. **It is your own.** You create it, back it up, and link it.
2. **It is in question.** The state is Not confirmed, Suggested, or Disputed, or
   you open the signature view to check.
3. **There is no X account to show.** Someone made a statement, and their key is
   not linked to an account.

In every other place, show the X account and nothing else.

## Screens

**X user panel.** X banner, round photo, one trust button. The Signed mark, or
the quiet line for the other states. No search, no key picker.

**Signature view** (the Binding panel). One question: "Is this really NASA's
signature?" Both sides next to each other, the state in plain words, and who
confirmed it. You can confirm, withdraw, or choose another key here and nowhere
else. It has no trust button.

**Key details** (the Nostr user panel). For people who want it. Square photo,
purple, the npub, and the X accounts it signs for. "Trust this key" lives here.
It says that the name and photo come from Nostr. The way in is the signature
view. It is not offered as an equal of the X user panel.

**Lists and graph.** Each person is shown as their X account when the state is
Signed, or when someone in your network has confirmed the pair. Otherwise the
name and square photo from the key are used. A bio alone is not enough, unless
you chose to follow it: the wrong face on someone's statement is worse than an
unknown one. Every row opens the panel of the person it shows.

**Words.** Avatar, Signer, bind, npub, and kind numbers belong in code and
protocol documents. In the main screens, say X user and signature. Nostr is
named in key details, backup, and setup.

## Linking your own account

Linking is the normal path, not an extra. An unlinked person looks like a
stranger to everyone on X, and their warnings carry no familiar face.

1. Attention creates the key.
2. You save the recovery phrase.
3. You add the key to your X bio. Attention never edits your bio by itself.
4. Attention confirms from the key's side when it sees the bio match. This is
   the self-bind, and it is on by default.

Then you are Signed.

**Say what it means before step 3.** Linking publicly ties what you sign to your
X account. You can unlink later, but others may have kept a copy. People who are
afraid of consequences deserve to read this before, not after.

Someone who does not want that can skip it. They can still read, rate, and
trust. Others see them as not linked.

## When something changes

| What happened | Result |
| --- | --- |
| **You change key** | Put the new key in the bio and confirm with it. Trust that people gave you while the old key was known is about the old key, and does not move. Trust given to the account before that stays |
| **You lose your key** | The same. The old key is not needed. The bio and the new key confirm each other |
| **You remove the key from the bio** | No longer Signed. The state falls back to what your network says |
| **The account is sold** | The buyer can put in their own key and be Signed. The old owner cannot prevent it |
| **The account is hacked** | The same as sold, until the owner gets the account back |

The last two are not solved by bindings, and should not be promised. Whoever
controls the bio can confirm a new key. The correction comes from people who notice
and distrust the account, and from the warning to those who trusted it earlier.

## Built and not built

| | Status |
| --- | --- |
| X user, Nostr user, Binding, and Post panels look different | Built |
| Search and key choice only in the Binding panel | Built |
| Lists and the graph show the X account, and a key only when it has none | Built |
| Self-bind published when your bio matches | Built |
| The order of bindings, and claims further out never change the answer | Built |
| You can overrule a confirmed account, or say it has no Nostr user | Built |
| Binding panel: a clear mark when both sides confirm, a dialog to choose, and tabs for who confirmed what | Built |
| Finding a Nostr user by name beyond the profiles stored on this machine | Not built. A pasted npub is looked up on your relays |
| The setting for how strict to be, with a bio alone off | Built |
| Sync fetches what a followed X account's key says | Not built. See [Known gaps](#known-gaps) |
| Signed mark beside the name. Today it is the word "Verified" in the Connected row | Not built |
| The word "signature" instead of "Nostr user" and "Binding" | Not built |
| Disputed state. Today a tie reads as no connection | Not built |
| Key details as a background page. Today it is an equal panel | Not built |
| Linking as the normal onboarding path, with the notice before step 3 | Not built |
| Warnings when the people you trust disagree | Partly built. [trust-warnings.md](trust-warnings.md) |

Nothing here needs a new event kind. "No Nostr user" uses `v = "-1"` on kind
`32011` ([NIP-32011.md](NIP-32011.md)).

## Known gaps

### Live sync does not fetch a followed account's statements

The walk follows a trusted X account to its key, but relay synchronization does
not. In Live mode with the default sync, it asks for statements by the keys you
trust directly, and not by the keys behind the X accounts you trust. So the walk
arrives at the key and finds little or nothing it has said. The storage cleaner
uses the same list, so it sees that key as outside your network.

Demo mode is not affected, because its data is local. "Global" sync fetches
everybody's statements, but the cleaner still uses the short list.

This should be fixed next. Sync should follow the same setting as the walk.

### A confirmation that was not fetched looks like a bio alone

Sync asks relays for claims about at most 80 X accounts per run, those with a key
in the bio first. An honest account beyond that limit is not followed until its
key's claim arrives.

### Server mode

The setting is not sent to a graph server. The server decides for itself.

## Open questions

1. **What if Signed disagrees with your own claim?** *Decided 2026-12-25:* the
   newest of the two. See
   [Only you can overrule a confirmed account](#only-you-can-overrule-a-confirmed-account).
2. **What warning does a claim from your network carry?** *Proposed:* name the
   people and the degree, "Suggested by Bob, 1 step away", and nothing louder
   unless people disagree.
3. **Should trust in a key reach its X account at all?** *Decided 2026-12-26:*
   yes. An account and its key are one person with one trust. The cost is that
   trust does not follow a change of key.
4. **Is "signature" the right word?** Test it on people who have never heard of
   Nostr. If they cannot say what it means, change it.
5. **What do we call an author with no linked X account?** "Not linked" is
   factual. "Unknown" sounds like a warning, and may be unfair.

## Rejected

| Idea | Why not |
| --- | --- |
| Show two equal accounts for each person | It is what confused people |
| Hide the key completely | People must be able to back up their own and check others |
| Treat a key in the bio as proof | Anyone can write any key in a bio |
| Publish a second statement about the key automatically | One click is one statement. When there is a key, it is about the key |
| Ask whether trust is for the person or only for this account | Two trusts for one person confuse people |
| Reuse X's checkmark | It already means something else |
