import { finalizeEvent, generateSecretKey, getEventHash, getPublicKey, type Event, type Filter } from 'nostr-tools'
import { describe, expect, it } from 'vitest'
import {
  isProblemsPage,
  COMMENT_KIND,
  ISSUE_KIND,
  problemId,
  problemIdFromSearch,
  problemSubject,
  PROBLEMS_PER_PAGE,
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
    distrusts: Uint8Array[] = [],
  ) =>
    new ProblemReports({
      relay,
      reportRelay: 'wss://reports.example',
      now: () => now * 1_000,
      secretKey: () => (key ? new Uint8Array(key) : undefined),
      reader: async () => ({
        demo: false,
        own: [...(key ? [key] : []), ...others].map(getPublicKey),
        network: trusts.map(getPublicKey),
      }),
      people: async (pubkeys) =>
        new Map(pubkeys.map((pubkey) => [pubkey, { name: `name of ${pubkey.slice(0, 4)}` }])),
      distrusted: async (pubkeys) =>
        new Set(distrusts.map(getPublicKey).filter((pubkey) => pubkeys.includes(pubkey))),
      names: async (pubkeys) =>
        new Map(pubkeys.map((pubkey) => [pubkey, pubkey === getPublicKey(bob) ? 'Bob Builder' : ''])),
      details: async () => DETAILS,
    })
  return { events, asked, person, later: () => { now += 5 } }
}

const [anna, bob, stranger] = [generateSecretKey(), generateSecretKey(), generateSecretKey()]

const everything = { from: 'everyone', show: 'all' } as const

