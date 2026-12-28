# Open protocol questions

What to decide about the Digital Trust Protocol (DTP) event format before the
first community publishes statements. Written and decided 2026-12-28. The rules
are in the NIP documents. This page keeps the reasons.

**Why now.** A published statement is signed by its author, and only the author
can replace it. Once other people have published, a change of format loses
their statements or forces every app to read two formats. Screens, limits and
the trust walk can change in any release, so they are last here and short.

**The main rule (decided 2026-12-28).** A statement is valid when the tags DTP
requires are present and correct. Everything else on the event is optional, and
a reader that does not know it ignores it. DTP does not lock the event.

Each question has the first recommendation and the decision. "Tested" means the
code before the change was run on an event of that form.

## Settled, and not reopened here

- Four kinds: trust in a key (`37909`), trust in an account (`37910`), account
  to key (`37911`), rating (`37914`).
- Trust is `1`, `0`, `-1` or empty (cancel). A rating is 0 to 100 or empty.
- Ratings never influence trust.
- One current statement per author, subject and purpose. The latest counts.
  Statements go forward only, and nothing is deleted.
- Trust is written about the key when the person has one, and does not move to
  a new key.
- The most specific context wins.

## A. The format

### 1. Two different things can get the same address

Every statement has an address (`d`), a hash of its fields joined with `:`. The
fields can contain `:` themselves. Two different fields can therefore join to
the same text, and the later statement replaces the first.

Tested: a rating of one web page with the context `web:b`, and a rating of
another page with the context `b`, got the same address. It cannot happen with
the numeric X accounts and posts used today. It can happen with web addresses.

**Recommendation:** join with a line break, and forbid line breaks in every
field. It is a small change in the code, but every address changes, so all
earlier test statements become invalid and have to be made again.

**Decision:** keep `:`. It also marks an empty scope or context, and addresses do
not change. The rare overlap is accepted. It can only replace the author's own
statement.

### 2. The statement does not record what the person saw

- Trust in a key does not say which account the author was looking at. If the
  person later changes key, nobody can see that the old trust was about the
  same account.
- A rating of a post does not say who wrote the post. "How do people I trust
  rate this author's posts?" cannot be answered from the statements alone.

This cannot be added afterwards to statements that are already published.

**Recommendation:** add one optional tag to each, for information only:

| Kind | Tag | Meaning |
|------|-----|---------|
| `37909` | `["seen", "user:id:<id>", "x.com"]` | The account the author was looking at |
| `37914` | `["author", "user:id:<id>", "x.com"]` | The account that wrote the post |

It is not part of the address, it is not a binding, and it changes nobody's
trust. Today's readers already accept and ignore an unknown tag (tested). It
lets an app say later: "You trusted this person's old key. Trust the new one?"

The cost: the `seen` tag is a public hint that the key and the account belong
together, even if the owner has not said so.

**Decision:** allowed as optional, second-level information. It is specific to a
domain, no client has to write or read it, and it never makes a statement
invalid. Built. Attention writes the account on trust in a key, and the author
on a rating of a post. It uses the ordinary `i` and `s` tags instead of new names,
because the kind defines what they mean, and a relay can search them.

### 3. How things are named

DTP has its own names for web pages, such as `web:https://…`. Nostr already has
a standard list, NIP-73, where a page is just `https://…` and a book is
`isbn:…`. The code rejects both standard forms (tested). Another Nostr app and
Attention would then talk about the same page under two names, and never see
each other's ratings.

**Recommendation:** use the NIP-73 name wherever one exists. Keep DTP's own
names only where the standard has none: platform accounts (`user:id`), platform
posts (`post:id`) and file hashes (`hash`). A reader accepts a well-formed name
it does not know, instead of rejecting the statement.

**Decision:** use Nostr standards as far as possible, except where one directly
conflicts with this specification. Built: a web page is `https://…`.

### 4. Accounts on other platforms

An account id must be digits. X and GitHub work, but a YouTube channel id has
letters and is rejected (tested). There is also no rule for what happens to
statements when a platform changes its web address, as Twitter did.

**Recommendation:**

- The id is the platform's own permanent id, written exactly as the platform
  writes it. Never the handle, because a handle can change owner.
- The platform name (`s`) is chosen once and never changes, even if the
  platform moves. `x.com` stays `x.com`.
- One table in the documents lists each platform, its name and which id to use.
  It starts with X only.

**Decision:** an id can be any UTF-8 text that can be hashed and signed. The
scope (`s`) defines the domain, and with it how a client reads the id. The rules
above are therefore advice for a domain, not a reason to reject a statement.
Built. Attention itself reads only `x.com`, where an id is digits.

### 5. Room to grow

