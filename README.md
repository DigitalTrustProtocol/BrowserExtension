# Attention

Attention is a Chrome extension that lets you trust and rate accounts and
posts on X using your own Nostr web of trust. Signed kind `37909` statements
answer whether an identity is worth your trust. Kind `37914` ratings answer
whether a post is worth your time. Evidence stays local to your graph; there
is no central scorer.

The extension reads semantic information rendered on `x.com` and passively
extracts minimal public identity tuples from allowlisted JSON responses used
to render the current page. It keeps only the signed-in account's numeric id
from the public `twid` cookie. It does not collect auth tokens, raw cookie
strings, request headers, DMs, or other protected content. It does not modify
X requests. When timeline hide filters are on, allowlisted home-timeline JSON
may be rewritten so hidden posts never mount.

## Why Attention differs

Attention is a decentralized Community Report: signed trust and distrust of X
accounts and posts, optional short human reasons, and explainable evidence
through your local web of trust — Community Notes–style shared judgment without
a platform-run scorer. Identities bind when an X bio and a key confirm each other, on stable
numeric IDs; edges are portable on Nostr, not locked to a central authority.

## Implemented proof-of-concept features

- Detects posts on profile, timeline, search, and post-detail layouts and adds
  an idempotent, style-isolated Shadow DOM panel.
- Passively observes cloned JSON responses from allowlisted X operations in a
  Manifest V3 `MAIN`-world script. Only validated numeric user IDs, handles,
  post IDs, timestamps, and operation names cross into the extension.
- Manages Nostr identity through an encrypted key vault (BIP-39 generate,
  import nsec/mnemonic, watch-only, multi-account, unlock/auto-lock), with a
  [recovery file](docs/recovery-file.md) as the backup.
  The secret key remains in the background service worker and is never sent to
  content or page code.
- Publishes trust, Neutral, and distrust as addressable statements: kind
  `37909` for a Nostr key and kind `37910` for an X account (`user:id:<id>`) that
  has no known key. An account and its key are one person with one trust. An
  empty value takes a statement back.
- Publishes kind `37911` binds between an X account and a Nostr key.
- Publishes kind `37914` ratings for posts. Ratings are advice from trusted
  identities; they are never web-of-trust hops.
- Can hide home-timeline posts that fail the local trust filter by rewriting
  allowlisted timeline JSON before X mounts them. Filters are off until you
  turn them on.
- Validates signatures and protocol fields, reduces replacements, and stores
  raw signed events, indexes, relay provenance, sync cursors, X identity
  records, and the durable publish outbox in IndexedDB.
- Performs bounded local Web-of-Trust synchronization and returns explainable
  evidence, paths, source event IDs, and truncation state—not an objective or
  universal score.
- Reads the Nostr public key from an X bio, and lets the user's own key confirm
  their own X account.
- Opens a local **Application data** cockpit from Settings that summarizes
  IndexedDB store counts, chrome.storage keys, identity, relays, and sync
  status, and shows the connection graph.
- Retries synchronization and outbox delivery from the service worker through
  `chrome.alarms`.
- Handles X's client-side navigation and dynamically inserted posts, with
  English, Danish, German, Spanish, French, Italian, and Portuguese UI strings.

The extension never posts, likes, follows, or sends messages on X.

## Install

Requirements: Node.js 22 or newer and Chrome/Chromium.

```powershell
npm install
npm run build:live
```

Then load the built extension:

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Choose **Load unpacked**.
4. Select this project's `dist-live` directory.
5. Open or refresh an `https://x.com/` page.
6. Open the Attention popup and complete the onboarding wizard (create or
   import a vault-backed identity).

### For developers

`npm run check` tests the code and builds the extension in `dist`. Load `dist`
only for work on Attention: it knows one relay, on the project's own home
network. From anywhere else it finds nobody's statements.

After code changes, run `npm run build`, press **Reload** on the extension card,
and refresh X.

## Commands

- `npm run ax` — agent CLI for x.com + the extension on debug Chrome (`--help` per command).
- `npm run go` — start debug Chrome on port 9222, reload Attention from `dist/`, focus X.
- `npm run build` — type-check and create the unpacked extension in `dist`. For development:
  its only default relay is the project's own, on the home network.
- `npm run build:live` — the version for users, in `dist-live`. It also has the public relays
  (`src/shared/default-relays.ts`).
- `npm run lint` — run Oxlint.
- `npm run test` — run unit tests.
- `npm run check` — run lint, tests, and the production build.

## Security

Private keys are encrypted at rest in an AES-256-GCM vault (PBKDF2, 210,000
iterations) and cleared from memory on lock / auto-lock. Prefer a dedicated
low-value key for early testing. Unlock the vault before publishing trust
statements. The extension does not offer `window.nostr` to websites.

## Project structure

```text
src/background/  Service worker orchestration, signing, and messaging
src/content/     X post discovery, identity bridge, and Shadow DOM interface
src/graph/       Bounded local trust graph (`trust/` is the heap and the only walk)
src/identity/    X identity resolution
src/lib/         Shared libraries (`nostr/` kinds, panel texts in `i18n.ts`)
src/page-world/  Allowlisted passive X response observer
src/popup/       Side panel (React)
src/cockpit/     Application data pages (React)
src/relay/       Cursor synchronization, retry, and durable outbox logic
src/shared/      Messaging contracts and shared types
src/storage/     IndexedDB schema and raw event repository
public/          Chrome extension manifest and locale files
docs/            Architecture and protocol notes
```

See [AGENTS.md](AGENTS.md) for AI/contributor onboarding, [docs/README.md](docs/README.md)
for the documentation index, [architecture](docs/architecture.md),
[current Nostr protocol](docs/nostr-protocol.md), [binding
rules](docs/binding-design.md), and the [kind 37909
specification](docs/NIP-37909.md) for design details and PoC limits.

## License

[MIT](LICENSE)
