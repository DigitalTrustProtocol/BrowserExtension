/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import {
  PROBLEMS_PER_PAGE,
  type ProblemEntry,
  type ProblemIssue,
  type ProblemOverview,
  type ProblemQuery,
  type ProblemReportInfo,
} from '../../shared/problem-reports'

vi.mock('../../lib/i18n', () => ({
  t: (key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${Object.values(params).join(' ')}` : key,
}))

import ProblemsPage from './ProblemsPage'
import { TRUST_GRAPH_UPDATED_MESSAGE } from '../../shared/trust-graph-updated'

let info: ProblemReportInfo
/** All reports there are. The answer has one page of them, as the background finds it. */
let overview: ProblemOverview
let similar: ProblemIssue[]
let sent: Record<string, unknown>[]
let asked: Record<string, unknown>[]
let listeners: Array<(message: unknown) => void>
let resolution: string
let entries: ProblemEntry[]
let root: Root
let host: HTMLDivElement

const issue = (id: string, more: Partial<ProblemIssue> = {}): ProblemIssue => ({
  id,
  author: { pubkey: id, ...(id === 'stranger' ? {} : { name: `Author ${id}` }) },
  subject: `Subject ${id}`,
  text: `Subject ${id}\nmore\n\n---\nAttention 1.2.3`,
  createdAt: 1,
  status: 'open',
  mine: false,
  trusted: true,
  ...more,
})

function answer(query: ProblemQuery): ProblemOverview {
  const id = /^#[0-9a-f]{4,}$/i.test(query.search) ? query.search.slice(1).toLowerCase() : ''
  const matches = overview.issues.filter((row) => {
    if (id) return row.id.startsWith(id)
    if (query.from === 'mine' ? !row.mine : query.from === 'network' && !row.trusted) return false
    return query.search.split(' ').every((word) => row.text.includes(word))
  })
  const found = matches.filter(
    (row) => id || query.show === 'all' || (row.status === 'open') === (query.show === 'open'),
  )
  const end = query.offset + PROBLEMS_PER_PAGE
  return {
    ...overview,
    issues: found.slice(query.offset, end),
    more: found.length > end,
    ...(query.from === 'everyone' ? {} : { total: found.length }),
    otherStatus: matches.length - found.length,
  }
}

beforeEach(() => {
  similar = []
  info = { details: 'DETAILS', build: '1.2.3', canPublish: true }
  overview = {
    demo: false,
    own: ['mine'],
    people: 2,
    more: false,
    otherStatus: 0,
    issues: [
      issue('mine', { mine: true }),
      issue('friend'),
      issue('stranger', { trusted: false }),
      issue('done', {
        status: 'solved',
      }),
    ],
  }
  sent = []
  asked = []
  listeners = []
  resolution = 'none'
  entries = [
    { id: 'e1', by: { pubkey: 'x', name: 'Bob' }, at: 1, text: 'Fixed in 0.1.1', status: 'solved', counts: true, distrusted: false },
    { id: 'e2', by: { pubkey: 'y', name: 'Spam' }, at: 2, text: 'Buy my coins', counts: false, distrusted: true },
  ]
  chrome.runtime.onMessage.addListener = ((listener: (message: unknown) => void) => {
    listeners.push(listener)
  }) as unknown as typeof chrome.runtime.onMessage.addListener
  chrome.runtime.sendMessage = (async (message: Record<string, unknown>) => {
    if (message.type === 'GET_PROBLEM_REPORT_INFO') return { ok: true, version: 1, data: info }
    if (message.type === 'GET_PROBLEMS') {
      asked.push(message)
      return { ok: true, version: 1, data: answer(message as unknown as ProblemQuery) }
    }
    if (message.type === 'GET_PROBLEM_THREAD') {
      const known = [...overview.issues, ...similar].find((row) => row.id === message.issueId)
      return { ok: true, version: 1, data: { issue: known, entries } }
    }
    if (message.type === 'GET_SIMILAR_PROBLEMS') {
      asked.push(message)
      return { ok: true, version: 1, data: similar }
    }
    if (message.method === 'getProfileMetadataBatch') {
      return { result: { stranger: { name: 'Sam Stranger' } } }
    }
    if (message.type === 'QUERY_TRUST_BATCH') {
      const items = message.items as { key: string }[]
      const answer = { resolution, connected: resolution !== 'none', degree: 2, trust: 3, distrust: 0 }
      return {
        ok: true,
        version: 1,
        data: { graphVersion: 1, results: Object.fromEntries(items.map(({ key }) => [key, answer])) },
      }
    }
    sent.push(message)
    return { ok: true, version: 1, data: { ok: true } }
  }) as unknown as typeof chrome.runtime.sendMessage
  host = document.createElement('div')
  document.body.replaceChildren(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
})

const show = () => act(async () => root.render(<ProblemsPage />))
const button = (label: string) =>
  [...host.querySelectorAll('button')].find((row) => row.textContent === label)
const click = (element: HTMLElement | undefined) => act(async () => element!.click())
const rows = () =>
  [...host.querySelectorAll('section:first-child li')].map((row) =>
    row.querySelector('button')!.textContent!.replace('Subject ', ''),
  )
const row = (index: number) => host.querySelectorAll('section:first-child li')[index] as HTMLElement
const subject = (index: number) => row(index).querySelectorAll('button')[0]
const name = (index: number) => row(index).querySelectorAll('button')[1]
const fill = (selector: string, value: string, event = 'input') =>
  act(async () => {
    const element = host.querySelector(selector)!
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')!.set!.call(element, value)
    element.dispatchEvent(new Event(event, { bubbles: true }))
  })
/** Types, and waits until the page asks for it. */
const type = async (selector: string, value: string) => {
  await fill(selector, value)
  await act(() => new Promise((done) => setTimeout(done, 450)))
}
const pick = (label: string, value: string) =>
  fill(`select[aria-label="${label}"]`, value, 'change')

it('shows open problems of the network, and says what is hidden', async () => {
  await show()
  expect(host.textContent).not.toContain('problems.demoNotice')
  expect(rows()).toEqual(['mine', 'friend'])
  expect(host.textContent).toContain('problems.othersHidden')
  await click(button('problems.showHidden'))
  expect(rows()).toEqual(['mine', 'friend', 'stranger'])
  expect(row(2).textContent).toContain('content.card.noConnection')
  expect(host.textContent).not.toContain('problems.othersHidden')
})

it('filters by person, state, and words', async () => {
  await show()
  await pick('problems.from', 'mine')
  expect(rows()).toEqual(['mine'])
  await pick('problems.from', 'network')
  await pick('problems.show', 'done')
  expect(rows()).toEqual(['done'])
  await pick('problems.show', 'all')
  await type('input[type=search]', 'friend more')
  expect(rows()).toEqual(['friend'])
})

it('hides comments by the same choice as the list', async () => {
  entries.push({ id: 'e3', by: { pubkey: 'z' }, at: 3, text: 'New here', counts: false, distrusted: false })
  await show()
  await click(subject(1))
  const text = () => host.querySelector('article')!.textContent
  expect(text()).toContain('problems.hidden 2')
  await pick('problems.from', 'undistrusted')
  expect(asked.at(-1)).toMatchObject({ from: 'undistrusted' })
  expect(text()).toContain('New here')
  expect(text()).not.toContain('Buy my coins')
  expect(text()).toContain('problems.hiddenDistrusted 1')
  await pick('problems.from', 'everyone')
  expect(text()).toContain('Buy my coins')
})

it('says in Demo that reports are real, and shows only what the user said there', async () => {
  overview.demo = true
  resolution = 'distrusted'
  const account = { site: 'x', id: '42', name: 'Fred Friend' } as const
  overview.issues[1] = issue('friend', { author: { pubkey: 'friend', account, judged: 'trusted' } })
  await show()
  await pick('problems.from', 'everyone')
  expect(host.textContent).toContain('problems.demoNotice')
  expect(row(1).textContent).toContain('content.card.trustedByYou')
  expect(row(2).textContent).toContain('content.card.noConnection')
  expect(host.textContent).not.toContain('content.resolution.distrusted')
  await click(name(1))
  expect(sent[0]).toMatchObject({ subject: { type: 'p', value: 'friend' } })
})

it('says so when the user trusts nobody yet', async () => {
  overview.people = 0
  await show()
  expect(host.textContent).toContain('problems.noNetwork')
})

it('shows a long list in pages', async () => {
  overview.issues = Array.from({ length: PROBLEMS_PER_PAGE + 3 }, (_, i) => issue(`n${i}`))
  await show()
  expect(rows()).toHaveLength(PROBLEMS_PER_PAGE)
  expect(host.textContent).toContain('problems.range 1 10 13')
  await click(button('problems.older'))
  expect(rows()).toEqual(['n10', 'n11', 'n12'])
  expect(host.textContent).toContain('problems.range 11 13 13')
  expect(asked.map((message) => message.offset)).toEqual([0, 10])
  expect(button('problems.older')?.disabled).toBe(true)
  await type('input[type=search]', 'n1')
  expect(rows()[0]).toBe('n1')
  expect(asked.at(-1)).toMatchObject({ search: 'n1', offset: 0 })
  // Of everybody the relay may have any number.
  await type('input[type=search]', '')
  await pick('problems.from', 'everyone')
  expect(host.textContent).toContain('1–10')
  expect(host.textContent).not.toContain('problems.range')
})

it('lets anyone mark a problem of somebody else, with a comment', async () => {
  await show()
  await click(subject(1))
  expect(host.querySelector('article')?.textContent).toContain('Subject friend')
  expect(host.querySelector('article details pre')?.textContent).toBe('Attention 1.2.3')
  await fill('article textarea', 'Works for me now')
  await click(button('problems.markSolved'))
  expect(sent).toEqual([
    expect.objectContaining({
      type: 'SET_PROBLEM_STATUS',
      issueId: 'friend',
      status: 'solved',
      comment: 'Works for me now',
    }),
  ])
})

it('shows who solved a problem, and can open it again', async () => {
  await show()
  await pick('problems.show', 'done')
  await click(subject(0))
  const text = host.querySelector('article')!.textContent
  expect(text).toContain('Bob')
  expect(text).toContain('Fixed in 0.1.1')
  expect(text).not.toContain('Buy my coins')
  await click(
    [...host.querySelectorAll<HTMLElement>('article button')].find(
      (row) => row.textContent === 'problems.showHidden',
    ),
  )
  expect(host.querySelector('article')!.textContent).toContain('Buy my coins')
  await click(button('problems.reopen'))
  expect(sent[0]).toMatchObject({ issueId: 'done', status: 'open' })
})

it('sends a comment without a change of status, and shows it', async () => {
  await show()
  await click(subject(1))
  expect(button('problems.comment')?.disabled).toBe(true)
  await fill('article textarea', 'I see this too')
  entries = [...entries, { id: 'e3', by: { pubkey: 'mine' }, at: 3, text: 'I see this too', counts: true, distrusted: false }]
  await click(button('problems.comment'))
  expect(sent).toEqual([
    expect.objectContaining({
      type: 'COMMENT_ON_PROBLEM',
      issueId: 'friend',
      text: 'I see this too',
    }),
  ])
  expect(host.querySelector('article ul')?.textContent).toContain('I see this too')
  expect(host.querySelector('article textarea')?.textContent).toBe('')
})

it('opens the report with an id', async () => {
  const id = 'abcdef12'.repeat(8)
  overview.issues.push(issue(id, { trusted: false, status: 'closed' }))
  await show()
  expect(rows()).toEqual(['mine', 'friend'])
  await type('input[type=search]', '#abcdef12')
  expect(rows()).toEqual([id])
  expect(host.querySelector('article')?.textContent).toContain('#abcdef12')
  await type('input[type=search]', '#99999999')
  expect(rows()).toEqual([])
  expect(host.textContent).toContain('problems.none')
})

it('asks once for a search, not for every letter', async () => {
  await show()
  for (const text of ['f', 'fr', 'fri']) await fill('input[type=search]', text)
  expect(host.textContent).toContain('common.loading')
  await type('input[type=search]', 'friend')
  expect(asked.slice(1).map((message) => message.search)).toEqual(['friend'])
  await fill('input[type=search]', '')
  expect(rows()).toEqual(['mine', 'friend'])
})

it('publishes a report with exactly what was shown', async () => {
  await show()
  await click(button('problems.new'))
  expect(host.querySelector('article pre')?.textContent).toBe('DETAILS')
  expect(button('problems.send')?.disabled).toBe(true)
  await fill('article textarea', 'It does not work here.')
  await click(host.querySelector<HTMLElement>('input[type=checkbox]')!)
  expect(host.querySelector('article pre')?.textContent).toBe('Attention 1.2.3')
  await click(button('problems.send'))
  expect(sent).toEqual([
    expect.objectContaining({
      type: 'SEND_PROBLEM_REPORT',
      text: 'It does not work here.',
      details: false,
    }),
  ])
  expect(host.textContent).toContain('problems.sent')
  expect(host.querySelector('article')).toBeNull()
})

it('shows name and trust, and opens the person in the side panel', async () => {
  resolution = 'trusted'
  await show()
  await pick('problems.from', 'everyone')
  expect(name(0)?.textContent).toBe('Author mine')
  expect(row(0).textContent).toContain('problems.you')
  expect(name(2)?.textContent).toBe('Sam Stranger')
  expect(row(2).textContent).toContain('content.resolution.trusted · 2°')
  await click(name(2))
  expect(sent).toEqual([
    expect.objectContaining({
      type: 'OPEN_SIDE_PANEL',
      subject: { type: 'p', value: 'stranger' },
    }),
  ])
  expect(host.querySelector('article')).toBeNull()
})

it('shows a linked key as its X user, and opens that user', async () => {
  overview.issues[1] = issue('friend', {
    author: {
      pubkey: 'friend',
      name: 'Nostr name',
      account: { site: 'x', id: '42', name: 'Fred Friend', handle: 'fred' },
    },
  })
  await show()
  expect(name(1)?.textContent).toBe('Fred Friend')
  expect(row(1).textContent).toContain('@fred')
  await click(name(1))
  expect(sent[0]).toMatchObject({ subject: { type: 'i', value: 'user:id:42' } })
})

it('says when only the status hides the reports', async () => {
  overview.issues = [issue('mine', { mine: true, status: 'solved' })]
  await show()
  await pick('problems.from', 'mine')
  expect(rows()).toEqual([])
  expect(host.textContent).toContain('problems.otherStatus 1')
  await click(button('problems.showHidden'))
  expect(rows()).toEqual(['mine'])
})

it('follows a change of trust by itself', async () => {
  vi.useFakeTimers()
  try {
    await show()
    expect(asked).toEqual([expect.objectContaining({ refresh: true })])
    overview = { ...overview, issues: overview.issues.map((row) => ({ ...row, trusted: true })) }
    await act(async () => {
      for (const listener of listeners) listener({ type: TRUST_GRAPH_UPDATED_MESSAGE })
      await vi.advanceTimersByTimeAsync(1_000)
    })
    expect(rows()).toEqual(['mine', 'friend', 'stranger'])
    expect(asked[1]).not.toHaveProperty('refresh')
  } finally {
    vi.useRealTimers()
  }
})

it('says how far a search came, and goes on when asked', async () => {
  overview.back = 86_400 * 400
  await show()
  expect(host.textContent).toContain('problems.searchedBack')
  delete overview.back
  await click(button('problems.loadOlder'))
  expect(asked).toHaveLength(2)
  expect(asked[1]).not.toHaveProperty('refresh')
  expect(host.textContent).not.toContain('problems.searchedBack')
})

it('suggests known problems while the user writes, and asks for them only then', async () => {
  similar = [issue('old', { text: 'The slider is missing in settings', status: 'solved' })]
  await show()
  await click(button('problems.new'))
  expect(asked.filter((message) => message.type === 'GET_SIMILAR_PROBLEMS')).toEqual([])
  await type('article textarea', 'No slider in the settings')
  expect(host.querySelector('article')?.textContent).toContain('problems.similar')
  await click(host.querySelector<HTMLElement>('article li button')!)
  // It is not in the list on the left.
  expect(host.querySelector('article h2')?.textContent).toBe('Subject old')
})

it('keeps the text of a new report while the user looks at a similar one', async () => {
  similar = [issue('old', { text: 'The slider is missing in settings' })]
  await show()
  await click(button('problems.new'))
  await type('article textarea', 'No slider in the settings')
  await click(host.querySelector<HTMLElement>('article li button')!)
  await click(button('problems.new'))
  const text = () => host.querySelector<HTMLTextAreaElement>('article textarea')!.value
  expect(text()).toBe('No slider in the settings')
  await click(button('problems.send'))
  await click(button('problems.new'))
  expect(text()).toBe('')
})

it('keeps the comments of the open report when an older answer comes last', async () => {
  await show()
  const { sendMessage } = chrome.runtime
  const answers: Record<string, () => void> = {}
  chrome.runtime.sendMessage = ((message: Record<string, unknown>) =>
    message.type === 'GET_PROBLEM_THREAD'
      ? new Promise((resolve) => {
          answers[message.issueId as string] = () => resolve(sendMessage(message))
        })
      : sendMessage(message)) as typeof sendMessage
  await click(subject(0))
  await click(subject(1))
  await act(async () => answers.friend!())
  expect(host.textContent).toContain('Fixed in 0.1.1')
  await act(async () => answers.mine!())
  expect(host.textContent).toContain('Fixed in 0.1.1')
})

it('only reads and copies without a key', async () => {
  info.canPublish = false
  await show()
  await click(subject(1))
  expect(button('problems.markSolved')).toBeUndefined()
  await click(button('problems.new'))
  await fill('article textarea', 'It does not work here.')
  expect(button('problems.send')?.disabled).toBe(true)
  expect(button('problems.copy')?.disabled).toBe(false)
  expect(host.textContent).toContain('problems.needsKey')
})
