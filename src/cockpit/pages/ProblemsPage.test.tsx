/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type {
  ProblemEntry,
  ProblemIssue,
  ProblemOverview,
  ProblemReportInfo,
} from '../../shared/problem-reports'

vi.mock('../../lib/i18n', () => ({
  t: (key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${Object.values(params).join(' ')}` : key,
}))

import ProblemsPage, { PROBLEMS_PER_PAGE } from './ProblemsPage'
import { TRUST_GRAPH_UPDATED_MESSAGE } from '../../shared/trust-graph-updated'

let info: ProblemReportInfo
let overview: ProblemOverview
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

beforeEach(() => {
  info = { details: 'DETAILS', build: '1.2.3', canPublish: true }
  overview = {
    own: ['mine'],
    people: 2,
    more: false,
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
    { id: 'e1', by: { pubkey: 'x', name: 'Bob' }, at: 1, text: 'Fixed in 0.1.1', status: 'solved', counts: true },
    { id: 'e2', by: { pubkey: 'y', name: 'Spam' }, at: 2, text: 'Buy my coins', counts: false },
  ]
  chrome.runtime.onMessage.addListener = ((listener: (message: unknown) => void) => {
    listeners.push(listener)
  }) as unknown as typeof chrome.runtime.onMessage.addListener
  chrome.runtime.sendMessage = (async (message: Record<string, unknown>) => {
    if (message.type === 'GET_PROBLEM_REPORT_INFO') return { ok: true, version: 1, data: info }
    if (message.type === 'GET_PROBLEMS') {
      asked.push(message)
      return { ok: true, version: 1, data: { ...overview } }
    }
    if (message.type === 'GET_PROBLEM_THREAD') return { ok: true, version: 1, data: { entries } }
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
const pick = (label: string, value: string) =>
  fill(`select[aria-label="${label}"]`, value, 'change')

it('shows open problems of the network, and says what is hidden', async () => {
  await show()
  expect(rows()).toEqual(['mine', 'friend'])
  expect(host.textContent).toContain('problems.hidden 1')
  await click(button('problems.showHidden'))
  expect(rows()).toEqual(['mine', 'friend', 'stranger'])
  expect(row(2).textContent).toContain('content.card.noConnection')
  expect(host.textContent).not.toContain('problems.hidden')
})

it('filters by person, state, and words', async () => {
  await show()
  await pick('problems.from', 'mine')
  expect(rows()).toEqual(['mine'])
  await pick('problems.from', 'network')
  await pick('problems.show', 'done')
  expect(rows()).toEqual(['done'])
  await pick('problems.show', 'all')
  await fill('input[type=search]', 'FRIEND more')
  expect(rows()).toEqual(['friend'])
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
  expect(button('problems.older')?.disabled).toBe(true)
  await fill('input[type=search]', 'subject n1')
  expect(rows()[0]).toBe('n1')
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
  await click(button('problems.showHidden'))
  expect(host.querySelector('article')!.textContent).toContain('Buy my coins')
  await click(button('problems.reopen'))
  expect(sent[0]).toMatchObject({ issueId: 'done', status: 'open' })
})

it('sends a comment without a change of status, and shows it', async () => {
  await show()
  await click(subject(1))
  expect(button('problems.comment')?.disabled).toBe(true)
  await fill('article textarea', 'I see this too')
  entries = [...entries, { id: 'e3', by: { pubkey: 'mine' }, at: 3, text: 'I see this too', counts: true }]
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

it('opens the report with an id, whatever the filters say', async () => {
  vi.useFakeTimers()
  try {
    const id = 'abcdef12'.repeat(8)
    overview.issues.push(issue(id, { trusted: false, status: 'closed' }))
    await show()
    expect(rows()).toEqual(['mine', 'friend'])
    await fill('input[type=search]', '#ABCDEF12')
    expect(rows()).toEqual([id])
    expect(host.querySelector('article')?.textContent).toContain('#abcdef12')
    await fill('input[type=search]', '#99999999')
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(asked.at(-1)).toMatchObject({ find: '99999999' })
    expect(rows()).toEqual([])
    expect(host.textContent).toContain('problems.none')
    const count = asked.length
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    expect(asked).toHaveLength(count)
  } finally {
    vi.useRealTimers()
  }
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
  await fill('input[type=search]', 'sam')
  expect(rows()).toEqual(['stranger'])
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
  await fill('input[type=search]', '@fred')
  expect(rows()).toEqual(['friend'])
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

it('loads older reports of everyone when asked', async () => {
  overview.more = true
  await show()
  expect(host.textContent).toContain('problems.hidden 1+')
  await pick('problems.from', 'everyone')
  await click(button('problems.loadOlder'))
  expect(asked[1]).toMatchObject({ older: true })
})

it('suggests known problems while the user writes', async () => {
  overview.issues[1] = issue('friend', { text: 'The slider is missing in settings' })
  await show()
  await click(button('problems.new'))
  await fill('article textarea', 'No slider in the settings')
  expect(host.querySelector('article')?.textContent).toContain('problems.similar')
  await click(host.querySelector<HTMLElement>('article li button')!)
  expect(host.querySelector('article h2')?.textContent).toBe('Subject friend')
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
