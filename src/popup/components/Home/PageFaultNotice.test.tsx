/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { PageFaultState } from '../../../shared/page-fault'

vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))
let tell: (message: PageFaultState) => void = () => undefined
vi.mock('../../../shared/state-topics', () => ({
  subscribeStateTopic: (_topic: string, handler: typeof tell) => {
    tell = handler
    return () => undefined
  },
}))

import { PageFaultNotice } from './PageFaultNotice'

let root: Root
let host: HTMLDivElement
let state: PageFaultState
let sent: Array<{ type: string; url?: string }>
let updateListeners: Set<() => void>
let requestUpdateCheck: ReturnType<typeof vi.fn>
const reload = vi.fn()

beforeEach(async () => {
  state = { fault: 'accounts' }
  sent = []
  updateListeners = new Set()
  requestUpdateCheck = vi.fn(async () => ({ status: 'no_update' }))
  reload.mockClear()
  Object.assign(chrome.runtime, {
    sendMessage: async (message: { type: string }) => {
      sent.push(message)
      return { ok: true, version: 1, data: state }
    },
    requestUpdateCheck,
    reload,
    onUpdateAvailable: {
      addListener: (listener: () => void) => void updateListeners.add(listener),
      removeListener: (listener: () => void) => void updateListeners.delete(listener),
    },
  })
  host = document.createElement('div')
  document.body.replaceChildren(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
})

const show = () => act(async () => root.render(<PageFaultNotice />))
const click = (label: string) =>
  act(async () => {
    const button = [...host.querySelectorAll('button')].find((row) => row.textContent === label)
    if (!button) throw new Error(`No button ${label} in ${host.textContent}`)
    button.click()
  })

describe('PageFaultNotice', () => {
  it('is not there while all is well, and comes and goes by itself', async () => {
    state = {}
    await show()
    expect(host.textContent).toBe('')
    await act(async () => tell({ fault: 'marks' }))
    expect(host.textContent).toContain('panel.pageFault.marks')
    await act(async () => tell({}))
    expect(host.textContent).toBe('')
  })

  it('says when there is no newer version, and leads to a report', async () => {
    await show()
    expect(host.textContent).toContain('panel.pageFault.accounts')
    await click('panel.pageFault.check')
    expect(host.textContent).toContain('panel.pageFault.update.none')
    expect(updateListeners.size).toBe(0)
    await click('settings.problems')
    expect(sent.at(-1)?.type).toBe('OPEN_GRAPH_PAGE')
    expect(sent.at(-1)?.url).toMatch(/\?page=problems$/)
  })

  it('restarts with the new version once it is downloaded, after a click', async () => {
    requestUpdateCheck.mockResolvedValue({ status: 'update_available', version: '9' })
    await show()
    await click('panel.pageFault.check')
    expect(host.textContent).toContain('panel.pageFault.update.checking')
    await act(async () => updateListeners.forEach((listener) => listener()))
    expect(host.textContent).toContain('panel.pageFault.update.ready')
    expect(reload).not.toHaveBeenCalled()
    await click('panel.pageFault.restart')
    expect(reload).toHaveBeenCalledOnce()
  })

  it('says so when Chrome cannot or will not check', async () => {
    requestUpdateCheck.mockResolvedValueOnce({ status: 'throttled' }).mockRejectedValueOnce(new Error('no store'))
    await show()
    await click('panel.pageFault.check')
    expect(host.textContent).toContain('panel.pageFault.update.wait')
    await click('panel.pageFault.check')
    expect(host.textContent).toContain('panel.pageFault.update.failed')
  })
})
