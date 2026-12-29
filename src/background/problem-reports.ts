import { finalizeEvent, type Event, type Filter } from 'nostr-tools'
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
  PROBLEMS_PER_PAGE,
  problemIdFromSearch,
  problemSubject,
  reduceIssues,
  reduceThread,
  REPORT_TOPIC,
  similarIssues,
  type ProblemFrom,
  type ProblemIssue,
  type ProblemOverview,
  type ProblemPeople,
  type ProblemQuery,
  type ProblemReportInfo,
  type ProblemShow,
  type ProblemStatus,
  type ProblemThread,
} from '../shared/problem-reports'
import type { RelayEventQuery } from './adapters'
import { EventStream, QUERY_LIMIT } from './event-stream'

const KEYS_PER_QUERY = 200
/** Marks are asked for a few reports at a time, so one answer holds them all. */
const REPORTS_PER_QUERY = 100
/** What one page of the list needs, with a little to spare. Doubled if it was not enough. */
const FIRST_STEP = 20
/** How many reports one search looks through before it asks the user to go on. */
const MAX_LOOK = 2_000
/** How far back a short id is looked for. */
const MAX_LOOK_FOR_ID = 10_000
/** Known problems that are compared with a new one. */
const SIMILAR_FROM_EVERYONE = 500
const SIMILAR_FROM_NETWORK = 100
/** Pages of marks or comments of people in the network. Only a flood is longer. */
const MAX_PAGES = 10

const STATUS_KINDS = Object.values(ISSUE_STATUS_KINDS)
/** strfry takes many kinds in one question; the marks and the comments belong together. */
const THREAD_KINDS = [COMMENT_KIND, ...STATUS_KINDS]

interface ListInput extends Partial<ProblemQuery> {
  /** Ask the relay again, instead of going on with what was read. */
  refresh?: boolean
}

interface Reader {
  own: Set<string>
  network: Set<string>
}

/** What was read from the relay for one trust network. It is in memory only. */
interface Read extends Reader {
  key: string
  demo: boolean
  streams: Map<ProblemFrom, EventStream>
  /** Reports that were asked for by their full id. */
  single: Map<string, Event>
  marks: Map<string, Event>
  /** Reports whose marks are here. */
  marked: Set<string>
  names: Map<string, string>
}

interface Found {
  events: Event[]
  otherStatus: number
  total?: number
  back?: number
}

