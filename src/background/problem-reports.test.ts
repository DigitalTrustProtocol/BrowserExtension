import { finalizeEvent, generateSecretKey, getPublicKey, type Event, type Filter } from 'nostr-tools'
import { describe, expect, it } from 'vitest'
import {
  isProblemsPage,
  COMMENT_KIND,
  ISSUE_KIND,
  problemId,
  problemIdFromSearch,
  problemSubject,
  REPORT_TOPIC,
  similarIssues,
} from '../shared/problem-reports'
import { ProblemReports } from './problem-reports'

const DETAILS = 'Attention 1.2.3\nRelay one.example: up'
const START = 1_800_000_000

/** One relay that gives at most `limit` events, newest first, and any number of people. */
function setup() {
  const events: Event[] = []
  const asked: Filter[] = []
  let now = START
  const relay = {
    publish: async (url: string, event: Event) => {
      expect(url).toBe('wss://reports.example')
      events.push(event)
    },
    queryEvents: async (urls: readonly string[], filter: Filter) => {
      expect(urls).toEqual(['wss://reports.example'])
      asked.push(filter)
      const tagged = (name: 'e' | 't') => {
        const wanted = filter[`#${name}`]
        return (event: Event) =>
          !wanted ||
          event.tags.some((tag) => tag[0] === name && wanted.includes(tag[1]!))
      }
      return events
        .filter((event) => filter.kinds!.includes(event.kind))
        .filter((event) => event.created_at <= (filter.until ?? Infinity))
        .filter((event) => !filter.ids || filter.ids.includes(event.id))
        .filter((event) => !filter.authors || filter.authors.includes(event.pubkey))
        .filter(tagged('e'))
        .filter(tagged('t'))
        .sort((left, right) => right.created_at - left.created_at)
        .slice(0, filter.limit)
    },
  }
  const person = (
    key: Uint8Array | undefined,
    trusts: Uint8Array[] = [],
    others: Uint8Array[] = [],
  ) =>
    new ProblemReports({
      relay,
      reportRelay: 'wss://reports.example',
      now: () => now * 1_000,
      secretKey: () => (key ? new Uint8Array(key) : undefined),
      reader: async () => ({
        own: [...(key ? [key] : []), ...others].map(getPublicKey),
        network: trusts.map(getPublicKey),
      }),
      people: async (pubkeys) =>
        new Map(pubkeys.map((pubkey) => [pubkey, { name: `name of ${pubkey.slice(0, 4)}` }])),
      details: async () => DETAILS,
    })
  return { events, asked, person, later: () => { now += 5 } }
}

const [anna, bob, stranger] = [generateSecretKey(), generateSecretKey(), generateSecretKey()]

describe('a report', () => {
  it('has the text, the build, and only if asked the details', async () => {
    const { events, person } = setup()
    await person(anna).publishIssue('  Menu is empty\nAfter a restart.  ', false)
    await person(anna).publishIssue('Menu is empty again', true)
    expect(events[0]).toMatchObject({ kind: ISSUE_KIND, pubkey: getPublicKey(anna) })
    expect(events[0]!.tags).toEqual([
      ['subject', 'Menu is empty'],
      ['t', REPORT_TOPIC],
      ['t', 'bug'],
    ])
    expect(events[0]!.content).toMatch(/^Menu is empty\nAfter a restart\.\n\n---\nAttention \d/)
    expect(events[0]!.content).not.toContain('Relay')
    expect(events[1]!.content).toBe(`Menu is empty again\n\n---\n${DETAILS}`)
  })

  it('needs a key and enough text', async () => {
    const { person } = setup()
    expect((await person(undefined).info()).canPublish).toBe(false)
    expect((await person(anna).info()).canPublish).toBe(true)
    await expect(person(undefined).publishIssue('A long enough text', true)).rejects.toThrow('key')
    await expect(person(anna).publishIssue('help', true)).rejects.toThrow('too short')
    await expect(person(anna).publishIssue('x'.repeat(3_001), true)).rejects.toThrow('too long')
    expect(problemSubject(`${'y'.repeat(200)}\nmore`)).toHaveLength(120)
  })
})

