import { finalizeEvent, generateSecretKey, SimplePool } from 'nostr-tools'
import { beforeEach, expect, it } from 'vitest'
import { buildKind37909Event } from '../lib/nostr/kind-37909'
import { SimplePoolAdapter } from './adapters'
import { FakeSocket, world } from './test-fake-relay-socket'

/** The pool of the app with the same options. Only the socket is replaced. */
function adapter() {
  const pool = new SimplePool({ enableReconnect: false })
  ;(pool as unknown as { _WebSocket: unknown })._WebSocket = FakeSocket
  return new SimplePoolAdapter(pool)
}
const RELAY = 'wss://relay.example'
beforeEach(() => {
  world.state = 'up'
  world.events = []
  world.asked = []
})

async function trust(key: Uint8Array, pubkey: string, createdAt: number) {
  return finalizeEvent(
    await buildKind37909Event({ pubkey, value: '1', delegate: true, context: 'rate:information', content: '', createdAt }),
    key,
  )
}

it('control: an answer with EOSE is complete', async () => {
  await adapter().query({ relayUrl: RELAY, filter: { kinds: [37909] }, onEvent: () => {} })
  expect(world.asked).toHaveLength(1)
})

it.each(['refused', 'drops', 'closes'] as const)(
  'a relay that %s is not a complete answer',
  async (state) => {
    const key = generateSecretKey()
    world.events = [
      await trust(key, 'a'.repeat(64), 1_000),
      await trust(key, 'b'.repeat(64), 2_000),
    ]
    world.state = state
    const answer = await adapter()
      .query({ relayUrl: RELAY, filter: { kinds: [37909], limit: 200 }, onEvent: () => {} })
      .then(() => 'complete', () => 'failed')
    expect(answer).toBe('failed')
  },
)

it('a live subscription to a relay that refused has no end of stored events', async () => {
  world.state = 'refused'
  const calls: string[] = []
  await new Promise<void>((resolve) => {
    adapter().subscribe({
      relayUrl: RELAY,
      filter: { kinds: [37909] },
      onEvent: () => {},
      onEose: () => void calls.push('eose'),
      onClose: () => {
        calls.push('close')
        setTimeout(resolve, 0)
      },
    })
  })
  expect(calls).toEqual(['close'])
})

it('a relay that is down does not spoil the answer of another', async () => {
  world.events = [await trust(generateSecretKey(), 'a'.repeat(64), 1_000)]
  const ask = (...urls: string[]) => adapter().queryEvents(urls, { kinds: [37909] })
  expect(await ask('wss://down.example', RELAY, 'wss://other.example')).toHaveLength(1)
  await expect(ask('wss://down.example', 'wss://down.other')).rejects.toThrow()
})

it('asks no relay before the user has agreed', async () => {
  let agreed = false
  const pool = new SimplePool({ enableReconnect: false })
  ;(pool as unknown as { _WebSocket: unknown })._WebSocket = FakeSocket
  const gated = new SimplePoolAdapter(pool, async () => agreed)
  const event = await trust(generateSecretKey(), 'a'.repeat(64), 1_000)
  await expect(gated.queryEvents([RELAY], { kinds: [0] })).rejects.toThrow('not agreed')
  await expect(gated.publish(RELAY, event)).rejects.toThrow('not agreed')
  expect(world.asked).toEqual([])
  agreed = true
  await gated.queryEvents([RELAY], { kinds: [0] })
  expect(world.asked).toHaveLength(1)
})
