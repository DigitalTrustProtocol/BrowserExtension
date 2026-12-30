/** @vitest-environment happy-dom */
import { afterEach, describe, expect, it } from 'vitest'
import { pendingChrome } from './seen-posts'
import {
  ARTICLE_SELECTOR,
  applyIdentityObservations,
  AUTHOR_META_ATTR,
  classifyPage,
  ensureAuthorNameMetaMount,
  findAuthorAvatarAnchor,
  findAuthorNameRow,
  findAuthorVerifiedBadge,
  actionStarBeforeBookmark,
  findPostActionBar,
  placePostActionStar,
  identitiesByHandle,
  identitiesByPostId,
  parseArticle,
  placeAfterDisplayNameIcons,
  parseProfileHref,
  parseStatusHref,
  promotedByHandle,
  profileHandleFromPathname,
  rememberObservedHandle,
} from './scanner'

afterEach(() => {
  document.body.replaceChildren()
  window.history.replaceState({}, '', '/')
})

describe('parseStatusHref', () => {
  it('accepts relative and absolute status URLs', () => {
    expect(parseStatusHref('/elonmusk/status/2081627240777895998')).toEqual({
      handle: 'elonmusk',
      postId: '2081627240777895998',
    })
    expect(
      parseStatusHref(
        'https://x.com/elonmusk/status/2081627240777895998/photo/1',
      ),
    ).toEqual({
      handle: 'elonmusk',
      postId: '2081627240777895998',
    })
  })
})

describe('an ad', () => {
  const ad = (text: string, extra = '') => {
    const article = document.createElement('article')
    article.innerHTML = `
      <div data-testid="User-Name"><div><a href="/acme">Acme</a></div><div><a href="/acme">@acme</a></div></div>
      <div><span>Ad</span></div><div data-testid="tweetText">${text}</div>${extra}
      <div role="group"><button><svg><use href="#icon-reply"></use></svg></button><button><svg><use href="#icon-heart"></use></svg></button></div>`
    document.body.append(article)
    return article
  }
  const observe = (promoted: { postId: string; textKey: string; media?: string[] }[]) =>
    applyIdentityObservations([
      { twitterId: '77', handle: 'acme', observedAt: 1, sourceOperation: 'HomeTimeline', promoted },
    ])
  afterEach(() => promotedByHandle.clear())

  it('is found, and has its author and its own post', () => {
    observe([
      { postId: '501', textKey: 'buyourshoestoday' },
      { postId: '502', textKey: 'buyourhatsnow' },
    ])
    const article = ad('Buy our <b>hats</b>, now! 🎩')
    expect(article.matches(ARTICLE_SELECTOR)).toBe(true)
    expect(parseArticle(article)).toMatchObject({
      profileTarget: { handle: 'acme', twitterId: '77' },
      postTarget: { id: '502', handle: 'acme' },
    })
  })

  it('has no post when it is not certain which one', () => {
    observe([
      { postId: '501', textKey: 'buyourhatsnow' },
      { postId: '502', textKey: 'buyourhatsnow' },
    ])
    expect(parseArticle(ad('Buy our hats now'))).toEqual({
      profileTarget: expect.objectContaining({ handle: 'acme' }),
    })
    expect(parseArticle(ad('Something else'))?.postTarget).toBeUndefined()
  })

  it('is known by its picture when the text does not help', () => {
    observe([
      { postId: '501', textKey: 'shopnow', media: ['HatsPicture1'] },
      { postId: '502', textKey: 'shopnow', media: ['ShoesPicture'] },
    ])
    const picture = '<img src="https://pbs.twimg.com/card_img/77/ShoesPicture?format=jpg&name=small">'
    expect(parseArticle(ad('Shop now', picture))?.postTarget?.id).toBe('502')
    expect(parseArticle(ad('Shop now'))?.postTarget).toBeUndefined()
  })

  it('is found among all posts that were seen, if X marks its ads in a new way', () => {
    pendingChrome.set('601', { postId: '601', authorHandle: 'acme', details: { text: 'Buy our gloves shop.example' } })
    pendingChrome.set('602', { postId: '602', authorHandle: 'acme', details: { text: 'Something else' } })
    expect(parseArticle(ad('Something else, really'))?.postTarget?.id).toBe('602')
    // One post alone proves nothing here.
    pendingChrome.delete('602')
    expect(parseArticle(ad('Quite another text'))?.postTarget).toBeUndefined()
    pendingChrome.clear()
  })

  it('is the only one X sent of an account, even with a translated text', () => {
    observe([{ postId: '501', textKey: 'buyourhatsnow' }])
    expect(parseArticle(ad('Køb vores hatte nu'))?.postTarget?.id).toBe('501')
  })

  it('is not mistaken for the post it links to', () => {
    const link = '<a href="/other/status/9">other</a>'
    const parsed = parseArticle(ad('Look at this', link))
    expect(parsed?.profileTarget.handle).toBe('acme')
    expect(parsed?.postTarget).toBeUndefined()
    // A quoted post has a time and a link, but they are not those of the ad.
    const card = '<div role="link"><a href="/other/status/9"><time>2h</time></a></div>'
    expect(parseArticle(ad('Look at this', card))?.profileTarget.handle).toBe('acme')
    // Its own picture leads to its own post.
    const photo = '<a href="/acme/status/8/photo/1">photo</a>'
    expect(parseArticle(ad('Look at this', link + photo))?.postTarget?.id).toBe('8')
  })

  it('is not taken for the opened post when X has removed that one from the page', () => {
    window.history.replaceState({}, '', '/mira/status/100')
    observe([{ postId: '501', textKey: 'buyourhats' }])
    const article = ad('Buy our hats')
    expect(parseArticle(article)).toMatchObject({
      profileTarget: { handle: 'acme' },
      postTarget: { id: '501', handle: 'acme' },
    })
    promotedByHandle.clear()
    expect(parseArticle(article)?.postTarget).toBeUndefined()
  })
})

