// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))
import BioUpdateWizard from './BioUpdateWizard'

afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

async function show(props: { bioOk: boolean; confirmed: boolean; onConfirm?: () => Promise<void> }) {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal('chrome', { runtime: { sendMessage: async () => ({ ok: true, data: {} }) } })
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  await act(async () =>
    root.render(
      <BioUpdateWizard
        visible
        onClose={() => undefined}
        handle="ada"
        twitterId="42"
        bioMismatch={false}
        onRecheck={async () => undefined}
        {...props}
      />,
    ),
  )
  return [...document.querySelectorAll('button')].find((row) => row.textContent === 'bio.confirm')
}

it('asks before the key confirms the account in public', async () => {
  const onConfirm = vi.fn(async () => undefined)
  const button = await show({ bioOk: true, confirmed: false, onConfirm })
  expect(document.body.textContent).toContain('bio.confirmQuestion')
  expect(onConfirm).not.toHaveBeenCalled()
  await act(async () => button!.click())
  expect(onConfirm).toHaveBeenCalledOnce()
})

it('does not ask before the bio has the key, or once it is confirmed', async () => {
  expect(await show({ bioOk: false, confirmed: false })).toBeUndefined()
  expect(await show({ bioOk: true, confirmed: true })).toBeUndefined()
})
