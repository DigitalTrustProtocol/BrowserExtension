import { afterEach, describe, expect, it, vi } from 'vitest'

// The Google copy is off (google-key-copy.ts). These tests keep its code working.
vi.mock('./google-key-copy.ts', () => ({
  GOOGLE_KEY_COPY_ENABLED: true,
}))

import { resetChromeStorage } from '../background/test-chrome-mock.ts'
import * as accounts from '../accounts/accounts.ts'
import {
  toLocalAccountEntry,
  writeLocalAccounts,
} from '../accounts/local-account-mirror.ts'
import { handlers as onboarding, runJustWorksProvision } from '../accounts/bg/onboarding-handlers.ts'
import { handlers as publish } from '../lib/nostr/nip07/bg/publish-handlers.ts'
import { ACTIVE_X_ACCOUNT_SESSION_KEY } from '../shared/active-x-session.ts'
import { APP_MODE_STORAGE_KEY } from '../shared/app-mode.ts'
import { setBrowserKeyRoaming } from './browser-key-roaming.ts'
import {
  buildEasyBlobV2FromPrivkey,
  markEasyBlobDeletedForTwitterId,
  readEasyBlob,
  readEasyBlobsMap,
  restoreAccountFromEasyBlob,
  upsertEasyBlobForTwitterId,
} from './easy-roaming.ts'
import { mergeRoamingSyncIntoLocal } from './roaming-merge.ts'
import type { Account } from './types.ts'
import * as vault from './vault.ts'
import { handlers as vaultHandlers } from './bg/vault-handlers.ts'
import { readXNostrBindings } from './x-nostr-bindings-sync.ts'

afterEach(async () => {
  try {
    if (await vault.exists()) await vault.destroy()
  } catch {
    /* ignore */
  }
  resetChromeStorage()
  vi.unstubAllGlobals()
})

function call(
  map: Map<string, (params: Record<string, unknown>) => Promise<unknown>>,
  name: string,
  params: Record<string, unknown> = {},
): Promise<unknown> {
  const handler = map.get(name)
  if (!handler) throw new Error(`${name} missing`)
  return handler(params)
}

async function openVault(...list: Account[]): Promise<void> {
  await vault.create('', { accounts: list, activeAccountId: list[0].id })
  await writeLocalAccounts({
    accounts: list.map((row) => toLocalAccountEntry(row)),
    activeAccountId: list[0].id,
    markPersisted: true,
  })
}

function signedInOnX(twitterId: string): Promise<void> {
  return chrome.storage.session.set({
    [ACTIVE_X_ACCOUNT_SESSION_KEY]: {
      handle: 'someone',
      twitterId,
      detectedAt: Date.now(),
    },
  })
}

function bound(account: Account, twitterId: string, at: number): Account {
  return {
    ...account,
    boundTwitterIds: [twitterId],
    boundTwitterId: twitterId,
    boundUpdatedAt: at,
    xBindingMeta: { [twitterId]: { boundUpdatedAt: at } },
  }
}

describe('restoring a browser backup', () => {
  it('restores the sub-account that was backed up, not the main key', async () => {
    const { account: main } = await accounts.generateNewAccount()
    const sub = await accounts.createFromMnemonicAtIndex(main.mnemonic!, 1)
    const blob = await buildEasyBlobV2FromPrivkey(sub.privkey!, {
      boundTwitterId: '2',
      mnemonic: main.mnemonic,
    })

    const restored = await restoreAccountFromEasyBlob(blob)

    expect(restored.pubkey).toBe(sub.pubkey)
    expect(restored.derivationIndex).toBe(1)
    expect(restored.mnemonic).toBe(main.mnemonic)
  })

  it('drops a seed that does not belong to the key', async () => {
    const { account: key } = await accounts.generateNewAccount()
    const { account: other } = await accounts.generateNewAccount()
    const blob = await buildEasyBlobV2FromPrivkey(key.privkey!, {
      boundTwitterId: '2',
      mnemonic: other.mnemonic,
    })

    const restored = await restoreAccountFromEasyBlob(blob)

    expect(restored.pubkey).toBe(key.pubkey)
    expect(restored.mnemonic).toBeNull()
  })

  it("prefers the signed-in X user's own backup over the last one written", async () => {
    const { account: first } = await accounts.generateNewAccount()
    const { account: second } = await accounts.generateNewAccount()
    await upsertEasyBlobForTwitterId(first.privkey!, { boundTwitterId: '1' })
    await upsertEasyBlobForTwitterId(second.privkey!, { boundTwitterId: '2' })
    await signedInOnX('1')

    const result = await runJustWorksProvision()

    expect(result.ok).toBe(true)
    expect(vault.getActiveAccount()?.pubkey).toBe(first.pubkey)
    const map = await readEasyBlobsMap()
    expect(map.byTwitterId['1'].pubkeyHint).toBe(first.pubkey)
  })
})

