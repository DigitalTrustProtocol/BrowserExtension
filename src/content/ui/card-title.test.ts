/** @vitest-environment happy-dom */
import { describe, expect, it } from 'vitest'
import { capCardTitle, readPostDetails, readPostHeadline } from './card-title'

describe('capCardTitle', () => {
  it('leaves short titles alone', () => {
    expect(capCardTitle('Hello world')).toBe('Hello world')
  })

  it('ellipsizes long titles near a word boundary', () => {
    const long =
      'This is a fairly long post title that should not stretch the popup forever'
    const capped = capCardTitle(long, 40)
    expect(capped.endsWith('…')).toBe(true)
    expect(capped.length).toBeLessThanOrEqual(41)
    expect(capped.includes('  ')).toBe(false)
  })
})

describe('readPostHeadline', () => {
  it('uses the first words of tweet text', () => {
    const article = document.createElement('article')
    article.innerHTML = `<div data-testid="tweetText">One two three four five six seven eight nine ten</div>`
    expect(readPostHeadline(article, '123')).toBe(
      'One two three four five six seven eight',
    )
  })

  it('falls back to image alt when there is no text', () => {
    const article = document.createElement('article')
    article.innerHTML = `
      <div data-testid="UserAvatar-Container"><img alt="avatar" /></div>
      <div data-testid="tweetPhoto"><img alt="Sunset over the bay" /></div>
    `
    expect(readPostHeadline(article, '123')).toBe('Sunset over the bay')
  })

  it('falls back to a short post id when media has no name', () => {
    const article = document.createElement('article')
    article.innerHTML = `<div data-testid="tweetPhoto"><img alt="Image" /></div>`
    expect(readPostHeadline(article, '2080659774136291424')).toBe(
      '2080659774136…',
    )
  })
})

describe('readPostDetails', () => {
  const PHOTO = 'https://pbs.twimg.com/media/GabcDEF123?format=jpg'
  const newer = (body: string) => {
    const article = document.createElement('article')
    article.innerHTML = `
      <div><div data-anchor-to-hovered-child=""><a href="/mira"><img src="https://pbs.twimg.com/profile_images/1/a.jpg"></a>
        <span><a href="/mira"><div dir="auto">Mira</div></a></span><span><a href="/mira"><span dir="ltr">@mira</span></a></span></div>
        <a href="/mira/status/5"><time>3m</time></a></div>
      <div>${body}</div>
      <div><button><svg><use href="#icon-reply"></use></svg></button><button><svg><use href="#icon-heart"></use></svg></button><div dir="auto">12</div></div>`
    document.body.append(article)
    return article
  }

  it('reads the words of the newer page, which has no labels', () => {
    const quoted = `<div role="link"><svg data-testid="icon-lock"></svg><div dir="auto">Somebody else</div><img src="${PHOTO}x"></div>`
    const article = newer(
      `<div dir="auto"><span>First sentence. </span><img alt="🌊" src="https://abs.twimg.com/emoji/a.svg"><span>Second.</span></div><div dir="auto">A new paragraph</div>${quoted}<img src="${PHOTO}">`,
    )
    expect(readPostDetails(article)).toEqual({
      text: 'First sentence. 🌊Second.\nA new paragraph',
      media: [{ kind: 'photo', url: PHOTO }],
    })
    expect(readPostHeadline(article, '5')).toMatch(/^First sentence\./)
  })

  it('does not take the words or the picture of a quoted post, however its card is built', () => {
    for (const card of ['role="link"', 'data-href="/jo/status/7"', 'class="card"']) {
      const quoted = `<div ${card}><div><img src="https://pbs.twimg.com/profile_images/2/b.jpg"><time>2h</time></div><div dir="auto">A much longer text of somebody else</div><img src="${PHOTO}x"></div>`
      const { text, media, quoted: inside } = readPostDetails(newer(`<div dir="auto">Short</div>${quoted}`)) ?? {}
      expect([text, media]).toEqual(['Short', undefined])
      // A card without any sign of being one is left out, never taken for the post.
      const isCard = card !== 'class="card"'
      expect(inside?.text).toBe(isCard ? 'A much longer text of somebody else' : undefined)
      expect(inside?.postId).toBe(card.includes('status') ? '7' : undefined)
      expect(readPostDetails(newer(quoted))?.text).toBeUndefined()
    }
  })

  it('has no words when there are none', () => {
    expect(readPostDetails(newer(`<img src="${PHOTO}">`))).toEqual({ media: [{ kind: 'photo', url: PHOTO }] })
  })
})