describe('parseProfileHref', () => {
  it('accepts profile paths and rejects reserved / status routes', () => {
    expect(parseProfileHref('/elonmusk')).toBe('elonmusk')
    expect(parseProfileHref('https://x.com/alice')).toBe('alice')
    expect(parseProfileHref('/home')).toBeUndefined()
    expect(parseProfileHref('/elonmusk/status/1')).toBeUndefined()
    expect(parseProfileHref('/elonmusk/with_replies')).toBeUndefined()
  })
})

describe('profileHandleFromPathname', () => {
  it('accepts profile roots and known tabs', () => {
    expect(profileHandleFromPathname('/nasa')).toBe('nasa')
    expect(profileHandleFromPathname('/nasa/with_replies')).toBe('nasa')
    expect(profileHandleFromPathname('/nasa/media')).toBe('nasa')
    expect(profileHandleFromPathname('/nasa/followers')).toBe('nasa')
  })

  it('rejects status URLs and reserved routes', () => {
    expect(profileHandleFromPathname('/nasa/status/123')).toBeUndefined()
    expect(profileHandleFromPathname('/home')).toBeUndefined()
    expect(profileHandleFromPathname('/i/bookmarks')).toBeUndefined()
    expect(profileHandleFromPathname('/nasa/lists')).toBeUndefined()
  })
})

describe('classifyPage', () => {
  function pageKind(path: string): string {
    window.history.replaceState({}, '', path)
    return classifyPage()
  }

  it('labels timeline, status, profile, and other routes', () => {
    expect(pageKind('/home')).toBe('timeline')
    expect(pageKind('/explore')).toBe('timeline')
    expect(pageKind('/notifications')).toBe('timeline')
    expect(pageKind('/search?q=test')).toBe('timeline')
    expect(pageKind('/i/bookmarks')).toBe('timeline')
    expect(pageKind('/i/history')).toBe('timeline')
    expect(pageKind('/i/lists/123')).toBe('timeline')
    expect(pageKind('/elonmusk/status/123')).toBe('status')
    expect(pageKind('/nasa')).toBe('profile')
    expect(pageKind('/nasa/with_replies')).toBe('profile')
    expect(pageKind('/nasa/media')).toBe('profile')
    expect(pageKind('/i/connect_people')).toBe('connect')
    expect(pageKind('/compose/post')).toBe('other')
    expect(pageKind('/i/communities/abc')).toBe('other')
  })
})

