/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { SignerVolume } from '../../../shared/signer-volume'

vi.mock('@lib/i18n.js', () => ({
  t: (key: string, params?: Record<string, string>) =>
    params ? `${key}:${Object.values(params).join(',')}` : key,
}))
vi.mock('../../../shared/state-topics', () => ({
  subscribeStateTopic: () => () => undefined,
}))

import { SignerVolumeList, SignerVolumeNotice } from './SignerVolumeNotice'

const pubkey = 'a'.repeat(64)
const count = (8_400).toLocaleString()
let volumes: SignerVolume[] = []
let sent: Record<string, unknown>[] = []
let root: Root
let host: HTMLDivElement

beforeEach(() => {
  volumes = [
    { pubkey, name: 'Bob', through: 'Alice', claims: 9_000, inOneDay: 8_400, basis: 'dated', atLimit: true, ask: true },
  ]
  sent = []
  host = document.createElement('div')
  document.body.replaceChildren(host)
  root = createRoot(host)
  chrome.runtime.sendMessage = (async (message: Record<string, unknown>) => {
    sent.push(message)
    if (message.type === 'SET_SIGNER_VOLUME') {
      volumes = [{ ...volumes[0]!, keep: message.keep as 'all', ask: false }]
    }
    return { ok: true, version: 1, data: volumes }
  }) as unknown as typeof chrome.runtime.sendMessage
})

afterEach(async () => {
  await act(async () => root.unmount())
})

const show = (element: ReactElement) => act(async () => root.render(element))
const click = (label: string) =>
  act(async () => {
    const button = [...host.querySelectorAll('button')].find((row) =>
      row.textContent?.includes(label),
    )
    if (!button) throw new Error(`No button ${label} in ${host.textContent}`)
    button.click()
  })

describe('SignerVolumeNotice', () => {
  it('says how much, through whom, and what is missing, and takes the answer', async () => {
    const onDistrust = vi.fn()
    await show(<SignerVolumeNotice pubkey={pubkey} onDistrust={onDistrust} />)
    expect(host.textContent).toContain(`panel.volume.datedAtLeast:${count}`)
    expect(host.textContent).toContain('panel.volume.limit')
    expect(host.textContent).toContain('panel.volume.through:Alice')
    expect(host.textContent).toContain('panel.volume.neutral')
    await click('panel.curate.distrust')
    expect(onDistrust).toHaveBeenCalledOnce()
    await click('panel.volume.keepAll')
    expect(sent.at(-1)).toMatchObject({ type: 'SET_SIGNER_VOLUME', pubkey, keep: 'all' })
    expect(host.textContent).toBe('panel.volume.keepsAllpanel.volume.keepNewest')
  })

  it('only leads to the choices from the X user, and is gone once answered', async () => {
    const onOpen = vi.fn()
    await show(<SignerVolumeNotice pubkey={pubkey} onOpen={onOpen} />)
    expect(host.textContent).not.toContain('panel.volume.keepAll')
    await click('panel.volume.open')
    expect(onOpen).toHaveBeenCalledOnce()
    volumes = [{ ...volumes[0]!, keep: 'newest', ask: false }]
    await show(<SignerVolumeNotice key="again" pubkey={pubkey} onOpen={onOpen} />)
    expect(host.textContent).toBe('')
  })

  it('lists people on the start panel and opens one', async () => {
    await show(<SignerVolumeList />)
    await click('Bob')
    expect(sent.at(-1)).toMatchObject({
      type: 'SELECT_SUBJECT',
      subject: { type: 'p', value: pubkey },
    })
    volumes = []
    await show(<SignerVolumeList key="empty" />)
    expect(host.textContent).toBe('')
  })
})
