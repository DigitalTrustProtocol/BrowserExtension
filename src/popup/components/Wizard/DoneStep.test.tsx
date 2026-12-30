// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetChromeStorage } from '../../../background/test-chrome-mock.ts'
import { SAVED_KEYS_KEY } from '../../../shared/operator-binding-status.ts'

const rpc = vi.fn()
const downloadFile = vi.fn()
vi.mock('@shared/rpc.ts', () => ({ rpc: (...args: unknown[]) => rpc(...args) }))
vi.mock('@shared/downloadFile.ts', () => ({
  downloadFile: (...args: unknown[]) => downloadFile(...args),
}))
vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))

import DoneStep from './DoneStep'

const pubkey = 'a'.repeat(64)
const account = { type: 'generated' as const, pubkey, name: 'Main' }
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  resetChromeStorage()
  rpc.mockReset()
  downloadFile.mockReset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

type StorageListener = Parameters<
  typeof chrome.storage.onChanged.addListener
>[0]

/** The storage mock keeps values but tells nobody about them. */
function storageListeners(): StorageListener[] {
  const list: StorageListener[] = []
  vi.spyOn(chrome.storage.onChanged, 'addListener').mockImplementation(
    (listener) => {
      list.push(listener)
    },
  )
  return list
}

const render = () =>
  act(async () => root.render(<DoneStep account={account} onDone={() => {}} />))
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((row) => row.textContent === text)

describe('DoneStep', () => {
  it('offers the recovery file for a key that is only in this browser', async () => {
    rpc.mockResolvedValue({ filename: 'f.json', text: 'content' })
    const listeners = storageListeners()
    const send = vi
      .spyOn(chrome.runtime, 'sendMessage')
      .mockImplementation(async () => {
        for (const tell of listeners) {
          tell({ [SAVED_KEYS_KEY]: { newValue: [pubkey] } }, 'local')
        }
      })
    await render()
    expect(button('recovery.later')).toBeDefined()

    await act(async () => button('recovery.save')!.click())
    expect(send).not.toHaveBeenCalled()
    // Nobody has to answer to go on.
    expect(button('recovery.later')).toBeDefined()
    await act(async () => button('recovery.savedYes')!.click())

    expect(rpc).toHaveBeenCalledWith('vault_buildRecoveryFile', {})
    expect(downloadFile).toHaveBeenCalledWith('content', 'f.json')
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'MARK_MASTER_BACKUP_DONE' }),
    )
    expect(host.textContent).toContain('recovery.saved')
    expect(host.textContent).not.toContain('recovery.saveDesc')
    expect(button('wizard.getStarted')).toBeDefined()
  })

  it('does not call the key saved when the file could not be made', async () => {
    rpc.mockRejectedValue(new Error('Vault is locked'))
    const send = vi.spyOn(chrome.runtime, 'sendMessage')
    await render()
    await act(async () => button('recovery.save')!.click())
    expect(downloadFile).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(host.textContent).toContain('Vault is locked')
  })

  it('says nothing about it when the key already has a backup', async () => {
    await chrome.storage.local.set({ [SAVED_KEYS_KEY]: [pubkey] })
    await render()
    expect(button('recovery.save')).toBeUndefined()
    expect(button('wizard.getStarted')).toBeDefined()
  })
})
