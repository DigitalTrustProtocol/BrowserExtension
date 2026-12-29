# Proposal: subscribe with a fingerprint of your network

**Status: an idea to think about. Nothing here is built or decided.**

## The idea in short

Your extension knows who is in your network. It makes a small **fingerprint** of
all those people and sends it to a relay. For every new claim the relay checks one
thing: does the author fit the fingerprint? If so, it sends you the claim.

- The relay needs to know nothing about trust. Any relay could offer this.
- Who is in the network is decided by you, on your own device, as now.
- 2,000 people fit in about 7 KB, instead of 134 KB for the list of their keys.

The fingerprint is a **Bloom filter**. It answers "surely not in it" or "very
probably in it". It never misses someone who is in it. Now and then it lets a
stranger through, and the extension throws that claim away.

A small group does not need this. It is here so that the way to grow is known before it
is needed: see [Growing to a million users](#growing-to-a-million-users).

## Why the author is enough

Trust, ratings, and bindings count only when someone in your network made them. So
a claim belongs to your network exactly when its author does. The relay does not
have to look at what the claim says.

## The problem it solves

Today the extension names every person in its questions. That works, and with up to
2,000 people it works well. It gets heavy as networks grow:

- Every relay gets the full list, again after each reconnect and each change.
- The list is spread over up to 16 live subscriptions. Some relays accept 20 in
  all. This is why the network is limited to 5,000 people.
- Coming back online takes dozens of questions, one for each group of people and
  each kind of claim.

## How it works

```text
["REQ", "wot", {
  "kinds": [37909, 37910, 37911, 37914],
  "authors_bloom": "<size>:<hashes>:<salt>:<bits in base64>",
  "since": 1798500000
}]
```

It is a normal Nostr subscription with one new field. The name and the form are only
an example. The other fields work as always, so `since` and `limit` do too.

### Building it up

The full picture is needed for a full fingerprint, but not for the first one:

1. You trust 100 people. The first fingerprint holds those 100.
2. Fetch their claims, find the people they trust, and add them.
3. Repeat until the limits of your network are reached.

**For each new person, first add them, then fetch their old claims.** The live stream
only brings what is new. In this order nothing falls between the two. Old claims are
fetched the way they are now, by name.

The simplest way to add people is to send the whole subscription again under the same
name, which replaces it. That is 10 to 20 KB as text. Changes can wait a few minutes and go
together, because the old claims of new people are fetched by name anyway. Sending only the
new keys is lighter, but it needs a new message. That can come later, when there are many
users.

### Taking people out

Nobody can be taken out of a Bloom filter. After a distrust the old fingerprint still
lets that person's claims through, and the extension drops them. The next fingerprint
is made without them.

### Coming back online

"Everything since yesterday that fits this" is **one question** instead of dozens. The
relay goes through its claims since then and tests each author.

As now, the question should reach back two days further than the last answer, because a
claim can arrive at a relay later than the date on it.

### What the extension must do

**Check that the author really is in the network before it stores a claim.** Today it
stores every valid claim from a live subscription, because it only asked for people it
knows. With a fingerprint that is no longer certain.

## How precise it should be

One mistake in 100 is common for Bloom filters. Here it is too many, because it is one
in 100 of *everybody else's* claims. On a relay with a million claims a day:

| Mistakes | Size for 2,000 people | Unwanted claims a day |
| --- | --- | --- |
| 1 in 100 | 2.4 KB | 10,000 |
| 1 in 1,000 | 3.6 KB | 1,000 |
| **1 in 1,000,000** | **7.2 KB** | **1** |

Precision costs little, so the last one is the best choice.

**Leave room to grow.** A fingerprint made for 2,000 people gets worse quickly when
more are added. At 3,000 it is wrong 1 time in 6,000, and at 4,000 1 time in 300. Made
for twice as many people from the start, it takes 14 KB and stays good until the
network has doubled. Then the extension makes a larger one.

| People | Fingerprint, 1 in 1,000,000 | List of keys |
| --- | --- | --- |
| 2,000 | 7.2 KB | 134 KB |
| 5,000 | 18 KB | 335 KB |
| 20,000 | 72 KB | 1.3 MB |

## Work for the relay

Simulated with **100,000 users**, all connected at the same time, each with a network of
2,000 people. A small test relay written in Go had 6 processor cores. Every claim that
arrived was compared with the user's true network.

| Load | Sent to users | Relay | Delay, middle and slowest 1% |
| --- | --- | --- | --- |
| A normal day: 12 claims a second | about 20,000 a second | 0.1 core | 1 and 4 ms |
| 5 times as busy | 113,000 a second | 0.7 core | 1 and 12 ms |
| 40 times as busy | 970,000 a second | 4.7 cores | 2 and 44 ms |
| 80 times as busy | 1,260,000 a second | all 6 cores | It falls behind: seconds |

**No claim was missed,** at any load. It used about 5 GB of memory.

These numbers are for a relay that **tests each author only once**: at their first claim,
against all fingerprints. It remembers who wants them, and after that goes straight to the
right subscribers. Finding them then takes 0.007 ms instead of about 7 ms. Without that, or
while the authors are still new, the relay needs about twice the work, which is also fine on
a normal day.

| One question | Matching takes |
| --- | --- |
| Everything of the last day, out of 1 million claims | 8 ms |
| A post that 100,000 people have rated | 0.7 ms |
| A changed fingerprint, tested against 100,000 known authors | 1.5 ms |

Reading the claims from storage comes on top.

**Changed fingerprints matter more than claims.** One new trust can change the network of
thousands of users. 300 changes a second took 0.9 core, and 100,000 users who each send a new
one every 5 minutes make 333. So the extension should collect changes and send at most one
fingerprint every few minutes.

**Mistakes** were as many as calculated: 1 in a million for the 7.2 KB fingerprint, and none in
98 million for the 14.4 KB one. A first version with the usual shortcut for the hashes made
clearly more. That does no harm, since the extension drops them, but it should be tested.

**What was left out:** checking signatures, storage, encryption, and the internet with slow and
distant users. All of it ran on one machine.

A relay should set a largest size, and refuse a fingerprint that is nearly full of ones,
since that asks for everything.

## Ratings on demand

This second use may matter even more than the first.

Most claims will probably be ratings of posts, and you will never see most of those posts.
Today the extension downloads all ratings by everyone in the network. With a fingerprint it
can ask about what is in front of you instead:

> Here are the 20 posts on my screen. Has anyone in this fingerprint rated them?

```text
["REQ", "screen", {
  "kinds": [37914],
  "#i": ["post:id:123", "post:id:456"],
  "authors_bloom": "..."
}]
```

| | Trust and bindings | Ratings |
| --- | --- | --- |
| How many | Few, and they change slowly | Many |
| How long they matter | Long | Until the post is forgotten |
| What to do | Keep all of them. They *are* the network | Fetch when a post is on screen, and keep for a while |

**Why this needs the fingerprint.** Asking for one post by its number is possible today, and
the extension does so for a post it has cleaned up. But a popular post could have 100,000
ratings by strangers, and all of them would come. With the fingerprint only those of your
own people do.

**The price is privacy.** The relay sees which posts are on your screen, and when. That is
more than it learns today. So it should be a setting, with downloading everything as the
other choice, and the privacy policy has to say it. Asking a few seconds later, for several
posts together, hides a little. It does not hide much.

**It must not slow down X.** The answer comes a moment after the post. The page shows the
post first and adds the rating later, as it does now.

**The relay has more to do for popular posts.** It has to test everyone who rated the post.
Remembering who rates what, or answering the newest first with a limit, keeps that small.

## Growing to a million users

**The work for one user depends on the size of their own network, not on the size of the
whole system.** With ten thousand users or ten million, there are still about 2,000 people
around each one. That is why a decentralized web of trust can grow at all.

This is a calculation, based on the simulation above. It takes the worst case: 1 million
users, all online, each making 10 claims a day of about 1 KB, with 2,000 people in each
network.

| | Load | |
| --- | --- | --- |
| New claims in all | about 120 a second | Easy |
| Memory for all users | about 50 GB | Spread over the relays |
| Sending claims to everyone | about 2 Gbit a second, 20 TB a day | Too much for one relay |
| **Claims received by one user** | **20,000 a day** | **The weak point** |

**Sending** is solved with more relays. Each takes all new claims, which is little, and
serves a share of the users. With ten relays and 100,000 users on each, one relay sends the
same as in the simulation. Relays can already pass claims on to each other.

**Changed fingerprints** then become the largest job. Each relay knows a million authors
instead of 100,000, so testing a changed fingerprint takes ten times as long. With a change
by every user every 5 minutes that would be about 9 cores. Once every half hour makes it
about 2. Sending only the new people instead of a whole new fingerprint removes nearly all of
it, so that is worth having at this size.

**Receiving** is the real limit, and no relay can change it. With 20,000 claims a day,
today's limit of 50,000 claims is full after two and a half days. Then people farther away
drop out of the network, although nothing is wrong with them. Ratings on demand solve this
if most claims are ratings, which is likely but has to be measured.

| What gets too much | Answer | Where it stands |
| --- | --- | --- |
| Matching claims with users | The fingerprint | This proposal, simulated with 100,000 users |
| Claims for one user | Ratings on demand | This proposal |
| Sending for one relay | More relays, each with a share of the users | Possible with Nostr today |
| One person with endless claims | Limits on the relay, a notice, and distrust | Built: [trust-warnings.md](trust-warnings.md#someone-who-publishes-unusually-much) |
| The first download | A relay that knows the graph, or a server of your own | Described below |
| A weak device | A server on your behalf | Described below |

None of this needs a center that everybody must trust.

**What is proven, and what is not.** The simulation shows that matching and sending hold for
100,000 users on one relay. Not tested yet: several relays that share a million users,
ratings on demand with real storage, and all of it over the internet.

## A server on your behalf

A phone may not manage the full picture. Then a server that you run, or trust, keeps it
and makes the fingerprint. The phone only passes it on, and gets the claims straight from
the relays with their signatures.

Such a server cannot invent claims. It can leave people out of the fingerprint, and you
would not notice by yourself. So it should be your own, or one you trust. This could be a
clear job for the Personal Server.

## What others can do with it

**The relay can leave claims out,** like any relay. Using several relays, as now, is the
answer to that.

**Privacy.** The relay gets no list of names. But it is not a secret: a relay can test
every key it knows against the fingerprint, and so find out nearly everyone in it.
It is no worse than today, when it gets the list itself. Do not present it as protection.

**Someone could try to sneak in,** by making keys until one fits a fingerprint. The
`salt` is a random number for each user, so a key that fits one fingerprint does not fit
others. If it does get in, the extension drops the claim anyway.

## What it does not solve

- **The first download.** It still goes step by step, because each step shows who comes
  next.
- **Checking and storing.** In the test with 50,000 claims this took nearly all of the
  80 to 95 seconds. It is the user's own machine, and no relay changes that. Ratings on
  demand leave less to check and store.

With 2,000 people or fewer, today's way is good enough. The gain comes with larger
networks, many users, and devices that are often offline.

## Relays without it

A relay says in its information document (NIP-11) whether it knows the field. With other
relays the extension uses the list of names, as today. That way has to stay, so this can
be added without breaking anything.

**The extension must not guess.** A relay that does not know the field may ignore it and
send claims from everyone.

## How it could be built

1. **A small service next to strfry.** It receives all new DTP claims from the relay
   through one normal subscription, and passes them on to those whose fingerprint fits.
   A strfry plugin cannot do this: it only decides which claims are stored.
2. **The extension:** make the fingerprint from the network it already works out
   (`src/relay/trust-network.ts`), and send a new one at most every few minutes. Use it where
   a relay offers it, and check the author of everything that comes in.
3. **If it works well, a proposal to Nostr** (a NIP). The field is not about trust. Any app
   that follows many people could use it.

A quick search found no such proposal. The nearest is an idea in
[nips#1434](https://github.com/nostr-protocol/nips/pull/1434), where the relay sends a
filter to the client, to say what it accepts. This should be checked properly first.

## The earlier idea: a relay that knows the graph

The first version of this document proposed a relay that works out your network itself:
"here is my key, give me my network, 4 steps deep". It would send back the signed claims,
nearest people first.

| | Fingerprint | Relay that knows the graph |
| --- | --- | --- |
| Who works out the network | You | The relay, and you check |
| What the relay must know | Nothing about trust | All trust claims |
| First download | Step by step | One answer |
| Live updates | Light | Heavy: one new trust can change thousands of networks |
| Which relays can offer it | Any | Only special ones |

The fingerprint is simpler and keeps the decision with the user, so it comes first. The
other could be added later, **only for the first download**. Then the relay never has to
keep anyone's network up to date, which is its hardest part.

Neither is a Global Server. That one answers with a finished score, and the user has to
trust it. Here the user gets signed claims and works out trust alone.

## Suggestion

Wait for the live test with today's limits, and measure:

1. How large do networks get?
2. How much is sent to and from relays, and how much of that is lists of names?
3. How long does it take to catch up after a day offline?
4. How many of the claims are ratings, and how many of those are ever shown?

Build this when networks come near 5,000 people, when the relay gets busy, or when a
phone version is wanted. Start with ratings on demand if most ratings are never shown.
If the first download is the real problem, faster checking and storing comes first.

## Open questions

1. How long may changes wait before a new fingerprint is sent?
2. Should the extension offer networks above 5,000 people once this works? Memory and
   start-up time then set the limit.
3. Should ratings have a fingerprint of their own? A user may want ratings only from near
   people, but trust from farther away. Ratings on demand make this easy.
4. Is the Personal Server the right place for the full picture, and what does it share with
   the phone besides the fingerprint?
5. Are ratings on demand worth the loss of privacy? And which of the two should be the
   standard for a new user?
