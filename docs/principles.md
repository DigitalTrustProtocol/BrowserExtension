# Principles

Why Attention and the Digital Trust Protocol (DTP) exist, and the ideas every
feature should follow. This page is about intent. What runs today is listed at
the end, and the details are in the linked documents.

## The problem

There is more information than anyone can check, and AI has made it almost free
to produce. Judging something by how it looks no longer works, and detecting
what a machine wrote is a race that detectors lose.

Platforms answer with check marks, follower counts, and algorithms. Those can
be bought or gamed, they give everyone the same answer, and the platform
decides.

## The one question

> **Does anyone I trust stand behind this?**

It is the same question for an account, a post, a video, a news article, and an
email. Only the way of naming the thing changes. The core can therefore stay
small while the uses grow.

A thousand fake accounts can praise each other all day. It means nothing to you
while nobody you trust trusts them. Content can be mass-produced. Your trust
cannot.

## How trust is earned

Time is the most valuable thing anyone has. Trust is what people earn when they
spend it well.

> **Trust = time × good effort**
>
> **Reputation = trust × people**

| | Time | Good effort | Trust |
| --- | --- | --- | --- |
| An account unused for ten years | A lot | None | None |
| Very active for one week | A little | A lot | A little. Too early to say |
| Good posts for many years | A lot | A lot | High |

This is a picture of how trust works between people. It is not a formula in the
code. The app does not measure account age or activity, because activity is
cheap to fake.

> **People decide who they trust. The app collects their answers and applies your
> limits.**

