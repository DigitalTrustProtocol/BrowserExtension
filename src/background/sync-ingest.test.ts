/** Relay ingest rules: accepted kinds, future dates, and forward-only slots. */
import 'fake-indexeddb/auto'
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  type Event,
} from 'nostr-tools'
import { afterEach, describe, expect, it } from 'vitest'
import { AttentionXRepository, deleteAttentionXDatabase } from '../storage'
import { buildKind37909Event } from '../lib/nostr/kind-37909'
import { buildKind37910Event } from '../lib/nostr/kind-37910'
import { buildKind37911Event } from '../lib/nostr/kind-37911'
import { RepositorySyncAdapter } from './adapters'

const NOW = 1_700_000_000
const alice = generateSecretKey()
const target = getPublicKey(generateSecretKey())
const open: AttentionXRepository[] = []
let sequence = 0

afterEach(async () => {
  for (const repository of open.splice(0)) repository.close()
  for (let index = 1; index <= sequence; index += 1) {
    await deleteAttentionXDatabase(`sync-ingest-${index}`)
  }
})

async function setup() {
  sequence += 1
  const repository = await AttentionXRepository.open({
    name: `sync-ingest-${sequence}`,
  })
  open.push(repository)
  const adapter = new RepositorySyncAdapter(repository, {
    now: () => NOW * 1_000,
  })
  return { repository, adapter }
}

async function trust(createdAt: number, value: '1' | '-1' | '' = '1'): Promise<Event> {
  return finalizeEvent(
    await buildKind37909Event({ pubkey: target, value, createdAt }),
    alice,
  )
}

describe('relay ingest', () => {
  it('stores avatar trust and binds on x.com, and refuses other scopes', async () => {
    const { adapter, repository } = await setup()
    const avatar = { subject: 'user:id:7', createdAt: NOW }
    const own = finalizeEvent(
      await buildKind37910Event({ ...avatar, scope: 'x.com', value: '1' }),
      alice,
    )
    const bind = finalizeEvent(
      await buildKind37911Event({ ...avatar, scope: 'x.com', pubkey: target }),
      alice,
    )
    const elsewhere = finalizeEvent(
      await buildKind37910Event({ ...avatar, scope: 'other.com', value: '1' }),
      alice,
    )
    await expect(adapter.ingestEvent(own)).resolves.toBe('stored')
    await expect(adapter.ingestEvent(bind)).resolves.toBe('stored')
    await expect(adapter.ingestEvent(own)).resolves.toBe('duplicate')
    await expect(adapter.ingestEvent(elsewhere)).resolves.toBe('rejected')
    expect(await repository.getEvent(bind.id)).toMatchObject({ p: target })
  })

  it('refuses an event dated more than ten minutes ahead', async () => {
    const { adapter } = await setup()
    await expect(adapter.ingestEvent(await trust(NOW + 601))).resolves.toBe('rejected')
    await expect(adapter.ingestEvent(await trust(NOW + 600))).resolves.toBe('stored')
  })
})

describe('forward only', () => {
  it('cancels a statement with a later one, and never goes back', async () => {
    const { adapter, repository } = await setup()
    const first = await trust(NOW - 20)
    const cancel = await trust(NOW - 10, '')
    await expect(adapter.ingestEvent(first)).resolves.toBe('stored')
    await expect(adapter.ingestEvent(cancel)).resolves.toBe('stored')
    await expect(adapter.ingestEvent(first)).resolves.toBe('duplicate')
    expect(await repository.getEventsByKind(37909)).toMatchObject([
      { id: cancel.id },
    ])
  })

  it('ignores a kind 5 from the author', async () => {
    const { adapter, repository } = await setup()
    const event = await trust(NOW - 10)
    await adapter.ingestEvent(event)
    const kind5 = finalizeEvent(
      {
        kind: 5,
        created_at: NOW,
        tags: [['e', event.id], ['k', '37909']],
        content: '',
      },
      alice,
    )
    await expect(adapter.ingestEvent(kind5)).resolves.toBe('rejected')
    expect(await repository.getEvent(event.id)).toBeDefined()
  })
})

describe('relay lists', () => {
  it('keeps the newest list per author', async () => {
    const { adapter } = await setup()
    const list = (url: string, createdAt: number) =>
      finalizeEvent(
        { kind: 10002, created_at: createdAt, tags: [['r', url]], content: '' },
        alice,
      )
    await adapter.ingestEvent(list('wss://new.example', NOW))
    await expect(
      adapter.ingestEvent(list('wss://old.example', NOW - 1)),
    ).resolves.toBe('duplicate')
    const author = getPublicKey(alice)
    expect(await adapter.listWriteRelays([author, target])).toEqual(
      new Map([[author, ['wss://new.example']]]),
    )
  })
})