describe('parseArticle on status pages', () => {
  const post = (handle: string, id: string, text: string, more = '') => `
    <article><div data-testid="User-Name"><a href="/${handle}">${handle}</a><a href="/${handle}">@${handle}</a>
      ${id ? `<a href="/${handle}/status/${id}"><time>1m</time></a>` : ''}</div>
      <div data-testid="tweetText">${text}</div>${more}</article>`
  const open = (html: string) => {
    window.history.replaceState({}, '', '/jonas/status/99')
    document.body.innerHTML = html
    return [...document.querySelectorAll<HTMLElement>(ARTICLE_SELECTOR)].map((article) => {
      const parsed = parseArticle(article)
      return [parsed?.postTarget?.id, parsed?.postTarget?.handle, parsed?.profileTarget.handle]
    })
  }

  it('does not take the post that is answered for the one that is opened', () => {
    const page = post('mira', '77', 'The question') + post('jonas', '99', 'The answer') + post('zoe', '100', 'Thanks')
    expect(open(page)).toEqual([
      ['77', 'mira', 'mira'],
      ['99', 'jonas', 'jonas'],
      ['100', 'zoe', 'zoe'],
    ])
    // The opened one without a link of its own.
    const bare = post('mira', '77', 'The question') + post('jonas', '', 'The answer <a href="/mira/status/5">5</a>')
    expect(open(bare)).toEqual([
      ['77', 'mira', 'mira'],
      ['99', 'jonas', 'jonas'],
    ])
  })

  it('is not misled by a quoted post, or by a link to the opened one', () => {
    const card = '<div role="link"><a href="/mira/status/77"><time>2h</time></a></div>'
    // On its own page X writes the time below the card.
    const quoting = post('jonas', '', 'Look', `${card}<a href="/jonas/status/99"><time>7:02 PM</time></a>`)
    const linking = post('zoe', '100', 'See <a href="/jonas/status/99">this</a>')
    expect(open(quoting + linking)).toEqual([
      ['99', 'jonas', 'jonas'],
      ['100', 'zoe', 'zoe'],
    ])
  })

  it('uses the page URL for the focused primary article without a self link', () => {
    window.history.replaceState(
      {},
      '',
      '/elonmusk/status/2081627240777895998',
    )

    const article = document.createElement('article')
    article.dataset.testid = 'tweet'
    article.innerHTML = `
      <div data-testid="User-Name">
        <a href="/elonmusk">Elon Musk</a>
        <a href="/elonmusk">@elonmusk</a>
      </div>
      <a href="https://x.com/cb_doge/status/2081600000000000000">parent</a>
      <div role="group"><button data-testid="bookmark"></button></div>
    `
    document.body.append(article)

    expect(document.querySelector(ARTICLE_SELECTOR)).toBe(article)
    expect(parseArticle(article)?.postTarget).toMatchObject({
      id: '2081627240777895998',
      handle: 'elonmusk',
    })
  })

  it('still parses replies below the focused post from their own links', () => {
    window.history.replaceState(
      {},
      '',
      '/elonmusk/status/2081627240777895998',
    )

    const primary = document.createElement('article')
    primary.dataset.testid = 'tweet'
    primary.innerHTML = `<div data-testid="User-Name"><a href="/elonmusk">Elon</a></div>`
    const reply = document.createElement('article')
    reply.dataset.testid = 'tweet'
    reply.innerHTML = `
      <div data-testid="User-Name"><a href="/alice">Alice</a></div>
      <a href="/alice/status/999">permalink</a>
    `
    document.body.append(primary, reply)

    expect(parseArticle(reply)?.postTarget).toMatchObject({
      id: '999',
      handle: 'alice',
    })
  })

  it('uses a hoisted first-article context instead of querying per article', () => {
    window.history.replaceState(
      {},
      '',
      '/elonmusk/status/2081627240777895998',
    )

    const primary = document.createElement('article')
    primary.dataset.testid = 'tweet'
    primary.innerHTML = `
      <div data-testid="User-Name"><a href="/elonmusk">Elon Musk</a></div>
      <a href="https://x.com/cb_doge/status/2081600000000000000">parent</a>
    `
    const reply = document.createElement('article')
    reply.dataset.testid = 'tweet'
    reply.innerHTML = `
      <div data-testid="User-Name"><a href="/alice">Alice</a></div>
      <a href="/alice/status/999">permalink</a>
    `
    document.body.append(primary, reply)

    // Correct context: the focused article resolves from the page URL.
    expect(
      parseArticle(primary, { openedArticle: primary })?.postTarget,
    ).toMatchObject({ id: '2081627240777895998', handle: 'elonmusk' })
    expect(parseArticle(reply, { openedArticle: primary })?.postTarget).toMatchObject({
      id: '999',
      handle: 'alice',
    })

    // A wrong context proves the hint is authoritative (no fallback query):
    // the focused article is no longer primary and falls to its parent link.
    expect(parseArticle(primary, { openedArticle: reply })?.postTarget?.id).toBe(
      '2081600000000000000',
    )
  })
})

