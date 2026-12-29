/**
 * Problem reports about Attention. Everyone can read them, and everyone can mark
 * one as solved. There is no key that decides: each reader's own trust network
 * says whose reports are listed and whose marks count. See docs/problem-reports.md.
 *
 * A report is a NIP-34 issue (kind 1621), a mark is a NIP-34 status (kinds 1630 to
 * 1632), a comment is a NIP-22 comment (kind 1111). All carry the topic `attention`,
 * and go to the project's own relay only.
 */

import { defaultRelaysFor } from './default-relays'

export const ISSUE_KIND = 1621
export const COMMENT_KIND = 1111
export const ISSUE_STATUS_KINDS = { open: 1630, solved: 1631, closed: 1632 } as const
/** The `t` tag of every report and mark. */
export const REPORT_TOPIC = 'attention'

export type ProblemStatus = keyof typeof ISSUE_STATUS_KINDS

/** Reports go to no other relay, whatever relays the user has. */
export const REPORT_RELAY = defaultRelaysFor(import.meta.env?.MODE)[0]!

/** A security hole must not be public before it is fixed. GitHub has a private form. */
export const SECURITY_REPORT_URL =
  'https://github.com/DigitalTrustProtocol/BrowserExtension/security/advisories/new'

/** `?page=problems` of the application page. It is not a part of the Advanced Zone. */
export const PROBLEMS_PAGE = 'problems'

export function isProblemsPage(search: string): boolean {
  return new URLSearchParams(search).get('page') === PROBLEMS_PAGE
}

export const PROBLEM_TEXT_MIN = 10
export const PROBLEM_TEXT_MAX = 3_000
export const PROBLEM_COMMENT_MAX = 1_000
/** Text and details together stay under the 4,200 characters the relay takes. */
export const PROBLEM_DETAILS_MAX = 1_000
const SUBJECT_MAX = 120
const CLOCK_SKEW_SECONDS = 600

/**
 * The account a key belongs to, by the same binding rules as everywhere else. A new
 * site (YouTube, say) is a new `site`: the page then needs its icon and its subject.
 */
export interface ProblemAccount {
  site: 'x'
  id: string
  name?: string
  handle?: string
  picture?: string
}

export interface ProblemPerson {
  pubkey: string
  /** The Nostr name, if it is known here. The page asks the relays for the others. */
  name?: string
  /** Shown instead of the key when it is linked. */
  account?: ProblemAccount
  /** In Demo only: what the user said about them there. The rest of Demo is invented. */
  judged?: 'trusted' | 'distrusted'
}

export type ProblemPeople = ReadonlyMap<string, Omit<ProblemPerson, 'pubkey'>>

/** The reader: all their own keys, and everybody in their trust network. */
interface Reader {
  own: ReadonlySet<string>
  network: ReadonlySet<string>
  people: ProblemPeople
  nowSeconds: number
}

export interface ProblemIssue {
  id: string
  author: ProblemPerson
  subject: string
  text: string
  createdAt: number
  status: ProblemStatus
  mine: boolean
  /** The author is the reader, or somebody in the reader's trust network. */
  trusted: boolean
}

/** A comment, or a change of status with or without a comment. */
export interface ProblemEntry {
  id: string
  by: ProblemPerson
  at: number
  text: string
  status?: ProblemStatus
  /** From the reader, the author of the report, or somebody the reader trusts. */
  counts: boolean
  /** From somebody whom the reader or their network distrusts. */
  distrusted: boolean
}

export interface ProblemThread {
  issue: ProblemIssue
  /** Oldest first. */
  entries: ProblemEntry[]
}

export const PROBLEMS_PER_PAGE = 10
export const PROBLEM_FROM = ['network', 'mine', 'undistrusted', 'everyone'] as const
export const PROBLEM_SHOW = ['open', 'done', 'all'] as const
/**
 * Whose reports: `network` is the reader and the people in their trust network,
 * `undistrusted` is everyone but those whom the reader or that network distrusts.
 */
export type ProblemFrom = (typeof PROBLEM_FROM)[number]
export type ProblemShow = (typeof PROBLEM_SHOW)[number]

