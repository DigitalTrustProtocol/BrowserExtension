/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it } from 'vitest'
import { closePopover, destroyPopover, isPopoverPinned, openPopover, pinPopover } from './popover'

beforeEach(() => {
  destroyPopover()
  document.body.replaceChildren()
})

describe('openPopover', () => {
  it('toggles closed when the same anchor is clicked again', () => {
    const anchor = document.createElement('span')
    document.body.append(anchor)

    openPopover(anchor, (container) => {
      container.textContent = 'trust card'
    })
    const host = document.querySelector('[data-attentionx-popover]')
    const shell = host?.shadowRoot?.querySelector('.shell') as HTMLElement | null
    expect(shell?.style.display).toBe('block')

    openPopover(anchor, () => {})
    expect(shell?.style.display).toBe('none')
  })

  it('closes when clicking outside the anchor', async () => {
    const anchor = document.createElement('span')
    const outside = document.createElement('button')
    document.body.append(anchor, outside)

    openPopover(anchor, (container) => {
      container.textContent = 'trust card'
    })
    const host = document.querySelector('[data-attentionx-popover]')
    const shell = host?.shadowRoot?.querySelector('.shell') as HTMLElement | null
    expect(shell?.style.display).toBe('block')

    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    outside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(shell?.style.display).toBe('none')
  })

  it('closes on Escape', () => {
    const anchor = document.createElement('span')
    document.body.append(anchor)

    openPopover(anchor, (container) => {
      container.textContent = 'trust card'
    })
    const host = document.querySelector('[data-attentionx-popover]')
    const shell = host?.shadowRoot?.querySelector('.shell') as HTMLElement | null

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(shell?.style.display).toBe('none')
  })

  it('closes on scroll and resize, unless there is something to keep', () => {
    const anchor = document.createElement('span')
    document.body.append(anchor)
    let keep = true
    openPopover(anchor, () => {}, () => keep)
    const host = document.querySelector('[data-attentionx-popover]')
    const shell = host?.shadowRoot?.querySelector('.shell') as HTMLElement | null

    window.dispatchEvent(new Event('scroll'))
    window.dispatchEvent(new Event('resize'))
    expect(shell?.style.display).toBe('block')
    keep = false
    window.dispatchEvent(new Event('scroll'))
    expect(shell?.style.display).toBe('none')

    openPopover(anchor, () => {})
    window.dispatchEvent(new Event('resize'))
    expect(shell?.style.display).toBe('none')
  })

  it('stays while the user goes on in the panel, until a click elsewhere on the page', async () => {
    pinPopover()
    expect(isPopoverPinned()).toBe(false) // Nothing is open.
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openPopover(anchor, () => {})
    const shell = document
      .querySelector('[data-attentionx-popover]')
      ?.shadowRoot?.querySelector('.shell') as HTMLElement
    pinPopover()
    window.dispatchEvent(new Event('resize'))
    window.dispatchEvent(new Event('scroll'))
    expect(shell.style.display).toBe('block')
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(shell.style.display).toBe('none')
    // The next one is an ordinary one again.
    openPopover(anchor, () => {})
    expect(isPopoverPinned()).toBe(false)
    window.dispatchEvent(new Event('scroll'))
    expect(shell.style.display).toBe('none')
  })

  it('runs mount cleanup when closed', () => {
    const anchor = document.createElement('span')
    document.body.append(anchor)
    let cleaned = false

    openPopover(anchor, () => () => {
      cleaned = true
    })
    closePopover()
    expect(cleaned).toBe(true)
  })
})
