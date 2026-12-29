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
synchronized. Someone the user distrusts is not in it.

## Events

- A report is a NIP-34 issue, kind `1621`, with the tags `subject`, `t` = `attention`,
  and `t` = `bug`. It has no `a` tag, because no key owns the project.
- A mark is a NIP-34 status with `e` and `t` = `attention`: kind `1630` open, `1631`
  solved, `1632` closed without a fix. Its content is an optional comment.
- A comment is a NIP-22 comment, kind `1111`, on the report, also with `t` =
  `attention`. It does not change the status.
- All go to `REPORT_RELAY`, the project's own relay, and to no other relay.

`ProblemReports.list` asks for the people in the network by key. So a flood from
strangers cannot push out what trusted people wrote. Reports of everybody come in pages
of 500, newest first, when the user asks for older ones. What was read stays in memory:
after a change of trust only the reports of new people are asked for.

The page shows a report with everything said about it: comments and changes of status,
oldest first (`GET_PROBLEM_THREAD`). What comes from outside the network is hidden, with
a count. The author of the report is always heard.

## The id

`#` and the first eight signs of the event id. In the search it finds the report
whatever the filters say, and reads older pages until it is there, up to 10,000 reports.
The full event id is asked for directly.

## People

Each report has the name and picture of its author and what the reader's network says
about them, as `QUERY_TRUST_BATCH` answers it. A key that is linked to an X account, by
the same binding rules as everywhere else, is shown as that X user (`ProblemAccount`).
Another site, such as YouTube, is a new `site` there, with its icon and subject in
`accountSite` of the page. The name opens that person in the side panel. After Trust or Distrust there, the list follows by itself (`trustGraph` topic).
In Demo that trust stays on the device, and the friends of a trusted person are not
loaded.

While somebody writes a report, `similarIssues` suggests known ones with the same words.

## What is in a report

The text, and if the user agrees version, browser, settings, and relay status. "Technical
details" shows exactly what is added before it is published. The details never have a key, a
name, an X account, or a post in them. Relays the user added are counted, not named.

Nothing in Attention is private between a user and the project. A problem that could
harm others belongs in GitHub's private form (`SECURITY_REPORT_URL`). An owner of the
repository must turn it on under Settings → Security.

## Which build

`BUILD_LABEL` (`src/shared/build-info.ts`) is the version, the commit, and the day. A
plus sign after the commit means that the build had changes that were not committed. It
is shown at the bottom of Settings and in every report.
