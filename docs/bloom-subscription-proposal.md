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
name, which replaces it. That is about 10 KB as text. Changes can wait a few seconds
and go together. Sending only the new keys would be smaller, but it needs a new
message. That can come later if it turns out to matter.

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

Measured in a simple test in JavaScript on one PC:

| | Time |
| --- | --- |
| One author against 10,000 fingerprints | about 1 ms |
| One fingerprint against 1,000,000 authors | about 40 ms |

So checking every claim against every subscriber is already fast enough for a long
time. When it is not, the relay **tests each author only once**: at their first claim,
against all fingerprints, and it remembers who wants them. After that it goes straight
to the right subscribers. A new fingerprint is tested once against the authors the relay
knows.

10,000 subscribers with 2,000 people each take about 72 MB of memory.

A relay should set a largest size, and refuse a fingerprint that is nearly full of ones,
since that asks for everything.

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
  80 to 95 seconds. It is the user's own machine, and no relay changes that.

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
   (`src/relay/trust-network.ts`), use it where a relay offers it, and check the author of
   everything that comes in.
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

Build this when networks come near 5,000 people, when the relay gets busy, or when a
phone version is wanted. If the first download is the real problem, faster checking and
storing comes first.

## Open questions

1. Who decides when a new fingerprint is made after a distrust: at once, or together with
   other changes?
2. Should the extension offer networks above 5,000 people once this works? Memory and
   start-up time then set the limit.
3. Should ratings and trust have separate fingerprints? A user may want ratings only from
   near people, but trust from farther away.
4. Is the Personal Server the right place for the full picture, and what does it share with
   the phone besides the fingerprint?
