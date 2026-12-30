import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { resetChromeStorage } from '../../../../background/test-chrome-mock.ts'

const secret = generateSecretKey()
const pubkey = getPublicKey(secret)
vi.mock('../../../../vault/vault.ts', () => ({ getPrivkey: () => new Uint8Array(32) }))
vi.mock('../../../../vault/crypto/nip01.ts', () => ({
  signEvent: async (event: never) => finalizeEvent(event, secret),
}))
import { config } from './state.ts'
import { resetKind0DisplayCacheForTests, setKind0RecordStore } from './profile-handlers.ts'
import { handlers } from './publish-handlers.ts'

/** A relay that answers every event with this. */
let accepts: boolean
let sent: string[]
class FakeSocket {
  onopen?: () => void
  onmessage?: (message: { data: string }) => void
  constructor() {
    queueMicrotask(() => this.onopen?.())
  }
  send(text: string) {
    sent.push(text)
    const [, event] = JSON.parse(text) as [string, { id: string }]
    this.onmessage?.({ data: JSON.stringify(['OK', event.id, accepts, '']) })
  }
  close() {}
}
const saved: string[] = []
const event = { kind: 0, created_at: 1, tags: [], content: '{"name":"Sample"}' }
const publish = (params: Record<string, unknown>) => handlers.get('signAndPublishEvent')!(params)

beforeEach(() => {
  sent = []
  saved.length = 0
  accepts = true
  vi.stubGlobal('WebSocket', FakeSocket)
  config.relays = ['wss://relay.example']
  setKind0RecordStore({ read: async () => null, save: async (row) => void saved.push(row.id) })
})
afterEach(() => {
  vi.unstubAllGlobals()
  config.relays = []
  resetKind0DisplayCacheForTests()
  resetChromeStorage()
})

it('signs with no other key than the one the profile is for', async () => {
  await expect(publish({ event, pubkey: 'b'.repeat(64) })).rejects.toThrow('Another key')
  expect(sent).toEqual([])
  await expect(publish({ event, pubkey })).resolves.toMatchObject({ sent: 1 })
  expect(saved).toHaveLength(1)
})

it('does not keep a profile that no relay took', async () => {
  accepts = false
  await expect(publish({ event, pubkey })).resolves.toMatchObject({ sent: 0, failed: 1 })
  expect(saved).toEqual([])
})
