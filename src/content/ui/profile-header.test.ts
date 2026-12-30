/** @vitest-environment happy-dom */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { identitiesByHandle } from '../scanner'
import { trustDescriptor } from '../trust-helpers'
import { descriptorKey, trustStore } from '../trust-store'
import { profileTargetForHandle } from './profile-target'
import { ProfileHeaderAugmentor } from './profile-header'

const NASA_FIXTURE = `
  <main role="main">
    <div data-testid="UserName">
      <a href="/NASA">
        <div class="name-line">
          <div class="name-text"><span><span>NASA</span></span></div>
          <div class="badge">
            <svg data-testid="icon-verified" aria-label="Verified account"></svg>
          </div>
        </div>
      </a>
      <a href="/NASA">@NASA</a>
    </div>
    <div data-testid="userActions">
      <button data-testid="11348282-follow">Follow</button>
    </div>
  </main>
`

afterEach(() => {
  document.body.replaceChildren()
  window.history.replaceState({}, '', '/')
  identitiesByHandle.clear()
  vi.restoreAllMocks()
})

describe('ProfileHeaderAugmentor', () => {
  it('places score and chip last on the name line after verified icons', () => {
    window.history.replaceState({}, '', '/NASA')
    document.body.innerHTML = `
      <main role="main">
        <div data-testid="UserName">
          <a href="/NASA">
            <div class="name-line">
              <div class="name-text"><span><span>NASA</span></span></div>
              <div class="badge">
                <svg data-testid="icon-verified" aria-label="Verified account"></svg>
              </div>
            </div>
          </a>
          <a href="/NASA">@NASA</a>
        </div>
        <div data-testid="userActions">
          <button data-testid="11348282-follow">Follow</button>
        </div>
      </main>
    `

    const augmentor = new ProfileHeaderAugmentor()
    augmentor.start({
      chip: true,
      ambient: true,
      detailText: true,
      detailDegree: true,
    })

    const line = document.querySelector('.name-line')
    const kids = [...(line?.children ?? [])]
    expect(kids[0]?.className).toBe('name-text')
    expect(kids[1]?.className).toBe('badge')
    expect(kids[2]?.hasAttribute('data-attentionx-profile-score')).toBe(true)
    expect(kids[3]?.hasAttribute('data-attentionx-profile-chip')).toBe(true)
    expect(
      document.querySelector(
        '[data-testid="userActions"] [data-attentionx-profile-chip]',
      ),
    ).toBeNull()

    augmentor.stop()
  })

  it('places score and chip on the name line when UserName has no profile <a>', () => {
    window.history.replaceState({}, '', '/NASA')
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
        <div data-testid="userActions">
          <button data-testid="11348282-follow">Follow</button>
        </div>
      </main>
    `

    const augmentor = new ProfileHeaderAugmentor()
    augmentor.start({
      chip: true,
      ambient: true,
      detailText: true,
      detailDegree: true,
    })

    const line = document.querySelector('.name-line')
    const kids = [...(line?.children ?? [])]
    expect(kids[0]?.textContent).toBe('NASA')
    expect(kids[1]?.className).toBe('badge')
    expect(kids[2]?.hasAttribute('data-attentionx-profile-score')).toBe(true)
    expect(kids[3]?.hasAttribute('data-attentionx-profile-chip')).toBe(true)
    expect(
      document.querySelector('[data-testid="UserName"]')?.lastElementChild
        ?.className,
    ).toBe('name-column')

    augmentor.stop()
  })

  it('keeps one trust subscription across repeat syncs for the same handle', () => {
    window.history.replaceState({}, '', '/NASA')
    document.body.innerHTML = NASA_FIXTURE
    identitiesByHandle.set('nasa', {
      twitterId: '11348282',
      handle: 'nasa',
      observedAt: 1,
    })
    identitiesByHandle.set('elonmusk', {
      twitterId: '44196397',
      handle: 'elonmusk',
      observedAt: 1,
    })

    const subscribeSpy = vi.spyOn(trustStore, 'subscribe')
    const augmentor = new ProfileHeaderAugmentor()
    augmentor.start({
      chip: true,
      ambient: true,
      detailText: true,
      detailDegree: true,
    })
    expect(subscribeSpy).toHaveBeenCalledTimes(1)

    augmentor.sync()
    augmentor.sync()
    expect(subscribeSpy).toHaveBeenCalledTimes(1)

    // A handle change re-watches.
    window.history.replaceState({}, '', '/elonmusk')
    augmentor.sync()
    expect(subscribeSpy).toHaveBeenCalledTimes(2)

    augmentor.stop()
  })

  it('writes nothing to the page while the page itself does not change', () => {
    window.history.replaceState({}, '', '/NASA')
    document.body.innerHTML = NASA_FIXTURE
    const augmentor = new ProfileHeaderAugmentor()
    augmentor.start()

    const observer = new MutationObserver(() => {})
    observer.observe(document.documentElement, { childList: true, subtree: true })
    augmentor.sync()
    augmentor.sync()
    expect(observer.takeRecords()).toHaveLength(0)

    // A badge that arrives late still ends up before score and chip.
    const line = document.querySelector('.name-line')!
    const badge = document.createElement('div')
    badge.className = 'late-badge'
    line.append(badge)
    augmentor.sync()
    expect([...line.children].map((el) => el.className)).toEqual([
      'name-text',
      'badge',
      'late-badge',
      '',
      '',
    ])
    observer.takeRecords()
    augmentor.sync()
    expect(observer.takeRecords()).toHaveLength(0)

    observer.disconnect()
    augmentor.stop()
  })

  it('does no lookups on a page that is not a profile', () => {
    window.history.replaceState({}, '', '/home')
    document.body.innerHTML = NASA_FIXTURE
    const augmentor = new ProfileHeaderAugmentor()
    const query = vi.spyOn(document, 'querySelector')
    const queryAll = vi.spyOn(document, 'querySelectorAll')
    augmentor.start()
    augmentor.sync()
    augmentor.sync()
    expect(query).not.toHaveBeenCalled()
    expect(queryAll).not.toHaveBeenCalled()
    augmentor.stop()
  })

  it('mounts in the header of X’s newer layout and never in the left menu', () => {
    window.history.replaceState({}, '', '/NASA')
    document.body.innerHTML = `
      <nav aria-label="Primary">
        <a href="/home" aria-label="Home"><span>Home</span></a>
        <a href="/NASA" aria-label="Profile"><span>Profile</span></a>
      </nav>
    `
    const augmentor = new ProfileHeaderAugmentor()
    augmentor.start()
    expect(document.querySelector('[data-attentionx-profile-chip]')).toBeNull()

    document.body.insertAdjacentHTML(
      'beforeend',
      `<main>
        <div class="column">
          <span class="name-line">
            <h1 dir="auto">NASA</h1>
            <div class="badges"><span role="button"><svg aria-label="Verificeret konto"></svg></span></div>
          </span>
          <span><span dir="ltr">@NASA</span></span>
        </div>
        <article><a href="/NASA">NASA</a><a href="/NASA">@NASA</a></article>
      </main>`,
    )
    // No header drawn yet: a post or a user row by NASA is not the header.
    const column = document.querySelector('.column')!
    column.remove()
    document.querySelector('main')!.insertAdjacentHTML(
      'beforeend',
      '<div role="link" data-href="/x"><a href="/NASA" aria-label="NASA"></a></div>',
    )
    augmentor.sync()
    expect(document.querySelector('[data-attentionx-profile-chip]')).toBeNull()
    document.querySelector('main')!.prepend(column)
    augmentor.sync()
    const line = document.querySelector('.name-line')!
    expect(line.children[2]?.hasAttribute('data-attentionx-profile-score')).toBe(true)
    expect(line.children[3]?.hasAttribute('data-attentionx-profile-chip')).toBe(true)
    expect(document.querySelectorAll('[data-attentionx-profile-chip]')).toHaveLength(1)

    const observer = new MutationObserver(() => {})
    observer.observe(document.documentElement, { childList: true, subtree: true })
    augmentor.sync()
    expect(observer.takeRecords()).toHaveLength(0)
    observer.disconnect()
    augmentor.stop()
  })

  const header = (handle: string) =>
    `<div data-testid="UserName" id="${handle}"><div><span><span>Name</span></span></div><div><span>@${handle}</span></div></div>`

  function distrust(handle: string, twitterId: string): void {
    identitiesByHandle.set(handle, { handle, twitterId, observedAt: 1 })
    const descriptor = trustDescriptor(profileTargetForHandle(handle))!
    trustStore.seed([{
      key: descriptorKey(descriptor),
      descriptor,
      result: { ...descriptor, resolution: 'distrusted', distrust: 1, trust: 0, degree: 1, connected: true, statements: [] },
    } as never])
  }

  const scoreText = () =>
    document.querySelector('[data-attentionx-profile-score] [data-attentionx-score]')
      ?.shadowRoot?.querySelector('.score')?.textContent

  it('shows the answer again after X has redrawn the header', () => {
    distrust('bob', '2')
    window.history.replaceState({}, '', '/bob')
    document.body.innerHTML = `<main>${header('bob')}</main>`
    const augmentor = new ProfileHeaderAugmentor()
    augmentor.start()
    const before = scoreText()
    expect(before).toBeTruthy()

    document.querySelector('main')!.innerHTML = header('bob')
    augmentor.sync()
    expect(scoreText()).toBe(before)
    expect(document.getElementById('bob')!.dataset.attentionxProfileTone).toBe('misleading')
    augmentor.stop()
  })

  it('waits for the header of the next person when only the address has changed', () => {
    distrust('bob', '2')
    window.history.replaceState({}, '', '/bobby')
    document.body.innerHTML = `<main>${header('bobby')}</main>`
    const augmentor = new ProfileHeaderAugmentor()
    augmentor.start()
    expect(document.querySelector('[data-attentionx-profile-chip]')).not.toBeNull()

    window.history.replaceState({}, '', '/bob')
    augmentor.sync()
    expect(document.querySelector('[data-attentionx-profile-chip]')).toBeNull()
    expect(document.getElementById('bobby')!.dataset.attentionxProfileTone).toBeUndefined()

    document.querySelector('main')!.innerHTML = header('bob')
    augmentor.sync()
    expect(scoreText()).toBeTruthy()
    expect(document.getElementById('bob')!.dataset.attentionxProfileTone).toBe('misleading')
    augmentor.stop()
  })

  it('underlines a redrawn header also when only the underline is on', () => {
    identitiesByHandle.set('bob', { handle: 'bob', twitterId: '2', observedAt: 1 })
    const descriptor = trustDescriptor(profileTargetForHandle('bob'))!
    trustStore.seed([{
      key: descriptorKey(descriptor),
      descriptor,
      result: { ...descriptor, resolution: 'distrusted', distrust: 1, trust: 0, degree: 1, connected: true, statements: [] },
    } as never])
    window.history.replaceState({}, '', '/bob')
    const header = `<main><div data-testid="UserName"><div><span>Bob</span></div><div><span>@bob</span></div></div></main>`
    const tone = () =>
      document.querySelector<HTMLElement>('[data-testid="UserName"]')!.dataset.attentionxProfileTone
    document.body.innerHTML = header
    const augmentor = new ProfileHeaderAugmentor()
    augmentor.start({ chip: false, ambient: true, detailText: false, detailDegree: false })
    expect(tone()).toBe('misleading')
    document.body.innerHTML = header
    augmentor.sync()
    expect(tone()).toBe('misleading')
    augmentor.stop()
  })
})