describe('structure-independent author anchors', () => {
  it('finds the name row from profile links without User-Name testids', () => {
    const article = document.createElement('article')
    article.dataset.testid = 'tweet'
    article.innerHTML = `
      <div class="header-whatever">
        <a href="/alice"><img alt="Alice" width="40" height="40" /></a>
        <div class="name-cluster">
          <a href="/alice">Alice</a>
          <svg aria-label="Verified account"></svg>
          <a href="/alice">@alice</a>
        </div>
        <button aria-label="Grok actions"></button>
        <button data-testid="caret" aria-label="More"></button>
      </div>
      <a href="/alice/status/123">permalink</a>
      <div role="group">
        <button aria-label="Reply"></button>
        <button aria-label="Bookmark"></button>
      </div>
    `
    document.body.append(article)

    const row = findAuthorNameRow(article)
    expect(row?.textContent).toContain('Alice')
    expect(row?.textContent).toContain('@alice')
    expect(findAuthorVerifiedBadge(article)?.getAttribute('aria-label')).toBe(
      'Verified account',
    )

    const authorMeta = ensureAuthorNameMetaMount(article)
    expect(authorMeta?.getAttribute(AUTHOR_META_ATTR)).toBe('true')
    expect(row?.lastElementChild).toBe(authorMeta)

    const avatar = findAuthorAvatarAnchor(article)
    expect(avatar?.querySelector('img')).toBeTruthy()

    expect(findPostActionBar(article)).toBe(
      article.querySelector('[role="group"]'),
    )

    const wrapped = document.createElement('article')
    wrapped.innerHTML = `
      <div role="group">
        <div><button data-testid="reply"></button></div>
        <div><button data-testid="bookmark"></button></div>
        <div><button data-testid="share"></button></div>
      </div>
    `
    document.body.append(wrapped)
    const star = document.createElement('span')
    expect(placePostActionStar(wrapped, star)).toBe(true)
    const wrappedBar = wrapped.querySelector('[role="group"]')
    const bookmarkSlot = wrapped.querySelector('[data-testid="bookmark"]')?.parentElement
    expect(star.parentElement).toBe(wrappedBar)
    expect(star.nextElementSibling).toBe(bookmarkSlot)
    expect(bookmarkSlot?.contains(star)).toBe(false)
    expect(placePostActionStar(wrapped, star)).toBe(true)
    expect(star.nextElementSibling).toBe(bookmarkSlot)

    expect(parseArticle(article)?.postTarget).toMatchObject({
      id: '123',
      handle: 'alice',
    })
  })

  it('mounts on a timeline article that has no tweet testid', () => {
    const article = document.createElement('article')
    article.innerHTML = `
      <div>
        <a href="/elonmusk">Elon Musk</a>
        <a href="/elonmusk">@elonmusk</a>
        <a href="/elonmusk/status/2125462322483503370">8h</a>
        <button aria-label="More"></button>
      </div>
      <article>
        <a href="/lacey">Lacey</a>
        <a href="/lacey">@lacey</a>
        <a href="/LaceyPresley/status/2125305701794721985">quote</a>
        <div role="group">
          <button aria-label="Reply"></button>
          <div><button aria-label="Bookmark"></button></div>
        </div>
      </article>
      <div role="group" aria-label="1272 replies, 2609 reposts, 20100 likes">
        <div><a aria-label="1272 Replies. Reply" href="/compose/post"></a></div>
        <div><button aria-label="2609 reposts. Repost"></button></div>
        <div><button aria-label="20100 Likes. Like"></button></div>
        <div><button aria-label="Bookmark"></button></div>
        <div><button aria-label="Share"></button></div>
      </div>
    `
    document.body.append(article)

    expect(document.querySelector(ARTICLE_SELECTOR)).toBe(article)
    expect(parseArticle(article)?.postTarget).toMatchObject({
      id: '2125462322483503370',
      handle: 'elonmusk',
    })
    const row = findAuthorNameRow(article)
    expect(row?.textContent).toContain('Elon Musk')
    expect(row?.textContent).not.toContain('Lacey')
    const bookmark = [...article.querySelectorAll('button[aria-label="Bookmark"]')].find(
      (el) => el.closest('article') === article,
    )
    expect(findPostActionBar(article)).toBe(bookmark?.closest('[role="group"]'))
    const star = document.createElement('span')
    expect(placePostActionStar(article, star)).toBe(true)
    expect(star.nextElementSibling?.contains(bookmark ?? null)).toBe(true)
    expect(bookmark?.closest('article')).toBe(article)
  })

  it('prefers UserAvatar testids for the overlay anchor', () => {
    const article = document.createElement('article')
    article.dataset.testid = 'tweet'
    article.innerHTML = `
      <div data-testid="UserAvatar-Container"><img alt="x" /></div>
      <div data-testid="User-Name"><a href="/bob">Bob</a></div>
    `
    document.body.append(article)
    expect(findAuthorAvatarAnchor(article)?.dataset.testid).toBe(
      'UserAvatar-Container',
    )
  })

  it('appends the author meta mount as the last User-Name child', () => {
    const article = document.createElement('article')
    article.dataset.testid = 'tweet'
    article.innerHTML = `
      <div class="tweet-header">
        <div class="name-column">
          <div class="name-wrap">
            <div data-testid="User-Name">
              <a href="/alice">Alice</a>
              <a href="/alice">@alice</a>
              <a href="/alice/status/1"><time datetime="2026-07-31">2h</time></a>
            </div>
          </div>
        </div>
        <div class="trailing">
          <button aria-label="Grok actions"></button>
          <button data-testid="caret" aria-label="More"></button>
        </div>
      </div>
    `
    document.body.append(article)

    const name = article.querySelector('[data-testid="User-Name"]')
    const meta = ensureAuthorNameMetaMount(article)
    expect(meta?.tagName).toBe('DIV')
    expect(meta?.getAttribute(AUTHOR_META_ATTR)).toBe('true')
    expect(name?.lastElementChild).toBe(meta)
    expect(meta?.parentElement).toBe(name)
  })

  it('keeps the score beside the name on an opened post, away from the menu', () => {
    document.body.innerHTML = `
      <article><div>
        <div data-anchor-to-hovered-child=""><a href="/nasa">NASA</a> <a href="/nasa">@nasa</a></div>
        <div><button aria-label="More"></button></div>
      </div></article>`
    const mount = ensureAuthorNameMetaMount(document.querySelector('article')!)
    expect(mount?.style.marginInlineEnd).toBe('auto')
  })

  it('finds the badge when X runs in another language', () => {
    document.body.innerHTML = `
      <article><div data-testid="User-Name">
        <a href="/nasa">NASA</a>
        <svg aria-label="Verificeret konto"><use href="#icon-verified-government-color"></use></svg>
        <a href="/nasa">@nasa</a>
      </div></article>`
    expect(
      findAuthorVerifiedBadge(document.querySelector('article')!),
    ).toBeDefined()
  })

  it('mounts outside the area that opens the X user card', () => {
    const article = document.createElement('article')
    article.innerHTML = `
      <div data-row="">
        <div data-anchor-to-hovered-child="">
          <div><a href="/starlink"><img alt="" src="about:blank"></a></div>
          <div id="x-author"><span><a href="/starlink">Starlink</a></span><span><a href="/starlink">@Starlink</a></span></div>
        </div>
        <span data-time=""><a href="/starlink/status/2081627240777895998">1h</a></span>
      </div>
    `
    document.body.append(article)
    const area = article.querySelector('[data-anchor-to-hovered-child]')!
    const meta = ensureAuthorNameMetaMount(article)
    expect(area.contains(meta!)).toBe(false)
    expect(area.nextElementSibling).toBe(meta)
    expect(meta?.nextElementSibling?.hasAttribute('data-time')).toBe(true)
    expect(ensureAuthorNameMetaMount(article)).toBe(meta)
    expect(article.querySelectorAll(`[${AUTHOR_META_ATTR}]`)).toHaveLength(1)
  })

  it('mounts on the first inner row when User-Name is a column', () => {
    const article = document.createElement('article')
    article.dataset.testid = 'tweet'
    article.innerHTML = `
      <div data-testid="User-Name" style="display:flex;flex-direction:column">
        <div style="display:flex;flex-direction:row" data-name-row="true">
          <a href="/starlink">Starlink</a>
        </div>
        <div style="display:flex;flex-direction:row">
          <a href="/starlink">@Starlink</a>
        </div>
      </div>
    `
    document.body.append(article)

    const name = article.querySelector('[data-testid="User-Name"]')
    const firstRow = article.querySelector<HTMLElement>('[data-name-row]')
    const meta = ensureAuthorNameMetaMount(article)
    expect(meta?.parentElement).toBe(firstRow)
    expect(firstRow?.lastElementChild).toBe(meta)
    expect(name?.lastElementChild).not.toBe(meta)
  })
})

