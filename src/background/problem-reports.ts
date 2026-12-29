import { finalizeEvent, type Event } from 'nostr-tools'
import type { RelayPublishClient } from '../relay'
import { BUILD_LABEL } from '../shared/build-info'
import {
  COMMENT_KIND,
  ISSUE_KIND,
  ISSUE_STATUS_KINDS,
  joinProblemText,
  normalizeProblemComment,
  normalizeProblemText,
  PROBLEM_DETAILS_MAX,
  problemSubject,
  reduceIssues,
  reduceThread,
  REPORT_TOPIC,
  type ProblemOverview,
  type ProblemPeople,
  type ProblemReportInfo,
  type ProblemStatus,
  type ProblemThread,
} from '../shared/problem-reports'
import type { RelayEventQuery } from './adapters'

/** The relay's own limit for one question. */
const QUERY_LIMIT = 500
const KEYS_PER_QUERY = 200
const MAX_PAGES = 10
/** How far back an id is looked for: 10,000 reports. */
const MAX_FIND_PAGES = 20

/** strfry takes many kinds in one question; the marks and the comments belong together. */
const THREAD_KINDS = [COMMENT_KIND, ...Object.values(ISSUE_STATUS_KINDS)]

interface ListInput {
  refresh?: boolean
  older?: boolean
  /** The start of an id, to look for among all reports. */
  find?: string
}

type QueryFilter = Parameters<RelayEventQuery['queryEvents']>[1]

/** What was read from the relay. */
interface Read {
  issues: Map<string, Event>
  marks: Map<string, Event>
  /** People whose reports and marks are all here. */
  asked: Set<string>
  /** Where the next page of everybody's reports starts. */
  until?: number
  more: boolean
}

const emptyRead = (): Read => ({
  issues: new Map(),
  marks: new Map(),
  asked: new Set(),
  more: true,
})

function chunks<T>(values: readonly T[]): T[][] {
  const parts: T[][] = []
  for (let at = 0; at < values.length; at += KEYS_PER_QUERY) {
    parts.push(values.slice(at, at + KEYS_PER_QUERY))
  }
  return parts
}

/** The same second again, as it may hold more. When it gave nothing new, the one before. */
function nextUntil(page: readonly Event[], added: number): number | undefined {
  if (page.length === 0) return undefined
  const oldest = Math.min(...page.map((event) => event.created_at))
  return added === 0 ? oldest - 1 : oldest
}

export interface ProblemReportPorts {
  relay: RelayPublishClient & RelayEventQuery
  reportRelay: string
  now(): number
  /** The user's key, or undefined when there is none or it is locked. The caller owns the copy. */
  secretKey(): Uint8Array | undefined
  /**
   * All keys of the user, and everybody in their trust network. The network can
   * start at another key than the one that signs: in Demo it does.
   */
  reader(): Promise<{ own: readonly string[]; network: readonly string[] }>
  /** Names and linked accounts, as far as they are known here. */
  people(pubkeys: readonly string[]): Promise<ProblemPeople>
  details(): Promise<string>
}

export class ProblemReports {
  readonly #ports: ProblemReportPorts
  #read?: Read
  #queue: Promise<unknown> = Promise.resolve()

  constructor(ports: ProblemReportPorts) {
    this.#ports = ports
  }

  async info(): Promise<ProblemReportInfo> {
    const key = this.#ports.secretKey()
    key?.fill(0)
    return {
      details: await this.#details(),
      build: BUILD_LABEL,
      canPublish: key !== undefined,
    }
  }