export interface ProblemQuery {
  from: ProblemFrom
  show: ProblemShow
  /** Words, names, or an id. An id finds its report whatever `from` and `show` say. */
  search: string
  /** How many matching reports come before this page. */
  offset: number
}

/** One page of the list. */
export interface ProblemOverview {
  /** Trust is practice only. The reports, and what is published, are real. */
  demo: boolean
  /** The reader's own keys. */
  own: string[]
  /** At most `PROBLEMS_PER_PAGE`, newest first. */
  issues: ProblemIssue[]
  /** People in the reader's trust network, besides the reader. */
  people: number
  /** How many match, when everything was read. Always so for a network of usual size. */
  total?: number
  /** There is a page after this one. */
  more: boolean
  /** Reports that were passed over because only their status is another one. */
  otherStatus: number
  /**
   * The search stopped at this time, in seconds, before the oldest report. The same
   * request again goes on from there.
   */
  back?: number
}

export interface ProblemReportInfo {
  /** Version, settings, and relay status. No keys, names, or posts. */
  details: string
  build: string
  /** A report is signed, so it needs a key that is there and unlocked. */
  canPublish: boolean
}

export function normalizeProblemText(value: unknown): string {
  const text = plainText(value)
  if (text.length < PROBLEM_TEXT_MIN) throw new Error('Problem text is too short')
  if (text.length > PROBLEM_TEXT_MAX) throw new Error('Problem text is too long')
  return text
}

export function normalizeProblemComment(value: unknown): string {
  const text = plainText(value)
  if (text.length > PROBLEM_COMMENT_MAX) throw new Error('Comment is too long')
  return text
}

function plainText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : ''
}

/** The first line is what the list shows. */
export function problemSubject(text: string): string {
  const line = text.split('\n', 1)[0]!.trim()
  return line.length <= SUBJECT_MAX ? line : `${line.slice(0, SUBJECT_MAX - 1)}…`
}

export interface ReportEvent {
  id: string
  pubkey: string
  kind: number
  created_at: number
  tags: string[][]
  content: string
}

/**
 * What one reader sees, newest first. A mark counts when it is from the reader, the
 * author of the report, or somebody the reader trusts; the newest of those wins.
 */
export function reduceIssues(
  issues: readonly ReportEvent[],
  marks: readonly ReportEvent[],
  input: Reader,
): ProblemIssue[] {
  const trusts = (pubkey: string) =>
    input.own.has(pubkey) || input.network.has(pubkey)
  const usable = (event: ReportEvent) =>
    event.created_at <= input.nowSeconds + CLOCK_SKEW_SECONDS &&
    event.tags.some((tag) => tag[0] === 't' && tag[1] === REPORT_TOPIC)

  const byId = new Map<string, ReportEvent>()
  for (const event of issues) {
    if (event.kind === ISSUE_KIND && usable(event)) byId.set(event.id, event)
  }
  const newest = new Map<string, ReportEvent & { status: ProblemStatus }>()
  for (const event of marks) {
    const status = statusOfKind(event.kind)
    const target = event.tags.find((tag) => tag[0] === 'e')?.[1] ?? ''
    const issue = byId.get(target)
    if (!status || !issue || !usable(event)) continue
    if (event.pubkey !== issue.pubkey && !trusts(event.pubkey)) continue
    const known = newest.get(target)
    if (
      !known ||
      event.created_at > known.created_at ||
      (event.created_at === known.created_at && event.id < known.id)
    ) {
      newest.set(target, { ...event, status })
    }
  }
  return [...byId.values()]
    .map((event) => {
      const mark = newest.get(event.id)
      return {
        id: event.id,
        author: { pubkey: event.pubkey, ...input.people.get(event.pubkey) },
        subject:
          event.tags
            .find((tag) => tag[0] === 'subject')?.[1]
            ?.trim()
            .slice(0, SUBJECT_MAX) || problemSubject(event.content),
        text: event.content.slice(0, PROBLEM_TEXT_MAX + PROBLEM_DETAILS_MAX + 200),
        createdAt: event.created_at,
        status: mark?.status ?? 'open',
        mine: input.own.has(event.pubkey),
        trusted: trusts(event.pubkey),
      }
    })
    .sort((left, right) => right.createdAt - left.createdAt)
}

