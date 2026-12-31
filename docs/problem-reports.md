# Problem reports

**Settings → Report a problem** opens a page of its own (`?page=problems` of the
application page, `src/cockpit/pages/ProblemsPage.tsx`). It is not a part of the
Advanced Zone.

Everyone can read a report, and everyone can mark one as solved. No key is in charge.
The reader's own trust network decides what they see:

| | Counts for a reader when it comes from |
| --- | --- |
| A report | the reader, or somebody in their network. The rest is hidden, and shown on request |
| A mark (open, solved, closed) | the reader, somebody in their network, or the author of the report. The newest one wins |

"The reader" is every key in their vault that can sign. Reports are signed with a real
key, also in Demo, where the trust network starts at the separate Demo identity.

"In the network" is `graphManager.trustNetwork`, the same people whose claims are
synchronized, and those one step beyond. Someone the user distrusts is not in it.

## Events

- A report is a NIP-34 issue, kind `1621`, with the tags `subject`, `t` = `attention`,
  and `t` = `bug`. It has no `a` tag, because no key owns the project.
- A mark is a NIP-34 status with `e` and `t` = `attention`: kind `1630` open, `1631`
  solved, `1632` closed without a fix. Its content is an optional comment.
- A comment is a NIP-22 comment, kind `1111`, on the report, also with `t` =
  `attention`. It does not change the status.
- All go to `REPORT_RELAY`, the project's own relay, and to no other relay.

## What is read, and when

Few people write reports, so those of the network are simply read. What everybody can
write may be spam, and stays on the relay until the user asks for it. Nothing is read when Attention
starts, and nothing is written to the local database, except names, as everywhere else.

| The user | Attention reads from the relay |
| --- | --- |
| opens the page | all reports of the reader and their network, and their marks. From 2,000 on only what a page needs |
| chooses Everyone | the newest 20, and their marks |
| chooses Everyone except distrusted | the same. The relay does not know whom the reader distrusts, so their reports are read and left out |
| goes to an older page there | the next 20, then 40, up to 500 at a time, if more are needed |
| goes back, or chooses a filter again | nothing: it is in memory until Refresh, or until the background stops |
| searches words or a name | in Everyone, 500 reports at a time until ten match. It stops after 2,000, says how far it came, and goes on when asked. Names that are not known here are asked for as well |
| searches a full id | that report |
| searches the start of an id | 500 at a time until it is there, up to 10,000 |
| opens a report | what was said about it |
| writes at least ten characters of a new report | up to 500 of everybody and 100 of the network, once |

`EventStream` (`src/background/event-stream.ts`) is one list from the relay, newest
first, that goes only as far back as somebody asks. The people in the network are asked
for by key, 200 in each question, and the answers are put in order. So a flood from
strangers cannot push out what trusted people wrote. Each question has a small limit,
but a large network has several of them.

The relay finds people, kinds, times, tags, and full ids. It cannot look for words, for
the start of an id, or for a status, as that depends on whom the reader trusts. Attention
does that itself with what it has read. Marks and comments are asked for by report. When
such an answer is full, somebody may be flooding it, and the people who count are asked
for by key.

A change of trust starts the list again.

**Everyone except distrusted** (`undistrusted`) is for finding new people: it leaves out
only those whom the reader or their network distrusts, by the same answer as the page
shows next to a name. Trust is asked again for each list, so one Distrust in the side
panel removes everything that person wrote. Known problems that are suggested never come
from them. The comments on a report follow the same choice as the list.

The page shows a report with everything said about it: comments and changes of status,
oldest first (`GET_PROBLEM_THREAD`). What the choice leaves out is hidden, with
a count. The author of the report is always heard.

## The id

`#` and the first eight signs of the event id. In the search it finds the report
whatever the filters say.

## People

Each report has the name and picture of its author and what the reader's network says
about them, as `QUERY_TRUST_BATCH` answers it. A key that is linked to an X account, by
the same binding rules as everywhere else, is shown as that X user (`ProblemAccount`).
Another site, such as YouTube, is a new `site` there, with its icon and subject in
`accountSite` of the page. The name opens that person in the side panel. After Trust or Distrust there, the list follows by itself (`trustGraph` topic).

## Demo

The reports in Demo are the real ones, and what the user publishes there is public, with
their real key. The page says so. Trust given in Demo stays on the device, and most of
the trust there is invented. So on this page only what the user said about a key counts,
one step and no further: for the network, for the distrusted, and for the text next to a
name (`#demoJudged` in the backend). A name opens the key in the side panel, not the
linked account.

While somebody writes a report, `similarIssues` suggests known ones with the same words
(`GET_SIMILAR_PROBLEMS`).

## What is in a report

The text, and if the user agrees version, browser, settings, relay status, and whether
Attention still finds what it needs on X (`page-fault.ts`). "Technical
details" shows exactly what is added before it is published. The details never have a key, a
name, an X account, or a post in them. Relays the user added are counted, not named.

Nothing in Attention is private between a user and the project. A problem that could
harm others belongs in GitHub's private form (`SECURITY_REPORT_URL`). An owner of the
repository must turn it on under Settings → Security.

## Which build

`BUILD_LABEL` (`src/shared/build-info.ts`) is the version, the commit, and the day. A
plus sign after the commit means that the build had changes that were not committed. It
is shown at the bottom of Settings and in every report.
