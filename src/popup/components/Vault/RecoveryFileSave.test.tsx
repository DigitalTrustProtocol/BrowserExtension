/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const downloadFile = vi.fn()
vi.mock('@shared/rpc.ts', () => ({ rpc: async () => ({ filename: 'f.json', text: 'content' }) }))
vi.mock('@shared/downloadFile.ts', () => ({ downloadFile: () => downloadFile() }))
vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))
import RecoveryFileSave from './RecoveryFileSave'

let host: HTMLDivElement
let root: Root
const send = vi.fn(async (_message: unknown) => undefined)
const onSaved = vi.fn()
const click = (label: string) =>
  act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === label)!.click())

beforeEach(async () => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  downloadFile.mockReset()
  send.mockClear()
  onSaved.mockReset()
  chrome.runtime.sendMessage = send as unknown as typeof chrome.runtime.sendMessage
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(async () => act(async () => root.unmount()))

it.each([true, false])('marks the keys only when the user has the file (quiet: %s)', async (quiet) => {
  await act(async () => root.render(<RecoveryFileSave quiet={quiet} onSaved={onSaved} />))
  await click('recovery.save')
  expect(downloadFile).toHaveBeenCalledTimes(1)
  expect(host.textContent).toContain('recovery.askSaved')
  expect(send).not.toHaveBeenCalled()

  await click('recovery.savedNo')
  expect(host.textContent).not.toContain('recovery.askSaved')
  await click('recovery.save')
  expect(downloadFile).toHaveBeenCalledTimes(2)
  expect(send).not.toHaveBeenCalled()
  expect(onSaved).not.toHaveBeenCalled()

  await click('recovery.savedYes')
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'MARK_MASTER_BACKUP_DONE' }))
  expect(onSaved).toHaveBeenCalledTimes(1)
  expect(host.textContent).toContain('recovery.saved')
  expect(host.textContent).not.toContain('recovery.askSaved')
})