describe('browser backups of one key', () => {
  it('keeps a backup for every X user that shares the key', async () => {
    const { account } = await accounts.generateNewAccount()
    await upsertEasyBlobForTwitterId(account.privkey!, { boundTwitterId: '1' })
    await upsertEasyBlobForTwitterId(account.privkey!, { boundTwitterId: '2' })
    const map = await readEasyBlobsMap()
    expect(Object.keys(map.byTwitterId).sort()).toEqual(['1', '2'])
  })

  it('backs up and reports the key that was opened, not the active one', async () => {
    const { account: active } = await accounts.generateNewAccount()
    const { account: opened } = await accounts.generateNewAccount()
    await openVault(bound(active, '1', 1), bound(opened, '2', 1))
    await upsertEasyBlobForTwitterId(active.privkey!, { boundTwitterId: '1' })

    const before = (await call(onboarding, 'onboarding_easyProbe', {
      accountId: opened.id,
    })) as { conflict: string }
    await call(onboarding, 'onboarding_easyBackupActive', {
      accountId: opened.id,
      replace: true,
    })
    const after = (await call(onboarding, 'onboarding_easyProbe', {
      accountId: opened.id,
    })) as { conflict: string }

    expect(before.conflict).toBe('different')
    expect(after.conflict).toBe('same')
    const map = await readEasyBlobsMap()
    expect(map.byTwitterId['2'].pubkeyHint).toBe(opened.pubkey)
    expect(map.byTwitterId['1'].pubkeyHint).toBe(active.pubkey)
  })
})

describe('delete markers from another computer', () => {
  it('removes the key the marker names', async () => {
    const { account } = await accounts.generateNewAccount()
    const { account: other } = await accounts.generateNewAccount()
    await openVault(bound(account, '42', 1), other)
    await markEasyBlobDeletedForTwitterId('42', { pubkeyHint: account.pubkey })
    expect((await mergeRoamingSyncIntoLocal()).removed).toBe(1)
  })

  it('keeps another key that is bound to the same X user', async () => {
    const { account: old } = await accounts.generateNewAccount()
    const { account: current } = await accounts.generateNewAccount()
    await openVault(bound(current, '42', 1))
    await markEasyBlobDeletedForTwitterId('42', { pubkeyHint: old.pubkey })
    expect((await mergeRoamingSyncIntoLocal()).removed).toBe(0)
    expect(vault.getAccountById(current.id)).toBeTruthy()
  })

  it('keeps the key when it was bound again after the marker', async () => {
    const { account } = await accounts.generateNewAccount()
    await openVault(bound(account, '42', Date.now() + 60_000))
    await markEasyBlobDeletedForTwitterId('42', { pubkeyHint: account.pubkey })
    expect((await mergeRoamingSyncIntoLocal()).removed).toBe(0)
  })
})

describe('roaming turned off', () => {
  it('writes nothing to Chrome Sync when a key is bound or created', async () => {
    await setBrowserKeyRoaming(false)
    await signedInOnX('1')
    await call(onboarding, 'onboarding_easyCreate')
    const id = vault.getActiveAccountId()!
    await call(vaultHandlers, 'bindAccountToX', {
      accountId: id,
      twitterId: '2',
    })
    expect(await readEasyBlob()).toBeNull()
    expect((await readEasyBlobsMap()).byTwitterId).toEqual({})
    expect((await readXNostrBindings()).byTwitterId).toEqual({})
  })
})

describe('onboarding_createVault', () => {
  it('refuses to replace a vault that holds keys', async () => {
    const { account } = await accounts.generateNewAccount()
    const { account: extra } = await accounts.generateNewAccount()
    await openVault(account)
    await expect(
      call(onboarding, 'onboarding_createVault', {
        account: extra,
        password: 'another-password',
      }),
    ).rejects.toThrow('already exists')
    expect(vault.getAccountById(account.id)).toBeTruthy()
  })
})

describe('Demo mode', () => {
  it.each([
    ['publishRelayList', {}],
    ['signEvent', { event: { kind: 24242, created_at: 1, tags: [], content: '' } }],
    ['signAndPublishEvent', { event: { kind: 0, created_at: 1, tags: [], content: '{}' } }],
  ])('%s signs and sends nothing', async (name, params) => {
    const socket = vi.fn()
    vi.stubGlobal('WebSocket', socket)
    const { account } = await accounts.generateNewAccount()
    await openVault(account)
    await chrome.storage.local.set({ [APP_MODE_STORAGE_KEY]: 'demo' })
    await expect(call(publish, name, params)).rejects.toThrow('Demo mode')
    expect(socket).not.toHaveBeenCalled()
  })
})
