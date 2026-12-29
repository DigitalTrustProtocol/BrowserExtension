# Proposal: a network relay

**Status: an idea to think about. Nothing here is built or decided.**

## The problem

A normal Nostr relay answers "give me the claims these people wrote". It does
not know who belongs to a user's network. So Attention has to find out itself:
ask for the claims of the people the user trusts, see whom they trust, ask
again, and so on, on every relay.

That works, and since the network limits it also works for large networks. In a
test with 2,000 people and 50,000 claims on one fast relay, a new user had the
nearest people after 2 seconds and everything after about 80 seconds. What stays
awkward:

- A new user waits for many questions in a row. Each step out needs the answer
  to the one before.
- With several relays, every one is asked for the same claims.
- It only finds what is on the relays the user has chosen.

## The idea

One extra question, answered by a relay that knows the trust claims:

> Here is my key. Give me my network, this many steps deep, at most this many
> claims.

The relay walks the trust claims from that key, as the extension does now, and
sends back **the signed claims themselves**, nearest people first. Next time the
question also says "only what is new since then".

```text
["NETWORK", "<id>", {
  "root": "<pubkey>", "depth": 4,
  "maxPeople": 2000, "maxClaims": 50000,
  "since": 1798500000
}]

-> ["EVENT", "<id>", { ...signed claim... }]     (many, nearest first)
-> ["EOSE",  "<id>"]
```

The names and the form are only an example.

"Only what is new" has one catch: a person who joins the network today may have
made all their claims last year. The relay has to send that person's old claims
too, so it needs to know what the user already has. The simplest way is for the
extension to ask the normal way for people it has not seen before.

## What the relay can and cannot do

The extension treats the answer like that of any relay. It checks each
signature, stores the claim, and works out trust on the user's own machine.

| The relay can | The relay cannot |
| --- | --- |
| Leave claims out | Invent or change a claim: the signature would not fit |
| See whose network is asked for | Decide who is trusted: the extension does that |
| Be slow, or be gone | Lock anyone in: normal relays keep working |

**Leaving claims out** is the one trick left. The extension can catch it by
asking a normal relay for a few people now and then, and comparing. If claims are
missing, it tells the user and goes back to the normal way.

**Privacy.** The relay learns that someone at this address asked for this key's
network. A normal relay can already work that out, since it is asked for all
those people by name. Trust claims are public either way. But here it is said in
one line, so the privacy text would have to say so.

## Compared with the Global Server

| | Global Server | Network relay |
| --- | --- | --- |
| Answers with | A finished score | Signed claims |
| Who works out trust | The server | The user's extension |
| The user has to trust it | Yes | Only not to leave things out |
| Works when it is gone | No | Yes, with what is already stored |
| Fits a weak device or a huge network | Yes | Up to the user's limits |

They do different jobs. The network relay keeps the promise that nobody stands
between the user and their trust, and only makes the download faster.

## How it could be built

As a small service next to strfry. A strfry plugin is not enough: plugins only
decide which claims may be written, and cannot answer a new kind of question.

1. It reads all DTP claims from the relay once, and then follows new ones live.
2. It keeps who trusts whom in memory, which is small, and fetches the full
   claims from the relay when they are needed.
3. It answers the question above on its own address, or behind the same one.

The order must be exactly that of the extension (nearest first, then those
trusted by most, then by key), or the two would disagree about who falls outside
a limit. The walk is one small file without other parts, `src/relay/trust-network.ts`,
so the service could use the same code.

Anyone could run one, as with any relay. An extension that finds no such service
uses the normal way, which it needs anyway.

**Cost for whoever runs it.** One question can mean 50,000 claims, roughly
35 MB. It needs limits per address, and it should refuse to start the same answer
twice.

## What it would not solve

- **Checking and storing.** Most of the 80 seconds in the test is the user's own
  machine checking signatures and storing claims, about 650 a second. The relay
  does not change that. It saves the waiting between questions, and the asking
  of every relay for the same thing.
- **Claims that are on no relay it reads.** It has to follow the public relays
  too, or it only knows its own part.

So it helps most with several slow relays and a deep network, and least with one
fast relay.

## Suggestion

Wait. First run the live test with the new limits and measure two things: how
long a new user waits, and how much of that is waiting for relays. If it is
mostly the user's own machine, faster checking and storing helps with every relay
and should come first. If it is mostly the relays, build this.

## Open questions

1. Should it be a proposal to Nostr (a NIP), so that other apps can use it?
2. Should `relay.trust.dance` be the first to offer it?
3. How often should the extension compare with another relay?
4. May it answer for any key, or only for the key that asks (NIP-42 sign-in)?
   The second protects the relay from being used to map everyone's network, but
   the claims are public anyway.
