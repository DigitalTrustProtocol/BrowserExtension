// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetChromeStorage } from '../../../background/test-chrome-mock.ts'

const rpc = vi.fn()
const downloadFile = vi.fn()
vi.mock('@shared/rpc.ts', () => ({ rpc: (...args: unknown[]) => rpc(...args) }))
vi.mock('@shared/downloadFile.js', () => ({
  downloadFile: (...args: unknown[]) => downloadFile(...args),
}))
vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))

import CreateStep from './CreateStep'

const phrase = (word: string) => Array.from({ length: 24 }, (_, i) => `${word}${i}`).join(' ')

let host: HTMLDivElement
let root: Root
const onNext = vi.fn()

async function openPanel(): Promise<void> {
  root = createRoot(host)
  await act(async () => {
    root.render(<CreateStep onNext={onNext} />)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

const button = (text: string) =>
  [...host.querySelectorAll('button')].find((each) => each.textContent!.includes(text))!

beforeEach(async () => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  resetChromeStorage()
  rpc.mockReset()
  downloadFile.mockReset()
  onNext.mockReset()
  host = document.createElement('div')
  document.body.append(host)
  rpc.mockResolvedValueOnce({ account: { id: 'a' }, mnemonic: phrase('first') })
  await openPanel()
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

describe('CreateStep', () => {
  it.each([
    [29, 'first'],
    [31, 'second'],
  ])('reopened after %i minutes it shows the %s words', async (minutes, expected) => {
    await act(async () => root.unmount())
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + minutes * 60_000)
    rpc.mockResolvedValueOnce({ account: { id: 'b' }, mnemonic: phrase('second') })
    await openPanel()
    expect(host.textContent).toContain(`${expected}23`)
  })

  it('saves the recovery file, not only the key, when a password is chosen', async () => {
    await act(async () => button('wizard.revealWords').click())
    await act(async () => button('wizard.downloadEncrypted').click())
    for (const input of host.querySelectorAll('input')) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          input,
          'correct horse',
        )
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    rpc.mockResolvedValueOnce({ filename: 'attention-recovery.json', text: '{}' })
    await act(async () => button('common.download').click())
    expect(rpc).toHaveBeenLastCalledWith('onboarding_buildRecoveryFile', {
      password: 'correct horse',
    })
    expect(downloadFile).toHaveBeenCalledWith('{}', 'attention-recovery.json')
    await act(async () => button('wizard.iWrittenItDown').click())
    expect(onNext).toHaveBeenCalledWith({ id: 'a' }, phrase('first'))
  })
})
