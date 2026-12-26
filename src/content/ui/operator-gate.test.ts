/** @vitest-environment happy-dom */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Target } from '../types'
import { openAuthorTrustOrPanel } from './operator-gate'

const { openSidePanel, openTrustDialog } = vi.hoisted(() => ({
  openSidePanel: vi.fn(async () => undefined),
  openTrustDialog: vi.fn(),
}))
vi.mock('../open-side-panel', async (original) => ({
  ...(await original<typeof import('../open-side-panel')>()),
  openSidePanel,
}))
vi.mock('./trust-dialog', () => ({ openTrustDialog }))
vi.mock('../operator-key', () => ({ hasWritableOperatorKey: () => true }))

function account(twitterId: string): Target {
  return {
    type: 'profile',
    id: twitterId,
    url: `https://x.com/i/user/${twitterId}`,
    handle: 'someone',
    twitterId,
  }
}

afterEach(() => {
  document.cookie = 'twid=; max-age=0'
  vi.clearAllMocks()
})

describe('openAuthorTrustOrPanel', () => {
  it('opens the panel, not the trust dialog, for your own X account', () => {
    document.cookie = 'twid=u%3D42'
    openAuthorTrustOrPanel({ target: account('42'), variant: 'author' })
    expect(openTrustDialog).not.toHaveBeenCalled()
    expect(openSidePanel).toHaveBeenCalledOnce()

    openAuthorTrustOrPanel({ target: account('43'), variant: 'author' })
    expect(openTrustDialog).toHaveBeenCalledOnce()
    expect(openSidePanel).toHaveBeenCalledOnce()
  })
})
