/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKGROUND_API_VERSION } from '../../shared/contracts'
import { trustSubjectRole, type TrustQueryResult } from '../../graph'
import { resetContentI18nForTests } from '../i18n'
import { descriptorKey, trustStore } from '../trust-store'
import { trustDescriptor } from '../trust-helpers'
import type { Target } from '../types'
import { openTrustDialog } from './trust-dialog'

const profileTarget: Target = {
  type: 'profile',
  id: '11348282',
  url: 'https://x.com/i/user/11348282',
  handle: 'nasa',
  twitterId: '11348282',
}

const postTarget: Target = {
  type: 'post',
  id: '2080659774136291424',
  url: 'https://x.com/i/web/status/2080659774136291424',
  handle: 'nasa',
  twitterId: '11348282',
}

function descriptorFor(target: Target) {
  const next = trustDescriptor(target)
  if (!next) throw new Error('expected descriptor')
  return next
}

function emptyResult(target: Target): TrustQueryResult {
  const { subject } = descriptorFor(target)
  return {
    subject,
    subjectRole: trustSubjectRole(subject),
    context: '',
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
    followTrustRed: 25, followTrustThreshold: 75,
  }
}

function ownTrustResult(target: Target): TrustQueryResult {
  const { subject } = descriptorFor(target)
  const direct = {
    eventId: 'own',
    author: 'root',
    subject,
    context: '',
    requestedContext: '',
    contextMatch: 'exact' as const,
    value: 1 as const,
    createdAt: 1,
    distance: 0,
  }
  return {
    ...emptyResult(target),
    resolution: 'trusted',
    trust: 1,
    trustValue: 1,
    degree: 1,
    connected: true,
    direct,
    statements: [direct],
    sourceEventIds: ['own'],
  }
}

function seed(target: Target, result: TrustQueryResult): void {
  const next = descriptorFor(target)
  trustStore.seed([
    {
      key: descriptorKey(next),
      descriptor: next,
      result,
    },
  ])
}

function dialogHost(): HTMLElement | null {
  return document.querySelector('[data-attentionx-trust-dialog]')
}

function panel(): ShadowRoot {
  const host = dialogHost()
  const root = host?.shadowRoot
  if (!root) throw new Error('expected trust dialog')
  return root
}

function publishOk() {
  return {
    ok: true,
    version: BACKGROUND_API_VERSION,
    data: {
      eventId: 'evt',
      deliveredTo: 0,
      attemptedRelays: 0,
      localOnly: true,
      graphVersion: 2,
    },
  }
}

function queryOk(target: Target, result: TrustQueryResult) {
  return {
    ok: true,
    version: BACKGROUND_API_VERSION,
    data: {
      graphVersion: 2,
      results: { [descriptorKey(descriptorFor(target))]: result },
    },
  }
}

let sendMessage: ReturnType<typeof vi.fn>

beforeEach(() => {
  resetContentI18nForTests()
  document.body.replaceChildren()
  sendMessage = vi.fn(async (request: { type: string }) => {
    if (
      request.type === 'PUBLISH_TRUST_STATEMENT' ||
      request.type === 'CANCEL_TRUST_STATEMENT'
    ) {
      return publishOk()
    }
    if (request.type === 'QUERY_TRUST_BATCH') {
      return queryOk(profileTarget, emptyResult(profileTarget))
    }
    return { ok: false, version: BACKGROUND_API_VERSION, error: 'unexpected' }
  })
  vi.stubGlobal('chrome', {
    runtime: { sendMessage },
  })
})

afterEach(() => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  trustStore.invalidateAll()
  trustStore.prune()
  vi.unstubAllGlobals()
})

