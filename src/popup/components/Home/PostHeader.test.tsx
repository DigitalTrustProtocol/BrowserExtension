/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@lib/i18n.js', () => ({
  t: (key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${Object.values(params).join(' ')}` : key,
}))

import PostHeader, { formatPostTime, type PostHeaderDisplay } from './PostHeader'

const POST = '2080659774136291424'
const PHOTO = 'https://pbs.twimg.com/media/GabcDEF123.jpg'
const author = { displayName: 'NASA', handle: 'nasa', authorTwitterId: '11348282' }

describe('PostHeader', () => {
  let host: HTMLDivElement
  let root: Root
  const onAuthor = vi.fn()
  const onQuoted = vi.fn()

  beforeEach(() => {
    host = document.createElement('div')
    root = createRoot(host)
    onAuthor.mockClear()
  })
  afterEach(() => act(() => root.unmount()))

  const show = (display: PostHeaderDisplay, more: { loading?: boolean; rating?: unknown } = {}) =>
    act(() =>
      root.render(
        <PostHeader
          postId={POST}
          display={display}
          loading={more.loading ?? false}
          rating={(more.rating ?? null) as never}
          authorTrust={{ resolution: 'distrusted' } as never}
          bar={null}
          onAuthor={onAuthor}
          onQuoted={onQuoted}
          onPath={() => {}}
          onGraph={() => {}}
        />,
      ),
    )
  const body = () => host.querySelector('a')!

  it('shows the post: author, text, picture, and whom it answers', () => {
    show({
      ...author,
      headline: 'We are go…',
      role: 'reply',
      details: { text: 'We are go for launch', media: [{ kind: 'video', url: PHOTO }], replyTo: 'esa' },
    })
    expect(host.querySelector('h2')).toBeNull()
    expect(host.querySelector('button')!.textContent).toContain('NASA')
    expect(host.querySelector('[data-tone="misleading"]')?.textContent).toBe('NASA')
    expect(body().textContent).toContain('panel.post.replyingTo @esa')
    expect(body().textContent).toContain('We are go for launch')
    expect(body().querySelector('img')?.getAttribute('src')).toBe(PHOTO)
    expect(body().getAttribute('href')).toBe(`https://x.com/i/web/status/${POST}`)
    expect(host.textContent).toContain('panel.post.notRated')
    act(() => host.querySelector('button')!.click())
    expect(onAuthor).toHaveBeenCalledWith('11348282')
  })

  it('has the first words when nothing more is known, and never the number', () => {
    show({ ...author, headline: 'We are go…' })
    expect(body().textContent).toContain('We are go…')
    show({ ...author, headline: `${POST.slice(0, 13)}…` })
    expect(host.textContent).not.toContain(POST.slice(0, 8))
    expect(host.textContent).toContain('panel.post.openOnX')
  })

  it('shows a quoted post as a card that opens it', () => {
    const quoted = { postId: '2080659774136291000', authorHandle: 'esa', authorTwitterId: '7', text: 'A comet' }
    show({
      ...author,
      role: 'quote',
      details: { text: 'Look', quoted },
      quotedAuthor: { displayName: 'ESA', handle: 'esa', trust: { resolution: 'trusted' } as never },
    })
    const card = host.querySelector<HTMLButtonElement>('[title="panel.post.openQuoted"]')!
    expect(card.textContent).toMatch(/ESA@esa · .*A comet/)
    expect(card.querySelector('[data-tone="trust"]')?.textContent).toBe('ESA')
    expect(body().textContent).toBe('Look')
    act(() => card.click())
    expect(onQuoted).toHaveBeenCalledWith(quoted)
    // Without its number there is nothing to open.
    show({ ...author, role: 'quote', details: { text: 'Look', quoted: { text: 'A comet' } } })
    expect(host.querySelector('[title="panel.post.openQuoted"]')).toBeNull()
    expect(host.textContent).toContain('A comet')
    // It is gone on X: only the word is left.
    show({ ...author, role: 'quote', details: { text: 'Look' } })
    expect(body().textContent).toContain('role.quote')
  })

  it('drops a picture that X no longer has', () => {
    show({ ...author, headline: 'Image', details: { media: [{ kind: 'photo', url: PHOTO }] } })
    // The label of a picture is not what the author wrote.
    expect(host.textContent).not.toContain('Image')
    act(() => void body().querySelector('img')!.dispatchEvent(new Event('error')))
    expect(body().querySelector('img')).toBeNull()
  })

  it('has the time today, and the year of an old post', () => {
    const now = new Date(2026, 11, 30, 18, 0).getTime()
    expect(formatPostTime(now - 3_600_000, now)).toMatch(/17/)
    expect(formatPostTime(new Date(2026, 10, 14).getTime(), now)).not.toContain('2026')
    expect(formatPostTime(new Date(2024, 10, 14).getTime(), now)).toContain('2024')
  })
})