/** What was said about one report, oldest first. */
export function reduceThread(
  issue: Pick<ReportEvent, 'id' | 'pubkey'>,
  events: readonly ReportEvent[],
  input: Reader & { distrusted: ReadonlySet<string> },
): ProblemEntry[] {
  const entries = new Map<string, ProblemEntry>()
  for (const event of events) {
    const status = statusOfKind(event.kind)
    const text = event.content.trim().slice(0, PROBLEM_COMMENT_MAX)
    if (status ? false : event.kind !== COMMENT_KIND || !text) continue
    if (event.created_at > input.nowSeconds + CLOCK_SKEW_SECONDS) continue
    if (!event.tags.some((tag) => tag[0] === 't' && tag[1] === REPORT_TOPIC)) continue
    if (!event.tags.some((tag) => tag[0] === 'e' && tag[1] === issue.id)) continue
    entries.set(event.id, {
      id: event.id,
      by: { pubkey: event.pubkey, ...input.people.get(event.pubkey) },
      at: event.created_at,
      text,
      ...(status ? { status } : {}),
      counts:
        input.own.has(event.pubkey) ||
        event.pubkey === issue.pubkey ||
        input.network.has(event.pubkey),
      distrusted: input.distrusted.has(event.pubkey),
    })
  }
  return [...entries.values()].sort(
    (left, right) => left.at - right.at || (left.id < right.id ? -1 : 1),
  )
}

/** The start of the event id is enough to tell reports apart. */
const SHORT_ID = 8
export const problemId = (id: string) => `#${id.slice(0, SHORT_ID)}`

/** The id in a search: `#` and at least four signs, or eight and more without it. */
export function problemIdFromSearch(search: string): string | undefined {
  const match = /^(?:#([0-9a-f]{4,64})|([0-9a-f]{8,64}))$/i.exec(search.trim())
  return (match?.[1] ?? match?.[2])?.toLowerCase()
}

function statusOfKind(kind: number): ProblemStatus | undefined {
  return (Object.keys(ISSUE_STATUS_KINDS) as ProblemStatus[]).find(
    (status) => ISSUE_STATUS_KINDS[status] === kind,
  )
}

const DETAILS_MARK = '\n\n---\n'

/** What the author wrote, and what Attention added to it. */
export function splitProblemText(text: string): { written: string; details: string } {
  const cut = text.lastIndexOf(DETAILS_MARK)
  return cut < 0
    ? { written: text, details: '' }
    : { written: text.slice(0, cut), details: text.slice(cut + DETAILS_MARK.length) }
}

export function joinProblemText(written: string, details: string): string {
  return `${written}${DETAILS_MARK}${details}`
}

const wordsOf = (text: string) =>
  new Set(text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])

/**
 * Reports that share the most words with a text, for somebody who is about to write
 * the same again. Rare words count more: "attention" is in every report.
 */
export function similarIssues(
  text: string,
  issues: readonly ProblemIssue[],
  limit = 3,
): ProblemIssue[] {
  const wanted = wordsOf(text)
  if (wanted.size === 0) return []
  const found = issues.map((issue) => {
    const words = wordsOf(splitProblemText(issue.text).written)
    return { issue, shared: [...wanted].filter((word) => words.has(word)) }
  })
  const uses = new Map<string, number>()
  for (const { shared } of found) {
    for (const word of shared) uses.set(word, (uses.get(word) ?? 0) + 1)
  }
  const needed = Math.min(2, wanted.size)
  return found
    .filter(({ shared }) => shared.length >= needed)
    .map(({ issue, shared }) => ({
      issue,
      score:
        shared.reduce((sum, word) => sum + Math.log(1 + issues.length / uses.get(word)!), 0) *
        (issue.trusted ? 1.5 : 1),
    }))
    .sort((left, right) => right.score - left.score)
    .slice(0, limit)
    .map(({ issue }) => issue)
}