Readers reject a known tag if it has one extra value (tested for `v`, `c` and
the key in a binding). So nothing can be added to those tags later, because
older apps would drop the whole statement. The relay hint already agreed for
bindings is blocked by this.

**Recommendation:** readers ignore extra values and unknown tags, always.
A change that old readers would misunderstand gets a new kind number. No
version field is needed.

**Decision:** yes. It follows from the main rule. Built.

### 6. Borrowed tag names

Three one-letter tags mean something else in the rest of Nostr:

| Tag | In DTP | Elsewhere in Nostr |
|-----|--------|--------------------|
| `l` | A label, then a human text | A label, then the name of its vocabulary (NIP-32) |
| `x` | Active from | The hash of a file |
| `y` | Active until | No common meaning |

Relays index one-letter tags, so a search elsewhere can return DTP statements
with the wrong meaning.

**Decision:** keep `l`, `x` and `y`. The kind number defines what the tags mean,
and a client only reads the kinds it knows. Only the tags of the base protocol,
such as `d`, are fixed. One-letter tags also let a relay search by label. Do not
use Nostr's `expiration` tag, because relays delete those events.

## B. Confirm, no change to the format

### 7. What plain "Trust" means to other apps

Attention publishes `rate:information`: "I trust this person to judge
information". The document for kind `37909` instead says to leave the context
out, which means trust in everything. An app about money or software would then
read a click on X as trust in that area too.

**Recommendation:** keep what Attention does, and correct the document. Leaving
the context out is allowed, but only for "I trust this person in everything".

**Decision:** trust means to delegate judgement to somebody else, or not to. What
it is about, such as money, software or information, belongs in the context.
Attention therefore keeps `rate:information`.

### 8. Trust that spreads

Trust spreads to the people a person trusts only when the statement says
`delegate = 1`. Attention sets it unless the user unticks it. Another app that
forgets it makes trust that stops at the first person.

**Recommendation:** keep it. Forgetting then gives too little reach, not too
much. State clearly in the document that an app should set it on purpose.

**Decision:** unchanged. Trust in a person and trust in whom that person trusts
are two things, and `delegate` is the second one.

## C. Next

1. **Correct the documents.** Done 2026-12-28.
2. **Make fixed test examples.** Done 2026-12-28: [dtp-examples.md](dtp-examples.md).
3. **One range of kind numbers.** Decided and done 2026-12-29: `37909` to `37999`.
   The numbers before were `32009`, `32010`, `32011`, and `32014`. A scan of public
   relays on 2026-12-28 found more than 1,500 kinds in use between `30000` and
   `39999`, two other apps on `32010`, and nothing from `37903` to `37999`. The last
   two digits stayed the same.
4. **Register the four kinds** in the
   [registry of kinds](https://github.com/nostr-protocol/registry-of-kinds). A range
   cannot be reserved, and nothing stops somebody else from taking a number. Nostr's
   own rules ask for at least two apps before a standard is accepted, so the second
   app matters.

## D. Easy to change later

No decision is needed before the first community:

- The 75% limit, the order of the binding rules and the trust walk.
- Warnings, wording, screens, onboarding and the default accounts.
- The list of labels.
- The X claim in the Nostr profile (kind `10011`). Each owner's app can publish
  it again in another form. The binding, kind `37911`, is the one that counts.
- Private subjects, such as an email address. A hash of an address can be
  guessed, so this needs its own design. It can be added as a new name.

## E. What AI needs from the protocol

Checked 2026-12-28 for [principle 9](principles.md#9-people-and-ai-follow-the-same-rules).
Nothing here needs a change to the four kinds, and nothing is built.

1. **"This AI acts for me."** Missing. A person answers for their AI, but no
   statement says which person. Trust in the AI's key does not say it. It needs
   both sides, like a binding: the person names the AI's key, and the AI names the
   person. Taking it back must work when the key is stolen. This can be a new kind
   later, and nothing is lost by waiting.
2. **An AI signs with its own key.** A rule, not a format. If an AI rates with its
   owner's key, nobody can later tell what the person said from what the AI said.
3. **A shared list of purposes.** The [context](context.md) has a grammar and
   examples, but no list that everybody uses. People see one "Trust" button, while
   an AI must ask for an exact word. If one app writes `install:package` and another
   `run:software`, they never meet. The context is part of the address, so old
   statements cannot be renamed. Start a list when the second purpose is needed.
4. **Say only what you found out yourself.** A rule. If one AI rates something good
   because another did, one opinion is counted twice.

Already covered: trust for one purpose (`c`), trust that does not spread
(`delegate`), and trust that ends by itself (`y`), which suits an AI whose model
can be replaced behind the same key.
