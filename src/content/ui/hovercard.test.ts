/** @vitest-environment happy-dom */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { trustSubjectRole, type TrustQueryResult } from '../../graph'
import { resetContentI18nForTests } from '../i18n'
import { identitiesByHandle } from '../scanner'
import { trustDescriptor } from '../trust-helpers'
import { descriptorKey, trustStore } from '../trust-store'
import { HoverCardAugmentor } from './hovercard'
import { profileTargetForHandle } from './profile-target'

beforeAll(() => {
  resetContentI18nForTests()
})

function buildHoverCard(options: {
  handle: string
  twitterId?: string
}): HTMLElement {
  const card = document.createElement('div')
  card.dataset.testid = 'HoverCard'
  const followTestId = options.twitterId
    ? `${options.twitterId}-follow`
    : `${options.handle}-follow`
  card.innerHTML = `
    <div>
      <a href="/${options.handle}">${options.handle}</a>
      <button data-testid="${followTestId}">Follow</button>
    </div>
  `
  document.body.append(card)
  return card
}

function trustUserButton(card: HTMLElement): HTMLButtonElement | null {
  return card.querySelector<HTMLButtonElement>(
    '[data-attentionx-hovercard] .ax-open-dialog',
  )
}

function seedUserTrust(
  twitterId: string,
  handle: string,
  overrides: Partial<TrustQueryResult>,
): void {
  const target = profileTargetForHandle(handle, twitterId)
  const descriptor = trustDescriptor(target)
  if (!descriptor) throw new Error('expected descriptor')
  const result: TrustQueryResult = {
    subject: descriptor.subject,
    subjectRole: trustSubjectRole(descriptor.subject),
    context: descriptor.context ?? '',
    resolution: 'none',
    trust: 0,
    distrust: 0,
    trustValue: 0,
    degree: 0,
    connected: false,
    statements: [],
    paths: [],
    truncated: false,
    computedAt: 0,
    sourceEventIds: [],
    graphVersion: 1,
    followTrustRed: 25,
    followTrustThreshold: 75,
    ...overrides,
  }
  trustStore.seed([
    { key: descriptorKey(descriptor), descriptor, result },
  ])
}

afterEach(() => {
  document.body.replaceChildren()
  identitiesByHandle.clear()
  trustStore.invalidateAll()
  resetContentI18nForTests()
})

