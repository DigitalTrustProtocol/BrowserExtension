# Privacy notes for the proof of concept

Attention processes public X post IDs, handles, and numeric account IDs in the
browser. It discovers these values from semantic page markup and through a
`MAIN`-world observer that passively inspects copies of the successful JSON
responses of X, and the data X puts into its page. It looks for accounts and posts
in them, not at what a request is called. It never opens what is private: messages,
bookmarks, notifications, settings, likes, blocked and muted accounts, drafts,
payments, and chats with Grok (`src/shared/x-data-source.ts`). Of everything else it
takes the fields named below and drops the rest at once.
Original X requests are not changed.
Responses are left unchanged except for the intentional timeline JSON rewrite:
when user hide/trust filters are active, lists of posts
may be filtered (hide-only) so X never mounts removed
items (timeline render optimization). That rewrite stays in page-world and does
not forward raw response bodies across the content boundary.

Attention does not start X searches or other X account actions. A linking
post is recorded only when that post is already present in a
response the page loaded. Raw response bodies, bearer
tokens, and cookie strings remain in page-world; only a validated proof match
(`postId`, handle, proof text) may cross the content/background boundary.

When the user opens a post in the panel or rates it, its text (up to 1,000
characters), the addresses of its pictures (up to four), the handle it answers, and the
same of a post it quotes (up to 280 characters) are stored in the local
database, so the panel can show which post it is. Of other posts that have a rating, only
the first 40 characters are stored. Nothing of this is in any Nostr event, and it goes to
no relay. The picture itself is loaded from X when the panel shows it. Posts of protected
accounts are not stored, and neither are pictures that X hides behind a warning.

The page observer applies response-size, traversal, queue, and batch limits.
Only validated, normalized identity tuples—numeric account ID, lowercase
handle, related post IDs, observation time, and a label of where it was seen—cross the
page/content boundary from passive observation. Protected content, direct
messages, and unrelated personalized fields are neither forwarded nor
persisted. The content script may derive the signed-in account's numeric ID
from the public `twid` cookie value (`u=<id>`); only that numeric ID is kept,
never the raw cookie string. The extension has no `cookies` permission.

Nothing on X is read, nothing about X is stored, and no relay is asked before the
user presses Agree on the start screen (`src/shared/data-consent.ts`). After a first key,
relays also wait until the user has chosen Live or Demo.

Relays receive Nostr filters for public kinds `0`, `10002`, `37909`,
`37910`, `37911`, and `37914`. These filters name Nostr public keys and can name
X account and post IDs, so a relay operator can see what is looked up. They name
the user's own X account, the one open in the panel, accounts whose bio has a key,
and accounts somebody made a statement about, not everyone the user saw. Besides
the configured relays, up to eight relays named by people in the user's network
are asked. Statements deliberately published by the user are public, signed by
the configured Nostr key, and may be retained by relays indefinitely.

A new installation starts with these relays: `relay.trust.dance`,
`relay.primal.net`, `nos.lol`, `relay.nostr.net`, and `nostr-01.yakihonne.com`.
Users can change the list in Settings. The first is run by the Digital Trust
Protocol project. It accepts only the kinds above. A program on the project's own
computer checks the text of each statement and profile sent to it, and refuses
some, such as threats. The others are run by other people, with their own rules.

Other outside contacts happen only for the feature that needs them: a picture
the user uploads for a Nostr profile goes to `blossom.primal.net`, and pictures
named in a Nostr profile are loaded from the host that profile names.

The browser profile stores:

- encrypted vault ciphertext, public account metadata (including optional
  `boundTwitterId` / `boundUpdatedAt` operator bindings), relay URLs, and small
  settings in `chrome.storage.local` / `sync`;
- the active Nostr public key, relay URLs, and language in
  `chrome.storage.sync`. Private keys are not copied there. Versions before
  2026-12-26 did copy them; such a copy stays until the user deletes the key or
  logs out;
- raw signed Nostr events, reducer indexes, relay observations, synchronization
  cursors, X identity records, and pending per-relay outbox delivery state in
  IndexedDB.

The user can save a recovery file with their private keys. It is written only
when asked for, to a place on the user's computer, and is readable unless the
user sets a password. Anyone who has a readable file can use the keys.

The vault key is used only in the service worker. Attention signs trust, rating,
and bind statements, profile and relay-list changes, X identity links, and
picture uploads the user asks for. It does not offer `window.nostr` to websites.
Lightning / WebLN payments are not implemented.

The background does not fetch public X profile HTML and does not request
`publish.twitter.com` oEmbed data. Active-account resolution uses
the page `twid` cookie numeric ID (and local observations), not a profile page
fetch. Linking an X account is done by putting the Nostr public key in the
X bio. When Attention sees it there, it asks before the user's key publishes a
signed confirmation (kind `37911`). A setting does it without asking. It never needs an
X post.

A problem report is sent only when the user presses Publish. Everyone can read it,
together with the user's key. It holds the user's text and, if they leave the box
ticked, version, browser, settings, relay status, and whether Attention still works on
the page of X, which they can read first. A mark on a report, such as "solved", is
public in the same way. Both go to relay.trust.dance only.

Attention does not collect browsing history outside its declared X hosts and
has no analytics. Apart from `relay.trust.dance`, it uses no remote server of
its own. This document describes
the current source code and is not a production privacy policy.
