# X.com page chrome

Attention injects trust chrome onto **users and posts the reader is already looking at** on x.com. Chrome is chosen from a small catalog of **distinct presets**, not invented per route. Routes only decide which X host is on screen.

X lays out **display name and handle differently by location** (timeline `User-Name` row vs Who to follow vs profile hero vs wide lists). Attention follows that: **atoms** (chip, underline, score/degree, dialog) are shared; **mount slots are not**. Do not reuse Who to follow (UserRail) placement for timeline UserAuthor, or UserAuthor for UserHero, and so on.

On-page chrome is separate from persisted `avatars` / `posts` display fields and from operator chrome (popup AccountBar). These mounts present the **Avatar**: X name, photo, and banner. A click opens the Avatar panel. The trust dialog on a user mount publishes kind `37910`. The timeline keeps one avatar indicator. Signer trust is reached from that panel's binding link. See [design.md § Product surfaces](design.md#4-product-surfaces).

## X shell

Typical logged-in desktop layout:

| Region | `data-testid` / path | What it shows |
|--------|----------------------|----------------|
| Left nav | `AppTabBar_*` | Home `/home`, Explore `/explore`, Notifications `/notifications`, Follow `/i/connect_people`, DMs `/i/chat`, Grok `/i/grok`, History `/i/history`, Profile `/<handle>` |
| Primary column | `primaryColumn` | The page’s main feed, list, or header |
| Right rail | `sidebarColumn` | Who to follow, Relevant people, trends |

Timeline rows sit in a virtualizer: `[data-testid="cellInnerDiv"]`. Tweet posts are `article[data-testid="tweet"]`. Account suggestion/list rows are `[data-testid="UserCell"]` and **do not** use `[data-testid="User-Name"]`.

Live nav note (2026-08): Bookmarks live under **History** (`/i/history`, tabs Bookmarks / Likes). `/i/bookmarks` still exists as a classifier alias. DMs are `/i/chat`, not only `/messages`.

## Host primitives

| Host | How X renders it | Attention chrome |
|------|------------------|-------------------|
| Tweet article | `article[data-testid="tweet"]` with `User-Name`, action bar | **UserAuthor** + **PostFeed** |
| Profile header | `UserName` + Follow/Edit | **UserHero** |
| Wide UserCell | Search People, Followers, Connect People — name, handle, bio, Follow | **UserRow** |
| Narrow UserCell | Who to follow, sidebar Relevant people, in-timeline / profile **You might like** (`button` UserCell, no bio) | **UserRail** |
| HoverCard | `[data-testid="HoverCard"]`; newer layout: a `[data-base-ui-portal]` popup that links to `/<handle>/following` | **UserHover** |
| Notification row | `[data-testid="notification"]` — avatars + excerpt, often **no** article | **UserNotice** (later) |
| Nested quote | `[data-testid="quoteTweet"]` inside an article | **PostQuote** (later) |

`UserCell` action buttons embed the numeric id: `data-testid="<twitterId>-follow"` / `-unfollow`, or `-subscribe` / `-unsubscribe` on creator Connect People (`?is_creator_only=true`).

### Newer layout (December 2026)

X now serves another app with almost no test ids. Both layouts are supported.

| Host | How to find it |
|------|----------------|
| Profile header | `main h1[dir="auto"]` with `@handle` on the next line. Never fall back to `body`: the left menu links to the reader's own profile |
| Signed-in user | The one profile link in the menu, the `nav` that also links to `/home`. A narrow page has no such link: then the handle is unknown. Never a link elsewhere |
| User row | `[role="link"][data-href="/<handle>"]` with a button whose label names the `@handle`. The same card with a `/status/` link is a quoted post |
| Words of a post | `[dir="auto"]` after the line with the names, one for each paragraph (`readPostText`) |
| Right rail | `aside` |
| Verified badge | `use[href*="icon-verified"]`. The `aria-label` is translated |

A user row there has no numeric id. The id comes from the page's data, see below.

### Where the numeric ids come from

**The content decides, never a name** (`src/shared/x-data-source.ts`). An account is an
object with a username and a number, wherever it stands. The bio stands in the same
object.

- **Requests.** Every JSON answer of X is looked at, except private areas.
- **First page.** When a profile, search, post, or list is opened directly, X
  draws it on the server and sends no request. The same data then stands in the
  scripts of the page. `watchServerAnswers` reads each script once until the page has
  loaded, and `jsonInScript` finds the JSON in it: as the whole script, assigned to
  something, or as a string in other code.

