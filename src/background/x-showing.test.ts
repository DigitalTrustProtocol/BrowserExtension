import { afterEach, describe, expect, it, vi } from 'vitest'
import { isXShowing } from './x-showing.ts'

function browser(tabs: Array<{ windowId: number }>, state = 'normal') {
  const query = vi.fn(async () => tabs)
  vi.stubGlobal('chrome', {
    tabs: { query },
    windows: { getAll: async () => [{ id: 1, state }, { id: 2, state: 'normal' }] },
  })
  return query
}

describe('isXShowing', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is true for the active X tab of an open window', async () => {
    const query = browser([{ windowId: 1 }])
    expect(await isXShowing()).toBe(true)
    expect(query).toHaveBeenCalledWith(expect.objectContaining({ active: true }))
  })

  it('is false without such a tab, or in a minimized window', async () => {
    browser([])
    expect(await isXShowing()).toBe(false)
    browser([{ windowId: 1 }], 'minimized')
    expect(await isXShowing()).toBe(false)
  })

  it('is true when only another window is minimized', async () => {
    browser([{ windowId: 1 }, { windowId: 2 }], 'minimized')
    expect(await isXShowing()).toBe(true)
  })

  it('is false when the browser does not answer', async () => {
    vi.stubGlobal('chrome', {})
    expect(await isXShowing()).toBe(false)
  })
})
