/** @vitest-environment happy-dom */
import { act, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import EventsPage from './EventsPage'
import PostsPage from './PostsPage'
import UserEventsPage from './UserEventsPage'
import UsersPage from './UsersPage'

it.each<[string, string, ReactElement]>([
  ['Events', 'Filter', <EventsPage refreshToken={0} />],
  ['Posts', 'Filter', <PostsPage refreshToken={0} />],
  ['User events', 'Apply', <UserEventsPage twitterId="1" refreshToken={0} onBack={() => undefined} />],
  ['Users', 'Filter', <UsersPage refreshToken={0} />],
])('%s: a slow answer does not replace what the filter found', async (_page, apply, page) => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  const answers: Record<string, () => void> = {}
  chrome.runtime.sendMessage = ((message: { type: string; query: string }) => {
    if (message.type === 'GET_ACTIVE_X_ACCOUNT') return Promise.resolve({ ok: true })
    const name = message.query || 'everything'
    return new Promise((resolve) => {
      answers[name] = () =>
        resolve({
          ok: true,
          data: {
            total: 1,
            filterPubkeys: ['p'],
            events: [{ id: name, pubkey: 'p', npub: 'n', created_at: 1, kind: 37909, firstSeenAt: 1, tags: [], content: '', subjectLabel: name }],
            posts: [{ postId: '1', headline: name, lastSeen: 1, updatedAt: 1 }],
            identities: [{ twitterId: '1', displayName: name, lastSeen: 1, updatedAt: 1 }],
          },
        })
    })
  }) as unknown as typeof chrome.runtime.sendMessage
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(page))
  const input = host.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'found')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === apply)!.click())
  await act(async () => answers.found!())
  await act(async () => answers.everything!())
  expect(host.querySelector('[role="table"]')!.textContent).toContain('found')
  expect(host.textContent).not.toContain('everything')
  await act(async () => root.unmount())
})
