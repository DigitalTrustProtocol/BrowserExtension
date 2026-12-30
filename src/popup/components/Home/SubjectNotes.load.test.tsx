/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '../../../../public/locales/en.json'
import type { TrustQueryResult } from '../../../graph'
import type { SerializableTrustSubject } from '../../../shared/contracts'

vi.mock('@lib/i18n.js', () => ({
  t: (key: string) => (en as Record<string, string>)[key] ?? key,
}))
vi.mock('../../context/PanelSessionContext', () => ({
  usePanelSession: () => ({ snapshot: null }),
}))
vi.mock('../../context/ViewerContext', () => ({
  useViewer: () => ({ viewer: null }),
}))
vi.mock('./SubjectHeader', () => ({ default: () => null }))
vi.mock('./BindingPanel', () => ({ default: () => null }))
vi.mock('./StatementScan', async (original) => ({
  ...(await original<typeof import('./StatementScan')>()),
  default: () => null,
}))
let mounts = 0
let publishedAbout: Record<string, () => void> = {}
vi.mock('./CurationActions', async () => {
  const { useState } = await import('react')
  return {
    default: function Actions(props: {
      subject: SerializableTrustSubject
      trust: TrustQueryResult | null
      onChanged: () => void
    }) {
      useState(() => (mounts += 1))
      publishedAbout[props.subject.value] ??= props.onChanged
      return (
        <p data-actions>
          {props.subject.value}={props.trust?.resolution ?? 'none yet'}
        </p>
      )
    },
  }
})

const { default: SubjectNotes } = await import('./SubjectNotes')
const { ConnectedOnNostr, ConnectedOnX } = await import('./ConnectedIdentity')

const user = (id: string): SerializableTrustSubject => ({
  type: 'i',
  value: `user:id:${id}`,
})

describe('SubjectNotes loading', () => {
  let host: HTMLDivElement
  let root: Root
  let answers: Map<string, (resolution: string) => void>

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    mounts = 0
    publishedAbout = {}
    answers = new Map()
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: (request: {
          type: string
          subject?: SerializableTrustSubject
        }) =>
          request.type === 'QUERY_TRUST'
            ? new Promise((resolve) => {
                answers.set(request.subject!.value, (resolution) =>
                  resolve({
                    ok: true,
                    data: { subject: request.subject, resolution, statements: [] },
                  }),
                )
              })
            : Promise.resolve({ ok: false, error: 'worker stopped' }),
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      storage: {
        local: { get: async () => ({}), set: async () => undefined },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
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

  const select = (id: string) =>
    act(async () => {
      root.render(
        <SubjectNotes
          selected={{ subject: user(id) } as never}
          canGoBack={false}
          canGoForward={false}
          onPath={() => undefined}
          onGraph={() => undefined}
        />,
      )
    })
  const actions = () => host.querySelector('[data-actions]')?.textContent

  it('never shows the answer about one person under another', async () => {
    await select('1')
    await select('2')
    await act(async () => answers.get('user:id:2')!('distrusted'))
    expect(actions()).toBe('user:id:2=distrusted')
    await act(async () => answers.get('user:id:1')!('trusted'))
    expect(actions()).toBe('user:id:2=distrusted')
  })

  it('clears the old answer and the open form when the person changes', async () => {
    await select('1')
    await act(async () => answers.get('user:id:1')!('trusted'))
    expect(actions()).toBe('user:id:1=trusted')
    const before = mounts
    await select('2')
    expect(actions()).toBe('user:id:2=none yet')
    expect(mounts).toBe(before + 1)
  })

  it('stays with the next person when a statement about the last one is done', async () => {
    await select('1')
    await act(async () => answers.get('user:id:1')!('trusted'))
    await select('2')
    await act(async () => answers.get('user:id:2')!('distrusted'))
    await act(async () => publishedAbout['user:id:1']!())
    expect(actions()).toContain('user:id:2')
  })

  it('says that a load failed instead of "nobody there"', async () => {
    await act(async () => {
      root.render(
        <>
          <ConnectedOnNostr subject={user('1')} onOpenBinding={() => undefined} />
          <ConnectedOnX
            subject={{ type: 'p', value: 'ab'.repeat(32) }}
            onOpenAvatar={() => undefined}
          />
        </>,
      )
    })
    expect(host.querySelectorAll('[role="alert"]')).toHaveLength(2)
    expect(host.textContent).not.toContain(en['panel.connected.noNostr'])
    expect(host.textContent).not.toContain(en['panel.connected.noX'])
  })
})
