import { generateSecretKey, getPublicKey, finalizeEvent, type Event } from 'nostr-tools'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SimplePoolAdapter } from '../../../../background/adapters.ts'
import { resetChromeStorage } from '../../../../background/test-chrome-mock.ts'
import { profileCache } from './state.ts'
import {
  dropObsoleteKind0StorageKeys,
  loadProfileToReplace,
  peekProfileMetadata,
  resetKind0DisplayCacheForTests,
  saveKind0Event,
  setKind0RecordStore,
  type Kind0RecordStore,
} from './profile-handlers.ts'

const PUBKEY = 'a'.repeat(64)

afterEach(() => {
  resetKind0DisplayCacheForTests()
  resetChromeStorage()
})

function memoryStore(): Kind0RecordStore & {
  saved: Event[]
} {
  const rows = new Map<string, Record<string, unknown>>()
  const saved: Event[] = []
  return {
    saved,
    async read(pubkey) {
      return rows.get(pubkey) ?? null
    },
    async save(event) {
      saved.push(event)
      rows.set(event.pubkey, JSON.parse(event.content) as Record<string, unknown>)
    },
  }
}

describe('loadProfileToReplace', () => {
  const profile = (secret: Uint8Array, name: string, created_at: number) =>
    finalizeEvent(
      { kind: 0, created_at, tags: [], content: JSON.stringify({ name, bot: false }) },
      secret,
    )

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('asks the relays also when something is stored, and gives every field of the newest', async () => {
    const secret = generateSecretKey()
    const events: Event[] = [profile(secret, 'Newest', 20), profile(secret, 'Older', 10)]
    vi.spyOn(SimplePoolAdapter.prototype, 'queryEvents').mockResolvedValue(events)
    let kept = profile(secret, 'Stored', 5)
    setKind0RecordStore({
      read: async () => JSON.parse(kept.content) as Record<string, unknown>,
      save: async (event) => {
        if (event.created_at > kept.created_at) kept = event as typeof kept
      },
    })
    await expect(loadProfileToReplace(getPublicKey(secret))).resolves.toEqual({
      name: 'Newest',
      bot: false,
    })
  })

  it('fails when no relay answers, instead of saying that there is none', async () => {
    vi.spyOn(SimplePoolAdapter.prototype, 'queryEvents').mockRejectedValue(new Error('no answer'))
    await expect(loadProfileToReplace(PUBKEY)).rejects.toThrow('no answer')
  })
})

describe('peekProfileMetadata', () => {
  it('returns in-memory metadata without reading the store', async () => {
    profileCache.set(PUBKEY, {
      metadata: { name: 'Cached' },
      fetchedAt: 1,
    })
    await expect(peekProfileMetadata(PUBKEY)).resolves.toEqual({ name: 'Cached' })
  })

  it('returns the kind 0 event stored for that pubkey', async () => {
    setKind0RecordStore({
      async read(pubkey) {
        return pubkey === PUBKEY ? { name: 'Stored' } : null
      },
      async save() {},
    })
    await expect(peekProfileMetadata(PUBKEY)).resolves.toEqual({ name: 'Stored' })
  })

  it('returns null when nothing is stored', async () => {
    await expect(peekProfileMetadata(PUBKEY)).resolves.toBeNull()
  })

  it('saves a signed kind 0 event and does not write a profile key', async () => {
    const store = memoryStore()
    setKind0RecordStore(store)
    const secret = generateSecretKey()
    const event = finalizeEvent(
      {
        kind: 0,
        created_at: 10,
        tags: [],
        content: JSON.stringify({ name: 'Live' }),
      },
      secret,
    )
    await saveKind0Event(event)
    expect(getPublicKey(secret)).toBe(event.pubkey)
    await expect(peekProfileMetadata(event.pubkey)).resolves.toEqual({ name: 'Live' })
    expect(store.saved).toHaveLength(1)
    const chromeKeys = Object.keys(await chrome.storage.local.get(null))
    expect(chromeKeys.some((key) => key.startsWith('profile_'))).toBe(false)
    expect(chromeKeys).not.toContain('kind0DisplayCache')
  })
})

describe('dropObsoleteKind0StorageKeys', () => {
  it('removes leftover profile keys and leaves other settings', async () => {
    await chrome.storage.local.set({
      [`profile_${PUBKEY}`]: { metadata: { name: 'Old' }, fetchedAt: 1 },
      kind0DisplayCache: { entries: {} },
      inactiveRelays: ['wss://nos.lol'],
    })
    await dropObsoleteKind0StorageKeys()
    const stored = await chrome.storage.local.get(null)
    expect(stored[`profile_${PUBKEY}`]).toBeUndefined()
    expect(stored.kind0DisplayCache).toBeUndefined()
    expect(stored.inactiveRelays).toEqual(['wss://nos.lol'])
  })
})