  /** Everyone can read it, together with the user's key. */
  async publishIssue(text: unknown, withDetails: boolean): Promise<void> {
    const content = normalizeProblemText(text)
    const added = withDetails ? await this.#details() : `Attention ${BUILD_LABEL}`
    const event = await this.#signAndPublish(ISSUE_KIND, joinProblemText(content, added), [
      ['subject', problemSubject(content)],
      ['t', REPORT_TOPIC],
      ['t', 'bug'],
    ])
    this.#read?.issues.set(event.id, event)
  }

  /**
   * People in the network are asked for by key. So however much strangers write,
   * it cannot push their reports or marks out of the answer. What strangers wrote
   * comes a page at a time (`older`), newest first. What was read stays in memory
   * until `refresh`, so a change of trust needs only the reports of new people.
   */
  list(input: ListInput = {}): Promise<ProblemOverview> {
    const next = this.#queue.then(() => this.#list(input))
    this.#queue = next.catch(() => undefined)
    return next
  }

  async #list(input: ListInput): Promise<ProblemOverview> {
    const { own, network } = await this.#reader()
    const heard = new Set([...own, ...network])
    const read = input.refresh || !this.#read ? emptyRead() : this.#read
    const fresh = [...heard].filter((pubkey) => !read.asked.has(pubkey))
    await Promise.all([
      read === this.#read && !input.older ? undefined : this.#readStrangers(read),
      this.#readPeople(read, fresh),
    ])
    if (input.find) await this.#find(read, input.find)
    this.#read = read
    const issues = [...read.issues.values()]
    return {
      own: [...own],
      issues: reduceIssues(issues, [...read.marks.values()], {
        own,
        network,
        people: await this.#people(issues),
        nowSeconds: this.#nowSeconds(),
      }),
      people: [...network].filter((pubkey) => !own.has(pubkey)).length,
      more: read.more,
    }
  }

  /** Reads until a report whose id starts like this is there. */
  async #find(read: Read, id: string): Promise<void> {
    if (!/^[0-9a-f]{4,64}$/.test(id)) throw new Error('Invalid issue')
    const isThere = () => [...read.issues.keys()].some((key) => key.startsWith(id))
    if (id.length === 64 && !isThere()) {
      for (const event of await this.#query({ kinds: [ISSUE_KIND], ids: [id] })) {
        read.issues.set(event.id, event)
        await this.#readOwnMarks(read, [event])
      }
      return
    }
    for (let page = 0; page < MAX_FIND_PAGES && read.more && !isThere(); page += 1) {
      await this.#readStrangers(read)
    }
  }

  /** Everything said about one report. People in the network are asked for by key. */
  async thread(issueId: string): Promise<ProblemThread> {
    const issue = await this.#issue(issueId)
    const { own, network } = await this.#reader()
    const said = { kinds: THREAD_KINDS, '#e': [issue.id] }
    const heard = [...new Set([...own, ...network, issue.pubkey])]
    const parts = await Promise.all([
      this.#query(said),
      ...chunks(heard).map((part) => this.#query({ ...said, authors: part })),
    ])
    const events = parts.flat()
    return {
      entries: reduceThread(issue, events, {
        own,
        network,
        people: await this.#people(events),
        nowSeconds: this.#nowSeconds(),
      }),
    }
  }

  async #reader(): Promise<{ own: Set<string>; network: Set<string> }> {
    const { own, network } = await this.#ports.reader()
    return { own: new Set(own), network: new Set(network) }
  }

  #people(events: readonly Event[]): Promise<ProblemPeople> {
    return this.#ports.people([...new Set(events.map((event) => event.pubkey))])
  }

  async comment(issueId: string, text: unknown): Promise<void> {
    const content = normalizeProblemComment(text)
    if (!content) throw new Error('Comment is empty')
    const issue = await this.#issue(issueId)
    const kind = String(ISSUE_KIND)
    const relay = this.#ports.reportRelay
    await this.#signAndPublish(COMMENT_KIND, content, [
      ['E', issue.id, relay, issue.pubkey],
      ['K', kind],
      ['P', issue.pubkey],
      ['e', issue.id, relay, issue.pubkey],
      ['k', kind],
      ['p', issue.pubkey],
      ['t', REPORT_TOPIC],
    ])
  }

  async #issue(id: string): Promise<Event> {
    if (!/^[0-9a-f]{64}$/.test(id)) throw new Error('Invalid issue')
    const issue =
      this.#read?.issues.get(id) ??
      (await this.#query({ kinds: [ISSUE_KIND], ids: [id] }))[0]
    if (!issue) throw new Error('Issue not found')
    return issue
  }

  async #readPeople(read: Read, authors: readonly string[]): Promise<void> {
    const kinds = Object.values(ISSUE_STATUS_KINDS)
    await Promise.all(
      chunks(authors).flatMap((part) => [
        this.#readAll({ kinds: [ISSUE_KIND], authors: part }, read.issues),
        this.#readAll({ kinds, authors: part }, read.marks),
      ]),
    )
    for (const author of authors) read.asked.add(author)
  }

  async #readStrangers(read: Read): Promise<void> {
    if (!read.more) return
    const page = await this.#query({
      kinds: [ISSUE_KIND],
      ...(read.until === undefined ? {} : { until: read.until }),
    })
    const added = page.filter((event) => !read.issues.has(event.id))
    for (const event of page) read.issues.set(event.id, event)
    read.more = page.length >= QUERY_LIMIT
    read.until = nextUntil(page, added.length)
    await this.#readOwnMarks(read, added)
  }

  /** Everyone is heard about their own reports. */
  async #readOwnMarks(read: Read, issues: readonly Event[]): Promise<void> {
    await Promise.all(
      chunks(issues).map(async (part) => {
        const marks = await this.#query({
          kinds: Object.values(ISSUE_STATUS_KINDS),
          authors: [...new Set(part.map((event) => event.pubkey))],
          '#e': part.map((event) => event.id),
        })
        for (const event of marks) read.marks.set(event.id, event)
      }),
    )
  }

  /** Every page, up to a limit that only somebody who floods reaches. */
  async #readAll(filter: QueryFilter, into: Map<string, Event>): Promise<void> {
    let until: number | undefined
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const events = await this.#query({
        ...filter,
        ...(until === undefined ? {} : { until }),
      })
      const added = events.filter((event) => !into.has(event.id))
      for (const event of added) into.set(event.id, event)
      if (events.length < QUERY_LIMIT) return
      until = nextUntil(events, added.length)
    }
  }

  /** Anyone may say so. Whether it counts is up to each reader. */
  async setStatus(
    issueId: string,
    status: ProblemStatus,
    comment: unknown,
  ): Promise<void> {
    const kind = ISSUE_STATUS_KINDS[status]
    if (kind === undefined) throw new Error('Invalid issue status')
    if (!/^[0-9a-f]{64}$/.test(issueId)) throw new Error('Invalid issue')
    const event = await this.#signAndPublish(kind, normalizeProblemComment(comment), [
      ['e', issueId, this.#ports.reportRelay, 'root'],
      ['t', REPORT_TOPIC],
    ])
    this.#read?.marks.set(event.id, event)
  }

  async #details(): Promise<string> {
    return (await this.#ports.details()).slice(0, PROBLEM_DETAILS_MAX)
  }

  #query(filter: QueryFilter): Promise<Event[]> {
    return this.#ports.relay.queryEvents([this.#ports.reportRelay], {
      ...filter,
      '#t': [REPORT_TOPIC],
      limit: QUERY_LIMIT,
    })
  }

  async #signAndPublish(kind: number, content: string, tags: string[][]): Promise<Event> {
    const key = this.#ports.secretKey()
    if (!key) throw new Error('A key of your own is needed for this')
    let event: Event
    try {
      event = finalizeEvent(
        { kind, content, tags, created_at: this.#nowSeconds() },
        key,
      )
    } finally {
      key.fill(0)
    }
    await this.#ports.relay.publish(this.#ports.reportRelay, event)
    return event
  }

  #nowSeconds(): number {
    return Math.floor(this.#ports.now() / 1_000)
  }
}