Until the end of December 2026 there was a list of allowed request names and one known
format for the page. Then X renamed `HomeLatestTimeline` to `HomeLatestTimelineQuery` and
changed that format, and no post had a mark after a page load.

What this still needs from X: the field for the username (`screen_name`, `username`) and
for the number (`rest_id`, `id_str`, or the typed id `User:42`). **When posts have no
marks after a page load, but get them after a hover on a user card,** look there first.

Hide filters rewrite request answers only, so posts drawn by the server stay.

### Notes on the outermost element

The page script cannot read storage. The content script writes what it must know at once
on `<html>`: the user's yes, the signed-in user, and the hide settings
(`src/shared/page-notes.ts`). X's newer app draws that element itself while it starts, and
can take away every attribute it does not know. Without the yes the page script reads no
answer any more, so no author has a number and no post a mark, until X's user card names
one. `keepPageNotes` puts a missing note back at once. It never corrects a different one:
after an update two copies of Attention can be on one page, and they would never stop.

The page also asks again by itself when the worker gave no answer (`ask-again.ts`).

### When X changes

X can change so much that marks are missing. `src/content/page-check.ts` looks at that ten
seconds after a page load, once when all is well. It uses counts that are there anyway:

| Fault | What it means |
| --- | --- |
| `accounts` | Posts are there, but for more than three in four X's data did not tell the author's number |
| `posts` | The page links to three posts or more, but none is recognized |
| `marks` | Posts are recognized, but for more than three in four there is no place for the pill or the star |

A page with fewer than three posts says nothing, and is looked at again. One bad page load
can be a slow connection, so only the second in a row is told: by a notice at the top of the
panel (`PageFaultNotice.tsx`), by `!` on the icon, and in the details of a problem report.
A good page load, or a new version, ends it. The record is in `chrome.storage.local`
(`src/shared/page-fault.ts`). Nothing is sent. **Check for update** asks Chrome
(`runtime.requestUpdateCheck`), which works for an extension from the store only.

## User chrome catalog

Define **User chromes** once; pick one per visible account.

| Chrome | Density | Pieces | Host | Reuse on |
|--------|---------|--------|------|----------|
| **UserHero** | richest user | Ambient on name + score and chip last on the name line after verified/affiliation icons | Profile header (`UserName`) | `/<handle>` and profile tabs that still show the hero |
| **UserAuthor** | feed | Ambient + compact score + chip last on that tweet’s `User-Name` row (after @handle / time) | `article` `[data-testid="User-Name"]` | Home, Explore posts, Search Top/Latest/Media, History, Lists, Community posts, profile tweets, status + replies |
| **UserRow** | list | Ambient + compact score (`Trusted · n°`) + chip last on the name line after verified/affiliation icons | Wide `UserCell` with bio / room beside Follow | Search People, Followers/Following, `/i/connect_people`, list members |
| **UserRail** | narrow | **Ambient underline + degree (`n°`) only. No chip.** Degree is the click target. Unknown/none: no underline, no degree; HoverCard still works | Tight `UserCell`: name fills the row next to Follow | Home **Who to follow** rail, in-timeline Who-to-follow module, Explore/profile Relevant people / sidebar suggestions |
| **UserHover** | overlay | HoverCard trust strip | `[data-testid="HoverCard"]` that is a user popup, or the newer layout's portal popup (no test ids; the numeric id comes from the banner URL) | Any page X shows a user hovercard (fallback when UserRail has no chip). Skip the account menu HoverCard (`AccountSwitcher_*`) |
| **UserNotice** | later | Compact actor chips on avatars | `[data-testid="notification"]` | Notifications All (likes/follows) |

Atoms (chip, ambient underline, score/degree label, trust dialog) are shared. A chrome is a **preset of atoms + that host’s mount slot**. Do not copy a slot from another chrome because the atoms look similar.

### Mount slots follow X’s name/handle layout

| Chrome | How X draws name / handle here | Attention slot |
|--------|--------------------------------|-----------------|
| **UserAuthor** | Timeline `User-Name`: display name (+ verified) then `@handle` · time; Grok/more often sit as siblings | Last on the `User-Name` row, after handle/time — `ensureAuthorNameMetaMount`. Never `placeAfterDisplayNameIcons`. Newer layout: directly after `[data-anchor-to-hovered-child]`, before the time. Inside that element, hovering our text opens X's user card. |
| **UserHero** | Profile `UserName`: large display name + verified; handle on another row | Last on the display-name line after verified/affiliation icons |
| **UserRow** | Wide `UserCell`: display name (+ verified), handle and bio below | Last on the display-name line after verified icons — `placeAfterDisplayNameIcons`. Compact score + chip (timeline pieces, Connect People slot). |
| **UserRail** | Tight `UserCell`: display name fills the row next to Follow; handle often below or truncated | Degree after display name + verified icons. No chip. Not the timeline slot. |