**Reputation is the stake.** Where everything is free and nobody can lose
anything, some people take what they can. A reputation is slow to earn and easy
to lose, so people take care of it. It needs no coin. It works only when an
unknown account does not get the benefits of a good reputation. Otherwise a bad
one costs nothing, because anyone can start again with a new key. Unknown is
still not the same as bad, as [principle 3](#3-no-rating-is-also-information)
says.

**A reputation should belong to the person, not to a platform.** The goal is an
identity that people can take with them from one site to the next. A mistake must
not follow someone forever, so a new statement replaces the old one.

## The principles

### 1. Trust is personal

You trust some people, and they trust others. When you meet a stranger, the
people nearest to you answer first. There is no global score. Two people can get
different answers about the same account, and both are right.

### 2. Trust people, rate content

These are two different statements, and they are never mixed.

- **Trust** decides whose judgement counts for you.
- **A rating** is what those people say about a post, a video, or an article.

A rating never gives anyone influence. Trust in the author covers everything
they publish. Ratings handle the exceptions, such as a bad post from a good
person. See [wot-questions.md](wot-questions.md).

### 3. No rating is also information

Much content is seen by very many people. When something is widely seen and
nobody in your network stands behind it, that tells you something.

How much it tells you depends on your network. With twenty people almost
everything is unrated. With two thousand, silence means a lot. So "nobody has
said anything" is shown as unknown. It is never shown as bad, and never mixed
with distrust. New content needs time before silence means anything.

### 4. Name content as exactly as you can

Ratings only add up when everyone names the same thing in the same way.

| Name | Fits | Weakness |
| --- | --- | --- |
| Hash of the content | Files and signed text, with no central owner | Any change gives a new hash. A re-compressed video is another file |
| Id from a platform | Posts and accounts that live in one place | Depends on that platform |
| Web address | News and pages | One article can have several addresses, and the page can change |

The hash is the most precise name in a decentralized system. Platform ids and
addresses are fine where content is centralized. How to name content will be
standardized through use. DTP should not try to settle it in advance.

### 5. Say no more than you need to

Statements are public. When the subject itself is private, such as an email
address, state the trust about a hash of a hash of it, so the address is not
written in the open. This works for any subject.

It is **pseudo-private**, and people must be told so. Email addresses are easy
to guess. Anyone with a list of known addresses can hash them all and compare.
Hashing twice does not prevent that. It keeps the address out of plain sight. It
does not make it secret.

### 6. The protocol is neutral, and your network is your responsibility

DTP does not decide what is true or who is good. It does not fix a bad network.
If you only trust people who agree with you, you get an echo chamber. If you cut
away too much, you miss things. That is your choice, and you can change it.

A protocol can be neutral. An app never fully is, because it chooses the
defaults, the first community, and what is hidden. So Attention owes its users:

- **Show what was filtered, and why.** Hidden must never mean secret.
- **Make it easy to change,** including leaving the community you started in.
- **Start strict and let people decide.** When it is unclear how much trust
  something needs, it becomes a setting.
- **Tell people when their network disagrees with them.** See
  [trust-warnings.md](trust-warnings.md).

### 7. Correct instead of prevent

An account can be sold, hacked, or simply change, and no rule can stop it.
People notice, they distrust it, and that reaches everyone who relies on them.
DTP does not make abuse impossible. It makes abuse lose its value quickly.

### 8. Keep the machinery out of sight

People should only have to think "do I trust this person?" and "is this worth my
time?". A key signs the statements, because an X account cannot. The key is
shown only when there is no account to show. See
[binding-design.md](binding-design.md).

### 9. People and AI follow the same rules

A key can belong to a person, an organization, or an AI. The protocol treats them
the same, and **a person answers for what their AI says**.

Time is the stake for people, but not for an AI, which can write a thousand good
ratings in a minute. Its weight has to come from somebody who loses reputation
when it behaves badly. So:

- **Start from a person's trust.** An AI that asks "can I rely on this?" asks the
  network of the person it works for.
- **Trust it for one purpose.** The [context](context.md) says which, and trust in
  an AI does not spread unless you choose that it should.
- **Trust is advice, not permission.** It says whom to listen to. It does not
  unlock files or money, because an AI can be tricked.

An AI has a key from the start, so it needs no account and no
[binding](binding-design.md). It can use the protocol without Attention.

## Example: email

Spam works because sending is free and strangers get in by default. This turns
the default around.

1. A mail arrives. Is the sender in your trust network?
2. **Yes:** it goes to the inbox.
3. **No:** it goes to quarantine. A sender nobody you trust knows is probably
   spam.
4. An AI looks through the quarantine for mail that seems real, such as an
   honest stranger writing for the first time.
5. You decide, and your answer helps everyone who trusts you.

Two conditions:

- **The sender must be proven.** A From address can be faked. Trust counts only
  when the mail passes the signature checks email already has (DKIM and DMARC).
  Otherwise spammers pretend to be people you trust.
- **Trust the sender, not the single mail.** Mail is private. A public rating of
  one mail would tell others about it.

The duty "check senders, but do not read my mail" is described in
[context.md](context.md#verify-senders-not-the-message).

## Where this stands

| | Status |
| --- | --- |
| Trust and distrust of X accounts, through your own network | Built |
| Ratings of X posts, kept apart from trust | Built |
| Hiding posts from the X timeline by trust or rating, off until you turn it on | Built |
| Settings for how strict to be | Built |
| Showing which posts were hidden, and why | Not built |
| Warning when the people you trust disagree with you | Built in the score popups and the dialog on X. [The rest](trust-warnings.md#where-it-shows) is not |
| Starting new users in a small community | Not built |
| Ratings of web pages and hashes | The wire format has them ([NIP-32014](NIP-32014.md)). Attention only uses X |
| One identity and reputation across several sites | Idea. Attention only uses X |
| Hashed subjects for private things | Idea. No format yet |
| AI that uses its owner's trust network | Idea. The format is ready for it |
| Email | Idea |

**What the "No evidence" filter does.** It hides a post when the author has no
trust *and* no rating is known for the post. Trust in the author is enough to
keep a post, and so is a rating of it. An author who has not been looked up yet
is kept. See `shouldHideTimelineJsonItem` in
[timeline-json-filter.ts](../src/shared/timeline-json-filter.ts).

**Known gap.** The filters work on the lists X asks for while you scroll. When you
open or reload a profile or a search page, X sends the first posts inside the page
itself. Those first posts are not filtered.

**Order.** X comes first, until people feel the difference in their own feed.
Which type of content follows is not decided. News links are the closest step:
they are already shared on X, and a web address names them.