describe('the list', () => {
  it('tells own and trusted reports from those of strangers', async () => {
    const { person, later } = setup()
    await person(stranger).publishIssue('Written by a stranger', false)
    later()
    await person(bob).publishIssue('Written by Bob here', false)
    later()
    await person(anna).publishIssue('Written by Anna here', false)
    const { issues, people } = await person(anna, [bob]).list()
    expect(people).toBe(1)
    expect(issues.map(({ subject, mine, trusted }) => [subject, mine, trusted])).toEqual([
      ['Written by Anna here', true, true],
      ['Written by Bob here', false, true],
      ['Written by a stranger', false, false],
    ])
    expect(issues[1]!.author).toEqual({
      pubkey: getPublicKey(bob),
      name: `name of ${getPublicKey(bob).slice(0, 4)}`,
    })
  })

  it('knows the reports of every key the reader has, whatever the network says', async () => {
    const { events, person, later } = setup()
    await person(bob).publishIssue('Written with my other key', false)
    later()
    await person(anna).publishIssue('Written with this key', false)
    await person(anna).setStatus(events[0]!.id, 'solved', '')
    const { own, issues, people } = await person(anna, [], [bob]).list()
    expect(own).toEqual([getPublicKey(anna), getPublicKey(bob)])
    expect(people).toBe(0)
    expect(issues.map(({ mine, trusted, status }) => [mine, trusted, status])).toEqual([
      [true, true, 'open'],
      [true, true, 'solved'],
    ])
  })

  it('keeps trusted reports and marks when strangers flood the relay', async () => {
    const { events, person, later } = setup()
    await person(bob).publishIssue('A real problem here', false)
    later()
    await person(bob).setStatus(events[0]!.id, 'solved', '')
    for (let index = 0; index < 600; index += 1) {
      later()
      const kind = index % 2 ? ISSUE_KIND : 1632
      events.push(
        finalizeEvent(
          { kind, created_at: START + 20 + index, content: 'Buy my coins', tags: [['t', REPORT_TOPIC], ['e', events[0]!.id]] },
          stranger,
        ),
      )
    }
    const { issues } = await person(anna, [bob]).list()
    expect(issues.filter((issue) => issue.trusted)).toEqual([
      expect.objectContaining({ subject: 'A real problem here', status: 'solved' }),
    ])
  }, 20_000)

  it('leaves out other topics and the future', async () => {
    const { events, person } = setup()
    const issue = (topic: string, created_at: number) =>
      finalizeEvent(
        { kind: ISSUE_KIND, created_at, content: 'Some other text', tags: [['t', topic]] },
        bob,
      )
    events.push(issue('other', START), issue(REPORT_TOPIC, START + 9_999))
    expect((await person(anna, [bob]).list()).issues).toEqual([])
  })

  it('works without a key', async () => {
    const { person } = setup()
    await person(bob).publishIssue('Written by Bob here', false)
    expect(await person(undefined).list()).toMatchObject({
      people: 0,
      issues: [{ mine: false, trusted: false, status: 'open' }],
    })
  })
})

describe('a mark', () => {
  it('can come from anyone, and counts for those who trust them', async () => {
    const { events, person, later } = setup()
    await person(anna).publishIssue('Problem of Anna here', false)
    const id = events[0]!.id
    later()
    await person(bob).setStatus(id, 'solved', '  Fixed in 0.1.1  ')
    const seenBy = async (reader: ProblemReports) => (await reader.list()).issues[0]!

    expect(await seenBy(person(anna))).toMatchObject({ status: 'open' })
    expect(await seenBy(person(anna, [bob]))).toMatchObject({ status: 'solved' })
    // Bob sees his own mark, though he trusts nobody.
    expect(await seenBy(person(bob))).toMatchObject({ status: 'solved' })
  })

  it('from the author counts for everyone, and the newest wins', async () => {
    const { events, person, later } = setup()
    await person(stranger).publishIssue('Problem of a stranger', false)
    const id = events[0]!.id
    later()
    await person(stranger).setStatus(id, 'closed', '')
    expect((await person(anna).list()).issues[0]).toMatchObject({ status: 'closed' })
    later()
    await person(anna).setStatus(id, 'open', 'Still there')
    expect((await person(anna).list()).issues[0]).toMatchObject({ status: 'open' })
    expect((await person(bob).list()).issues[0]).toMatchObject({ status: 'closed' })
  })

  it('is refused when it is not valid', async () => {
    const { person } = setup()
    const id = 'a'.repeat(64)
    await expect(person(anna).setStatus('x', 'solved', '')).rejects.toThrow('Invalid issue')
    await expect(person(anna).setStatus(id, 'gone' as never, '')).rejects.toThrow('status')
    await expect(person(anna).setStatus(id, 'solved', 'x'.repeat(1_001))).rejects.toThrow('too long')
    await expect(person(undefined).setStatus(id, 'solved', '')).rejects.toThrow('key')
  })
})

