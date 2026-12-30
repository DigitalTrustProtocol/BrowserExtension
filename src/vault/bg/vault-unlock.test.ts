import { afterEach, expect, it } from 'vitest'
import { resetChromeStorage } from '../../background/test-chrome-mock.ts'
import * as accounts from '../../accounts/accounts.ts'
import * as vault from '../vault.ts'
import { handlers } from './vault-handlers.ts'

afterEach(async () => {
  await vault.destroy()
  resetChromeStorage()
})

const unlock = (password: string) => handlers.get('vault_unlock')!({ password })

async function lockedVault(): Promise<void> {
  const { account } = await accounts.generateNewAccount('Mine')
  await vault.create('right-password', {
    accounts: [account],
    activeAccountId: account.id,
  })
  vault.lock()
}

it('does not count an empty password as a failed attempt', async () => {
  await lockedVault()
  for (let i = 0; i < 6; i += 1) expect(await unlock('')).toBe(false)
  expect(await unlock('right-password')).toBe(true)
})

it('still makes the user wait after five wrong passwords', async () => {
  await lockedVault()
  for (let i = 0; i < 5; i += 1) expect(await unlock(`wrong-${i}`)).toBe(false)
  await expect(unlock('right-password')).rejects.toThrow('Too many failed attempts')
  expect(await unlock('')).toBe(false)
  await expect(unlock('right-password')).rejects.toThrow('Too many failed attempts')
})
