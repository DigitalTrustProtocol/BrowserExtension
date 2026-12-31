// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'

vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))

import VerifyStep from './VerifyStep'

/** Puts the right word in every gap and tells whether the way on appeared. */
async function fillIn(mnemonic: string): Promise<boolean> {
  const host = document.createElement('div')
  const root = createRoot(host)
  const onVerified = vi.fn()
  await act(async () => root.render(<VerifyStep mnemonic={mnemonic} onVerified={onVerified} />))
  const words = mnemonic.split(' ')
  const gaps = [...host.querySelectorAll('span')].flatMap((number) =>
    number.parentElement!.textContent!.endsWith('___') ? [Number(number.textContent) - 1] : [],
  )
  for (const gap of gaps) {
    const chip = [...host.querySelectorAll('button')].find(
      (button) => button.textContent === words[gap] && !button.disabled,
    )
    await act(async () => chip?.click())
  }
  const next = [...host.querySelectorAll('button')].find(
    (button) => button.textContent === 'common.continue',
  )
  await act(async () => next?.click())
  await act(async () => root.unmount())
  return gaps.length > 0 && onVerified.mock.calls.length === 1
}

it('can be finished with a phrase of 24 different words', async () => {
  const words = Array.from({ length: 24 }, (_, i) => `word${i}`)
  expect(await fillIn(words.join(' '))).toBe(true)
})

it('can be finished when the phrase has the same word more than once', async () => {
  const words = Array.from({ length: 24 }, (_, i) => `word${i % 5}`)
  for (let i = 0; i < 40; i++) expect(await fillIn(words.join(' '))).toBe(true)
})