describe('rememberObservedHandle', () => {
  afterEach(() => {
    identitiesByHandle.clear()
  })

  it('records a public handle→twitterId mapping when the map is empty', () => {
    expect(rememberObservedHandle('Starlink', '593711570')).toBe(true)
    expect(identitiesByHandle.get('starlink')?.twitterId).toBe('593711570')
  })

  it('does not overwrite an existing page-world observation', () => {
    identitiesByHandle.set('starlink', {
      twitterId: '1',
      handle: 'starlink',
      observedAt: 1,
    })
    expect(rememberObservedHandle('Starlink', '593711570')).toBe(false)
    expect(identitiesByHandle.get('starlink')?.twitterId).toBe('1')
  })

  it('rejects handle-shaped follow ids', () => {
    expect(rememberObservedHandle('alice', 'alice')).toBe(false)
    expect(identitiesByHandle.size).toBe(0)
  })
})

describe('applyIdentityObservations', () => {
  afterEach(() => {
    identitiesByHandle.clear()
    identitiesByPostId.clear()
  })

  it('drops the oldest identities instead of growing for the whole session', () => {
    for (let index = 0; index < 5_010; index += 1) {
      applyIdentityObservations([
        {
          twitterId: String(index + 1),
          handle: `user_${index}`,
          observedAt: 1,
          sourceOperation: 'HomeTimeline',
          postIds: [String(index + 1)],
        },
      ])
    }
    expect(identitiesByHandle.size).toBe(5_000)
    expect(identitiesByPostId.size).toBe(5_000)
    expect(identitiesByHandle.has('user_9')).toBe(false)
    expect(identitiesByHandle.has('user_5009')).toBe(true)
  })
})

