/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '../../../../public/locales/en.json'
import type { BindingPair, BindingQueryResult } from '../../../graph'
import { npubFromPubkey } from '../../../identity/x-identity-row'
import type { ExtensionRequest } from '../../../shared/contracts'

vi.mock('@lib/i18n.js', () => ({
  t: (key: string, params?: Record<string, string | number>) => {
    let text = (en as Record<string, string>)[key] ?? key
    for (const [name, value] of Object.entries(params ?? {})) {
      text = text.replaceAll(`{${name}}`, String(value))
    }
    return text
  },
}))
vi.mock('../../../shared/hooks/useUser', () => ({
  useUser: () => ({ user: undefined }),
}))

const { default: BindingPanel } = await import('./BindingPanel')

const ME = '11'.repeat(32)
const ADA = 'ab'.repeat(32)
const BEA = 'cd'.repeat(32)
const CY = 'ef'.repeat(32)
const STRANGER = '99'.repeat(32)
const NAMES: Record<string, string> = { [ADA]: 'Ada', [BEA]: 'Bea', [CY]: 'Cy' }

function pair(pubkey: string, extra: Partial<BindingPair> = {}): BindingPair {
  return { pubkey, count: 1, authors: [CY], own: false, active: false, ...extra }
}

const verified: BindingQueryResult = {
  subject: { type: 'i', value: 'user:id:1' },
  identityLink: ADA,
  verified: true,
  selfClaims: [ADA],
  pairs: [pair(ADA, { active: true, authors: [ADA] }), pair(BEA, { authors: [CY] })],
  networkSigners: [ADA, BEA, CY],
}

