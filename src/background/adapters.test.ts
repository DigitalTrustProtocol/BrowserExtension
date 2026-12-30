import 'fake-indexeddb/auto'
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  type Event,
  type Filter,
  type SimplePool,
} from 'nostr-tools'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AttentionXRepository,
  deleteAttentionXDatabase,
} from '../storage'
import { buildKind37909Event } from '../lib/nostr/kind-37909'
import { buildKind37914Event } from '../lib/nostr/kind-37914'
import { RelayUnreachableError } from '../relay'
import {
  RepositoryOutboxAdapter,
  RepositorySyncAdapter,
  SimplePoolAdapter,
} from './adapters'

const event: Event = {
  id: '1'.repeat(64),
  pubkey: '2'.repeat(64),
  created_at: 1,
  kind: 37911,
  tags: [],
  content: '',
  sig: '3'.repeat(128),
}

interface SubscriptionCallbacks {
  maxWait: number
  onevent: (value: Event) => void
  oneose: () => void
  onclose: (reasons: Array<{ url: string; reason: string }>) => void
}

class FakePool {
  filter?: Filter
  callbacks?: SubscriptionCallbacks
  readonly close = vi.fn()

  subscribe(
    _relays: string[],
    filter: Filter,
    callbacks: SubscriptionCallbacks,
  ) {
    this.filter = filter
    this.callbacks = callbacks
    return { close: this.close }
  }
}

const databaseNames: string[] = []

afterEach(async () => {
  vi.useRealTimers()
  for (const name of databaseNames.splice(0)) {
    await deleteAttentionXDatabase(name)
  }
})

describe('SimplePoolAdapter', () => {
  it('resolves only on actual EOSE and passes a bounded filter', async () => {
    const pool = new FakePool()
    const adapter = new SimplePoolAdapter(pool as unknown as SimplePool)
    const query = adapter.queryEvents(
      ['wss://relay.example'],
      { kinds: [37911], limit: 1 },
    )
    pool.callbacks?.onevent(event)
    pool.callbacks?.oneose()

    await expect(query).resolves.toEqual([event])
    expect(pool.filter?.limit).toBe(1)
    expect(pool.callbacks?.maxWait).toBeGreaterThan(5_000)
  })

  it('rejects its explicit timeout before the library EOSE timeout', async () => {
    vi.useFakeTimers()
    const pool = new FakePool()
    const adapter = new SimplePoolAdapter(pool as unknown as SimplePool)
    const query = adapter.queryEvents(
      ['wss://relay.example'],
      { kinds: [37911], limit: 1 },
    )
    const rejection = expect(query).rejects.toThrow('timed out before EOSE')

    await vi.advanceTimersByTimeAsync(5_000)
    await rejection
    expect(pool.close).toHaveBeenCalledWith('attentionx query timeout')
  })

  it('rejects overflow instead of treating it as a complete query', async () => {
    const pool = new FakePool()
    const adapter = new SimplePoolAdapter(pool as unknown as SimplePool)
    const query = adapter.queryEvents(
      ['wss://relay.example'],
      { kinds: [37911], limit: 1 },
    )
    pool.callbacks?.onevent(event)
    pool.callbacks?.onevent({ ...event, id: '4'.repeat(64) })
    pool.callbacks?.oneose()

    await expect(query).rejects.toThrow('exceeded limit 1')
    expect(pool.close).toHaveBeenCalledWith('attentionx query overflow')
  })

  it('keeps a live subscribe open after EOSE', async () => {
    const pool = new FakePool()
    const adapter = new SimplePoolAdapter(pool as unknown as SimplePool)
    const events: Event[] = []
    let eose = false
    const sub = adapter.subscribe({
      relayUrl: 'wss://relay.example',
      filter: { kinds: [37909] },
      onEvent: (value) => {
        events.push(value)
      },
      onEose: () => {
        eose = true
      },
    })
    pool.callbacks?.onevent(event)
    pool.callbacks?.oneose()
    expect(events).toEqual([event])
    await Promise.resolve() // A failure would follow at once.
    expect(eose).toBe(true)
    expect(pool.close).not.toHaveBeenCalled()
    sub.close('done')
    expect(pool.close).toHaveBeenCalledWith('done')
  })
})