describe('placeAfterDisplayNameIcons', () => {
  it('places UserHero chrome on the unlinked profile name line after verified icons', () => {
    document.body.innerHTML = `
      <main role="main">
        <div data-testid="UserName">
          <div class="name-column">
            <span class="name-line">
              <span>NASA</span>
              <span class="badge">
                <button type="button" aria-label="Provides details about verified accounts.">
                  <svg data-testid="icon-verified" aria-label="Verified account"></svg>
                </button>
              </span>
            </span>
            <span>@NASA</span>
          </div>
        </div>
      </main>
    `
    const scope = document.querySelector<HTMLElement>('[data-testid="UserName"]')
    expect(scope).toBeTruthy()
    const host = document.createElement('span')
    host.setAttribute('data-attentionx-profile-score', 'true')
    placeAfterDisplayNameIcons(scope!, host)

    const nameLine = document.querySelector('.name-line')
    expect(host.parentElement).toBe(nameLine)
    expect(nameLine?.lastElementChild).toBe(host)
    expect(scope?.lastElementChild?.className).toBe('name-column')
  })

  it('places chrome on the name line when the profile has no verified badge', () => {
    document.body.innerHTML = `
      <main role="main">
        <div data-testid="UserName" style="display:flex;flex-direction:row">
          <div class="name-column">
            <div class="name-line" style="display:flex;flex-direction:row">
              <span><span>Alice</span></span>
            </div>
            <span>@alice</span>
          </div>
        </div>
      </main>
    `
    const scope = document.querySelector<HTMLElement>('[data-testid="UserName"]')
    const host = document.createElement('span')
    host.setAttribute('data-attentionx-profile-chip', 'true')
    placeAfterDisplayNameIcons(scope!, host)

    expect(host.closest('.name-line')).toBeTruthy()
    expect(host.closest('.name-column')).toBeTruthy()
    expect(scope?.contains(host)).toBe(true)
    expect(scope?.lastElementChild).not.toBe(host)
  })
})