function chunks<T>(values: readonly T[], size: number): T[][] {
  const parts: T[][] = []
  for (let at = 0; at < values.length; at += size) parts.push(values.slice(at, at + size))
  return parts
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
  reader(): Promise<{
    demo: boolean
    own: readonly string[]
    network: readonly string[]
  }>
  /** Names and linked accounts, as far as they are known here. */
  people(pubkeys: readonly string[]): Promise<ProblemPeople>
  /** Those of them whom the user or their network distrusts. */
  distrusted(pubkeys: readonly string[]): Promise<ReadonlySet<string>>
  /** Names the relays have. Asked for only when the user searches. */
  names(pubkeys: readonly string[]): Promise<ReadonlyMap<string, string>>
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
    await this.#signAndPublish(ISSUE_KIND, joinProblemText(content, added), [
      ['subject', problemSubject(content)],
      ['t', REPORT_TOPIC],
      ['t', 'bug'],
    ])
    // Read again: it takes one small question.
    this.#read = undefined
  }

  /**
   * One page of the list. Reports stay on the relay until somebody wants to see them:
   * this reads only as far back as the page needs. What was read stays in memory until
   * `refresh`, so the page before costs nothing.
   *
   * People in the network are asked for by key. So however much strangers write, it
   * cannot push out what trusted people wrote.
   */
  list(input: ListInput = {}): Promise<ProblemOverview> {
    return this.#inTurn(() => this.#list(input))
  }

  /** Known problems with the same words, for somebody who writes a new report. */
  similar(text: string): Promise<ProblemIssue[]> {
    return this.#inTurn(async () => {
      const read = await this.#reading()
      const enough = { everyone: SIMILAR_FROM_EVERYONE, network: SIMILAR_FROM_NETWORK }
      const events = await Promise.all(
        (['everyone', 'network'] as const).map(async (from) => {
          const stream = this.#stream(read, from)
          while (!stream.done && stream.events.length < enough[from]) {
            await stream.more(enough[from])
          }
          return stream.events
        }),
      )
      const heard = await this.#undistrusted(read, events.flat())
      const found = similarIssues(text, this.#reduce(read, heard, new Map()))
      const ids = new Set(found.map((issue) => issue.id))
      const wanted = [...new Map(events.flat().map((event) => [event.id, event])).values()]
        .filter((event) => ids.has(event.id))
      await this.#readMarks(read, wanted)
      const known = new Map(
        this.#reduce(read, wanted, await this.#people(wanted)).map((issue) => [issue.id, issue]),
      )
      return [...ids].flatMap((id) => known.get(id) ?? [])
    })
  }

  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(work)
    this.#queue = next.catch(() => undefined)
    return next
  }

  async #list(input: ListInput): Promise<ProblemOverview> {
    if (input.refresh) this.#read = undefined
    const read = await this.#reading()
    const search = input.search ?? ''
    const id = problemIdFromSearch(search)
    const offset = input.offset ?? 0
    const found = id
      ? await this.#find(read, id)
      : await this.#look(read, {
          from: input.from ?? 'network',
          show: input.show ?? 'open',
          words: search.toLowerCase().split(/\s+/).filter(Boolean),
          wanted: offset + PROBLEMS_PER_PAGE + 1,
        })
    const page = found.events.slice(offset, offset + PROBLEMS_PER_PAGE)
    return {
      demo: read.demo,
      own: [...read.own],
      issues: this.#reduce(read, page, await this.#people(page)),
      people: [...read.network].filter((pubkey) => !read.own.has(pubkey)).length,
      more: found.events.length > offset + PROBLEMS_PER_PAGE,
      otherStatus: found.otherStatus,
      ...(found.total === undefined ? {} : { total: found.total }),
      ...(found.back === undefined ? {} : { back: found.back }),
    }
  }

  /** Goes back in time until enough reports match. */
  async #look(
    read: Read,
    input: { from: ProblemFrom; show: ProblemShow; words: string[]; wanted: number },
  ): Promise<Found> {
    const stream = this.#stream(read, input.from)
    // Few people write reports, so those of the network are read completely. Only what
    // everybody can write may be a flood, and stays on the relay as long as possible.
    const strangers = input.from === 'everyone' || input.from === 'undistrusted'
    const matches: Event[] = []
    const start = stream.events.length
    let otherStatus = 0
    let at = 0
    // Few reports have the words, so small steps would only take longer.
    let step = !strangers || input.words.length > 0 ? QUERY_LIMIT : FIRST_STEP
    for (;;) {
      while (at < stream.events.length && !(strangers && matches.length >= input.wanted)) {
        const part = stream.events.slice(at, at + REPORTS_PER_QUERY)
        at += part.length
        // Asked each time, as trust can change while the reports stay in memory.
        const heard = input.from === 'undistrusted' ? await this.#undistrusted(read, part) : part
        const events = await this.#withWords(read, heard, input.words)
        await this.#readMarks(read, events)
        const status = new Map(
          this.#reduce(read, events, new Map()).map((issue) => [issue.id, issue.status]),
        )
        for (const event of events) {
          const is = status.get(event.id)
          if (is === undefined) continue
          if (input.show === 'all' || (is === 'open') === (input.show === 'open')) {
            matches.push(event)
          } else otherStatus += 1
        }
      }
      if (stream.done && at === stream.events.length) {
        return { events: matches, otherStatus, total: matches.length }
      }
      if (matches.length >= input.wanted && (strangers || stream.events.length >= MAX_LOOK)) {
        return { events: matches, otherStatus }
      }
      if (stream.events.length - start >= MAX_LOOK) {
        return { events: matches, otherStatus, back: stream.events.at(-1)!.created_at }
      }
      await stream.more(step)
      step = Math.min(step * 2, QUERY_LIMIT)
    }
  }

  async #undistrusted(read: Read, events: readonly Event[]): Promise<Event[]> {
    const distrusted = await this.#distrusted(read, events)
    return events.filter((event) => !distrusted.has(event.pubkey))
  }

  /** The user's own keys are never among them. */
  #distrusted(read: Read, events: readonly Event[]): Promise<ReadonlySet<string>> {
    const authors = new Set(events.map((event) => event.pubkey))
    return this.#ports.distrusted([...authors].filter((pubkey) => !read.own.has(pubkey)))
  }

  async #withWords(
    read: Read,
    events: readonly Event[],
    words: readonly string[],
  ): Promise<Event[]> {
    if (words.length === 0) return [...events]
    const people = await this.#people(events)
    const has = (event: Event, name = '') => {
      const { name: nostr = '', account } = people.get(event.pubkey) ?? {}
      const handle = account?.handle ? `@${account.handle}` : ''
      const text =
        `${event.content}\n${account?.name ?? ''}\n${handle}\n${nostr}\n${name}`.toLowerCase()
      return words.every((word) => text.includes(word))
    }
    const authors = new Set(
      events.filter((event) => !has(event)).map((event) => event.pubkey),
    )
    const missing = [...authors].filter((pubkey) => !read.names.has(pubkey))
    if (missing.length > 0) {
      const names = await this.#ports.names(missing)
      for (const pubkey of missing) read.names.set(pubkey, names.get(pubkey) ?? '')
    }
    return events.filter((event) => has(event, read.names.get(event.pubkey)))
  }

  /**
   * The relay finds a full id by itself. The start of one it cannot look for, so this
   * reads reports, newest first, until one has it.
   */
  async #find(
    read: Read,
    id: string,
  ): Promise<Found> {
    const known = () => {
      const events = [...read.streams.values()].flatMap((stream) => stream.events)
      return [...new Map([...events, ...read.single.values()].map((event) => [event.id, event])).values()]
        .filter((event) => event.id.startsWith(id))
    }
    if (id.length === 64) {
      if (known().length === 0) {
        for (const event of await this.#query({ kinds: [ISSUE_KIND], ids: [id] })) {
          read.single.set(event.id, event)
        }
      }
    } else {
      const stream = this.#stream(read, 'everyone')
      const start = stream.events.length
      while (known().length === 0 && !stream.done) {
        if (stream.events.length - start >= MAX_LOOK_FOR_ID) {
          return { events: [], otherStatus: 0, back: stream.events.at(-1)!.created_at }
        }
        await stream.more(QUERY_LIMIT)
      }
    }
    const events = known()
    await this.#readMarks(read, events)
    return { events, otherStatus: 0, total: events.length }
  }

  /** Everything said about one report, and what it is now. */
  async thread(issueId: string): Promise<ProblemThread> {
    const event = await this.#issue(issueId)
    const read = await this.#reading()
    const events = await this.#about(read, THREAD_KINDS, [event])
    for (const mark of events) {
      if (mark.kind !== COMMENT_KIND) read.marks.set(mark.id, mark)
    }
    read.marked.add(event.id)
    const people = await this.#people([event, ...events])
    const [issue] = this.#reduce(read, [event], people)
    if (!issue) throw new Error('Issue not found')
    return {
      issue,
      entries: reduceThread(event, events, {
        own: read.own,
        network: read.network,
        people,
        distrusted: await this.#distrusted(read, events),
        nowSeconds: this.#nowSeconds(),
      }),
    }
  }

  /** What was read so far. A change of trust starts again. */
  async #reading(): Promise<Read> {
    const { demo, own, network } = await this.#ports.reader()
    const key = [[String(demo)], own, network].map((keys) => [...keys].sort().join()).join('|')
    if (this.#read?.key !== key) {
      this.#read = {
        key,
        demo,
        own: new Set(own),
        network: new Set(network),
        streams: new Map(),
        single: new Map(),
        marks: new Map(),
        marked: new Set(),
        names: new Map(),
      }
    }
    return this.#read
  }

  #stream(read: Read, whose: ProblemFrom): EventStream {
    // The relay does not know whom the reader distrusts.
    const from = whose === 'undistrusted' ? 'everyone' : whose
    const known = read.streams.get(from)
    if (known) return known
    const authors = from === 'mine' ? [...read.own] : [...new Set([...read.own, ...read.network])]
    const stream = this.#newStream(
      from === 'everyone'
        ? [{ kinds: [ISSUE_KIND] }]
        : chunks(authors, KEYS_PER_QUERY).map((part) => ({ kinds: [ISSUE_KIND], authors: part })),
    )
    read.streams.set(from, stream)
    return stream
  }

  #newStream(filters: readonly Filter[]): EventStream {
    return new EventStream((filter) => this.#query(filter), filters)
  }

  async #readMarks(read: Read, issues: readonly Event[]): Promise<void> {
    const missing = issues.filter((event) => !read.marked.has(event.id))
    await Promise.all(
      chunks(missing, REPORTS_PER_QUERY).map(async (part) => {
        for (const mark of await this.#about(read, STATUS_KINDS, part)) {
          read.marks.set(mark.id, mark)
        }
        for (const event of part) read.marked.add(event.id)
      }),
    )
  }

  /**
   * One question is enough, unless the answer is full. Then somebody may be flooding
   * these reports, and the people who count are asked for by key.
   */
  async #about(read: Read, kinds: number[], issues: readonly Event[]): Promise<Event[]> {
    const about = { kinds, '#e': issues.map((event) => event.id) }
    const all = await this.#query(about)
    if (all.length < QUERY_LIMIT) return all
    const heard = [
      ...new Set([...read.own, ...read.network, ...issues.map((event) => event.pubkey)]),
    ]
    const stream = this.#newStream(
      chunks(heard, KEYS_PER_QUERY).map((part) => ({ ...about, authors: part })),
    )
    const enough = MAX_PAGES * QUERY_LIMIT
    while (!stream.done && stream.events.length < enough) await stream.more(QUERY_LIMIT)
    return [...new Map([...all, ...stream.events].map((event) => [event.id, event])).values()]
  }

  #reduce(read: Read, issues: readonly Event[], people: ProblemPeople): ProblemIssue[] {
    return reduceIssues(issues, [...read.marks.values()], {
      own: read.own,
      network: read.network,
      people,
      nowSeconds: this.#nowSeconds(),
    })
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
    const streams = [...(this.#read?.streams.values() ?? [])]
    const issue =
      this.#read?.single.get(id) ??
      streams.flatMap((stream) => stream.events).find((event) => event.id === id) ??
      (await this.#query({ kinds: [ISSUE_KIND], ids: [id] }))[0]
    if (!issue) throw new Error('Issue not found')
    return issue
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

  #query(filter: Filter): Promise<Event[]> {
    return this.#ports.relay.queryEvents([this.#ports.reportRelay], {
      limit: QUERY_LIMIT,
      ...filter,
      '#t': [REPORT_TOPIC],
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