describe('SimplePoolAdapter publish', () => {
  function adapterFor(publish: () => Promise<string>[]): SimplePoolAdapter {
    return new SimplePoolAdapter({ publish } as unknown as SimplePool)
  }

  it('rejects when the pool resolves with a connection failure', async () => {
    const adapter = adapterFor(() => [
      Promise.resolve('connection failure: connection timed out'),
    ])
    await expect(
      adapter.publish('wss://relay.example', event),
    ).rejects.toBeInstanceOf(RelayUnreachableError)
  })

  it.each(['publish timed out', 'relay connection closed'])(
    'counts "%s" as no answer from the relay',
    async (message) => {
      const adapter = adapterFor(() => [Promise.reject(new Error(message))])
      await expect(
        adapter.publish('wss://relay.example', event),
      ).rejects.toBeInstanceOf(RelayUnreachableError)
    },
  )

  it('keeps a refusal by the relay as its own error', async () => {
    const adapter = adapterFor(() => [
      Promise.reject(new Error('blocked: not on the list')),
    ])
    const refused = adapter.publish('wss://relay.example', event)
    await expect(refused).rejects.toThrow('blocked: not on the list')
    await expect(refused).rejects.not.toBeInstanceOf(RelayUnreachableError)
  })

  it('resolves when the relay accepts the event', async () => {
    const adapter = adapterFor(() => [Promise.resolve('')])
    await expect(
      adapter.publish('wss://relay.example', event),
    ).resolves.toBeUndefined()
  })
})

describe('repository adapters', () => {
  it('keeps explicit exhausted outbox delivery terminal', async () => {
    const name = `attentionx-adapter-outbox-${Date.now()}`
    databaseNames.push(name)
    const repository = await AttentionXRepository.open({ name })
    await repository.storeEventAndEnqueue(
      event,
      ['wss://relay.example'],
      1,
    )
    await repository.recordOutboxAttempt(
      event.id,
      'wss://relay.example',
      { ok: false, exhausted: true, error: 'terminal' },
      2,
    )
    const adapter = new RepositoryOutboxAdapter(repository)
    const entry = await adapter.get(event.id)

    expect(entry?.relays['wss://relay.example']).toMatchObject({
      status: 'exhausted',
      attempts: 1,
    })
    await adapter.enqueue(entry!)
    expect(
      (await repository.getOutbox(event.id))?.relays['wss://relay.example'],
    ).toMatchObject({ status: 'exhausted', attempts: 1 })
    repository.close()
  })

  it('does not recreate outbox rows on complete after delete', async () => {
    const name = `attentionx-adapter-outbox-delete-${Date.now()}`
    databaseNames.push(name)
    const repository = await AttentionXRepository.open({ name })
    await repository.storeEventAndEnqueue(
      event,
      ['wss://relay.example'],
      1,
    )
    await repository.clearOutboxHold(event.id, 1)
    const adapter = new RepositoryOutboxAdapter(repository)
    const claimed = await adapter.claim(event.id, 'wss://relay.example', 1)
    expect(claimed?.attempts).toBe(1)

    await repository.deleteOutbox(event.id)
    const result = await adapter.complete(event.id, 'wss://relay.example', 1, {
      status: 'delivered',
      attempts: 1,
      nextAttemptAt: 2,
      lastAttemptAt: 1,
      deliveredAt: 2,
    })
    expect(result).toBe('missing')
    expect(await repository.getOutbox(event.id)).toBeUndefined()
    repository.close()
  })
})

