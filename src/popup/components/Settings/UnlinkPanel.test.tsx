/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { buildSuggestedXBio } from '../../../shared/x-bio-edit'
import { npubEncode } from '../../../vault/crypto/bech32'

vi.mock('@shared/rpc.ts', () => ({ rpc: vi.fn() }))
vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))
import UnlinkPanel from './UnlinkPanel'

const boundKey = npubEncode('a'.repeat(64))
const activeKey = npubEncode('b'.repeat(64))

async function offered(currentBio: string): Promise<{ bio: string | undefined; text: string }> {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  chrome.runtime.sendMessage = (async (message: { type: string }) => ({
    ok: true,
    data:
      message.type === 'GET_STATE'
        ? { npub: activeKey }
        : buildSuggestedXBio({ currentBio, activeNpub: boundKey, removeNpub: true }),
  })) as never
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () =>
    root.render(
      <UnlinkPanel accountId="k" accountLabel="Work" twitterId="222" handle="work" onDone={() => {}} onCancel={() => {}} />,
    ),
  )
  const found = { bio: host.querySelector('textarea')?.value, text: host.textContent ?? '' }
  await act(async () => root.unmount())
  return found
}

it.each([
  ['could not be read', ''],
  ['is only the key', `${boundKey} (nostr)`],
])('never offers a key as the bio without the key, when the bio %s', async (_case, bio) => {
  const shown = await offered(bio)
  expect(shown.bio).toBeUndefined()
  expect(shown.text).toContain('account.unlinkBioByHand')
  expect(shown.text).toContain('bio.openProfile')
})

it('offers the rest of the bio', async () => {
  const shown = await offered(`I like birds ${boundKey}`)
  expect(shown.bio).toBe('I like birds')
  expect(shown.text).toContain('account.unlinkCopyBio')
})