describe('BindingPanel', () => {
  let host: HTMLDivElement
  let root: Root
  let binding: BindingQueryResult
  let sent: ExtensionRequest[]
  let mounts = 0
  const onSelectSigner = vi.fn()

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    onSelectSigner.mockReset()
    sent = []
    const answer = (request: ExtensionRequest): unknown => {
      switch (request.type) {
        case 'QUERY_BINDING':
          return binding
        case 'SEARCH_NOSTR_USERS':
          return Object.entries(NAMES)
            .filter(([, name]) => name.toLowerCase().includes(request.query.toLowerCase()))
            .map(([pubkey, name]) => ({ pubkey, name }))
        case 'GET_KIND0_PROFILES':
          return Object.fromEntries(
            request.pubkeys.map((key) => [key, NAMES[key] ? { name: NAMES[key] } : null]),
          )
        default:
          return {}
      }
    }
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: async (request: ExtensionRequest) => {
          sent.push(request)
          return { ok: true, data: answer(request) }
        },
      },
    })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })

  const settle = (ms = 0) =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms))
    })
  async function show(next: BindingQueryResult, signer: string): Promise<void> {
    binding = next
    act(() =>
      root.render(
        <BindingPanel
          key={(mounts += 1)}
          subject={next.subject}
          signer={signer}
          viewerPubkey={ME}
          demoMode={false}
          canGoForward={false}
          onGoBack={() => undefined}
          onGoForward={() => undefined}
          onOpenAvatar={() => undefined}
          onOpenSigner={() => undefined}
          onSelectSigner={onSelectSigner}
          onChanged={() => undefined}
        />,
      ),
    )
    await settle()
    await settle()
  }
  const button = (label: string): HTMLButtonElement | undefined =>
    [...host.querySelectorAll('button')].find((row) => row.textContent?.includes(label))
  const click = async (label: string): Promise<void> => {
    act(() => button(label)!.click())
    await settle()
  }
  const published = () => sent.filter((row) => row.type === 'PUBLISH_AVATAR_BIND')

  it('does not come back when the user left before the statement was sent', async () => {
    await show(verified, ADA)
    const { sendMessage } = chrome.runtime
    let done!: () => void
    chrome.runtime.sendMessage = ((request: ExtensionRequest) =>
      request.type === 'PUBLISH_AVATAR_BIND'
        ? new Promise<unknown>((resolve) => (done = () => resolve({ ok: true, data: {} })))
        : sendMessage(request)) as unknown as typeof sendMessage
    await click('Remove binding')
    act(() => root.render(null))
    done()
    await settle()
    expect(onSelectSigner).not.toHaveBeenCalled()
  })

  it('says plainly when both sides confirm the pair', async () => {
    await show(verified, ADA)
    expect(host.textContent).toContain('Confirmed by both sides')
    expect(button('Remove binding')).toBeDefined()
    // The Nostr user is one of those who confirm, also when no walk reached it.
    await show({ ...verified, pairs: [pair(ADA, { active: true, count: 0, authors: [] })] }, ADA)
    expect(host.textContent).toContain(en['panel.binding.itself'])
    expect(host.textContent).not.toContain(en['panel.binding.noConfirmations'])
  })

  it('shows each side when only one of them speaks', async () => {
    await show(
      { ...verified, verified: false, selfClaims: [], pairs: [pair(ADA, { active: true })] },
      ADA,
    )
    expect(host.textContent).not.toContain('Confirmed by both sides')
    expect(host.textContent).toContain(en['panel.binding.evidenceBio'])
    expect(host.textContent).toContain(en['panel.binding.evidenceNoClaim'])
  })

  it('says who confirmed the pair, and that it was me', async () => {
    const mine = pair(ADA, { active: true, own: true, authors: [ME] })
    const unsure = { ...verified, verified: false, selfClaims: [] }
    await show({ ...unsure, pairs: [mine] }, ADA)
    expect(host.textContent).toContain(en['panel.binding.confirmedByYou'])
    expect(host.textContent).toContain(en['panel.binding.explainOwn'])
    await show({ ...unsure, pairs: [{ ...mine, count: 2, authors: [ME, CY] }] }, ADA)
    expect(host.textContent).toContain(en['panel.binding.explainOwnAndPeople'])
    await show({ ...unsure, pairs: [pair(ADA, { active: true })] }, ADA)
    expect(host.textContent).toContain('Confirmed by 1')
    expect(host.textContent).toContain(en['panel.binding.explainPeople'])
  })

  it('lets me overrule a confirmed pair, and says so afterwards', async () => {
    await show(verified, BEA)
    expect(host.textContent).toContain(en['panel.binding.explainOtherVerified'])
    await click('Use this one instead')
    expect(published()).toMatchObject([{ twitterId: '1', pubkey: BEA }])

    await show(
      {
        ...verified,
        overruled: true,
        yours: { pubkey: BEA, eventId: 'e', createdAt: 9 },
        pairs: [pair(BEA, { active: true, own: true, authors: [ME] }), pair(ADA)],
      },
      BEA,
    )
    await click('Withdraw my confirmation')
    expect(published().at(-1)).toMatchObject({ pubkey: '' })
  })

  it('offers my older choice again when the account confirmed later', async () => {
    await show({ ...verified, yours: { pubkey: BEA, eventId: 'e', createdAt: 1 } }, ADA)
    expect(host.textContent).toContain('You chose Bea, but both sides')
    await click('Use my choice again')
    expect(published()).toMatchObject([{ pubkey: BEA }])
  })

  it('removes a binding and can undo it', async () => {
    await show(verified, ADA)
    binding = {
      ...verified,
      overruled: true,
      none: { eventId: 'e', createdAt: 9, active: true },
      pairs: [pair(ADA), pair(BEA)],
    }
    await click('Remove binding')
    expect(published()).toMatchObject([{ pubkey: '', none: true }])
    expect(onSelectSigner).toHaveBeenLastCalledWith('')

    await show(binding, '')
    expect(host.textContent).toContain('Removed by you')
    expect(button('Remove binding')).toBeUndefined()
    await click('Undo')
    expect(published().at(-1)).toMatchObject({ pubkey: '' })
    expect(published().at(-1)).not.toHaveProperty('none')
  })

  it('lists the other bindings on their own tab, each with who named it', async () => {
    await show(verified, ADA)
    expect(button('Bea')).toBeUndefined()
    const tab = button('Other bindings')!
    expect(tab.getAttribute('aria-selected')).toBe('false')
    await click('Other bindings')
    expect(tab.getAttribute('aria-selected')).toBe('true')
    expect(button('Bea')!.getAttribute('aria-expanded')).toBe('false')
    await click('Bea')
    await settle()
    expect(button('Bea')!.getAttribute('aria-expanded')).toBe('true')
    expect(button('Cy')).toBeDefined()
    await click('Show this pair')
    expect(onSelectSigner).toHaveBeenCalledWith(BEA)
  })

  describe('Nostr user dialog', () => {
    const type = async (text: string): Promise<void> => {
      const input = host.querySelector('dialog input') as HTMLInputElement
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await settle(200)
      await settle()
    }

    it('filters by name and shows the picked user', async () => {
      await show(verified, ADA)
      await click('Choose another Nostr user')
      expect(host.querySelector('dialog')!.open).toBe(true)
      expect(document.activeElement).toBe(host.querySelector('dialog input'))
      await type('be')
      const rows = [...host.querySelectorAll('dialog li button')]
      expect(rows).toHaveLength(1)
      act(() => (rows[0] as HTMLButtonElement).click())
      await settle()
      expect(onSelectSigner).toHaveBeenCalledWith(BEA)
      expect(host.querySelector('dialog')).toBeNull()
      expect(published()).toEqual([])
    })

    it('asks the relays for a pasted npub, and offers it even without a profile', async () => {
      await show(verified, ADA)
      await click('Choose another Nostr user')
      await type(npubFromPubkey(STRANGER)!)
      expect(sent).toContainEqual(
        expect.objectContaining({
          type: 'GET_KIND0_PROFILES',
          pubkeys: [STRANGER],
          lookup: true,
        }),
      )
      expect(host.textContent).toContain('No profile was found on your relays')
      act(() => (host.querySelector('dialog li button') as HTMLButtonElement).click())
      expect(onSelectSigner).toHaveBeenCalledWith(STRANGER)
    })
  })
})
