# Privacy notes for the proof of concept

Attention processes public X post IDs, handles, and numeric account IDs in the
browser. It discovers these values from semantic page markup and through a
`MAIN`-world observer that passively inspects cloned successful JSON responses
from an explicit operation allowlist. Original X requests are not changed.
Responses are left unchanged except for the intentional timeline JSON rewrite:
when user hide/trust filters are active, allowlisted home/timeline GraphQL JSON
may be filtered (hide-only) so X never mounts removed
items (timeline render optimization). That rewrite stays in page-world and does
not forward raw response bodies across the content boundary.

Attention does not start X searches or other X account actions. A linking
post is recorded only when that post is already present in an allowlisted
timeline or detail response the page loaded. Raw response bodies, bearer
tokens, and cookie strings remain in page-world; only a validated proof match
(`postId`, handle, proof text) may cross the content/background boundary.

The page observer applies response-size, traversal, queue, and batch limits.
Only validated, normalized identity tuples—numeric account ID, lowercase
handle, related post IDs, observation time, and source operation—cross the
page/content boundary from passive observation. Protected content, direct
messages, and unrelated personalized fields are neither forwarded nor
persisted. The content script may derive the signed-in account's numeric ID
from the public `twid` cookie value (`u=<id>`); only that numeric ID is kept,
never the raw cookie string. The service worker may also read the same `twid`
cookie via `chrome.cookies` when the popup asks to ensure the active X account
(so numeric ID resolution does not depend only on `document.cookie` timing).

Relays receive Nostr filters for public kinds `0`, `10002`, `10011`, `32009`,
`32010`, `32011`, and `32014`. These filters name Nostr public keys and can name
X account and post IDs, so a relay operator can see what is looked up. Besides
the configured relays, up to eight relays named by people in the user's network
are asked. Statements deliberately published by the user are public, signed by
the configured Nostr key, and may be retained by relays indefinitely.

In Server mode, a graph server chosen by the user (default
`https://graph.trust.dance`) receives the user's public key, the X accounts,
posts, and keys that are looked up, and the statements the user publishes or
takes back. Live and Demo mode do not use it.

Other outside contacts happen only for the feature that needs them: a picture
the user uploads for a Nostr profile goes to `blossom.primal.net`, Nostr Connect
uses `relay.nsec.app` and the default relays, and pictures named in a Nostr
profile are loaded from the host that profile names.

The browser profile stores:

- encrypted vault ciphertext, public account metadata (including optional
  `boundTwitterId` / `boundUpdatedAt` operator bindings), relay URLs, and small
  settings in `chrome.storage.local` / `sync`;
- non-secret Sync index `xNostrBindings` (X numeric id ↔ Nostr pubkey +
  timestamps) and optional Easy per-X sealed key map `easyAccountBlobs`
  (NIP-49 `ncryptsec`, wrapped with an empty password so another browser can
  restore it without asking, and the seed phrase in readable form when the key
  has one). Anyone who can read the Chrome Sync data of the profile can use
  such a key. Turning roaming off clears these copies;
- raw signed Nostr events, reducer indexes, relay observations, synchronization
  cursors, X identity records, and pending per-relay outbox delivery state in
  IndexedDB.

The vault key is used only in the service worker. Attention signs trust, rating,
and bind statements, profile and relay-list changes, X identity links, and
picture uploads the user asks for. In Server mode it also signs the withdrawal
of a statement. It does not offer `window.nostr` to websites.
Lightning / WebLN payments are not implemented.

The background does not fetch public X profile HTML and does not request
`publish.twitter.com` oEmbed data. A linking post is recorded only from a
post already present in a page X loaded. Active-account resolution uses
the page `twid` cookie numeric ID (and local observations), not a profile page
fetch. Linking an X account is done by putting the Nostr public key in the
X bio. Attention does not open X's compose window to publish a proof post.

Attention does not collect browsing history outside its declared X hosts and
has no analytics. Apart from the graph server in Server mode, it uses no remote
server of its own. This document describes
the current source code and is not a production privacy policy.