describe('HoverCardAugmentor', () => {
  it('enables the trust button from the HoverCard Follow id', () => {
    const card = buildHoverCard({ handle: 'newbie', twitterId: '424242' })
    const augmentor = new HoverCardAugmentor()
    augmentor.start()

    const button = trustUserButton(card)
    expect(button).toBeTruthy()
    expect(button?.disabled).toBe(false)
    expect(button?.textContent).toBe('Trust or distrust…')
    expect(identitiesByHandle.get('newbie')?.twitterId).toBe('424242')

    augmentor.stop()
  })

  it('keeps the trust button disabled until a numeric id is known', () => {
    const card = buildHoverCard({ handle: 'newbie' })
    const augmentor = new HoverCardAugmentor()
    augmentor.start()

    expect(trustUserButton(card)?.disabled).toBe(true)

    augmentor.stop()
  })

  it('enables the trust button from a prior handle observation (timeline)', () => {
    identitiesByHandle.set('nasa', {
      twitterId: '11348282',
      handle: 'nasa',
      observedAt: 1,
    })
    const card = buildHoverCard({ handle: 'nasa' })
    const augmentor = new HoverCardAugmentor()
    augmentor.start()

    expect(trustUserButton(card)?.disabled).toBe(false)

    augmentor.stop()
  })

  it('enables the trust button when the Follow id is inserted later', async () => {
    const card = buildHoverCard({ handle: 'newbie' })
    const augmentor = new HoverCardAugmentor()
    augmentor.start()
    expect(trustUserButton(card)?.disabled).toBe(true)

    const follow = card.querySelector('button')
    expect(follow).toBeTruthy()
    follow!.setAttribute('data-testid', '424242-follow')
    card.append(document.createElement('span'))

    await vi.waitFor(() => {
      expect(trustUserButton(card)?.disabled).toBe(false)
    })

    augmentor.stop()
  })

  it('enables the trust button from a HoverCard Subscribe id', () => {
    const card = document.createElement('div')
    card.dataset.testid = 'HoverCard'
    card.innerHTML = `
      <div>
        <a href="/creator">creator</a>
        <button data-testid="1369570257384345607-subscribe">Subscribe</button>
      </div>
    `
    document.body.append(card)

    const augmentor = new HoverCardAugmentor()
    augmentor.start()

    const button = trustUserButton(card)
    expect(button).toBeTruthy()
    expect(button?.disabled).toBe(false)
    expect(identitiesByHandle.get('creator')?.twitterId).toBe(
      '1369570257384345607',
    )

    augmentor.stop()
  })

  it('does not scan on unrelated DOM mutations', async () => {
    vi.useFakeTimers()
    const augmentor = new HoverCardAugmentor()
    augmentor.start()

    const querySpy = vi.spyOn(document, 'querySelector')
    document.body.append(document.createElement('div'))
    document.body.append(document.createElement('article'))
    await vi.advanceTimersByTimeAsync(500)

    expect(querySpy).not.toHaveBeenCalled()

    querySpy.mockRestore()
    augmentor.stop()
    vi.useRealTimers()
  })

  it('mounts the strip after a HoverCard subtree is inserted', async () => {
    vi.useFakeTimers()
    const augmentor = new HoverCardAugmentor()
    augmentor.start()

    const card = buildHoverCard({ handle: 'newbie', twitterId: '424242' })
    // Debounced: not mounted synchronously on insert.
    expect(card.querySelector('[data-attentionx-hovercard]')).toBeNull()

    await vi.advanceTimersByTimeAsync(200)
    expect(trustUserButton(card)?.disabled).toBe(false)

    augmentor.stop()
    vi.useRealTimers()
  })

  it('paints percent, bars, Total, and Neutral footnote', () => {
    seedUserTrust('424242', 'newbie', {
      resolution: 'mixed',
      connected: true,
      trust: 3,
      distrust: 1,
      trustValue: 2,
      degree: 2,
      neutral: 2,
    })
    const card = buildHoverCard({ handle: 'newbie', twitterId: '424242' })
    const augmentor = new HoverCardAugmentor()
    augmentor.start()

    const strip = card.querySelector('[data-attentionx-hovercard]')
    expect(strip?.textContent).toContain('75%')
    expect(strip?.textContent).toContain('Mixed trust · 2°')
    expect(strip?.textContent).toContain('Total 4')
    expect(strip?.textContent).toContain(
      'Neutral 2 — not counted in the score',
    )

    augmentor.stop()
  })

  it('warns beside Trusted by you when the people you trust disagree', () => {
    const direct = {
      eventId: 'own',
      author: 'root',
      subject: { type: 'i' as const, value: 'user:id:424242' },
      context: '',
      requestedContext: '',
      contextMatch: 'exact' as const,
      value: 1 as const,
      createdAt: 1,
      distance: 0,
    }
    const mount = (warning: boolean) => {
      seedUserTrust('424242', 'newbie', {
        resolution: 'trusted',
        connected: true,
        trust: 1,
        degree: 1,
        direct,
        circle: {
          trust: 1,
          distrust: 3,
          resolution: 'distrusted',
          changed: warning ? 3 : 0,
          warning,
        },
      })
      const card = buildHoverCard({ handle: 'newbie', twitterId: '424242' })
      const augmentor = new HoverCardAugmentor()
      augmentor.start()
      const strip = card.querySelector<HTMLElement>('[data-attentionx-hovercard]')!
      const seen = {
        verdict: strip.querySelector('.ax-verdict-text')?.textContent,
        percent: strip.querySelector('.ax-score-percent')?.textContent,
        sign: strip.querySelector<HTMLElement>('.ax-warn-sign')?.hidden === false,
        text: strip.querySelector<HTMLElement>('.ax-warning')?.textContent,
      }
      expect(trustUserButton(card)?.textContent).toBe('Change your answer…')
      augmentor.stop()
      card.remove()
      return seen
    }
    expect(mount(true)).toEqual({
      verdict: 'Trusted by you',
      percent: '25%',
      sign: true,
      text: '3 people you trust have distrusted this since you trusted it.',
    })
    expect(mount(false)).toEqual({
      verdict: 'Trusted by you',
      percent: '25%',
      sign: false,
      text: '',
    })
  })

  it('opens the user panel from the Notes icon and stays disabled without an id', async () => {
    const sendMessage = vi.fn().mockResolvedValue({
      ok: true,
      data: { opened: true, subject: { type: 'i', value: 'user:id:424242' } },
    })
    vi.stubGlobal('chrome', { runtime: { sendMessage } })
    const unresolved = buildHoverCard({ handle: 'newbie' })
    const augmentor = new HoverCardAugmentor()
    augmentor.start()
    const unresolvedIcon = unresolved.querySelector<HTMLButtonElement>(
      '[data-attentionx-hovercard] .ax-open-panel',
    )
    expect(unresolvedIcon?.disabled).toBe(true)
    unresolvedIcon?.click()
    expect(sendMessage).not.toHaveBeenCalled()

    augmentor.stop()
    unresolved.remove()

    const card = buildHoverCard({ handle: 'newbie', twitterId: '424242' })
    augmentor.start()
    const icon = card.querySelector<HTMLButtonElement>(
      '[data-attentionx-hovercard] .ax-open-panel',
    )
    expect(icon?.disabled).toBe(false)
    expect(icon?.getAttribute('aria-label')).toBe('Open in the panel')
    icon?.click()
    await vi.waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'OPEN_SIDE_PANEL',
          subject: { type: 'i', value: 'user:id:424242' },
        }),
      )
    })
    expect(card.querySelector('[data-attentionx-trust-dialog]')).toBeNull()
    augmentor.stop()
    vi.unstubAllGlobals()
  })

  it('skips the account-switcher HoverCard and still mounts a user popup', () => {
    const menu = document.createElement('div')
    menu.dataset.testid = 'HoverCard'
    menu.innerHTML = `
      <div>
        <div data-testid="UserCell"><a href="/keutmanndemo">Keutmann Demo</a></div>
        <a href="/TrustProtocol">Trust Protocol</a>
        <button type="button" role="button">Log out</button>
        <a data-testid="AccountSwitcher_Logout_Button" role="menuitem" href="/logout">Log out</a>
      </div>
    `
    document.body.append(menu)
    const user = buildHoverCard({ handle: 'newbie', twitterId: '424242' })
    const augmentor = new HoverCardAugmentor()
    augmentor.start()

    expect(menu.querySelector('[data-attentionx-hovercard]')).toBeNull()
    expect(trustUserButton(user)?.disabled).toBe(false)

    augmentor.stop()
  })

  /** X's newer layout: no test ids, a Base UI portal under body. */
  function buildPortalCard(handle: string, banner: string, role = ''): HTMLElement {
    const portal = document.createElement('div')
    portal.setAttribute('data-base-ui-portal', '')
    portal.innerHTML = `
      <div role="presentation"><div data-base-ui-focusable="" ${role}><div>
        ${banner ? `<img src="https://pbs.twimg.com/profile_banners/${banner}/1/1500x500">` : ''}
        <a href="/${handle}">${handle}</a>
        <button aria-label="Follow @${handle}">Follow</button>
        <a href="/${handle}/following">503 Following</a>
      </div></div></div>`
    document.body.append(portal)
    return portal
  }

  it('mounts inside the user card of the layout without test ids', async () => {
    const augmentor = new HoverCardAugmentor()
    augmentor.start()
    const portal = buildPortalCard('newbie', '424242')
    await vi.waitFor(() => {
      expect(trustUserButton(portal)?.disabled).toBe(false)
    })
    // Inside the popup's own content, so moving onto the strip keeps it open.
    expect(
      portal.querySelector(
        '[data-base-ui-focusable] > div > [data-attentionx-hovercard]',
      ),
    ).toBeTruthy()
    expect(identitiesByHandle.get('newbie')?.twitterId).toBe('424242')

    augmentor.stop()
  })

  it('keeps trust disabled in that layout while no id is known', () => {
    const portal = buildPortalCard('other', '')
    const augmentor = new HoverCardAugmentor()
    augmentor.start()
    expect(trustUserButton(portal)?.disabled).toBe(true)
    augmentor.stop()
  })

  it('leaves menus, dialogs, and tooltips in a portal alone', () => {
    const dialog = buildPortalCard('newbie', '424242', 'role="dialog"')
    const tooltip = document.createElement('div')
    tooltip.setAttribute('data-base-ui-portal', '')
    tooltip.innerHTML = '<div data-base-ui-focusable="">Follow</div>'
    document.body.append(tooltip)
    const augmentor = new HoverCardAugmentor()
    augmentor.start()
    expect(trustUserButton(dialog)).toBeNull()
    expect(trustUserButton(tooltip)).toBeNull()
    augmentor.stop()
  })

  it('mounts again when X replaces the content of an open card', async () => {
    const portal = buildPortalCard('newbie', '424242')
    const augmentor = new HoverCardAugmentor()
    augmentor.start()
    const popup = portal.querySelector('[data-base-ui-focusable]')!
    const fresh = popup.firstElementChild!.cloneNode(true) as HTMLElement
    fresh.querySelector('[data-attentionx-hovercard]')?.remove()
    popup.replaceChildren(fresh)
    await vi.waitFor(() => {
      expect(trustUserButton(portal)).toBeTruthy()
    })
    augmentor.stop()
  })

  it('removes the strip when a HoverCard becomes the account menu', async () => {
    const card = buildHoverCard({ handle: 'newbie', twitterId: '424242' })
    const augmentor = new HoverCardAugmentor()
    augmentor.start()
    expect(trustUserButton(card)).toBeTruthy()

    const root = card.querySelector('div')
    expect(root).toBeTruthy()
    root!.insertAdjacentHTML(
      'beforeend',
      '<a data-testid="AccountSwitcher_AddAccount_Button" role="menuitem" href="/i/flow/login">Add an existing account</a>',
    )

    await vi.waitFor(() => {
      expect(card.querySelector('[data-attentionx-hovercard]')).toBeNull()
    })

    augmentor.stop()
  })

  it('shows No connection when the observer has no path', () => {
    seedUserTrust('424242', 'newbie', {
      resolution: 'none',
      connected: false,
    })
    const card = buildHoverCard({ handle: 'newbie', twitterId: '424242' })
    const augmentor = new HoverCardAugmentor()
    augmentor.start()

    const strip = card.querySelector('[data-attentionx-hovercard]')
    expect(strip?.textContent).toContain('No connection')
    expect(strip?.textContent).not.toContain('Total')

    augmentor.stop()
  })

  it('becomes usable when the numeric id arrives after the card', async () => {
    vi.useFakeTimers()
    const augmentor = new HoverCardAugmentor()
    try {
      const card = buildHoverCard({ handle: 'newbie' })
      augmentor.start()
      expect(trustUserButton(card)?.disabled).toBe(true)

      identitiesByHandle.set('newbie', { handle: 'newbie', twitterId: '55', observedAt: 1 })
      seedUserTrust('55', 'newbie', {})
      augmentor.onIdentities()
      await vi.advanceTimersByTimeAsync(200)
      expect(card.querySelectorAll('[data-attentionx-hovercard]')).toHaveLength(1)
      expect(trustUserButton(card)?.disabled).toBe(false)

      // Nothing is waited for any more.
      await vi.advanceTimersByTimeAsync(200)
      const waiting = vi.getTimerCount()
      augmentor.onIdentities()
      expect(vi.getTimerCount()).toBe(waiting)
    } finally {
      augmentor.stop()
      vi.useRealTimers()
    }
  })
})