describe('the conversation', () => {
  it('has every comment and change of status, oldest first', async () => {
    const { events, person, later } = setup()
    await person(bob).publishIssue('Problem of Bob here', false)
    const id = events[0]!.id
    const reader = person(anna)
    later()
    await reader.setStatus(id, 'closed', 'Not solved yet')
    later()
    await reader.comment(id, '  Still looking  ')
    later()
    await reader.setStatus(id, 'solved', 'Solved now')
    later()
    await person(bob).comment(id, 'Thanks')
    later()
    await person(stranger).comment(id, 'Buy my coins')
    const { entries } = await reader.thread(id)
    expect(entries.map(({ text, status, counts }) => [text, status, counts])).toEqual([
      ['Not solved yet', 'closed', true],
      ['Still looking', undefined, true],
      ['Solved now', 'solved', true],
      ['Thanks', undefined, true],
      ['Buy my coins', undefined, false],
    ])
    expect((await reader.list()).issues[0]).toMatchObject({ status: 'solved' })
    const comment = events.find((event) => event.kind === COMMENT_KIND)!
    expect(comment.tags).toEqual([
      ['E', id, 'wss://reports.example', getPublicKey(bob)],
      ['K', '1621'],
      ['P', getPublicKey(bob)],
      ['e', id, 'wss://reports.example', getPublicKey(bob)],
      ['k', '1621'],
      ['p', getPublicKey(bob)],
      ['t', REPORT_TOPIC],
    ])
  })

  it('keeps trusted comments when strangers flood it', async () => {
    const { events, person, later } = setup()
    await person(stranger).publishIssue('Problem of a stranger', false)
    const id = events[0]!.id
    later()
    await person(bob).comment(id, 'A useful answer')
    const flood = generateSecretKey()
    for (let index = 0; index < 510; index += 1) {
      events.push(
        finalizeEvent(
          { kind: COMMENT_KIND, created_at: START + 9, content: `Spam ${index}`, tags: [['e', id], ['t', REPORT_TOPIC]] },
          flood,
        ),
      )
    }
    const { entries } = await person(anna, [bob]).thread(id)
    expect(entries.filter((entry) => entry.counts).map((entry) => entry.text)).toEqual([
      'A useful answer',
    ])
  }, 20_000)

  it('refuses an empty comment and an unknown report', async () => {
    const { events, person } = setup()
    await person(anna).publishIssue('Problem of Anna here', false)
    await expect(person(anna).comment(events[0]!.id, '  ')).rejects.toThrow('empty')
    await expect(person(anna).comment('a'.repeat(64), 'Hello')).rejects.toThrow('not found')
    await expect(person(anna).thread('x')).rejects.toThrow('Invalid issue')
  })
})