/** Reports of a stranger, newest first, so many in each second. */
function flood(events: Event[], count: number, perSecond = 4): void {
  const pubkey = getPublicKey(stranger)
  for (let index = 0; index < count; index += 1) {
    const event = {
      kind: ISSUE_KIND,
      pubkey,
      created_at: START - Math.floor(index / perSecond),
      content: `Report number ${index}`,
      tags: [['t', REPORT_TOPIC]],
    }
    // Nobody checks the signature here, and thousands of them take long.
    events.push({ ...event, id: getEventHash(event), sig: '' })
  }
}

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
    const { issues, people } = await person(anna, [bob]).list(everything)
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
    const { own, issues, people } = await person(anna, [], [bob]).list({ show: 'all' })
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
    const { issues } = await person(anna, [bob]).list({ show: 'all' })
    expect(issues).toEqual([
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
    expect((await person(anna, [bob]).list(everything)).issues).toEqual([])
  })

  it('works without a key', async () => {
    const { person } = setup()
    await person(bob).publishIssue('Written by Bob here', false)
    expect(await person(undefined).list(everything)).toMatchObject({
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
    const seenBy = async (reader: ProblemReports) => (await reader.list(everything)).issues[0]!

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
    expect((await person(anna).list(everything)).issues[0]).toMatchObject({ status: 'closed' })
    later()
    await person(anna).setStatus(id, 'open', 'Still there')
    expect((await person(anna).list(everything)).issues[0]).toMatchObject({ status: 'open' })
    expect((await person(bob).list(everything)).issues[0]).toMatchObject({ status: 'closed' })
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
    expect((await reader.list(everything)).issues[0]).toMatchObject({ status: 'solved' })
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

  it('finds a report that is far back, whatever the filters say, and stops there', async () => {
    const { events, asked, person } = setup()
    flood(events, 1_600, 1)
    const wanted = events[700]!.id
    const find = async (reader: ProblemReports, search: string) =>
      (await reader.list({ from: 'mine', show: 'done', search })).issues.map((issue) => issue.id)
    expect(await find(person(anna), `#${wanted.slice(0, 8)}`)).toEqual([wanted])
    expect(asked.filter((filter) => filter.kinds!.includes(ISSUE_KIND))).toHaveLength(2)
    asked.length = 0
    // The full id is asked for directly.
    expect(await find(person(bob), wanted)).toEqual([wanted])
    expect(asked.map((filter) => filter.ids)).toEqual([[wanted], undefined])
    expect(await find(person(bob), 'f'.repeat(64))).toEqual([])
  }, 20_000)
})

describe('reading', () => {
  const subjects = async (reader: ProblemReports, input: Parameters<ProblemReports['list']>[0]) =>
    (await reader.list(input)).issues.map((issue) => issue.subject)

  it('takes only what one page needs, and nothing twice', async () => {
    const { events, asked, person } = setup()
    flood(events, 300)
    const reader = person(anna)
    expect(asked).toEqual([])
    const first = await reader.list(everything)
    expect(first).toMatchObject({ more: true, issues: { length: PROBLEMS_PER_PAGE } })
    expect(asked.map((filter) => filter.limit)).toEqual([20, 500])
    await reader.list({ ...everything, offset: 10 })
    const count = asked.length
    expect(await reader.list(everything)).toEqual(first)
    expect(asked).toHaveLength(count)
    await reader.list({ ...everything, refresh: true })
    expect(asked.length).toBeGreaterThan(count)
  })

  it('reads the network completely, and no spam with it', async () => {
    const { events, asked, person, later } = setup()
    for (let index = 0; index < 12; index += 1) {
      await person(bob).publishIssue(`Written by Bob ${index}`, false)
      later()
    }
    flood(events, 900)
    const reader = person(anna, [bob])
    expect(await reader.list()).toMatchObject({ total: 12, more: true, issues: { length: 10 } })
    // One question for the reports, and one for their marks.
    expect(asked).toHaveLength(2)
    expect(asked[0]!.authors).toEqual([getPublicKey(anna), getPublicKey(bob)])
    expect(await reader.list({ offset: 10 })).toMatchObject({ total: 12, more: false })
    expect(asked).toHaveLength(2)
    expect((await reader.list(everything)).total).toBeUndefined()
  })

  it('misses none and repeats none, page after page', async () => {
    const { events, person } = setup()
    // Many in the same second, more than one small step takes.
    flood(events, 130, 65)
    const reader = person(anna)
    const seen: string[] = []
    for (let offset = 0; ; offset += PROBLEMS_PER_PAGE) {
      const { issues, more } = await reader.list({ ...everything, offset })
      seen.push(...issues.map((issue) => issue.id))
      if (!more) break
    }
    expect(seen).toHaveLength(130)
    expect(new Set(seen).size).toBe(130)
  })

  it('puts many people in the right order, though they are asked for in parts', async () => {
    const { events, person } = setup()
    const crowd = Array.from({ length: 230 }, () => generateSecretKey())
    crowd.forEach((key, index) =>
      events.push(
        finalizeEvent(
          { kind: ISSUE_KIND, created_at: START - ((index * 7) % 230), content: `Report number ${index}`, tags: [['t', REPORT_TOPIC]] },
          key,
        ),
      ),
    )
    const reader = person(anna, crowd)
    const times: number[] = []
    for (let offset = 0; offset < 230; offset += PROBLEMS_PER_PAGE) {
      times.push(...(await reader.list({ offset })).issues.map((issue) => issue.createdAt))
    }
    expect(times).toEqual(Array.from({ length: 230 }, (_, index) => START - index))
  }, 20_000)

  it('shows new people, and nobody who is distrusted', async () => {
    const { events, asked, person, later } = setup()
    await person(bob).publishIssue('The slider is gone for Bob', false)
    later()
    await person(anna).publishIssue('Written by Anna here', false)
    flood(events, 300)
    await person(stranger).comment(events[0]!.id, 'Buy my coins')
    const distrusts: Uint8Array[] = []
    const reader = person(anna, [], [], distrusts)
    const query = { from: 'undistrusted', show: 'all' } as const
    expect(await reader.list(query)).toMatchObject({ more: true, issues: { length: 10 } })
    // Own reports stay, whatever anybody says.
    distrusts.push(stranger, anna)
    expect(await subjects(reader, query)).toEqual(['Written by Anna here', 'The slider is gone for Bob'])
    expect((await reader.thread(events[0]!.id)).entries).toMatchObject([{ distrusted: true }])
    expect((await reader.similar('Report number and slider gone')).map((issue) => issue.subject)).toEqual([
      'The slider is gone for Bob',
    ])
    // After a change of mind the reports are still here. Only their marks were not read.
    asked.length = 0
    distrusts.length = 0
    expect(await reader.list(query)).toMatchObject({ more: true })
    expect(asked.filter((filter) => filter.kinds!.includes(ISSUE_KIND))).toEqual([])
  })

  it('goes on until enough have the status, and counts the others', async () => {
    const { events, person } = setup()
    await person(anna).publishIssue('Written by Anna here', false)
    await person(anna).setStatus(events[0]!.id, 'solved', '')
    flood(events, 200)
    const reader = person(anna)
    expect(await subjects(reader, { from: 'everyone', show: 'done' })).toEqual(['Written by Anna here'])
    expect(await reader.list({ from: 'mine' })).toMatchObject({ issues: [], otherStatus: 1, more: false })
  })

  it('searches the relay for words and names, and says how far it came', async () => {
    const { events, asked, person, later } = setup()
    flood(events, 2_600, 1)
    events.push(
      finalizeEvent(
        { kind: ISSUE_KIND, created_at: START - 2_550, content: 'The slider is gone', tags: [['t', REPORT_TOPIC]] },
        bob,
      ),
    )
    later()
    const reader = person(anna)
    const search = { ...everything, search: 'SLIDER gone' }
    const first = await reader.list(search)
    expect(first).toMatchObject({ issues: [], more: false, back: expect.any(Number) })
    // At least 2,000 reports, one in each second.
    expect(START - first.back!).toBeGreaterThan(1_990)
    expect(START - first.back!).toBeLessThan(2_550)
    // Only what has the words needs its marks.
    expect(asked.every((filter) => filter.kinds!.includes(ISSUE_KIND))).toBe(true)
    const next = await reader.list(search)
    expect(next.issues.map((issue) => issue.subject)).toEqual(['The slider is gone'])
    expect(next.back).toBeUndefined()
    expect(await subjects(reader, { ...everything, search: 'builder' })).toEqual(['The slider is gone'])
  }, 30_000)

  it('after a change of trust shows the reports of the new people', async () => {
    const { person } = setup()
    await person(bob).publishIssue('Written by Bob here', false)
    const trusted: Uint8Array[] = []
    const reader = person(anna, trusted)
    expect(await subjects(reader, {})).toEqual([])
    trusted.push(bob)
    expect(await subjects(reader, {})).toEqual(['Written by Bob here'])
    trusted.pop()
    expect(await subjects(reader, {})).toEqual([])
  })

  it('shows what the reader just wrote', async () => {
    const { person } = setup()
    const reader = person(anna)
    await reader.list()
    await reader.publishIssue('Written by Anna here', false)
    const [mine] = (await reader.list()).issues
    await reader.setStatus(mine!.id, 'closed', '')
    expect((await reader.list({ show: 'done' })).issues[0]).toMatchObject({ mine: true, status: 'closed' })
    expect((await reader.thread(mine!.id)).issue).toMatchObject({ status: 'closed' })
  })

  it('suggests known problems with their status', async () => {
    const { events, asked, person } = setup()
    await person(bob).publishIssue('The slider is missing in Settings', false)
    await person(bob).setStatus(events[0]!.id, 'solved', '')
    flood(events, 700, 1)
    const reader = person(anna, [bob])
    expect(await reader.similar('I see no slider when I open the settings')).toEqual([
      expect.objectContaining({ subject: 'The slider is missing in Settings', status: 'solved' }),
    ])
    const count = asked.length
    await reader.similar('I see no slider when I open the settings of it')
    expect(asked).toHaveLength(count)
  }, 20_000)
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
  const { issues } = await person(anna).list(everything)
  const found = (text: string) => similarIssues(text, issues).map((issue) => issue.subject)
  expect(found('I see no slider when I open the settings')).toEqual(['The slider is missing in Settings'])
  expect(found('no')).toEqual([])
  expect(found('Something about my relay and browser')).toEqual([])
})

it('knows its own page', () => {
  expect(isProblemsPage('?page=problems')).toBe(true)
  expect(isProblemsPage('?page=events')).toBe(false)
})