describe('rating star in the action row of X posts', () => {
  const VIDEO = `
    <div role="group" aria-label="Video">
      <video></video>
      <button aria-label="Play"><svg><use href="#icon-play"></use></svg></button>
      <div role="group" aria-label="Seek slider"><button aria-label="Seek"></button></div>
    </div>`

  /** The row as X draws it. `labels` are in the language of the page. */
  function row(options: { counts?: boolean; labels?: string[] } = {}): string {
    const [reply, repost, like, bookmark, share] = options.labels ?? [
      '0 Replies. Reply',
      '0 reposts. Repost',
      '0 Likes. Like',
      'Bookmark',
      'Share',
    ]
    const role = options.counts ? 'role="group" aria-label="3 replies"' : ''
    const button = (label: string | undefined, icon: string) =>
      `<button aria-label="${label}"><span><svg><use href="#icon-${icon}"></use></svg></span></button>`
    return `<div data-row ${role}>
      <div>${button(reply, 'reply')}</div>
      <div>${button(repost, 'repost')}</div>
      <div>${button(like, 'heart')}</div>
      <div data-end>
        <button aria-label="Explain this post"></button>
        <div><span>${button(bookmark, 'bookmark')}</span></div>
        ${button(share, 'share-ios')}
      </div>
    </div>`
  }

  function post(html: string): HTMLElement {
    const article = document.createElement('article')
    article.innerHTML = html
    document.body.append(article)
    return article
  }

  function expectStarInRow(article: HTMLElement): void {
    const star = document.createElement('span')
    expect(placePostActionStar(article, star)).toBe(true)
    const own = [...article.querySelectorAll('[data-row]')].find(
      (el) => el.closest('article') === article,
    )
    expect(star.parentElement).toBe(own)
    expect(star.nextElementSibling).toBe(own?.querySelector('[data-end]'))
    expect(actionStarBeforeBookmark(star)).toBe(true)
  }

  it('finds the row of a post without any count, which has no role', () => {
    expectStarInRow(post(row()))
  })

  it('does not take the video player for the row', () => {
    expectStarInRow(post(VIDEO + row({ counts: true })))
  })

  it('finds the row of a video post without any count', () => {
    expectStarInRow(post(VIDEO + row()))
  })

  it('ignores a quoted video, nested as an article or as a plain card', () => {
    expectStarInRow(
      post(`<article>${VIDEO}${row({ counts: true })}</article>${row()}`),
    )
    expectStarInRow(post(`<div role="link">${VIDEO}</div>${row({ counts: true })}`))
  })

  it('finds the row of an opened post, where Reply is a link and Bookmark has a count', () => {
    expectStarInRow(
      post(`${VIDEO}<div data-row role="group" aria-label="12 replies, 3 likes">
        <div><a href="/compose/post" aria-label="12 Replies. Reply"></a></div>
        <div><button aria-label="3 Likes. Like"></button></div>
        <div data-end><button aria-label="4 Bookmarks. Bookmark"></button></div>
      </div>`),
    )
  })

  it('works in another language of X', () => {
    expectStarInRow(
      post(
        VIDEO +
          row({
            labels: ['0 svar. Svar', '0 reposts', '0 Synes godt om', 'Gem', 'Del'],
          }),
      ),
    )
  })

  it('uses the row of a post that has no bookmark button', () => {
    const article = post(`${VIDEO}<div data-row>
      <div><button data-testid="reply"></button></div>
      <div><button data-testid="like"></button></div>
    </div>`)
    const star = document.createElement('span')
    expect(placePostActionStar(article, star)).toBe(true)
    expect(star.parentElement).toBe(article.querySelector('[data-row]'))
  })

  it('mounts nothing in a video card that has no action row', () => {
    const star = document.createElement('span')
    expect(placePostActionStar(post(VIDEO), star)).toBe(false)
    expect(star.isConnected).toBe(false)
  })
})