describe('an id', () => {
  it('is recognised in the search', () => {
    const id = `c4ded03b${'0'.repeat(56)}`
    expect(problemId(id)).toBe('#c4ded03b')
    expect(problemIdFromSearch(' #C4DED03B ')).toBe('c4ded03b')
    expect(problemIdFromSearch('c4ded03b')).toBe('c4ded03b')
    expect(problemIdFromSearch(id)).toBe(id)
    for (const text of ['#c4d', 'c4ded', 'faded', 'stars', '#hello', '']) {
      expect(problemIdFromSearch(text)).toBeUndefined()
    }
  })

  it('finds a report that is far back, and stops there', async () => {
    const { events, asked, person } = setup()
    for (let index = 0; index < 1_600; index += 1) {
      events.push(
        finalizeEvent(
          { kind: ISSUE_KIND, created_at: START - index, content: `Report number ${index}`, tags: [['t', REPORT_TOPIC]] },
          stranger,
        ),
      )
    }
    const wanted = events[700]!.id
    const has = async (reader: ProblemReports, find: string) =>
      (await reader.list({ find })).issues.some((issue) => issue.id === wanted)
    const reader = person(anna)
    expect((await reader.list()).issues.some((issue) => issue.id === wanted)).toBe(false)
    asked.length = 0
    expect(await has(reader, wanted.slice(0, 8))).toBe(true)
    expect((await reader.list()).issues.length).toBeLessThan(1_100)
    // The full id is asked for directly.
    const other = person(bob)
    expect(await has(other, wanted)).toBe(true)
    expect((await other.list()).issues).toHaveLength(501)
    await expect(other.list({ find: 'zz' })).rejects.toThrow('Invalid issue')
  }, 20_000)
})

describe('reading', () => {
  const flood = (events: Event[], count: number) => {
    for (let index = 0; index < count; index += 1) {
      events.push(
        finalizeEvent(
          { kind: ISSUE_KIND, created_at: START - Math.floor(index / 4), content: `Report number ${index}`, tags: [['t', REPORT_TOPIC]] },
          stranger,
        ),
      )
    }
  }

  it('takes reports of strangers a page at a time, and misses none', async () => {
    const { events, person } = setup()
    flood(events, 1_100)
    const reader = person(anna)
    const first = await reader.list()
    expect([first.issues.length, first.more]).toEqual([500, true])
    const sizes = []
    for (let page = 0; page < 3; page += 1) {
      const next = await reader.list({ older: true })
      sizes.push([next.issues.length > first.issues.length, next.more])
    }
    expect(sizes).toEqual([[true, true], [true, false], [true, false]])
    expect((await reader.list()).issues).toHaveLength(1_100)
  }, 20_000)

  it('after a change of trust asks only for the new people', async () => {
    const { asked, person } = setup()
    await person(bob).publishIssue('Written by Bob here', false)
    const trusted: Uint8Array[] = []
    const reader = person(anna, trusted)
    expect((await reader.list()).issues[0]).toMatchObject({ trusted: false })
    asked.length = 0
    expect((await reader.list()).people).toBe(0)
    expect(asked).toEqual([])
    trusted.push(bob)
    expect((await reader.list()).issues[0]).toMatchObject({ trusted: true })
    expect(asked.map((filter) => filter.authors)).toEqual([[getPublicKey(bob)], [getPublicKey(bob)]])
    asked.length = 0
    await reader.list({ refresh: true })
    expect(asked.length).toBeGreaterThan(2)
  })

  it('shows what the reader just wrote without asking again', async () => {
    const { asked, person } = setup()
    const reader = person(anna)
    await reader.list()
    asked.length = 0
    await reader.publishIssue('Written by Anna here', false)
    const [mine] = (await reader.list()).issues
    await reader.setStatus(mine!.id, 'closed', '')
    expect((await reader.list()).issues[0]).toMatchObject({ mine: true, status: 'closed' })
    expect(asked).toEqual([])
  })
})

it('finds reports about the same thing', async () => {
  const { person } = setup()
  for (const text of [
    'The slider is missing in Settings',
    'Attention shows no stars after a restart',
    'The language of Attention does not change',
  ]) {
    await person(anna).publishIssue(text, true)
  }
  const { issues } = await person(anna).list()
  const found = (text: string) => similarIssues(text, issues).map((issue) => issue.subject)
  expect(found('I see no slider when I open the settings')).toEqual(['The slider is missing in Settings'])
  expect(found('no')).toEqual([])
  expect(found('Something about my relay and browser')).toEqual([])
})

it('knows its own page', () => {
  expect(isProblemsPage('?page=problems')).toBe(true)
  expect(isProblemsPage('?page=events')).toBe(false)
})
