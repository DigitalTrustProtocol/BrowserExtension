# Chrome Web Store review: what to fix before submitting

Checked 30 December 2026 at commit `d73747f`: the code, a fresh `npm run build:live`, the live privacy page, and Google's current policies.
Updated for commit `56eab1c` (items 1, 2, 3, and 7) and on 31 December 2026 (items 4, 5, 6, 8, 10, and 11).
This is a policy check, not legal advice. The extension was read, not run.

## Verdict

**Everything that must be done is done.** Nothing is left to do before submitting. The risk is user data: since 1 August 2026 Google
enforces stricter rules on disclosure, consent, and collecting only what the purpose needs
([announcement](https://developer.chrome.com/blog/cws-policy-updates-2026)).

| # | Fix | Priority | Google's violation name |
|---|-----|----------|-------------------------|
| 1 | Ask for consent before reading anything on X | **Done** | Purple Nickel |
| 2 | Stop sending relays the X accounts the user recently saw | **Done** | Purple Magnesium and related |
| 3 | Remove the `cookies` permission | **Done** | Purple Potassium |
| 4 | Complete the privacy policy | **Done** | Purple Lithium |
| 5 | Replace the screenshots | **Done** | Red Nickel and related, Yellow Zinc |
| 6 | Say in the listing that statements are public and use Nostr | **Done** | Yellow Zinc, Red Nickel and related |
| 7 | Ask before the first automatic public confirmation | **Done** | Purple Nickel |
| 8 | Say "public" where the user trusts and rates | **Done** | Purple Nickel |
| 9 | Unencrypted relays: allowed, with a clear warning | **Decided** | Purple Copper |
| 10 | Rename Impersonate, and rethink made-up statements by real people | **Done** | Red Nickel and related |
| 11 | Remove test and unused code from the live build | **Done** | Slower review |
| 12 | Small package and wording fixes | Could | - |

## Must fix

### 1. Consent before collection: done

The start screen says what is read and sent, with "Agree and create my key", "Agree, I already have a key", and "Not
now", in all seven languages. Before the yes, the page scripts read nothing, and the background asks no relay. The
yes is stored with a version, so a later change in data use can ask again (`src/shared/data-consent.ts`). People who
already have a key are asked too.

After a first key, relays also wait until the user has chosen Live or Demo (`src/shared/mode-question.ts`).

### 2. Recently seen accounts go to relays: done

Relays are asked about the user's own account, the open one, accounts whose bio has a key, and accounts somebody
made a statement about. Accounts only seen are left out (`#xDiscoveryTargets` in `src/background/backend.ts`), and a
test covers it.

**Left, by choice.** An account the user only saw is still named if its bio has a key. The privacy policy says so.

### 3. The `cookies` permission: done

The manifest asks for `storage`, `alarms`, and `sidePanel` only. `twitter.com` access can probably go too, if it
always redirects to `x.com`.

### 4. Privacy policy: done

`docs/privacy.html` was written again on 31 December 2026. It has everything Google asks for: what is read, kept, and
sent, every party that receives something, the Limited Use statement, what each permission is for, and how to delete.
New since the check: the record of when accounts and posts were seen, the key without a password, the log of our own
relay with internet addresses, and Cloudflare in front of it.

It says that this log is kept **for at most one week**. That is a setting on the relay, and has to stay true.

### 5. Screenshots: done

Five new ones, with invented people on a stand-in for X: `store/screenshot-*.png`. `shots/store.mjs` in the repository of
the website takes them again.

### 6. Listing text: done

The description, the answers for the privacy form, and the test instructions are in
[chrome-web-store.md](chrome-web-store.md). The description says that statements are public, that they use Nostr, and
what is read on X.

## Should fix

**7. Automatic confirmation: done.** It is off by default, and the bio guide asks before the key confirms in public.

**8. Public notice when acting: done.** The windows to trust and to rate, and the side panel, say in Live: "Everyone can
see this. It is published after a short wait, so you can still change your mind."

**9. Encrypted connections: decided.** All built-in relays use `wss:`. A user can add a `ws:` address, because a relay
at home often has no certificate. The Network page warns while the address is typed and as long as it is in use, the
policy says so, and such an address is left out of the published relay list. The manifest therefore still allows `ws:`.
A small risk is left that a reviewer asks about it.

**10. Impersonate and Demo: done.** The button is only in Demo, and is now called "View as". The notes in Demo are
placeholder text ("Lorem ipsum"), so no real account seems to say what it never said. Who trusts whom is still made
up with the accounts on the timeline. Every mark on X has a "DEMO" tag in Demo. The cards on X, and Path and Graph, say "Demo: made up. Nobody really said this."

**11. Leftovers in the live build: done.** `LIVE_BUILD` (`src/shared/build.ts`) leaves these out of the build for users.
The development build keeps them:
- the Admin page with its test key phrase and password (`src/shared/admin-key-scenarios.ts`)
- the hidden remote-signer login and its relay, `relay.nsec.app`
- the addresses for development, `localhost:32009` and `127.0.0.1:7777`

`npm run build:live` stops if one of them comes back. Server mode itself is still in the code, but no screen
offers it.

## Could fix

- Submit as `1.0.0` rather than `0.1.0`, if you see it as finished.
- Add a privacy link in Settings. Only the start screen has one.
- Turn on 2-step verification for the developer account, and verify `trust.dance` as the official site.

## Already fine

- Manifest V3, no remote code, no `eval`, no obfuscation. Minified code is allowed.
- Site access is limited to X. No analytics or ads, and ads on X are not hidden.
- One clear purpose. X's requests are not changed, and it does not post, like, or follow.
- Data can be deleted in Settings. Problem reports are sent only on Publish, with a clear notice.
- The live build uses the five relays named in the policy. `npm audit` finds no known problems in what ships.

## For the dashboard

Everything for the form is in [chrome-web-store.md](chrome-web-store.md).

## Separate risk: X's own terms

X forbids scraping without permission. Whether reading a page the user already opened counts is unclear, and I only
found secondary sources. Google may act on a complaint from X. Items 1 and 2 lowered this risk. Read
[X's terms](https://x.com/en/tos), and ask a lawyer if the extension becomes important to you.

## Order of work

1. Items 8 to 11.
2. Read the texts in [chrome-web-store.md](chrome-web-store.md) again, and take the pictures again if something visible has changed.
3. Run `npm run check` and `npm run build:live`. Zip the *contents* of `dist-live`. That nothing is sent or stored before
   the yes was confirmed in the network log on 31 December 2026, and that Live uses the five relays of the policy only.

Google says most reviews take a few days, and up to a few weeks. New developers and new extensions get a closer look.