describe('openTrustDialog actions', () => {
  it('closes as soon as Trust is clicked and keeps the chip loading until publish finishes', async () => {
    seed(profileTarget, emptyResult(profileTarget))
    const key = descriptorKey(descriptorFor(profileTarget))
    let resolvePublish: (value: unknown) => void = () => {}
    sendMessage.mockImplementation(async (request: { type: string }) => {
      if (request.type === 'PUBLISH_TRUST_STATEMENT') {
        return new Promise<unknown>((resolve) => {
          resolvePublish = resolve
        })
      }
      if (request.type === 'QUERY_TRUST_BATCH') {
        return queryOk(profileTarget, ownTrustResult(profileTarget))
      }
      return { ok: false, version: BACKGROUND_API_VERSION, error: 'unexpected' }
    })

    openTrustDialog({ target: profileTarget, variant: 'author', title: 'NASA' })
    expect(dialogHost()).not.toBeNull()

    panel().querySelector<HTMLButtonElement>('button[data-verdict="trust"]')?.click()
    expect(dialogHost()).toBeNull()
    expect(trustStore.isLoading(key)).toBe(true)

    resolvePublish(publishOk())
    await vi.waitFor(() => {
      expect(trustStore.isLoading(key)).toBe(false)
    })
  })

  it('closes Neutral and Distrust without waiting for publish', async () => {
    seed(profileTarget, emptyResult(profileTarget))
    const key = descriptorKey(descriptorFor(profileTarget))
    openTrustDialog({ target: profileTarget, variant: 'author' })
    panel().querySelector<HTMLButtonElement>('button[data-verdict="neutral"]')?.click()
    expect(dialogHost()).toBeNull()
    await vi.waitFor(() => {
      expect(trustStore.isLoading(key)).toBe(false)
    })

    openTrustDialog({ target: profileTarget, variant: 'author' })
    panel()
      .querySelector<HTMLButtonElement>('button[data-verdict="misleading"]')
      ?.click()
    expect(dialogHost()).toBeNull()
    await vi.waitFor(() => {
      expect(trustStore.isLoading(key)).toBe(false)
    })
  })

  it('orders Trust, Neutral, Distrust across the full width with retract below', () => {
    seed(profileTarget, ownTrustResult(profileTarget))
    openTrustDialog({ target: profileTarget, variant: 'author' })
    const row = panel().querySelectorAll<HTMLButtonElement>(
      '.ax-actions-row button',
    )
    expect([...row].map((btn) => btn.dataset.verdict)).toEqual([
      'trust',
      'neutral',
      'misleading',
    ])
    const actions = panel().querySelector('.ax-actions')
    const retract = panel().querySelector<HTMLButtonElement>(
      'button[data-action="delete"]',
    )
    expect(retract?.parentElement).toBe(actions)
    expect(retract?.previousElementSibling?.classList.contains('ax-actions-row')).toBe(
      true,
    )
  })

  it('closes Delete when the operator already has a statement', async () => {
    seed(profileTarget, ownTrustResult(profileTarget))
    const key = descriptorKey(descriptorFor(profileTarget))
    openTrustDialog({ target: profileTarget, variant: 'author' })
    const del = panel().querySelector<HTMLButtonElement>('button[data-action="delete"]')
    expect(del?.hidden).toBe(false)
    expect(del?.getAttribute('aria-label')).toBe('Retract my statement')
    expect(del?.textContent).toContain('Retract my statement')
    expect(del?.querySelector('svg')).not.toBeNull()
    del?.click()
    expect(dialogHost()).toBeNull()
    await vi.waitFor(() => {
      expect(trustStore.isLoading(key)).toBe(false)
    })
  })

  it('closes the post dialog on Trust', async () => {
    seed(postTarget, emptyResult(postTarget))
    sendMessage.mockImplementation(async (request: { type: string }) => {
      if (request.type === 'PUBLISH_TRUST_STATEMENT') return publishOk()
      if (request.type === 'QUERY_TRUST_BATCH') {
        return queryOk(postTarget, ownTrustResult(postTarget))
      }
      return { ok: false, version: BACKGROUND_API_VERSION, error: 'unexpected' }
    })
    openTrustDialog({ target: postTarget, variant: 'post', title: 'A post' })
    expect(panel().querySelector('input[data-delegate]')).toBeNull()
    panel().querySelector<HTMLButtonElement>('button[data-verdict="trust"]')?.click()
    expect(dialogHost()).toBeNull()
    await vi.waitFor(() => {
      expect(trustStore.isLoading(descriptorKey(descriptorFor(postTarget)))).toBe(
        false,
      )
    })
  })

  it('reissues Trust when that polarity is already selected so the note can change', async () => {
    seed(profileTarget, ownTrustResult(profileTarget))
    const key = descriptorKey(descriptorFor(profileTarget))
    openTrustDialog({ target: profileTarget, variant: 'author' })
    const trust = panel().querySelector<HTMLButtonElement>(
      'button[data-verdict="trust"]',
    )
    expect(trust?.disabled).toBe(false)
    expect(trust?.getAttribute('aria-pressed')).toBe('true')
    trust?.click()
    expect(dialogHost()).toBeNull()
    await vi.waitFor(() => {
      expect(trustStore.isLoading(key)).toBe(false)
    })
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'PUBLISH_TRUST_STATEMENT',
        value: '1',
        delegate: true,
      }),
    )
  })

  it('shows Delegate checked by default and sends it only for Trust', async () => {
    seed(profileTarget, ownTrustResult(profileTarget))
    openTrustDialog({ target: profileTarget, variant: 'author', title: 'NASA' })
    const box = panel().querySelector<HTMLInputElement>('input[data-delegate]')
    if (!box) throw new Error('expected Delegate checkbox')
    expect(box.checked).toBe(true)
    expect(panel().querySelector('.delegate span')?.textContent).toBe('Delegate')
    expect(
      panel().querySelector('button[data-verdict="neutral"]'),
    ).not.toBeNull()
    expect(panel().querySelector('button[data-action="delete"]')).not.toBeNull()

    box.checked = false
    panel().querySelector<HTMLButtonElement>('button[data-verdict="trust"]')?.click()
    await vi.waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'PUBLISH_TRUST_STATEMENT',
          value: '1',
          delegate: false,
        }),
      )
    })
  })

  it('omits delegate for Neutral, Distrust, and Delete', async () => {
    seed(profileTarget, ownTrustResult(profileTarget))
    const key = descriptorKey(descriptorFor(profileTarget))
    const published = async (verdict: string) => {
      sendMessage.mockClear()
      openTrustDialog({ target: profileTarget, variant: 'author' })
      const button = panel().querySelector<HTMLButtonElement>(
        verdict === 'delete'
          ? 'button[data-action="delete"]'
          : `button[data-verdict="${verdict}"]`,
      )
      if (!button) throw new Error(`missing ${verdict} control`)
      button.click()
      let request: { type: string } | undefined
      await vi.waitFor(() => {
        request = sendMessage.mock.calls
          .map((call) => call[0] as { type: string })
          .find(
            (message) =>
              message.type === 'PUBLISH_TRUST_STATEMENT' ||
              message.type === 'CANCEL_TRUST_STATEMENT',
          )
        expect(request).toBeDefined()
      })
      expect(request).not.toHaveProperty('delegate')
      await vi.waitFor(() => {
        expect(trustStore.isLoading(key)).toBe(false)
      })
      if (!request) throw new Error('expected trust publish')
      return request
    }

    expect((await published('delete')).type).toBe('CANCEL_TRUST_STATEMENT')
    seed(profileTarget, ownTrustResult(profileTarget))
    expect(await published('neutral')).toMatchObject({
      type: 'PUBLISH_TRUST_STATEMENT',
      value: '0',
    })
    expect(await published('misleading')).toMatchObject({ value: '-1' })
  })

  it('reopens with the error if publish fails', async () => {
    seed(profileTarget, emptyResult(profileTarget))
    sendMessage.mockImplementation(async (request: { type: string }) => {
      if (request.type === 'PUBLISH_TRUST_STATEMENT') {
        return {
          ok: false,
          version: BACKGROUND_API_VERSION,
          error: 'relay timeout',
        }
      }
      return queryOk(profileTarget, emptyResult(profileTarget))
    })
    openTrustDialog({ target: profileTarget, variant: 'author' })
    panel().querySelector<HTMLButtonElement>('button[data-verdict="trust"]')?.click()

    await vi.waitFor(() => {
      expect(dialogHost()).not.toBeNull()
      expect(panel().querySelector('.message')?.textContent).toBe('relay timeout')
    })
  })

  it('opens the Side Panel instead of the trust path', async () => {
    seed(profileTarget, ownTrustResult(profileTarget))
    sendMessage.mockImplementation(async (request: { type: string }) => {
      if (request.type === 'OPEN_SIDE_PANEL') {
        return {
          ok: true,
          version: BACKGROUND_API_VERSION,
          data: { opened: true, subject: descriptorFor(profileTarget).subject },
        }
      }
      return queryOk(profileTarget, ownTrustResult(profileTarget))
    })
    openTrustDialog({ target: profileTarget, variant: 'author', title: 'NASA' })
    expect(panel().querySelector('[data-action="open-path"]')).toBeNull()
    const panelBtn = panel().querySelector<HTMLButtonElement>(
      '.header-actions [data-action="open-panel"]',
    )
    expect(panelBtn?.hidden).toBe(false)
    expect(panelBtn?.getAttribute('aria-label')).toBe('Open in the panel')
    panelBtn?.click()
    await vi.waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'OPEN_SIDE_PANEL' }),
      )
    })
  })

  it('links to the Nostr user behind the X user, and only when one is known', async () => {
    const link = () =>
      panel().querySelector<HTMLButtonElement>('[data-action="open-nostr-user"]')
    seed(profileTarget, ownTrustResult(profileTarget))
    openTrustDialog({ target: profileTarget, variant: 'author', title: 'NASA' })
    expect(link()?.hidden).toBe(true)

    const signer = 'a'.repeat(64)
    sendMessage.mockImplementation(async (request: { type: string }) =>
      request.type === 'OPEN_SIDE_PANEL'
        ? {
            ok: true,
            version: BACKGROUND_API_VERSION,
            data: { opened: true, subject: { type: 'p', value: signer } },
          }
        : queryOk(profileTarget, ownTrustResult(profileTarget)),
    )
    seed(profileTarget, {
      ...ownTrustResult(profileTarget),
      resolvedSigner: signer,
    })
    openTrustDialog({ target: profileTarget, variant: 'author', title: 'NASA' })
    expect(link()?.hidden).toBe(false)
    link()?.click()
    await vi.waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'OPEN_SIDE_PANEL',
          subject: { type: 'p', value: signer },
        }),
      )
      expect(dialogHost()).toBeNull()
    })
  })

  const noteField = () => panel().querySelector<HTMLTextAreaElement>('textarea.note')!
  const sent = (type: string) =>
    sendMessage.mock.calls
      .map((call) => call[0] as { type: string; content?: string })
      .find((message) => message.type === type)
  const ownWithNote = (content: string): TrustQueryResult => {
    const own = ownTrustResult(profileTarget)
    return { ...own, direct: { ...own.direct!, content } }
  }

  it('shows the saved note and keeps it when the verdict changes', async () => {
    seed(profileTarget, ownWithNote('Met at a conference'))
    openTrustDialog({ target: profileTarget, variant: 'author' })
    expect(noteField().value).toBe('Met at a conference')
    panel().querySelector<HTMLButtonElement>('button[data-verdict="neutral"]')?.click()
    await vi.waitFor(() =>
      expect(sent('PUBLISH_TRUST_STATEMENT')?.content).toBe('Met at a conference'),
    )
  })

  it('does not overwrite what the user is typing when the graph changes', () => {
    seed(profileTarget, ownWithNote('Old note'))
    openTrustDialog({ target: profileTarget, variant: 'author' })
    noteField().value = 'New text'
    seed(profileTarget, ownWithNote('Changed elsewhere'))
    expect(noteField().value).toBe('New text')
  })

  it('waits for the own statement before it can be replaced', async () => {
    let answer: (value: unknown) => void = () => {}
    let asked = false
    sendMessage.mockImplementation((request: { type: string }) => {
      if (request.type !== 'QUERY_TRUST_BATCH') return Promise.resolve(undefined)
      asked = true
      return new Promise((resolve) => void (answer = resolve))
    })
    openTrustDialog({ target: profileTarget, variant: 'author' })
    const trust = panel().querySelector<HTMLButtonElement>(
      'button[data-verdict="trust"]',
    )!
    expect(trust.disabled).toBe(true)
    await vi.waitFor(() => expect(asked).toBe(true))
    answer(queryOk(profileTarget, ownWithNote('Saved')))
    await vi.waitFor(() => expect(trust.disabled).toBe(false))
    expect(noteField().value).toBe('Saved')
  })

  it('keeps what others wrote after your own answer', async () => {
    seed(profileTarget, ownWithNote('Great reporter'))
    const author = '7'.repeat(64)
    sendMessage.mockImplementation(async (request: { type: string }) => ({
      ok: true,
      version: BACKGROUND_API_VERSION,
      data:
        request.type === 'QUERY_OTHERS'
          ? { more: false, others: [{ eventId: 'e', author, distance: 2, createdAt: 5, content: 'Sold in June.', labels: [], value: -1 }] }
          : {},
    }))
    openTrustDialog({ target: profileTarget, variant: 'author' })
    await vi.waitFor(() => expect(panel().querySelector('.ax-says-note')?.textContent).toBe('Sold in June.'))
    expect(panel().querySelector('.ax-says-top')?.textContent).toContain('2°Distrust')
    expect(panel().querySelector<HTMLElement>('.says-place')?.hidden).toBe(false)
    expect(noteField().value).toBe('Great reporter')
  })

  it('sends a note with Retract only when it was written for it', async () => {
    seed(profileTarget, ownWithNote('Great reporter'))
    openTrustDialog({ target: profileTarget, variant: 'author' })
    panel().querySelector<HTMLButtonElement>('[data-action="delete"]')?.click()
    await vi.waitFor(() => expect(sent('CANCEL_TRUST_STATEMENT')).toBeDefined())
    expect(sent('CANCEL_TRUST_STATEMENT')).not.toHaveProperty('content')
  })

  it('brings the typed note back when publishing fails', async () => {
    seed(profileTarget, ownWithNote('Old note'))
    sendMessage.mockImplementation(async (request: { type: string }) =>
      request.type === 'PUBLISH_TRUST_STATEMENT'
        ? { ok: false, version: BACKGROUND_API_VERSION, error: 'no key' }
        : queryOk(profileTarget, ownWithNote('Old note')),
    )
    openTrustDialog({ target: profileTarget, variant: 'author' })
    noteField().value = 'A long new reason'
    panel().querySelector<HTMLButtonElement>('button[data-verdict="trust"]')?.click()
    await vi.waitFor(() =>
      expect(panel().querySelector('.message')?.textContent).toBe('no key'),
    )
    expect(noteField().value).toBe('A long new reason')
  })

  it('says why the buttons are off when X gave no account number', () => {
    openTrustDialog({
      target: { type: 'profile', id: 'nasa', url: 'https://x.com/nasa', handle: 'nasa' },
      variant: 'author',
    })
    expect(
      panel().querySelector<HTMLButtonElement>('button[data-verdict="trust"]')
        ?.disabled,
    ).toBe(true)
    expect(panel().querySelector('.message')?.textContent).not.toBe('')
  })

  it('sends a letter typed on the page to the note, not to X', () => {
    openTrustDialog({ target: profileTarget, variant: 'author' })
    const chip = document.createElement('button')
    document.body.append(chip)
    chip.focus()
    const pageKeys = vi.fn()
    document.addEventListener('keydown', pageKeys)
    const type = (init: KeyboardEventInit) =>
      chip.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, composed: true, ...init }),
      )

    type({ key: 'l' })
    expect(pageKeys).not.toHaveBeenCalled()
    const host = document.querySelector('[data-attentionx-trust-dialog]')
    expect(host?.shadowRoot?.activeElement?.className).toContain('note')

    // Browser shortcuts such as Ctrl+C stay as they are.
    type({ key: 'c', ctrlKey: true })
    expect(pageKeys).toHaveBeenCalledOnce()
    document.removeEventListener('keydown', pageKeys)
    chip.remove()
  })

  it('keeps typed keys and Tab inside, and still closes on Escape', () => {
    seed(profileTarget, emptyResult(profileTarget))
    const pageKeys = vi.fn()
    document.addEventListener('keydown', pageKeys)
    const press = (from: Element, key: string, shiftKey = false) => {
      const event = new KeyboardEvent('keydown', {
        key,
        shiftKey,
        bubbles: true,
        composed: true,
        cancelable: true,
      })
      from.dispatchEvent(event)
      return event
    }
    openTrustDialog({ target: profileTarget, variant: 'author' })
    press(noteField(), 'l')
    expect(pageKeys).not.toHaveBeenCalled()

    const stops = [
      ...panel().querySelectorAll<HTMLElement>('button:not(:disabled), textarea, input, a'),
    ].filter((element) => !element.closest('[hidden]'))
    stops.at(-1)!.focus()
    expect(press(stops.at(-1)!, 'Tab').defaultPrevented).toBe(true)
    expect(panel().activeElement).toBe(stops[0])
    expect(press(stops[0]!, 'Tab', true).defaultPrevented).toBe(true)
    expect(panel().activeElement).toBe(stops.at(-1))

    press(noteField(), 'Escape')
    expect(dialogHost()).toBeNull()
    expect(pageKeys).not.toHaveBeenCalled()
    document.removeEventListener('keydown', pageKeys)
  })
})
