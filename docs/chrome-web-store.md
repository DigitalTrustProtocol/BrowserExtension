# Chrome Web Store: everything for the form

Written for version 0.1.0 on 31 December 2026. The tabs and fields are those of the
[developer dashboard](https://chrome.google.com/webstore/devconsole). The form was not visible when this was
written, so a label may differ. What still has to be done first is in
[chrome-web-store-review.md](chrome-web-store-review.md).

## Package

```sh
npm run check
npm run build:live
```

Zip the **contents** of `dist-live`, not the folder. The version in `public/manifest.json` must be higher for every upload.

## Store listing

| Field | Value |
| --- | --- |
| Name | Attention |
| Summary | Comes from `description` in `public/manifest.json`: *See what people you trust think of accounts and posts on X, right where you read. Then rate them yourself.* |
| Category | Social Networking |
| Language | English |
| Icon | `store/icon-128.png` |
| Screenshots | The five files `store/screenshot-*.png`, in this order |
| Small promo image | `store/promo-small-440x280.png` |
| Marquee | `store/promo-marquee-1400x560.png` |
| Official URL | `trust.dance`, once it is verified in Google Search Console |
| Homepage | https://attention.trust.dance |
| Support | https://attention.trust.dance/help/ |
| Mature content | No |

### Description

```text
A like is a crowd score. Attention is advice from people you trust, right on X.

You see it where you read:
• After a name: do people you trust trust this account, and how many steps away are they?
• Below a post: 0 to 5 stars from people you trust. Rest the mouse on the star and read what they wrote.
• In the side panel: who said what, and the path on which it reached you.

You say it yourself with one click: trust or distrust a person, rate a post, add a short note. Hide what your people distrust, if you like. Nothing is hidden until you turn it on, and ads are never hidden.

There is no score for everybody. You choose the first people, and they lead you to others. A thousand fake accounts say nothing to you as long as nobody you trust trusts them.

WHAT YOU SHOULD KNOW BEFORE YOU START
• Attention reads the accounts and posts that X shows you, so that it can put trust and ratings beside them. It keeps what it needs in your browser. It asks for your agreement first, and it does not open your messages.
• It makes a key for you, or uses one you have. There is no sign-up. The key works on Nostr, an open network.
• In Live, what you say about people and posts is public. It is signed with your key and goes to Nostr servers, where anyone can read it and where it may stay.
• In Demo, the data is made up, and nothing is published. Try it there first.
• Attention needs an X account. It never posts, likes, or follows for you.

It is free and open source, without advertising or analytics. In English, Spanish, Portuguese, German, French, Italian, and Danish.

Attention is an independent project. It is not connected with X Corp. The people in the pictures are invented.

Manual: https://attention.trust.dance/manual/
Privacy policy: https://digitaltrustprotocol.github.io/BrowserExtension/privacy.html
Contact: attention@trust.dance
```

### The pictures

| File | Shows |
| --- | --- |
| `screenshot-1-why.png` | What people wrote about a post, at its star |
| `screenshot-2-person.png` | A person on X, and in the panel who trusts them and why |
| `screenshot-3-path.png` | How an answer reached you |
| `screenshot-4-rate.png` | Rating a post, with a note |
| `screenshot-5-hide.png` | A timeline without what is distrusted, and the switches for it |

They are the real extension on a stand-in for X with invented people. `shots/store.mjs` in the repository of the
website takes them again. **Never use real accounts:** made-up trust in them looks like an endorsement.

## Privacy

**Single purpose**

> Attention shows and publishes trust and ratings for accounts and posts on X, based on people the user trusts.

**Why each permission**

| Permission | Text for the form |
| --- | --- |
| `storage` | Keeps the user's key, settings, and agreement in the browser. |
| `alarms` | Asks the user's relays for new trust statements from time to time, and sends the user's own statements after the short time in which they can still be changed. |
| `sidePanel` | Shows the main interface beside X: who trusts an account, who rated a post, and the settings. |
| Host permission `x.com`, `twitter.com` | The extension works on X only. It reads the accounts and posts on the page to find out which trust and ratings belong to them, and shows these beside the name and below the post. |

**Remote code:** No, I am not using remote code. All scripts are in the package. From servers it gets data only: signed
statements and pictures.

**What user data is collected.** Tick what is handled at all, also when it stays on the device. Too little is the bigger risk.

| Category | Tick | Why |
| --- | --- | --- |
| Personally identifiable information | Yes | X account numbers, handles, and names, the user's own among them |
| Health information | No | |
| Financial and payment information | No | |
| Authentication information | Yes | The user's secret key, and a password and PIN if they choose that way. They stay on the device |
| Personal communications | No | Messages are never opened |
| Location | See below | |
| Web history | Yes | Which accounts and posts on X were seen, and when. It stays on the device |
| User activity | No | No clicks, mouse movements, or keystrokes are recorded |
| Website content | Yes | Names, bios, and pictures of accounts, and the text of posts the user opens or rates. It stays on the device |

*Location* names internet addresses as an example. Attention does not collect them, but our own relay has them in its log
for at most a week, as the privacy policy says. If the form asks about servers as well, tick it.

**The three confirmations.** All three are true, see [privacy.html](privacy.html):

1. Data is not sold or passed to third parties outside the approved cases.
2. Data is not used or passed on for anything unrelated to the single purpose.
3. Data is not used to judge creditworthiness or for lending.

**Privacy policy:** `https://digitaltrustprotocol.github.io/BrowserExtension/privacy.html`

## Distribution

| Field | Value |
| --- | --- |
| Payment | Free |
| Visibility | **Unlisted** for the first testers: only people with the link find it. Public later, without a new entry |
| Regions | All |

## Test instructions

```text
Attention only works on x.com, so you need an X account of your own. It needs no account with us, and no payment.

1. Sign in on x.com and keep the tab open.
2. Click the icon of Attention. The side panel opens and says what is read and what becomes public. Before you agree, nothing is read.
3. Press "Agree and create my key", then choose "Demo". Demo makes up trust between the accounts it sees. It publishes nothing.
4. Scroll in the timeline. After a few seconds you see a pill after some names, such as "Trusted · 2°", and a star with a number below some posts.
5. Rest the mouse on such a star or pill: a card shows who said it.
6. Click the small icon after a name to trust or distrust. Click a star to rate.
7. Click a pill: the side panel shows the person and what others said.
8. Gear > Display: switch marks off, or hide posts.

The names in Demo are real accounts from your timeline, but all trust in Demo is invented, and the panel says so.
```

## After the review

- Put the address into `storeUrl` in `src/_data/status.json` of the website. All its pages follow.
- Install from the link in a clean Chrome profile, and go through the test instructions once.