**The trust pill.** What the user or their network says about a person is a small outlined
pill in the color of the answer, in every place: on X, in the trust dialog, the score
cards, the side panel, and the problem reports. In X's page it is `trustPillStyle`
(`src/shared/trust-pill.ts`), in the extension's own pages `TrustPill`
(`src/components/TrustPill`). Both mix the tone with the text color, so small text stays
readable on light and dark. In lists the pill is lower than X's line of 20px, so no row of
X gets taller. What one person said (the statements in the side panel) is plain text, and
a pill is never used for it.

On a profile X's name line is 24px. The pill and the icon are 20px there, and their mounts
count for less (`MOUNT_STYLE` in `profile-header.ts`), so the header keeps its height.

**The page of one post** begins with the posts it answers, so the opened post is often not
the first one. It is the one whose time links to the page (`findOpenedArticle`). Never
take the first article for it: text, rating, and trust would go to another post. X
removes the opened post on a long scroll, and an ad has no such link, so an ad is never
taken for it.

**Display settings.** Each part has its own switch (`X_AUGMENTATION_PANEL_KEYS`): the icon
(`chip`), the star (`star`), the underline (`ambient`), the pill (`detailText`,
`detailDegree`), and X's user card (`userCard`). The user decides, so a part must never
need another one.

**Ads.** An ad is a post of an X account that pays to show it, so it has the same pill,
icon, underline, and star as every post. The only difference: an ad is never hidden,
whatever the filters say (`promoted` in `timeline-json-filter.ts`).

X writes "Ad" where the time and the link to the post would be (`parseAd` in
`scanner.ts`). The author is read from the name row. The number of the post comes from
the answer that brought the ad (`src/shared/promoted-post.ts`). A picture, also that of a
website or a video, says which post it is. Else the text up to its first link does, as X
hides the link when it shows the website. If X sent only one ad of the account, it is
that one. When several fit there is no star, as a rating must never land on another post.

**Rest to read, click to answer.** The name and avatar open X's user card (UserHover).
Our trust text opens our own score card (`score-card.ts`): the count, and the people
behind it with their notes. A click on the text opens the user panel. The star opens a
card with the rating and the notes (`rating-card.ts`), and a click on it the window to
rate, with the same notes above your own rating. A star without a rating opens nothing
on hover. Both cards share `rest-card.ts`: they open after 300 ms, close when the pointer
leaves or the page scrolls, and never take the place of an open window. Touch has no
hover, so everything in a card is in the window or the panel as well.

**The list of notes** (`says-list.ts`) is the same in both cards, in the window to rate, and
in the trust dialog:

- Three notes at most, from the nearest people who wrote one, whether you answered or not
  (`QUERY_OTHERS`, `src/content/others.ts`). At the same distance those whom most people
  trust come first, then the newest. Without any note, the people behind the score and their
  answers. The others are a number with three small photos, and **See all** opens the panel.
- The small number after a name is how near that person is: 1° is somebody you trust
  directly. The pill above it counts one more, as it is about the post or the account.
- Nothing is asked for the timeline. The question goes out when the pointer has rested for
  120 ms, so the card opens complete after 300 ms, and the answer is kept until trust or a
  rating changes.
- Only people whose answer counts. The panel's list about a person also has strangers;
  they never appear on the timeline.
- Your own answer comes first, but not where you can change it: there its note is in the
  field.
- The name and the photo open that person in the panel, the X user or else the key, so the
  user can look, and change the trust when they disagree. The card or window stays open
  (`pinPopover`): also when the pointer leaves it and when the panel makes the page
  narrower, until a click elsewhere on the page or Escape. When trust changes it asks again
  (`forgetOthers`), and who is not trusted any more leaves the list. A card with nobody left
  closes.
- A note is plain text on one line that wraps. No links. One of more than 144 characters,
  from another app, is left out and is still in the panel (`src/shared/note-text.ts`).
- Photos come from X only. A Nostr user has the purple mark, as a picture on another server
  would tell that server who is reading. In the cards that open on hover a name that is not
  stored stays an npub: nothing is asked from a relay (`storedOnly`). In the windows that
  open on a click the setting for Nostr profiles decides, as in the panel.
- X's own user card has the score board without the list. It has no room for it.

Pick **UserRail vs UserRow** from layout, not URL:

- `UserCell` inside `[data-testid="sidebarColumn"]` → **UserRail**
- Name+Follow card with no bio (Who to follow, profile **You might like** — often a `<button>` UserCell) → **UserRail**
- Primary-column list **with bio** → **UserRow**, including `/i/connect_people` and `?is_creator_only=true`. Those rows are also `<button>` UserCells; the host tag does not pick chrome.

### Who to follow (canonical UserRail)

Home right rail: a few `UserCell`s, display name consumes the column, Follow on the right. A chip would collide or wrap.

- Color underline on the display-name leaf (solid / dashed / dotted by tone, never two lines: X cuts off what is below the name's own line)
- Degree only (`1°`, `2°`) last on the name line — after the display name and verified/affiliation icons, `flex: 0 0 auto` — not “Trusted · 1°”
- No brand chip
- “Show more” → `/i/connect_people` is a wide list → **UserRow** (score + chip on the name line)

## Post chrome catalog

| Chrome | Pieces | Host | Reuse on |
|--------|--------|------|----------|
| **PostFeed** | Star + gutter + post ambient | Tweet `article` | Same surfaces as UserAuthor |
| **PostQuote** (later) | Nested compact user+post | `[data-testid="quoteTweet"]` | Quotes inside PostFeed |
| **PostNotice** (later) | Optional excerpt rating if a post id is known | Notification snippet | With UserNotice |

**UserAuthor + PostFeed** together are the timeline article chrome. Do not fork a third timeline-only user UI.

## Surface map

| Path | Hosts | Chrome |
|------|-------|--------|
| `/home` feed | Tweet articles | UserAuthor + PostFeed |
| `/home` Who to follow | Sidebar `UserCell` | UserRail |
| `/explore` | Articles + trends + UserCells | UserAuthor+PostFeed; UserRail in rail; ignore trends |
| `/notifications` All | Notification cells (often no article) | UserNotice later |
| `/notifications/mentions` | Tweet articles when present | UserAuthor + PostFeed |
| `/search?f=user` | Wide UserCells | UserRow |
| `/search` Top/Latest/Media | Tweet articles | UserAuthor + PostFeed |
| `/<handle>` | Hero + articles + Relevant people + **You might like** | UserHero + UserAuthor/PostFeed + UserRail |
| `/<handle>/followers` (and similar) | Hero + UserCells | UserHero + UserRow |
| `/i/connect_people` (incl. `?is_creator_only=true`) | Wide UserCells | UserRow |
| `/i/history`, `/i/bookmarks`, `/i/lists/<id>` | Tweet articles | UserAuthor + PostFeed |
| `/<handle>/status/<id>` | Focused post + replies | UserAuthor + PostFeed |
| `/<handle>/communities/explore` | Tweet articles + sidebar UserCells | UserAuthor+PostFeed + UserRail |
| Hover a user | HoverCard without `AccountSwitcher_*` | UserHover |

`classifyPage` in the content scanner labels `/home`, `/explore`, `/notifications`, `/search`, `/i/bookmarks`, `/i/history`, and `/i/lists/<id>` as `timeline`. Article chrome does not depend on that label — any matching tweet article gets UserAuthor+PostFeed.

## How UserCell differs from the timeline

| | Tweet article | UserCell |
|-|---------------|----------|
| Name testid | `User-Name` | none (plain links) |
| Post id | status URL / schema | none |
| Numeric user id | schema / page-world maps | Follow or Subscribe `data-testid="<id>-follow"` / `-subscribe`; newer layout: page-world maps |
| Action bar | reply/repost/like/bookmark | Follow or Subscribe |
| Width | primary column | Rail is narrow; lists are wide |

## The post's action row

The star goes before Bookmark. Find the row by X's icons (`use[href^="#icon-bookmark"]`, `-reply`, `-repost`, `-heart`), which are the same in every language. Do not use `role="group"`: a post without counts has no role on its row, and a video player is a group with labelled buttons. It takes the same share of the row as Reply or Like, so Bookmark stays where it is, but only the part that lights up can be clicked: 8px around the star and its number, like X's own hover circle. The rest of its share belongs to X.

## Out of scope

- **Account menu** (bottom-left `SideNav_AccountSwitcher_Button`; the open menu is a HoverCard with `AccountSwitcher_*`): login switching, not UserHover
- **DMs** (`/messages`, `/i/chat`): protected content — do not observe or decorate
- **Grok** (`/i/grok`): agent chat, not a user/post feed
- Settings, compose, Premium, Creator Studio, login, TOS
- Trend cells (`[data-testid="trend"]`): topics, not accounts or posts

## Later

- **UserNotice** / **PostNotice** on Notifications All
- **PostQuote** for nested quotes
- GraphQL observe allowlist for History / Notifications
