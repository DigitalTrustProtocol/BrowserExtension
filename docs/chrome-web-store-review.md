# Chrome Web Store review: what to fix before submitting

Checked 30 December 2026 at commit `d73747f`: the code, a fresh `npm run build:live`, the live privacy page, and Google's current policies.
Updated the same day for commit `56eab1c`, where items 1, 2, 3, and 7 are done. `dist-live` must be built again.
This is a policy check, not legal advice. The extension was read, not run.

## Verdict

**Do not submit yet.** The package itself is in good shape. The risk is user data: since 1 August 2026 Google
enforces stricter rules on disclosure, consent, and collecting only what the purpose needs
([announcement](https://developer.chrome.com/blog/cws-policy-updates-2026)).

| # | Fix | Priority | Google's violation name |
|---|-----|----------|-------------------------|
| 1 | Ask for consent before reading anything on X | **Done** | Purple Nickel |
| 2 | Stop sending relays the X accounts the user recently saw | **Done** | Purple Magnesium and related |
| 3 | Remove the `cookies` permission | **Done** | Purple Potassium |
| 4 | Complete the privacy policy | Must | Purple Lithium |
| 5 | Replace the screenshots | Must | Red Nickel and related, Yellow Zinc |
| 6 | Say in the listing that statements are public and use Nostr | Must | Yellow Zinc, Red Nickel and related |
| 7 | Ask before the first automatic public confirmation | **Done** | Purple Nickel |
| 8 | Say "public" where the user trusts and rates | Should | Purple Nickel |
| 9 | Allow only encrypted relay connections | Should | Purple Copper |
| 10 | Rename Impersonate, and rethink made-up statements by real people | Should | Red Nickel and related |
| 11 | Remove test and unused code from the live build | Should | Slower review |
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

### 4. Privacy policy

The page is online and identical to `docs/privacy.html`. It lacks:

| Missing | Detail |
|---------|--------|
| Limited Use statement | Required on the site or in the policy. Text below |
| All stored X data | The page names IDs and handles. Also stored: names, picture and banner addresses, badges, and keys found in bios |
| Viewing record | When each account or post was last seen, and on how many days (`src/storage/types.ts:115`) |
| Email, password, and PIN login | Say they only make the key, on the computer, and are neither stored nor sent |
| Default key protection | Without a password, someone with access to the computer can get the key. "Encrypted vault" alone promises too much |

Suggested statement:

> Attention's use of information received from Google APIs and from the pages it runs on complies with the Chrome Web
> Store User Data Policy, including the Limited Use requirements. Data is used only to show and publish trust and
> ratings on X. It is not sold, not used for ads or credit decisions, and not read by people, except what you publish
> yourself, or where security or the law requires it.

`PRIVACY.md` ends with "is not a production privacy policy" and still describes linking posts. Correct it or point it
to the real page.

### 5. Screenshots

- There are six. The store takes **at most five**.
- They date from 30 September. The panels have changed since.
- 01, 02, 03, 04, and 06 show **made-up trust as if it came from real people**: Elon Musk, Tesla, NASA, and private
  accounts, one with "Distrust". This can look like endorsement, which the
  [impersonation policy](https://developer.chrome.com/docs/webstore/program-policies/impersonation-and-intellectual-property)
  forbids.
- 06 shows an **Impersonate** button on NASA's profile.

**Fix.** Take five new ones with accounts you own or people who agreed, and invented names in the graph. Show: trust
on a profile, rating a post, the panel, the trust path, the filters. The icon and promo images have the right sizes.

### 6. Listing text

The long description never mentions Nostr, keys, relays, or that statements are public. "You choose what to publish"
is true since item 7 is done. Suggested replacement for its third paragraph:

> Attention creates a Nostr key for you, or uses one you have. In Live, what you say about people and posts is
> published with that key on public Nostr servers, where anyone can read it and it may stay. In Demo, everything is
> sample data and nothing is published.
>
> Attention reads the accounts and posts X shows you to display trust and ratings. It is independent and not
> affiliated with X Corp.

## Should fix

**7. Automatic confirmation: done.** It is off by default, and the bio guide asks before the key confirms in public.

**8. Public notice when acting.** The trust dialog in Live says it is "published after a short wait", not that everyone
can read it. The rating popup only has a notice in Demo. Add "Everyone can see this" to both.

**9. Encrypted connections.** The manifest allows `ws:` and `http:` to any address, and users can add `ws://` relays.
Allow only `wss:` and `https:` in the live build, with `ws://localhost` as the exception if you need it.

**10. Impersonate and Demo.** The button is only in Demo, but the word is a red flag. Call it "View as". Demo also
gives real accounts invented quotes, such as "often amplifies rumors". Use invented people where possible, and mark
every Demo result on X as sample data.

**11. Leftovers in the live build.** A reviewer must be able to understand the code. Remove from it:
- the Admin page with its test key phrase and password (`src/shared/admin-key-scenarios.ts`)
- the hidden remote-signer login and its relay, `relay.nsec.app`
- the unused Server mode, `localhost:32009`, and the development relay addresses

## Could fix

- Set `minimum_chrome_version` to `116`, which opening the side panel from a click needs.
- Submit as `1.0.0` rather than `0.1.0`, if you see it as finished.
- Manifest description: replace "from an encrypted key vault" with something users understand.
- Add a privacy link in Settings. Only the start screen has one.
- Turn on 2-step verification for the developer account, and verify `trust.dance` as the official site.

## Already fine

- Manifest V3, no remote code, no `eval`, no obfuscation. Minified code is allowed.
- Site access is limited to X. No analytics or ads, and ads on X are not hidden.
- One clear purpose. X's requests are not changed, and it does not post, like, or follow.
- Data can be deleted in Settings. Problem reports are sent only on Publish, with a clear notice.
- The live build uses the five relays named in the policy. `npm audit` finds no known problems in what ships.

## For the dashboard

**Single purpose:** Show and publish trust and ratings for accounts and posts on X, based on people the user trusts.

| Permission | Justification |
|------------|---------------|
| `storage` | Keeps the user's key, settings, and consent in the browser |
| `alarms` | Checks relays on a schedule and sends statements after the waiting time |
| `sidePanel` | Shows the main interface beside X |
| `x.com` | Reads the accounts and posts on the page and shows trust and ratings next to them |

**Remote code:** No.

**Data collected:** tick personally identifiable information, authentication information, web history, and website
content. Stating too little is the bigger risk. Check the exact wording on the form; it was not visible to me.

**Test instructions:** Reviewers need an X account to see anything. Write:

> 1. Sign in on x.com. 2. Click the Attention icon and agree. 3. Choose "Create my key", then "Demo".
> 4. Open x.com/NASA: trust is shown beside the name. 5. Click the star under a post to rate it.
> Demo publishes nothing. No Attention account or payment is needed.

## Separate risk: X's own terms

X forbids scraping without permission. Whether reading a page the user already opened counts is unclear, and I only
found secondary sources. Google may act on a complaint from X. Items 1 and 2 lowered this risk. Read
[X's terms](https://x.com/en/tos), and ask a lawyer if the extension becomes important to you.

## Order of work

1. Items 8 to 11.
2. Items 4 and 6, so the texts describe the finished behavior.
3. Item 5, last, from the finished version.
4. Run `npm run check` and `npm run build:live`. Load `dist-live` in a clean Chrome profile, and confirm in the network
   log that nothing is sent before consent. Zip the *contents* of `dist-live`.

Google says most reviews take a few days, and up to a few weeks. New developers and new extensions get a closer look.