describe('RepositorySyncAdapter ingest scopes', () => {
  it('stores global 37909 and rejects nostr-scope 37914', async () => {
    const name = `attentionx-adapter-scope-${Date.now()}`
    databaseNames.push(name)
    const repository = await AttentionXRepository.open({ name })
    const adapter = new RepositorySyncAdapter(repository)
    const secretKey = generateSecretKey()
    const globalTrust = finalizeEvent(
      await buildKind37909Event({
        pubkey: getPublicKey(secretKey),
        value: '1',
        delegate: true,
        context: 'rate:information',
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    const nostrRating = finalizeEvent(
      await buildKind37914Event({
        subject: { type: 'i', value: 'post:id:9' },
        score: '50',
        scopes: ['nostr'],
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    const xRating = finalizeEvent(
      await buildKind37914Event({
        subject: { type: 'i', value: 'post:id:9' },
        score: '50',
        scopes: ['x.com'],
        createdAt: 1_700_000_001,
      }),
      secretKey,
    )

    await expect(adapter.ingestEvent(globalTrust)).resolves.toBe('stored')
    await expect(adapter.ingestEvent(nostrRating)).resolves.toBe('rejected')
    await expect(adapter.ingestEvent(xRating)).resolves.toBe('stored')
    expect(await repository.getEvent(globalTrust.id)).toBeDefined()
    expect(await repository.getEvent(nostrRating.id)).toBeUndefined()
    expect(await repository.getEvent(xRating.id)).toBeDefined()
    repository.close()
  })

  it('drops trust and ratings for pruned subjects so a full refresh does not refill them', async () => {
    const name = `attentionx-adapter-pruned-${Date.now()}`
    databaseNames.push(name)
    const repository = await AttentionXRepository.open({ name })
    const adapter = new RepositorySyncAdapter(repository, {
      isPrunedSubject: (subject) => subject === 'post:id:9',
    })
    const secretKey = generateSecretKey()
    const prunedTrust = finalizeEvent(
      await buildKind37914Event({
        subject: { type: 'i', value: 'post:id:9' },
        score: '80',
        scopes: ['x.com'],
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    const prunedRating = finalizeEvent(
      await buildKind37914Event({
        subject: { type: 'i', value: 'post:id:9' },
        score: '50',
        scopes: ['x.com'],
        createdAt: 1_700_000_001,
      }),
      secretKey,
    )
    const otherPost = finalizeEvent(
      await buildKind37914Event({
        subject: { type: 'i', value: 'post:id:10' },
        score: '80',
        scopes: ['x.com'],
        createdAt: 1_700_000_002,
      }),
      secretKey,
    )

    await expect(adapter.ingestEvent(prunedTrust)).resolves.toBe('duplicate')
    await expect(adapter.ingestEvent(prunedRating)).resolves.toBe('duplicate')
    await expect(adapter.ingestEvent(otherPost)).resolves.toBe('stored')
    expect(await repository.getEvent(prunedTrust.id)).toBeUndefined()
    expect(await repository.getEvent(prunedRating.id)).toBeUndefined()
    repository.close()
  })

  it('persists cursor retry state instead of forcing attempts to 0', async () => {
    const name = `attentionx-adapter-cursor-${Date.now()}`
    databaseNames.push(name)
    const repository = await AttentionXRepository.open({ name })
    const adapter = new RepositorySyncAdapter(repository)
    await adapter.setCursor({
      relayUrl: 'wss://relay.example',
      scope: 'trust:kind:37909:author:aa',
      lastSeenCreatedAt: 50,
      lastEoseAt: 1,
      retry: { attempts: 3, nextRetryAt: 9, lastError: 'stall' },
    })
    await expect(
      adapter.getCursor('wss://relay.example', 'trust:kind:37909:author:aa'),
    ).resolves.toMatchObject({
      lastSeenCreatedAt: 50,
      retry: { attempts: 3, nextRetryAt: 9, lastError: 'stall' },
    })
    repository.close()
  })
})
