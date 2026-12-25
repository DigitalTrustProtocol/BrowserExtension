/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NOSTR_MARK_PATH } from '../../../shared/nostr-mark'
import { IdentityFace } from './PanelKind'

describe('IdentityFace', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    host = document.createElement('div')
    root = createRoot(host)
  })
  afterEach(() => act(() => root.unmount()))

  const markPath = () => host.querySelector('svg path')?.getAttribute('d')

  it('shows the generic Nostr picture for a key without a photo', () => {
    act(() =>
      root.render(<IdentityFace network="nostr" src={undefined} name="Ada" />),
    )
    expect(markPath()).toBe(NOSTR_MARK_PATH)
    expect(host.textContent).toBe('')
  })

  it('falls back to the Nostr picture when the photo fails to load', () => {
    act(() =>
      root.render(
        <IdentityFace network="nostr" src="https://a.test/a.jpg" name="Ada" />,
      ),
    )
    const img = host.querySelector('img')!
    expect(markPath()).toBeUndefined()
    act(() => {
      img.dispatchEvent(new Event('error'))
    })
    expect(markPath()).toBe(NOSTR_MARK_PATH)
  })

  it('keeps the initial for an X user without a photo', () => {
    act(() =>
      root.render(<IdentityFace network="x" src={undefined} name="Ada" />),
    )
    expect(markPath()).toBeUndefined()
    expect(host.textContent).toBe('A')
  })
})
