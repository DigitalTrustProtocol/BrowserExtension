import 'fake-indexeddb/auto'
import { truncateNpub } from '../shared/format/text.ts'
import { emitTabRemoved, setChromeQueriedTabs } from './test-chrome-mock'
import './test-setup'
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip19,
  type Event,
} from 'nostr-tools'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { APP_MODE_STORAGE_KEY } from '../shared/app-mode'
import {
  OPERATOR_LIFECYCLE_KEY,
  nextLifecycleOnClear,
  nextLifecycleOnPersist,
} from '../shared/operator-lifecycle.ts'
import type {
  RelayQueryRequest,
} from '../relay'
import {
  OUTBOX_HOLD_ALARM,
  OUTBOX_HOLD_MAX_MS,
  OUTBOX_HOLD_MS,
} from '../relay'
import {
  AttentionXRepository,
  deleteAttentionXDatabase,
  eventAddress,
} from '../storage'
import { buildKind10011Event } from '../lib/nostr/kind-10011'
import { buildKind37909Event } from '../lib/nostr/kind-37909'
import { buildKind37910Event } from '../lib/nostr/kind-37910'
import { buildKind37911Event } from '../lib/nostr/kind-37911'
import { buildKind37914Event } from '../lib/nostr/kind-37914'
import {
  BACKGROUND_API_VERSION,
  PROFILE_METADATA_UPDATED_MESSAGE,
  type EventsState,
  type OutboxState,
  type QueryTrustBatchResult,
  type StorageRetentionState,
} from '../shared/contracts'
import type {
  BindingQueryResult,
  RatingQueryResult,
  SignerBindingsQueryResult,
  TrustQueryResult,
} from '../graph/types'
import {
  STORAGE_PRUNE_ALARM,
  STORAGE_PRUNE_PERIOD_MIN,
  STORAGE_RETENTION_DEFAULTS,
} from '../shared/storage-retention'
import { demoActorPubkey, demoOperatorPubkey } from '../shared/demo-actor-key.ts'
import {
  DEMO_TALLY_WITNESS_IDS,
  DEMO_WOT_CHAIN,
  planDemoIdentity,
} from '../shared/demo-wot'
import {
  VIEWER_BOUND_ERROR,
  VIEWER_NO_IDENTITY_ERROR,
} from '../shared/session-actor.ts'
import { SERVER_READ_ONLY_ERROR } from '../shared/server-list'
import type { GraphResolver } from './resolver-client'
import { GRAPH_VIEW_MESSAGE } from '../shared/graph-deeplink'
import { OPEN_NOTES_ON_LAUNCH_KEY } from '../shared/selected-subject'
import { MAINTENANCE_ALARM, WOT_SYNC_INTERVAL_DEFAULT_MINUTES } from '../shared/wot-sync-interval'
import {
  LIVE_SYNC_KEEPALIVE_ALARM,
  LIVE_SYNC_KEEPALIVE_PERIOD_MIN,
} from '../shared/sync-strategy'
import { buildAuthorTrustSyncFilter, buildXAccountTrustDiscoveryFilter } from '../relay/filters'
import {
  AttentionXBackend,
  OUTBOX_LIVE_ONLY_ERROR,
  type BackgroundRelayTransport,
  type BackgroundSettingsStore,
  type StoredBackgroundSettings,
} from './backend'
import { resetPanelSessionControllerForTests } from './panel-session-controller.ts'
import { clearCachedFocusedProductTab } from './focused-tab-cache.ts'
import type { PanelSessionSnapshot } from '../shared/panel-session.ts'
import * as vault from '../vault/vault.ts'
import * as accounts from '../accounts/accounts.ts'
import { hexToBytes } from '../vault/crypto/utils.ts'
import { peekProfileMetadata, forgetProfileMetadata } from '../lib/nostr/nip07/bg/profile-handlers.ts'
import { handlers as vaultRpcHandlers } from '../vault/bg/vault-handlers.ts'
import { openRecoveryFile } from '../accounts/bg/onboarding-handlers.ts'
import {
  readXNostrBindings,
  upsertXNostrBinding,
} from '../vault/x-nostr-bindings-sync.ts'
import {
  toLocalAccountEntry,
  writeLocalAccounts,
} from '../accounts/local-account-mirror.ts'

let sequence = 0
const repositories: AttentionXRepository[] = []
const databaseNames: string[] = []

function hex(bytes: Uint8Array): string {
  return [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('')
}

async function bindActiveVaultToX(twitterId: string): Promise<void> {
  const accountId = vault.getActiveAccountId()
  if (!accountId) throw new Error('No active vault account')
  await vault.setAccountXBinding(accountId, twitterId, Date.now())
}

async function expectDemoChainDegrees(
  storage: AttentionXRepository,
  rootPubkey: string,
): Promise<void> {
  const rows = await storage.getEventsByKind(37910)
  const trusts = (author: string, twitterId: string): boolean =>
    rows.some(
      (event) =>
        event.pubkey === author &&
        event.i === `user:id:${twitterId}` &&
        event.v === '1' &&
        event.delegated === true &&
        event.s === 'x.com',
    )
  expect(trusts(rootPubkey, '44196397')).toBe(true)
  expect(trusts(demoActorPubkey('44196397'), '34743251')).toBe(true)
  expect(trusts(demoActorPubkey('34743251'), '13298072')).toBe(true)
  expect(trusts(demoActorPubkey('13298072'), '11348282')).toBe(true)
  expect(trusts(rootPubkey, '34743251')).toBe(false)
  expect(trusts(rootPubkey, '13298072')).toBe(false)
  expect(trusts(rootPubkey, '11348282')).toBe(false)
}

/** What the panels show after a demo seed, from the live walk (docs/demo-wot.md). */
async function expectDemoPanels(backend: AttentionXBackend): Promise<void> {
  const identity = planDemoIdentity()
  const ask = <T>(type: string, value: string): Promise<T> =>
    backend.handleRequest({
      type,
      version: 1,
      subject: { type: value.startsWith('user:id:') ? 'i' : 'p', value },
    } as never) as Promise<T>
  const chain = ['44196397', '34743251', '13298072', '11348282']
  for (const [index, twitterId] of chain.entries()) {
    const trust = await ask<TrustQueryResult>('QUERY_TRUST', `user:id:${twitterId}`)
    expect(trust).toMatchObject({ resolution: 'trusted', degree: index + 1 })
  }
  const nasa = await ask<TrustQueryResult>('QUERY_TRUST', 'user:id:11348282')
  expect(nasa).toMatchObject({ trust: 3, distrust: 1 })

  const elonKey = demoActorPubkey(identity.verifiedAvatarId)
  const spacexKey = demoActorPubkey(identity.bioAvatarId)
  const winner = identity.tallyWinnerPubkey
  const loser = identity.tallyLoserPubkey
  expect(
    await ask<BindingQueryResult>('QUERY_BINDING', `user:id:${identity.verifiedAvatarId}`),
  ).toMatchObject({ identityLink: elonKey, verified: true, resolvedSigner: elonKey })
  expect(
    await ask<BindingQueryResult>('QUERY_BINDING', `user:id:${identity.bioAvatarId}`),
  ).toMatchObject({ identityLink: spacexKey, verified: false, resolvedSigner: spacexKey })
  const tally = await ask<BindingQueryResult>(
    'QUERY_BINDING',
    `user:id:${identity.tallyAvatarId}`,
  )
  expect(tally).toMatchObject({ identityLink: '', verified: false, resolvedSigner: winner })
  expect(tally.pairs?.map(({ pubkey, count, active }) => ({ pubkey, count, active }))).toEqual([
    { pubkey: winner, count: 2, active: true },
    { pubkey: loser, count: 1, active: false },
  ])

  const signerList = async (pubkey: string) =>
    (await ask<SignerBindingsQueryResult>('QUERY_SIGNER_BINDINGS', pubkey)).avatars
  expect(await signerList(elonKey)).toEqual([
    { avatar: `user:id:${identity.verifiedAvatarId}`, count: 1, verified: true },
  ])
  expect(await signerList(spacexKey)).toEqual([
    { avatar: `user:id:${identity.bioAvatarId}`, count: 1, verified: false },
  ])
  expect(await signerList(winner)).toEqual([
    { avatar: `user:id:${identity.tallyAvatarId}`, count: 2, verified: false },
  ])
  expect(await signerList(loser)).toEqual([])
}

async function expectYouOutIncludesElon(
  backend: AttentionXBackend,
  rootPubkey: string,
): Promise<void> {
  const youOut = (await backend.handleRequest({
    type: 'QUERY_OUTGOING_TRUST',
    version: 1,
    subject: { type: 'p', value: rootPubkey },
  })) as {
    statements: { subject: { type: string; value: string } }[]
  }
  expect(
    youOut.statements.some(
      (row) =>
        row.subject.type === 'i' && row.subject.value === 'user:id:44196397',
    ),
  ).toBe(true)
}

async function publishOutboxNow(
  backend: AttentionXBackend,
  eventId: string,
): Promise<unknown> {
  return backend.handleRequest({
    type: 'PUBLISH_OUTBOX_NOW',
    version: 1,
    eventId,
  })
}

class MemorySettings implements BackgroundSettingsStore {
  value: unknown

  constructor(value: unknown) {
    this.value = value
  }

  async read(): Promise<unknown> {
    return structuredClone(this.value)
  }

  async write(settings: StoredBackgroundSettings): Promise<void> {
    this.value = structuredClone(settings)
  }
}

function hangUntilAbort(signal?: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal?.aborted) {
      reject(new Error('aborted'))
      return
    }
    if (!signal) return
    signal.addEventListener('abort', () => reject(new Error('aborted')), {
      once: true,
    })
  })
}

class FakeRelay implements BackgroundRelayTransport {
  readonly published: Event[] = []
  readonly filters: RelayQueryRequest['filter'][] = []
  queryResults: Event[] = []
  queryEventBatches: Event[][] = []
  queryEventsCalls = 0
  queryEventFilters: RelayQueryRequest['filter'][] = []
  hangUntilAbort = false
  subscribeCalls = 0
  readonly subscribedUrls: string[] = []
  readonly released: string[] = []

  async query(request: RelayQueryRequest): Promise<void> {
    this.filters.push(structuredClone(request.filter))
    if (this.hangUntilAbort && request.signal) {
      await hangUntilAbort(request.signal)
      return
    }
    for (const event of this.queryResults) {
      await request.onEvent(event)
    }
  }

  async queryEvents(
    _relayUrls?: readonly string[],
    _filter?: RelayQueryRequest['filter'],
    signal?: AbortSignal,
  ): Promise<Event[]> {
    this.queryEventsCalls += 1
    if (_filter) this.queryEventFilters.push(structuredClone(_filter))
    if (this.hangUntilAbort) {
      await hangUntilAbort(signal)
      return []
    }
    const events = this.queryEventBatches.shift() ?? this.queryResults
    return events.map((event) => structuredClone(event))
  }

  subscribe = (request: {
    relayUrl: string
    filter: RelayQueryRequest['filter']
    onEvent: (event: Event) => void | Promise<void>
    onEose?: () => void
    onClose?: (reason: string) => void
    signal?: AbortSignal
  }) => {
    this.subscribeCalls += 1
    this.subscribedUrls.push(request.relayUrl)
    this.filters.push(structuredClone(request.filter))
    let closed = false
    queueMicrotask(() => {
      if (!closed) request.onEose?.()
    })
    request.signal?.addEventListener(
      'abort',
      () => {
        closed = true
      },
      { once: true },
    )
    return {
      close: () => {
        closed = true
      },
    }
  }

  releaseRelay(relayUrl: string): void {
    this.released.push(relayUrl)
  }

  async publish(_relayUrl: string, event: Event): Promise<void> {
    this.published.push(structuredClone(event))
  }
}

class StubResolver implements GraphResolver {
  trustBatchCalls = 0
  neighborhoodCalls = 0
  ingestCalls = 0
  allowWrites = false
  url = ''

  setUrl(url: string): void {
    this.url = url
  }

  close(): void {}

  async handshake(url: string) {
    return {
      url,
      status: 'up' as const,
      restrictedWrites: !this.allowWrites,
      api: 'v1',
      graphVersion: 3,
      instanceId: 'test',
    }
  }

  async writesAllowed(): Promise<boolean> {
    return this.allowWrites
  }

  async trustQuery(): Promise<never> {
    throw new Error('unused')
  }

  async trustBatch(input: {
    items: Array<{ key: string; subject: { type: string; value: string }; context: string }>
  }) {
    this.trustBatchCalls += 1
    const results: Record<string, unknown> = {}
    for (const item of input.items) {
      results[item.key] = {
        subject: item.subject,
        context: item.context,
        resolution: 'trusted',
        trust: 4,
        distrust: 0,
        trustValue: 4,
        degree: 3,
        connected: true,
        statements: [],
        paths: [],
        sourceEventIds: ['remote'],
        computedAt: 1,
        graphVersion: 11,
        truncated: false,
        followTrustThreshold: 75,
        followTrustRed: 25,
      }
    }
    return { graphVersion: 11, results } as QueryTrustBatchResult
  }

  async ratingQuery(): Promise<never> {
    throw new Error('unused')
  }

  async ratingBatch() {
    return { graphVersion: 1, results: {} }
  }

  async lookupIncoming() {
    return { statements: [], truncated: false }
  }

  async lookupOutgoing() {
    return { statements: [], truncated: false }
  }

  async neighborhood() {
    this.neighborhoodCalls += 1
    return {
      graphVersion: 11,
      centerId: 'i:user:id:42',
      truncated: false,
      nodes: [
        {
          id: 'n1',
          kind: 'twitter_id' as const,
          depth: 0,
          label: 'ada',
          subject: { type: 'i' as const, value: 'user:id:42' },
        },
      ],
      edges: [],
    }
  }

  async ingestEvent() {
    this.ingestCalls += 1
    return { ok: true, restricted: false, message: '' }
  }
}

async function repository(label: string): Promise<AttentionXRepository> {
  const name = `attentionx-background-${label}-${sequence++}`
  databaseNames.push(name)
  const opened = await AttentionXRepository.open({ name })
  repositories.push(opened)
  return opened
}

afterEach(async () => {
  for (const opened of repositories.splice(0)) opened.close()
  for (const name of databaseNames.splice(0)) {
    await deleteAttentionXDatabase(name)
  }
  await resetPanelSessionControllerForTests()
})

// The Google copy is off (google-key-copy.ts). Tests of its code turn it on.
const googleCopy = vi.hoisted(() => ({ on: false }))
vi.mock('../vault/google-key-copy.ts', () => ({
  get GOOGLE_KEY_COPY_ENABLED() {
    return googleCopy.on
  },
}))

afterEach(() => {
  googleCopy.on = false
})

describe('AttentionXBackend integration', () => {
  it('migrates only valid supported events and removes the legacy cache', async () => {
    const secretKey = generateSecretKey()
    const trust = finalizeEvent(
      await buildKind37914Event({
        subject: { type: 'i', value: 'post:id:123' },
        score: '80',
        scopes: ['x.com'],
        createdAt: 100,
      }),
      secretKey,
    )
    const identity = finalizeEvent(
      buildKind10011Event({
        handle: 'nasa',
        twitterId: '11348282',
        proofPostId: '456',
        createdAt: 101,
      }),
      secretKey,
    )
    const unsupported = finalizeEvent(
      { kind: 1, created_at: 99, content: '', tags: [] },
      secretKey,
    )
    const settings = new MemorySettings({
      secretKeyHex: hex(secretKey),
      relays: ['wss://relay.example'],
      cachedEvents: [unsupported, trust, identity, { ...trust, sig: '0'.repeat(128) }],
    })
    const storage = await repository('migration')

    await AttentionXBackend.create({
      repository: storage,
      settingsStore: settings,
      relay: new FakeRelay(),
    })

    expect((await storage.getAllEvents()).map(({ kind }) => kind).sort()).toEqual([
      10011,
      37914,
    ])
    expect(settings.value).toEqual({
      relays: ['wss://relay.example'],
      mode: 'production',
      publishDelaySeconds: 3,
      networkSize: { maxPeople: 2_000, maxClaims: 50_000 },
      signerVolume: {},
      wotMaxDegree: 4,
      followTrustRed: 25,
      followTrustGreen: 75,
      bindingFollow: 'network',
      syncIntervalMinutes: 15,
      timelineRefreshSeconds: 5,
      wotAutoLower: true,
      syncStrategy: 'frontier-interval',
      externalProfilesEnabled: true,
      storageRetention: STORAGE_RETENTION_DEFAULTS,
      graphServerUrl: 'https://graph.trust.dance',
      graphServerCustom: [],
      autoSelfBind: true,
    })
  })

  it('publishes stable kind-37909 subjects and queries the rebuilt graph', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('trust')
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 200_000,
    })

    const target = getPublicKey(generateSecretKey())
    const published = await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'p', value: target },
      value: '1',
    })
    const event = (await storage.getEventsByKind(37909))[0]!

    expect(published).toMatchObject({
      eventId: event.id,
      deliveredTo: 0,
      attemptedRelays: 0,
      deliveryStatus: 'pending',
      heldUntil: 200_000 + OUTBOX_HOLD_MS,
    })
    expect(event.tags).toContainEqual(['p', target])
    expect(event.tags).toContainEqual(['v', '1'])
    expect(event.tags).toContainEqual(['c', 'rate:information'])
    expect(event.tags).toContainEqual(['delegate', '1'])
    expect(event.tags.some((tag) => tag[0] === 'i' || tag[0] === 's')).toBe(false)
    expect(relay.published).toHaveLength(0)

    const flushed = await publishOutboxNow(backend, event.id)
    expect(flushed).toMatchObject({
      eventId: event.id,
      deliveredTo: 1,
      attemptedRelays: 1,
    })
    expect(relay.published).toHaveLength(1)

    const query = await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'p', value: target },
    })
    expect(query).toMatchObject({
      resolution: 'trusted',
      direct: {
        author: getPublicKey(secretKey),
        value: 1,
        connectionKey: (await storage.getEvent(event.id))?.addressKey,
      },
    })

    await backend.handleRequest({
      type: 'PUBLISH_RATING_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'post:id:123' },
      score: '80',
    })
    expect(
      await backend.handleRequest({
        type: 'UPSERT_X_POST_CHROME',
        version: 1,
        posts: [
          {
            postId: '123',
            authorTwitterId: '44196397',
            authorHandle: 'elonmusk',
            headline: 'post trust chrome',
          },
        ],
      }),
    ).toMatchObject({ upserted: 1 })
    expect(
      await backend.handleRequest({
        type: 'GET_X_POST_DISPLAYS',
        version: 1,
        postIds: ['123'],
      }),
    ).toMatchObject({
      '123': {
        headline: 'post trust chrome',
        authorHandle: 'elonmusk',
        authorTwitterId: '44196397',
      },
    })

    await expect(
      backend.handleRequest({
        type: 'PUBLISH_TRUST_STATEMENT',
        version: 1,
        subject: { type: 'i', value: 'user:id:nasa' },
        value: '1',
      }),
    ).rejects.toThrow('decimal digits')

    await backend.handleRequest({
      type: 'CANCEL_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'p', value: target },
    })
    const cancelledEvent = (await storage.getEventsByKind(37909)).find(
      (event) => event.tags.some((tag) => tag[0] === 'v' && tag[1] === ''),
    )
    expect(cancelledEvent).toBeDefined()
    const cancelled = await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'p', value: target },
    })
    expect(cancelled).toMatchObject({
      context: 'rate:information',
      resolution: 'none',
    })

    await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'p', value: target },
      value: '0',
      content: 'Neither endorsed nor opposed.',
    })
    const neutral = (await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'p', value: target },
      format: 'path',
    })) as { direct?: { value: number; content?: string }; resolution: string }
    expect(neutral).toMatchObject({
      resolution: 'none',
      direct: { value: 0, content: 'Neither endorsed nor opposed.' },
    })
    const neutralEvent = (await storage.getEventsByKind(37909)).find((event) =>
      event.tags.some((tag) => tag[0] === 'v' && tag[1] === '0'),
    )
    expect(neutralEvent?.tags.some((tag) => tag[0] === 'delegate')).toBe(false)
  })

  it('lists the avatars that resolve to a signer on QUERY_SIGNER_BINDINGS', async () => {
    const secretKey = generateSecretKey()
    const signerKey = generateSecretKey()
    const signerPubkey = getPublicKey(signerKey).toLowerCase()
    const storage = await repository('signer-bindings')
    await storage.putAvatar({
      twitterId: '424242',
      handle: 'confirmed',
      identityLink: signerPubkey,
      identityLinkAt: 1,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    await storage.ingestEvent({
      event: finalizeEvent(
        await buildKind37911Event({
          subject: 'user:id:424242',
          scope: 'x.com',
          pubkey: signerPubkey,
          createdAt: 10,
        }),
        signerKey,
      ),
    })
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 200_000,
    })
    await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'user:id:424242' },
      value: '1',
    })

    await expect(
      backend.handleRequest({
        type: 'QUERY_SIGNER_BINDINGS',
        version: 1,
        subject: { type: 'p', value: signerPubkey },
      }),
    ).resolves.toEqual({
      subject: { type: 'p', value: signerPubkey },
      avatars: [{ avatar: 'user:id:424242', count: 1, verified: true }],
    })
    await expect(
      backend.handleRequest({
        type: 'QUERY_SIGNER_BINDINGS',
        version: 1,
        subject: { type: 'i', value: 'user:id:424242' },
      }),
    ).rejects.toThrow('Signer bindings subject must be a pubkey')
  })

  it('publishes user:id as kind 37910 and p as kind 37909, with delegate only for Trust', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('trust-kind-delegate')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 200_000,
    })

    const userSubject = { type: 'i' as const, value: 'user:id:424242' }
    const userEvent = async (value: string) => {
      const event = (await storage.getEventsByKind(37910)).find((row) =>
        row.tags.some((tag) => tag[0] === 'i' && tag[1] === userSubject.value) &&
        row.tags.some((tag) => tag[0] === 'v' && tag[1] === value),
      )
      if (!event) throw new Error(`expected kind 37910 value ${value}`)
      return event
    }

    await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: userSubject,
      value: '1',
    })
    const trusted = await userEvent('1')
    expect(trusted.kind).toBe(37910)
    expect(trusted.tags).toContainEqual(['delegate', '1'])
    expect(trusted.tags.some((tag) => tag[0] === 'p')).toBe(false)
    expect(await storage.getEventsByKind(37909)).toHaveLength(0)

    await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: userSubject,
      value: '1',
      delegate: false,
    })
    const endpoint = await userEvent('1')
    expect(endpoint.kind).toBe(37910)
    expect(endpoint.tags.some((tag) => tag[0] === 'delegate')).toBe(false)

    await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: userSubject,
      value: '0',
      delegate: true,
    })
    const neutralUser = await userEvent('0')
    expect(neutralUser.tags.some((tag) => tag[0] === 'delegate')).toBe(false)

    await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: userSubject,
      value: '-1',
    })
    const distrust = await userEvent('-1')
    expect(distrust.tags.some((tag) => tag[0] === 'delegate')).toBe(false)
    expect(await storage.getEventsByKind(37909)).toHaveLength(0)

    const target = getPublicKey(generateSecretKey())
    await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'p', value: target },
      value: '1',
    })
    const signerTrust = (await storage.getEventsByKind(37909)).find((event) =>
      event.tags.some((tag) => tag[0] === 'p' && tag[1] === target),
    )
    expect(signerTrust?.kind).toBe(37909)
    expect(signerTrust?.tags).toContainEqual(['delegate', '1'])

    await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'p', value: target },
      value: '1',
      delegate: false,
    })
    const signerEndpoint = (await storage.getEventsByKind(37909)).find((event) =>
      event.tags.some((tag) => tag[0] === 'p' && tag[1] === target) &&
      event.tags.some((tag) => tag[0] === 'v' && tag[1] === '1'),
    )
    expect(signerEndpoint?.kind).toBe(37909)
    expect(signerEndpoint?.tags.some((tag) => tag[0] === 'delegate')).toBe(false)

    // A relay has it, so taking it back must be published too.
    await backend.handleRequest({ type: 'PUBLISH_OUTBOX_ALL_NOW', version: 1 })

    await backend.handleRequest({
      type: 'CANCEL_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'p', value: target },
    })
    const deleted = (await storage.getEventsByKind(37909)).find((event) =>
      event.tags.some((tag) => tag[0] === 'v' && tag[1] === ''),
    )
    expect(deleted?.tags.some((tag) => tag[0] === 'delegate')).toBe(false)

    await expect(
      backend.handleRequest({
        type: 'PUBLISH_TRUST_STATEMENT',
        version: 1,
        subject: { type: 'p', value: target },
        value: '1',
        delegate: '1' as unknown as boolean,
      }),
    ).rejects.toThrow('Invalid trust statement delegate')
  })

  describe('one person, one trust', () => {
    const account = { type: 'i' as const, value: 'user:id:424242' }

    async function setup(
      name: string,
      input: { key?: 'confirmed' | 'bio' | 'mine' } = {},
    ) {
      const me = generateSecretKey()
      const signerKey = input.key === 'mine' ? me : generateSecretKey()
      const key = getPublicKey(signerKey)
      const storage = await repository(name)
      await storage.putAvatar({
        twitterId: '424242',
        handle: 'person',
        identityLink: input.key ? key : '',
        identityLinkAt: 1,
        createdAt: 1,
        updatedAt: 1,
        lastSeen: 1,
      })
      const confirm = async () =>
        finalizeEvent(
          await buildKind37911Event({
            subject: account.value,
            scope: 'x.com',
            pubkey: key,
            createdAt: 10,
          }),
          signerKey,
        )
      if (input.key === 'confirmed' || input.key === 'mine') {
        await storage.ingestEvent({ event: await confirm() })
      }
      let now = 200_000
      const backend = await AttentionXBackend.create({
        repository: storage,
        settingsStore: new MemorySettings({
          secretKeyHex: hex(me),
          relays: ['wss://relay.example'],
        }),
        relay: new FakeRelay(),
        now: () => now,
      })
      const click = (value: '1' | '0' | '-1') =>
        backend.handleRequest({
          type: 'PUBLISH_TRUST_STATEMENT',
          version: 1,
          subject: account,
          value,
        })
      const remove = () =>
        backend.handleRequest({
          type: 'CANCEL_TRUST_STATEMENT',
          version: 1,
          subject: account,
        })
      const mine = async () => {
        const rows = [
          ...(await storage.getEventsByKind(37909)),
          ...(await storage.getEventsByKind(37910)),
        ].filter((event) => event.pubkey === getPublicKey(me))
        return rows.map((event) => ({
          kind: event.kind,
          value: event.tags.find((tag) => tag[0] === 'v')?.[1],
          at: event.created_at,
        }))
      }
      const seen = async () =>
        ((await backend.handleRequest({
          type: 'QUERY_TRUST',
          version: 1,
          subject: account,
        })) as TrustQueryResult).resolution
      return {
        me, key, storage, backend, confirm, click, remove, mine, seen,
        tick: (ms: number) => { now += ms },
      }
    }

    it('writes to the account while no key is known', async () => {
      const t = await setup('one-no-key')
      await t.click('1')
      expect(await t.mine()).toEqual([
        expect.objectContaining({ kind: 37910, value: '1' }),
      ])
      expect(await t.seen()).toBe('trusted')
    })

    it('writes to a confirmed key on the very first click, and leaves the account alone', async () => {
      const t = await setup('one-confirmed', { key: 'confirmed' })
      await t.click('1')
      expect(await t.mine()).toEqual([
        expect.objectContaining({ kind: 37909, value: '1' }),
      ])
      expect(await t.seen()).toBe('trusted')
      t.tick(1000)
      await t.click('-1')
      expect(await t.mine()).toEqual([
        expect.objectContaining({ kind: 37909, value: '-1' }),
      ])
      expect(await t.seen()).toBe('distrusted')
    })

    it('names the account the user looked at on a statement about its key', async () => {
      const t = await setup('one-seen-account', { key: 'confirmed' })
      const tags = async () => {
        const [event] = await t.storage.getEventsByKind(37909)
        return event!.tags.filter((tag) => ['p', 'i', 's'].includes(tag[0]!))
      }
      await t.click('1')
      expect(await tags()).toEqual([['p', t.key], ['i', account.value], ['s', 'x.com']])
      t.tick(1000)
      await t.backend.handleRequest({
        type: 'PUBLISH_TRUST_STATEMENT',
        version: 1,
        subject: { type: 'p', value: t.key },
        value: '1',
      })
      expect(await tags()).toEqual([['p', t.key]]) // From the key itself no account was seen
    })

    it('does not follow a bio that nobody confirms', async () => {
      const t = await setup('one-bio', { key: 'bio' })
      await t.click('1')
      expect(await t.mine()).toEqual([
        expect.objectContaining({ kind: 37910, value: '1' }),
      ])
    })

    it('writes to the account when the key is my own', async () => {
      const t = await setup('one-mine', { key: 'mine' })
      await t.click('1')
      expect(await t.mine()).toEqual([
        expect.objectContaining({ kind: 37910, value: '1' }),
      ])
    })

    it('writes to a key that only my network names', async () => {
      const t = await setup('one-network')
      const friendKey = generateSecretKey()
      await t.backend.handleRequest({
        type: 'PUBLISH_TRUST_STATEMENT',
        version: 1,
        subject: { type: 'p', value: getPublicKey(friendKey) },
        value: '1',
      })
      await t.storage.ingestEvent({
        event: finalizeEvent(
          await buildKind37911Event({
            subject: account.value,
            scope: 'x.com',
            pubkey: t.key,
            createdAt: 10,
          }),
          friendKey,
        ),
      })
      const backend = await AttentionXBackend.create({
        repository: t.storage,
        settingsStore: new MemorySettings({
          secretKeyHex: hex(t.me),
          relays: ['wss://relay.example'],
        }),
        relay: new FakeRelay(),
        now: () => 300_000,
      })
      await backend.handleRequest({
        type: 'PUBLISH_TRUST_STATEMENT',
        version: 1,
        subject: account,
        value: '-1',
      })
      expect(await t.mine()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: 37909, value: '-1' }),
        ]),
      )
      expect(await t.storage.getEventsByKind(37910)).toHaveLength(0)
    })

    it('a click on the key in the same second overrules the older account statement', async () => {
      const t = await setup('one-late-key')
      await t.click('-1')
      expect(await t.seen()).toBe('distrusted')
      await t.backend.handleRequest({
        type: 'PUBLISH_AVATAR_BIND',
        version: 1,
        twitterId: '424242',
        pubkey: t.key,
      })
      expect(await t.seen()).toBe('distrusted')
      await t.click('0')
      const rows = await t.mine()
      const at = (kind: number) => rows.find((row) => row.kind === kind)!.at
      expect(at(37909)).toBeGreaterThanOrEqual(at(37910))
      expect(rows.find((row) => row.kind === 37910)?.value).toBe('-1')
      expect(await t.seen()).not.toBe('distrusted')
    })

    it('Delete takes back both, so nothing older returns', async () => {
      const t = await setup('one-delete')
      await t.click('-1')
      await t.backend.handleRequest({
        type: 'PUBLISH_AVATAR_BIND',
        version: 1,
        twitterId: '424242',
        pubkey: t.key,
      })
      t.tick(1000)
      await t.click('1')
      await t.backend.handleRequest({ type: 'PUBLISH_OUTBOX_ALL_NOW', version: 1 })
      t.tick(1000)
      await t.remove()
      expect((await t.mine()).map(({ kind, value }) => ({ kind, value }))).toEqual([
        { kind: 37909, value: '' },
        { kind: 37910, value: '' },
      ])
      expect(await t.seen()).toBe('none')
    })
  })

  it('lists inbound user statements when WoT resolve has no hitting degree', async () => {
    const rootKey = generateSecretKey()
    const witnessKey = generateSecretKey()
    const witnessPubkey = getPublicKey(witnessKey)
    const witnessNpub = nip19.npubEncode(witnessPubkey)
    const storage = await repository('incoming-fallback')
    await storage.putAvatar({
      twitterId: '7',
      handle: 'witness',
      identityLink: witnessPubkey.toLowerCase(),
      identityLinkAt: 1,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    const witnessEvent = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:1290800267441532928',
        scope: 'x.com',
        value: '1',
        context: 'rate:information',
        content: 'graph neighbor',
        createdAt: 10,
      }),
      witnessKey,
    )
    await storage.ingestEvent({ event: witnessEvent })
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(rootKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
    })
    const queried = (await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'i', value: 'user:id:1290800267441532928' },
    })) as {
      resolution: string
      connected: boolean
      statements: { author: string; value: number; content?: string }[]
    }
    expect(queried.resolution).toBe('none')
    expect(queried.connected).toBe(false)
    expect(queried.statements).toEqual([
      expect.objectContaining({
        author: witnessPubkey,
        value: 1,
        content: 'graph neighbor',
      }),
    ])
    const incoming = (await backend.handleRequest({
      type: 'QUERY_INCOMING_TRUST',
      version: 1,
      subject: { type: 'i', value: 'user:id:1290800267441532928' },
    })) as { statements: { author: string; value: number; content?: string }[] }
    expect(incoming.statements).toEqual(queried.statements)
  })

  it('lists all Graph.in authors on QUERY_INCOMING_TRUST when WoT has a hitting degree', async () => {
    const rootKey = generateSecretKey()
    const witnessKey = generateSecretKey()
    const outsiderKey = generateSecretKey()
    const neutralKey = generateSecretKey()
    const witnessPubkey = getPublicKey(witnessKey)
    const outsiderPubkey = getPublicKey(outsiderKey)
    const neutralPubkey = getPublicKey(neutralKey)
    const storage = await repository('incoming-all-inbound')
    const hop = finalizeEvent(
      await buildKind37909Event({
        pubkey: witnessPubkey,
        value: '1',
        delegate: true,
        context: 'rate:information',
        createdAt: 9,
      }),
      rootKey,
    )
    const witnessEvent = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:1290800267441532928',
        scope: 'x.com',
        value: '1',
        context: 'rate:information',
        content: 'on path',
        createdAt: 10,
      }),
      witnessKey,
    )
    const outsiderEvent = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:1290800267441532928',
        scope: 'x.com',
        value: '-1',
        context: 'rate:information',
        content: 'off path',
        createdAt: 11,
      }),
      outsiderKey,
    )
    const neutralEvent = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:1290800267441532928',
        scope: 'x.com',
        value: '0',
        context: 'rate:information',
        content: 'neutral off path',
        createdAt: 12,
      }),
      neutralKey,
    )
    await storage.ingestEvent({ event: hop })
    await storage.ingestEvent({ event: witnessEvent })
    await storage.ingestEvent({ event: outsiderEvent })
    await storage.ingestEvent({ event: neutralEvent })
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(rootKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
    })
    const queried = (await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'i', value: 'user:id:1290800267441532928' },
    })) as {
      resolution: string
      connected: boolean
      statements: { author: string; value: number; content?: string }[]
    }
    expect(queried.connected).toBe(true)
    expect(queried.statements).toEqual([
      expect.objectContaining({
        author: witnessPubkey,
        value: 1,
        content: 'on path',
      }),
    ])
    expect(queried.statements).toHaveLength(1)
    const incoming = (await backend.handleRequest({
      type: 'QUERY_INCOMING_TRUST',
      version: 1,
      subject: { type: 'i', value: 'user:id:1290800267441532928' },
    })) as { statements: { author: string; value: number; content?: string }[] }
    expect(incoming.statements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          author: witnessPubkey,
          value: 1,
          content: 'on path',
        }),
        expect.objectContaining({
          author: outsiderPubkey,
          value: -1,
          content: 'off path',
        }),
        expect.objectContaining({
          author: neutralPubkey,
          value: 0,
          content: 'neutral off path',
        }),
      ]),
    )
    expect(incoming.statements).toHaveLength(3)
  })

  it('lists an author who spoke about the key and the account once, with the newest on QUERY_INCOMING_TRUST', async () => {
    const rootKey = generateSecretKey()
    const witnessKey = generateSecretKey()
    const teslaKey = generateSecretKey()
    const witnessPubkey = getPublicKey(witnessKey)
    const teslaPubkey = getPublicKey(teslaKey)
    const teslaNpub = nip19.npubEncode(teslaPubkey)
    const storage = await repository('incoming-dual-edge')
    await storage.putAvatar({
      twitterId: '13298072',
      handle: 'tesla',
      identityLink: teslaPubkey.toLowerCase(),
      identityLinkAt: 1,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    const hopToWitness = finalizeEvent(
      await buildKind37909Event({
        pubkey: witnessPubkey,
        value: '1',
        delegate: true,
        context: 'rate:information',
        createdAt: 8,
      }),
      rootKey,
    )
    const hopMesh = finalizeEvent(
      await buildKind37909Event({
        pubkey: teslaPubkey,
        value: '1',
        delegate: true,
        context: 'rate:information',
        createdAt: 9,
      }),
      witnessKey,
    )
    const userDistrust = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:13298072',
        scope: 'x.com',
        value: '-1',
        context: 'rate:information',
        content: 'user slot distrust',
        createdAt: 10,
      }),
      witnessKey,
    )
    const userNeutral = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:13298072',
        scope: 'x.com',
        value: '0',
        context: 'rate:information',
        content: 'would collide on author key',
        createdAt: 11,
      }),
      generateSecretKey(),
    )
    await storage.ingestEvent({ event: hopToWitness })
    await storage.ingestEvent({ event: hopMesh })
    await storage.ingestEvent({ event: userDistrust })
    await storage.ingestEvent({ event: userNeutral })
    // The key confirms the bio. Without this, trust in the key is not listed
    // on the X user: a bio can name anyone's key.
    await storage.ingestEvent({
      event: finalizeEvent(
        await buildKind37911Event({
          subject: 'user:id:13298072',
          scope: 'x.com',
          pubkey: teslaPubkey,
          createdAt: 12,
        }),
        teslaKey,
      ),
    })
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(rootKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
    })
    const incoming = (await backend.handleRequest({
      type: 'QUERY_INCOMING_TRUST',
      version: 1,
      subject: { type: 'i', value: 'user:id:13298072' },
    })) as { statements: { author: string; value: number; content?: string }[] }
    expect(incoming.statements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          author: witnessPubkey,
          value: -1,
          content: 'user slot distrust',
        }),
        expect.objectContaining({
          value: 0,
          content: 'would collide on author key',
        }),
      ]),
    )
    // The witness trusted the key first and distrusted the account later.
    expect(incoming.statements.filter((row) => row.author === witnessPubkey)).toHaveLength(
      1,
    )
  })

  it('names the author of a rated post after the post itself', async () => {
    const storage = await repository('rating-author')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(generateSecretKey()),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 200_000,
    })
    const rated = async (post: string, authorTwitterId?: string) => {
      await backend.handleRequest({
        type: 'PUBLISH_RATING_STATEMENT',
        version: 1,
        subject: { type: 'i', value: `post:id:${post}` },
        score: '80',
        ...(authorTwitterId ? { authorTwitterId } : {}),
      })
      const events = await storage.getEventsByKind(37914)
      return events
        .map((event) => event.tags.filter((tag) => tag[0] === 'i').map((tag) => tag[1]))
        .find(([subject]) => subject === `post:id:${post}`)
    }
    expect(await rated('1', '44196397')).toEqual(['post:id:1', 'user:id:44196397'])
    await storage.upsertPostChrome({ postId: '2', authorTwitterId: '7' })
    expect(await rated('2')).toEqual(['post:id:2', 'user:id:7']) // From the stored post
    expect(await rated('3', 'nasa')).toEqual(['post:id:3']) // Not an X id
    expect(await rated('4')).toEqual(['post:id:4'])
    expect(
      await backend.handleRequest({
        type: 'QUERY_RATING',
        version: 1,
        subject: { type: 'i', value: 'post:id:1' },
      }),
    ).toMatchObject({ claimCount: 1, averageScore: 80 })
  })

  it('publishes and queries kind 37914 ratings without treating them as trust hops', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('rating-37914')
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 200_000,
    })

    const published = await backend.handleRequest({
      type: 'PUBLISH_RATING_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'post:id:555' },
      score: '80',
      labels: ['genuine'],
      content: 'worth a look',
    })
    const event = (await storage.getEventsByKind(37914))[0]!

    expect(published).toMatchObject({
      eventId: event.id,
      deliveredTo: 0,
      attemptedRelays: 0,
      deliveryStatus: 'pending',
      heldUntil: 200_000 + OUTBOX_HOLD_MS,
    })
    expect(event.tags).toContainEqual(['i', 'post:id:555'])
    expect(event.tags).toContainEqual(['k', 'post:id'])
    expect(event.tags).toContainEqual(['s', 'x.com'])
    expect(event.tags).toContainEqual(['score', '80'])
    expect(event.tags).toContainEqual(['l', 'genuine'])
    expect(event.tags.some((tag) => tag[0] === 'c')).toBe(false)
    expect(event.content).toBe('worth a look')
    expect(relay.published).toHaveLength(0)

    const query = (await backend.handleRequest({
      type: 'QUERY_RATING',
      version: 1,
      subject: { type: 'i', value: 'post:id:555' },
    })) as { averageScore: number | null; claimCount: number; own?: { score: number } }
    expect(query.claimCount).toBe(1)
    expect(query.averageScore).toBe(80)
    expect(query.own?.score).toBe(80)

    expect(
      await backend.handleRequest({
        type: 'UPSERT_X_POST_CHROME',
        version: 1,
        posts: [
          {
            postId: '555',
            authorTwitterId: '44196397',
            authorHandle: 'elonmusk',
            headline: 'worth a look',
          },
        ],
      }),
    ).toMatchObject({ upserted: 1 })
    expect(
      await backend.handleRequest({
        type: 'GET_X_POST_DISPLAYS',
        version: 1,
        postIds: ['555'],
      }),
    ).toMatchObject({
      '555': {
        headline: 'worth a look',
        authorHandle: 'elonmusk',
        authorTwitterId: '44196397',
      },
    })

    await backend.handleRequest({
      type: 'PUBLISH_RATING_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'post:id:555' },
      score: '80',
      labels: ['genuine'],
      content: 'still worth a look',
    })
    const reissued = (await backend.handleRequest({
      type: 'QUERY_RATING',
      version: 1,
      subject: { type: 'i', value: 'post:id:555' },
    })) as {
      claimCount: number
      averageScore: number | null
      own?: { score: number; content?: string }
    }
    expect(reissued.claimCount).toBe(1)
    expect(reissued.averageScore).toBe(80)
    expect(reissued.own).toMatchObject({
      score: 80,
      content: 'still worth a look',
    })
    expect(await storage.getEventsByKind(37914)).toHaveLength(1)

    const zero = await backend.handleRequest({
      type: 'PUBLISH_RATING_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'post:id:555' },
      score: '0',
      labels: ['spam'],
    })
    expect(zero).toMatchObject({ eventId: expect.any(String) })
    const afterZero = (await backend.handleRequest({
      type: 'QUERY_RATING',
      version: 1,
      subject: { type: 'i', value: 'post:id:555' },
    })) as { averageScore: number | null; own?: { score: number } }
    expect(afterZero.averageScore).toBe(0)
    expect(afterZero.own?.score).toBe(0)

    await backend.handleRequest({
      type: 'CANCEL_RATING_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'post:id:555' },
    })
    const cancelled = (await backend.handleRequest({
      type: 'QUERY_RATING',
      version: 1,
      subject: { type: 'i', value: 'post:id:555' },
    })) as { claimCount: number; averageScore: number | null }
    expect(cancelled.claimCount).toBe(0)
    expect(cancelled.averageScore).toBeNull()

    await backend.handleRequest({
      type: 'PUBLISH_RATING_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'post:id:555' },
      score: '80',
    })
    await backend.handleRequest({
      type: 'CANCEL_RATING_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'post:id:555' },
      context: 'identity',
    })
    const cancelledDespiteContext = (await backend.handleRequest({
      type: 'QUERY_RATING',
      version: 1,
      subject: { type: 'i', value: 'post:id:555' },
    })) as { claimCount: number; averageScore: number | null; own?: unknown }
    expect(cancelledDespiteContext.claimCount).toBe(0)
    expect(cancelledDespiteContext.averageScore).toBeNull()
    expect(cancelledDespiteContext.own).toBeUndefined()

    const leftoverTrust = await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'i', value: 'post:id:555' },
    })
    expect(leftoverTrust).toMatchObject({ resolution: 'none' })
  })

  it('fans out trust and rating mutations while keeping viewer runtime-only', async () => {
    const secretKey = generateSecretKey()
    const backend = await AttentionXBackend.create({
      repository: await repository('state-topic-fanout'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
        timelineRefreshSeconds: 1,
      }),
      relay: new FakeRelay(),
      now: () => 200_000,
    })
    const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
    const runtimeMessages: unknown[] = []
    const tabMessages: unknown[] = []
    const originalRuntimeSend = chromeApi.runtime.sendMessage
    const originalTabSend = chromeApi.tabs.sendMessage
    chromeApi.runtime.sendMessage = (async (message: unknown) => {
      runtimeMessages.push(message)
      return undefined
    }) as unknown as typeof chrome.runtime.sendMessage
    chromeApi.tabs.sendMessage = (async (
      _tabId: number,
      message: unknown,
    ) => {
      tabMessages.push(message)
      return undefined
    }) as unknown as typeof chrome.tabs.sendMessage

    const messageType = (value: unknown): string | undefined => {
      if (!value || typeof value !== 'object') return undefined
      const type = (value as { type?: unknown }).type
      return typeof type === 'string' ? type : undefined
    }
    const count = (messages: readonly unknown[], type: string): number =>
      messages.filter((message) => messageType(message) === type).length

    try {
      await backend.handleRequest({
        type: 'PUBLISH_TRUST_STATEMENT',
        version: 1,
        subject: { type: 'i', value: 'user:id:700' },
        value: '1',
      })
      await backend.handleRequest({
        type: 'CANCEL_TRUST_STATEMENT',
        version: 1,
        subject: { type: 'i', value: 'user:id:700' },
      })
      await backend.handleRequest({
        type: 'PUBLISH_RATING_STATEMENT',
        version: 1,
        subject: { type: 'i', value: 'post:id:700' },
        score: '60',
      })
      await backend.handleRequest({
        type: 'CANCEL_RATING_STATEMENT',
        version: 1,
        subject: { type: 'i', value: 'post:id:700' },
      })
      await backend.handleRequest({
        type: 'SET_VIEWER',
        version: 1,
        twitterId: null,
      })

      await vi.waitFor(
        () => {
          expect(count(tabMessages, 'TRUST_GRAPH_UPDATED')).toBe(1)
        },
        { timeout: 2_500 },
      )
      expect(count(runtimeMessages, 'TRUST_GRAPH_UPDATED')).toBeGreaterThanOrEqual(
        4,
      )
      expect(count(runtimeMessages, 'VIEWER_CHANGED')).toBe(1)
      expect(count(tabMessages, 'VIEWER_CHANGED')).toBe(0)
      expect(count(runtimeMessages, 'ACTIVITY_CHANGED')).toBeGreaterThanOrEqual(
        4,
      )
      expect(count(tabMessages, 'ACTIVITY_CHANGED')).toBe(0)
    } finally {
      chromeApi.runtime.sendMessage = originalRuntimeSend
      chromeApi.tabs.sendMessage = originalTabSend
    }
  })

  it('persists OPEN_SIDE_PANEL selected subject for Notes', async () => {
    const secretKey = generateSecretKey()
    const backend = await AttentionXBackend.create({
      repository: await repository('side-panel-subject'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
    })
    const open = vi.fn(async () => undefined)
    const chromeApi = chrome as unknown as {
      sidePanel: { open: typeof open }
    }
    chromeApi.sidePanel.open = open

    const opened = await backend.handleRequest(
      {
        type: 'OPEN_SIDE_PANEL',
        version: 1,
        subject: { type: 'i', value: 'user:id:99' },
      },
      { senderTabId: 7 },
    )
    expect(opened).toMatchObject({
      opened: true,
      subject: { type: 'i', value: 'user:id:99' },
    })
    expect(open).not.toHaveBeenCalled()

    const selected = (await backend.handleRequest({
      type: 'GET_PANEL_SESSION',
    })) as PanelSessionSnapshot
    expect(selected.intent.selected).toEqual({
      subject: { type: 'i', value: 'user:id:99' },
    })
    expect(selected.intent.canBack).toBe(false)
    expect(selected.intent.canForward).toBe(false)
    expect(
      await chrome.storage.session.get(OPEN_NOTES_ON_LAUNCH_KEY),
    ).toEqual({ [OPEN_NOTES_ON_LAUNCH_KEY]: true })
  })

  it('stores on-screen post chrome when Notes opens a post with no row', async () => {
    const secretKey = generateSecretKey()
    const backend = await AttentionXBackend.create({
      repository: await repository('side-panel-post-chrome'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
    })

    await backend.handleRequest(
      {
        type: 'OPEN_SIDE_PANEL',
        version: 1,
        subject: { type: 'i', value: 'post:id:555' },
        postChrome: {
          headline: 'a post with no rating yet',
          authorTwitterId: '11348282',
          authorHandle: 'nasa',
        },
      },
      { senderTabId: 7 },
    )
    expect(
      await backend.handleRequest({
        type: 'GET_X_POST_DISPLAYS',
        version: 1,
        postIds: ['555'],
      }),
    ).toMatchObject({
      '555': {
        headline: 'a post with no rating yet',
        authorHandle: 'nasa',
        authorTwitterId: '11348282',
      },
    })
  })

  it('SELECT_SUBJECT focuses Notes without calling sidePanel.open', async () => {
    const secretKey = generateSecretKey()
    const backend = await AttentionXBackend.create({
      repository: await repository('select-subject-no-open'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
    })
    const open = vi.fn(async () => undefined)
    const chromeApi = chrome as unknown as {
      sidePanel: { open: typeof open }
    }
    chromeApi.sidePanel.open = open

    const focused = await backend.handleRequest({
      type: 'SELECT_SUBJECT',
      version: 1,
      subject: { type: 'i', value: 'user:id:11348282' },
    })
    expect(focused).toEqual({
      subject: { type: 'i', value: 'user:id:11348282' },
    })
    expect(open).not.toHaveBeenCalled()

    const selected = (await backend.handleRequest({
      type: 'GET_PANEL_SESSION',
    })) as PanelSessionSnapshot
    expect(selected.intent.selected).toMatchObject({
      subject: { type: 'i', value: 'user:id:11348282' },
    })
    expect(
      await chrome.storage.session.get(OPEN_NOTES_ON_LAUNCH_KEY),
    ).toEqual({ [OPEN_NOTES_ON_LAUNCH_KEY]: true })
  })

  it('walks OPEN_SIDE_PANEL subject history back and forward', async () => {
    const secretKey = generateSecretKey()
    const backend = await AttentionXBackend.create({
      repository: await repository('side-panel-history'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
    })
    const open = vi.fn(async () => undefined)
    const chromeApi = chrome as unknown as {
      sidePanel: { open: typeof open }
    }
    chromeApi.sidePanel.open = open

    await backend.handleRequest(
      {
        type: 'OPEN_SIDE_PANEL',
        version: 1,
        subject: { type: 'i', value: 'user:id:1' },
      },
      { senderTabId: 7 },
    )
    await backend.handleRequest(
      {
        type: 'OPEN_SIDE_PANEL',
        version: 1,
        subject: { type: 'i', value: 'post:id:2' },
      },
      { senderTabId: 7 },
    )
    await backend.handleRequest(
      {
        type: 'OPEN_SIDE_PANEL',
        version: 1,
        subject: { type: 'i', value: 'user:id:1' },
      },
      { senderTabId: 7 },
    )

    expect(
      ((await backend.handleRequest({
        type: 'GET_PANEL_SESSION',
      })) as PanelSessionSnapshot).intent,
    ).toMatchObject({
      notesRequested: true,
      selected: { subject: { type: 'i', value: 'user:id:1' } },
      canBack: true,
      canForward: false,
    })

    expect(
      await backend.handleRequest({
        type: 'SELECT_SUBJECT_HISTORY',
        version: 1,
        direction: 'back',
      }),
    ).toEqual({
      selected: { subject: { type: 'i', value: 'post:id:2' } },
      canBack: true,
      canForward: true,
    })

    expect(
      await backend.handleRequest({
        type: 'SELECT_SUBJECT_HISTORY',
        version: 1,
        direction: 'back',
      }),
    ).toEqual({
      selected: { subject: { type: 'i', value: 'user:id:1' } },
      canBack: false,
      canForward: true,
    })

    expect(
      await backend.handleRequest({
        type: 'SELECT_SUBJECT_HISTORY',
        version: 1,
        direction: 'forward',
      }),
    ).toMatchObject({
      selected: { subject: { type: 'i', value: 'post:id:2' } },
      canBack: true,
      canForward: true,
    })
  })

  it('publishes X user trust with identity and keeps post ratings global', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('trust-x-context')
    const relay = new FakeRelay()
    const globalTemplate = await buildKind37910Event({
      subject: 'user:id:424244',
        scope: 'x.com',
      value: '1',
      context: '',
      content: '',
      createdAt: 100,
    })
    const globalEvent = finalizeEvent(globalTemplate, secretKey)
    await storage.ingestEvent({ event: globalEvent })
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 200_000,
    })

    const fallback = await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'i', value: 'user:id:424244' },
    })
    expect(fallback).toMatchObject({
      context: 'rate:information',
      resolution: 'trusted',
    })

    await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'user:id:424242' },
      value: '1',
    })
    const identityEvent = (await storage.getEventsByKind(37910)).find((event) =>
      event.tags.some(
        (tag) => tag[0] === 'i' && tag[1] === 'user:id:424242',
      ),
    )!
    expect(identityEvent.tags).toContainEqual(['c', 'rate:information'])
    expect(identityEvent.tags).toContainEqual(['k', 'user:id'])
    expect(identityEvent.tags).toContainEqual(['s', 'x.com'])

    await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'user:id:424243' },
      value: '1',
      context: 'news:accuracy',
    })
    const remapped = (await storage.getEventsByKind(37910)).find((event) =>
      event.tags.some(
        (tag) => tag[0] === 'i' && tag[1] === 'user:id:424243',
      ),
    )!
    expect(remapped.tags).toContainEqual(['c', 'rate:information'])
    expect(remapped.tags.some((tag) => tag[0] === 'c' && tag[1] === 'news:accuracy')).toBe(
      false,
    )

    const queried = await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'i', value: 'user:id:424242' },
      context: '',
    })
    expect(queried).toMatchObject({
      context: 'rate:information',
      resolution: 'trusted',
    })

    await backend.handleRequest({
      type: 'CANCEL_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'user:id:424242' },
      context: 'identity',
    })
    const identityCancelled = await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'i', value: 'user:id:424242' },
    })
    expect(identityCancelled).toMatchObject({ resolution: 'none' })

    await backend.handleRequest({
      type: 'CANCEL_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'user:id:424244' },
    })
    const globalCancelled = await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'i', value: 'user:id:424244' },
    })
    expect(globalCancelled).toMatchObject({ resolution: 'trusted' })
  })

  it('persists observations and verifies NIP-39 before publishing identity', async () => {
    const secretKey = generateSecretKey()
    const pubkey = getPublicKey(secretKey)
    const npub = nip19.npubEncode(pubkey)
    const storage = await repository('identity')
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 300_000,


    })

    await backend.handleRequest({
      type: 'INGEST_X_IDENTITIES',
      version: 1,
      observations: [{
        handle: 'nasa',
        twitterId: '11348282',
        observedAt: 0,
        sourceOperation: 'UserByScreenName',
      }],
    })
    expect(await storage.getAvatar('11348282')).toMatchObject({
      handle: 'nasa',
      updatedAt: 300_000,
      lastSeen: 300_000,
    })

    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: 1,
      account: {
        handle: 'nasa',
        twitterId: '11348282',
        detectedAt: 300_000,
      },
    })
    await bindActiveVaultToX('11348282')

    // Found proof must exist before publish can become verified.
    await storage.putAvatar({
      twitterId: '11348282',
      handle: 'nasa',
      identityLink: pubkey.toLowerCase(),
      identityLinkAt: 300_000,
      createdAt: 300_000,
      updatedAt: 300_000,
      lastSeen: 300_000,
    })

    const result = await backend.handleRequest({
      type: 'PUBLISH_X_BINDING',
      version: 1,
      handle: 'nasa',
      twitterId: '11348282',
    })
    expect(result).toMatchObject({
      status: 'published',
    })
    const identityEvent = (await storage.getEventsByKind(37911))[0]!
    await publishOutboxNow(backend, identityEvent.id)
    expect(await storage.getEventsByKind(37911)).toHaveLength(1)
    expect(await storage.getAvatar('11348282')).toMatchObject({
      identityLink: pubkey.toLowerCase(),
    })
    expect(await storage.getAvatar('11348282')).not.toHaveProperty('nip39PostId')
  })

  it('rebuilds tied kind-10011 winners and removes stale claims on restart', async () => {
    const secretKey = generateSecretKey()
    const pubkey = getPublicKey(secretKey)
    const first = finalizeEvent(
      buildKind10011Event({
        handle: 'first',
        twitterId: '111',
        proofPostId: '1001',
        createdAt: 50,
      }),
      secretKey,
    )
    const second = finalizeEvent(
      buildKind10011Event({
        handle: 'second',
        twitterId: '222',
        proofPostId: '1002',
        createdAt: 50,
      }),
      secretKey,
    )
    const winner = first.id < second.id ? first : second
    const loser = winner.id === first.id ? second : first
    const loserIdentity = loser === first ? '111' : '222'
    const storage = await repository('nip39-restart')
    await storage.ingestEvent({ event: first })
    await storage.ingestEvent({ event: second })
    const npub = nip19.npubEncode(pubkey).toLowerCase()
    await storage.putAvatar({
      twitterId: loserIdentity,
      handle: 'stale',
      identityLink: pubkey.toLowerCase(),
      identityLinkAt: 1,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })

    await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({ relays: ['wss://relay.example'] }),
      relay: new FakeRelay(),
      now: () => 100_000,
    })

    expect(await storage.getEventIdByAddressKey(`10011:${pubkey}:`)).toBe(
      winner.id,
    )
    expect(await storage.getEvent(loser.id)).toBeUndefined()
  })

  it('rejects unknown runtime request types', async () => {
    const backend = await AttentionXBackend.create({
      repository: await repository('unknown-request'),
      settingsStore: new MemorySettings({ relays: ['wss://relay.example'] }),
      relay: new FakeRelay(),
    })

    await expect(
      backend.handleRequest({ type: 'UNKNOWN' } as never),
    ).rejects.toThrow('Unknown Attention background request type')
  })

  it('opens the graph page with opener tracking and restores focus on close', async () => {
    const chromeApi = chrome as unknown as {
      tabs: {
        create: typeof chrome.tabs.create
        update: typeof chrome.tabs.update
        remove: typeof chrome.tabs.remove
        query: typeof chrome.tabs.query
      }
    }
    const originalCreate = chromeApi.tabs.create
    const originalUpdate = chromeApi.tabs.update
    const originalRemove = chromeApi.tabs.remove
    const originalQuery = chromeApi.tabs.query

    chromeApi.tabs.create = (async () => ({
      id: 42,
      status: 'complete',
      url: 'chrome-extension://attentionx-test/src/cockpit/index.html?mode=graph',
    })) as unknown as typeof chrome.tabs.create
    chromeApi.tabs.update = vi.fn(async () => ({
      id: 7,
      status: 'complete',
    })) as unknown as typeof chrome.tabs.update
    chromeApi.tabs.remove = vi.fn(async () => undefined) as unknown as typeof chrome.tabs.remove
    chromeApi.tabs.query = (async () => [
      { id: 7, status: 'complete', url: 'https://x.com/home' },
    ]) as unknown as typeof chrome.tabs.query

    const backend = await AttentionXBackend.create({
      repository: await repository('graph-page'),
      settingsStore: new MemorySettings({ relays: ['wss://relay.example'] }),
      relay: new FakeRelay(),
    })

    try {
      await backend.handleRequest(
        {
          type: 'OPEN_GRAPH_PAGE',
          version: BACKGROUND_API_VERSION,
          url: '?mode=graph',
        },
        { senderTabId: 7 },
      )
      await backend.handleRequest(
        {
          type: 'CLOSE_GRAPH_PAGE',
          version: BACKGROUND_API_VERSION,
        },
        { senderTabId: 42 },
      )
      expect(chromeApi.tabs.update).toHaveBeenCalledWith(7, { active: true })
      expect(chromeApi.tabs.remove).toHaveBeenCalledWith(42)
    } finally {
      chromeApi.tabs.create = originalCreate
      chromeApi.tabs.update = originalUpdate
      chromeApi.tabs.remove = originalRemove
      chromeApi.tabs.query = originalQuery
    }
  })

  it('reuses the focused Graph tab and applies the view in place', async () => {
    const chromeApi = chrome as unknown as {
      runtime: { sendMessage: typeof chrome.runtime.sendMessage }
      tabs: {
        create: typeof chrome.tabs.create
        update: typeof chrome.tabs.update
        query: typeof chrome.tabs.query
      }
    }
    const originalCreate = chromeApi.tabs.create
    const originalUpdate = chromeApi.tabs.update
    const originalQuery = chromeApi.tabs.query
    const originalSend = chromeApi.runtime.sendMessage
    const create = vi.fn(async () => ({
      id: 99,
      status: 'complete',
    }))
    const update = vi.fn(async () => ({
      id: 42,
      status: 'complete',
    }))
    const sendMessage = vi.fn(async () => undefined)
    const graphHref =
      'chrome-extension://attentionx-test/src/cockpit/index.html?mode=graph'
    const tabs = [
      { id: 7, active: false, url: 'https://x.com/home' },
      { id: 42, active: true, url: graphHref },
    ]

    chromeApi.tabs.create = create as unknown as typeof chrome.tabs.create
    chromeApi.tabs.update = update as unknown as typeof chrome.tabs.update
    chromeApi.tabs.query = (async (queryInfo?: chrome.tabs.QueryInfo) => {
      if (queryInfo?.active) return tabs.filter((tab) => tab.active)
      return tabs
    }) as unknown as typeof chrome.tabs.query
    chromeApi.runtime.sendMessage =
      sendMessage as unknown as typeof chrome.runtime.sendMessage

    const backend = await AttentionXBackend.create({
      repository: await repository('graph-page-reuse-focused'),
      settingsStore: new MemorySettings({ relays: ['wss://relay.example'] }),
      relay: new FakeRelay(),
    })

    try {
      await backend.handleRequest(
        {
          type: 'OPEN_GRAPH_PAGE',
          version: BACKGROUND_API_VERSION,
          url: '?mode=graph&focus=i:user:id:11348282',
        },
        { senderTabId: 7 },
      )
      expect(create).not.toHaveBeenCalled()
      expect(update).toHaveBeenCalledWith(42, { active: true })
      expect(sendMessage).toHaveBeenCalledWith({
        type: GRAPH_VIEW_MESSAGE,
        mode: 'graph',
        tabId: 42,
        focus: 'i:user:id:11348282',
      })

      await backend.handleRequest(
        {
          type: 'OPEN_GRAPH_PAGE',
          version: BACKGROUND_API_VERSION,
          url: '?mode=path&subjectType=i&subjectValue=user:id:11348282',
        },
        { senderTabId: 7 },
      )
      expect(create).not.toHaveBeenCalled()
      expect(update).toHaveBeenCalledWith(42, { active: true })
      expect(sendMessage).toHaveBeenCalledWith({
        type: GRAPH_VIEW_MESSAGE,
        mode: 'path',
        tabId: 42,
        subject: { type: 'i', value: 'user:id:11348282' },
      })
    } finally {
      chromeApi.tabs.create = originalCreate
      chromeApi.tabs.update = originalUpdate
      chromeApi.tabs.query = originalQuery
      chromeApi.runtime.sendMessage = originalSend
    }
  })

  it('opens a new Graph tab when the focused tab is not Graph chrome', async () => {
    const chromeApi = chrome as unknown as {
      tabs: {
        create: typeof chrome.tabs.create
        update: typeof chrome.tabs.update
        query: typeof chrome.tabs.query
      }
    }
    const originalCreate = chromeApi.tabs.create
    const originalUpdate = chromeApi.tabs.update
    const originalQuery = chromeApi.tabs.query
    const create = vi.fn(async () => ({
      id: 99,
      status: 'complete',
    }))
    const update = vi.fn(async () => ({
      id: 42,
      status: 'complete',
    }))
    const tabs = [
      { id: 7, active: true, url: 'https://x.com/home' },
      {
        id: 42,
        active: false,
        url: 'chrome-extension://attentionx-test/src/cockpit/index.html?mode=graph',
      },
    ]

    chromeApi.tabs.create = create as unknown as typeof chrome.tabs.create
    chromeApi.tabs.update = update as unknown as typeof chrome.tabs.update
    chromeApi.tabs.query = (async (queryInfo?: chrome.tabs.QueryInfo) => {
      if (queryInfo?.active) return tabs.filter((tab) => tab.active)
      return tabs
    }) as unknown as typeof chrome.tabs.query

    const backend = await AttentionXBackend.create({
      repository: await repository('graph-page-new-tab'),
      settingsStore: new MemorySettings({ relays: ['wss://relay.example'] }),
      relay: new FakeRelay(),
    })

    try {
      await backend.handleRequest(
        {
          type: 'OPEN_GRAPH_PAGE',
          version: BACKGROUND_API_VERSION,
          url: '?mode=graph&focus=i:user:id:11348282',
        },
        { senderTabId: 7 },
      )
      expect(create).toHaveBeenCalledWith({
        url: new URL(
          '?mode=graph&focus=i:user:id:11348282',
          'chrome-extension://attentionx-test/src/cockpit/index.html',
        ).href,
      })
      expect(update).not.toHaveBeenCalled()
    } finally {
      chromeApi.tabs.create = originalCreate
      chromeApi.tabs.update = originalUpdate
      chromeApi.tabs.query = originalQuery
    }
  })

  it('reuses a Graph tab that sent OPEN_GRAPH_PAGE even without tab.url', async () => {
    const chromeApi = chrome as unknown as {
      runtime: { sendMessage: typeof chrome.runtime.sendMessage }
      tabs: {
        create: typeof chrome.tabs.create
        update: typeof chrome.tabs.update
        query: typeof chrome.tabs.query
      }
    }
    const originalCreate = chromeApi.tabs.create
    const originalUpdate = chromeApi.tabs.update
    const originalQuery = chromeApi.tabs.query
    const originalSend = chromeApi.runtime.sendMessage
    const create = vi.fn(async () => ({
      id: 99,
      status: 'complete',
    }))
    const update = vi.fn(async () => ({
      id: 42,
      status: 'complete',
    }))
    const sendMessage = vi.fn(async () => undefined)

    chromeApi.tabs.create = create as unknown as typeof chrome.tabs.create
    chromeApi.tabs.update = update as unknown as typeof chrome.tabs.update
    chromeApi.tabs.query = (async () => [
      { id: 42, active: true },
    ]) as unknown as typeof chrome.tabs.query
    chromeApi.runtime.sendMessage =
      sendMessage as unknown as typeof chrome.runtime.sendMessage

    const backend = await AttentionXBackend.create({
      repository: await repository('graph-page-reuse-sender'),
      settingsStore: new MemorySettings({ relays: ['wss://relay.example'] }),
      relay: new FakeRelay(),
    })

    try {
      await backend.handleRequest(
        {
          type: 'OPEN_GRAPH_PAGE',
          version: BACKGROUND_API_VERSION,
          url: '?mode=path&subjectType=i&subjectValue=user:id:2385654727',
        },
        {
          senderTabId: 42,
          senderUrl:
            'chrome-extension://attentionx-test/src/cockpit/index.html?mode=graph',
        },
      )
      expect(create).not.toHaveBeenCalled()
      expect(update).toHaveBeenCalledWith(42, { active: true })
      expect(sendMessage).toHaveBeenCalledWith({
        type: GRAPH_VIEW_MESSAGE,
        mode: 'path',
        tabId: 42,
        subject: { type: 'i', value: 'user:id:2385654727' },
      })
    } finally {
      chromeApi.tabs.create = originalCreate
      chromeApi.tabs.update = originalUpdate
      chromeApi.tabs.query = originalQuery
      chromeApi.runtime.sendMessage = originalSend
    }
  })

  it('closes an application page without opener by focusing the latest x.com tab', async () => {
    const chromeApi = chrome as unknown as {
      tabs: {
        update: typeof chrome.tabs.update
        remove: typeof chrome.tabs.remove
        query: typeof chrome.tabs.query
      }
    }
    const originalUpdate = chromeApi.tabs.update
    const originalRemove = chromeApi.tabs.remove
    const originalQuery = chromeApi.tabs.query

    chromeApi.tabs.update = vi.fn(async () => ({
      id: 9,
      status: 'complete',
    })) as unknown as typeof chrome.tabs.update
    chromeApi.tabs.remove = vi.fn(async () => undefined) as unknown as typeof chrome.tabs.remove
    chromeApi.tabs.query = (async () => [
      {
        id: 8,
        status: 'complete',
        url: 'https://x.com/home',
        lastAccessed: 100,
      },
      {
        id: 9,
        status: 'complete',
        url: 'https://x.com/explore',
        lastAccessed: 200,
      },
    ]) as unknown as typeof chrome.tabs.query

    const backend = await AttentionXBackend.create({
      repository: await repository('app-page-close'),
      settingsStore: new MemorySettings({ relays: ['wss://relay.example'] }),
      relay: new FakeRelay(),
    })

    try {
      await backend.handleRequest(
        {
          type: 'CLOSE_GRAPH_PAGE',
          version: BACKGROUND_API_VERSION,
        },
        { senderTabId: 42 },
      )
      expect(chromeApi.tabs.update).toHaveBeenCalledWith(9, { active: true })
      expect(chromeApi.tabs.remove).toHaveBeenCalledWith(42)
    } finally {
      chromeApi.tabs.update = originalUpdate
      chromeApi.tabs.remove = originalRemove
      chromeApi.tabs.query = originalQuery
    }
  })

  it('restores opener focus when the application tab is closed in the browser', async () => {
    const chromeApi = chrome as unknown as {
      tabs: {
        create: typeof chrome.tabs.create
        update: typeof chrome.tabs.update
        query: typeof chrome.tabs.query
      }
    }
    const originalCreate = chromeApi.tabs.create
    const originalUpdate = chromeApi.tabs.update
    const originalQuery = chromeApi.tabs.query

    chromeApi.tabs.create = (async () => ({
      id: 42,
      status: 'complete',
      url: 'chrome-extension://attentionx-test/src/cockpit/index.html?mode=graph',
    })) as unknown as typeof chrome.tabs.create
    chromeApi.tabs.update = vi.fn(async () => ({
      id: 7,
      status: 'complete',
    })) as unknown as typeof chrome.tabs.update
    chromeApi.tabs.query = (async () => [
      { id: 7, status: 'complete', url: 'https://x.com/home' },
    ]) as unknown as typeof chrome.tabs.query

    const backend = await AttentionXBackend.create({
      repository: await repository('graph-page-browser-close'),
      settingsStore: new MemorySettings({ relays: ['wss://relay.example'] }),
      relay: new FakeRelay(),
    })

    try {
      await backend.handleRequest(
        {
          type: 'OPEN_GRAPH_PAGE',
          version: BACKGROUND_API_VERSION,
          url: '?mode=graph',
        },
        { senderTabId: 7 },
      )
      emitTabRemoved(42)
      await vi.waitFor(() => {
        expect(chromeApi.tabs.update).toHaveBeenCalledWith(7, { active: true })
      })
    } finally {
      chromeApi.tabs.create = originalCreate
      chromeApi.tabs.update = originalUpdate
      chromeApi.tabs.query = originalQuery
    }
  })

  it('runs bounded WoT sync from the local root and exposes status', async () => {
    const secretKey = generateSecretKey()
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: await repository('sync'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 400_000,
    })

    expect(await backend.handleRequest({
      type: 'START_WOT_SYNC',
      version: 1,
      limits: {
        maxDepth: 0,
        maxTotalAuthors: 1,
        maxEvents: 10,
      },
    })).toMatchObject({ state: 'running' })

    let status: unknown
    for (let attempt = 0; attempt < 50; attempt += 1) {
      status = await backend.handleRequest({
        type: 'GET_WOT_SYNC_STATUS',
        version: 1,
      })
      if (
        typeof status === 'object' &&
        status !== null &&
        'state' in status &&
        status.state !== 'running'
      ) {
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }

    expect(status).toMatchObject({
      state: 'complete',
      result: { authors: [getPublicKey(secretKey)] },
    })
    expect(relay.filters).toContainEqual(
      expect.objectContaining(buildAuthorTrustSyncFilter(getPublicKey(secretKey))),
    )
  })

  it('includes X subject discovery filters when identities are observed', async () => {
    const secretKey = generateSecretKey()
    const relay = new FakeRelay()
    const storage = await repository('sync-x-subjects')
    await storage.putAvatar({
      twitterId: '424242',
      handle: 'demo',
      identityLink: '',
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 400_000,
    })

    await backend.handleRequest({
      type: 'START_WOT_SYNC',
      version: 1,
      limits: {
        maxDepth: 0,
        maxTotalAuthors: 1,
        maxEvents: 10,
      },
    })

    let status: unknown
    for (let attempt = 0; attempt < 50; attempt += 1) {
      status = await backend.handleRequest({
        type: 'GET_WOT_SYNC_STATUS',
        version: 1,
      })
      if (
        typeof status === 'object' &&
        status !== null &&
        'state' in status &&
        status.state !== 'running'
      ) {
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }

    expect(status).toMatchObject({ state: 'complete' })
    expect(relay.filters).toContainEqual(
      expect.objectContaining(
        buildXAccountTrustDiscoveryFilter(['424242']),
      ),
    )
  })

  it('broadcasts TRUST_GRAPH_UPDATED when a sync stores new events', async () => {
    const secretKey = generateSecretKey()
    const relay = new FakeRelay()
    // Root-authored statement that is not stored locally yet.
    const synced = getPublicKey(generateSecretKey())
    relay.queryResults = [
      finalizeEvent(
        await buildKind37909Event({
          pubkey: synced,
          value: '1',
          delegate: true,
          context: 'rate:information',
          content: '',
          createdAt: 10,
        }),
        secretKey,
      ),
    ]
    const backend = await AttentionXBackend.create({
      repository: await repository('sync-broadcast'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 400_000,
    })

    const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
    const broadcasts: Array<{ type?: string }> = []
    const originalRuntimeSend = chromeApi.runtime.sendMessage
    chromeApi.runtime.sendMessage = (async (message: { type?: string }) => {
      broadcasts.push(message)
      return undefined
    }) as unknown as typeof chrome.runtime.sendMessage

    try {
      await backend.handleRequest({
        type: 'START_WOT_SYNC',
        version: 1,
        limits: {
          maxDepth: 0,
          maxTotalAuthors: 1,
          maxEvents: 10,
        },
      })

      let status: unknown
      for (let attempt = 0; attempt < 50; attempt += 1) {
        status = await backend.handleRequest({
          type: 'GET_WOT_SYNC_STATUS',
          version: 1,
        })
        if (
          typeof status === 'object' &&
          status !== null &&
          'state' in status &&
          status.state !== 'running'
        ) {
          break
        }
        await new Promise((resolve) => setTimeout(resolve, 0))
      }

      expect(status).toMatchObject({
        state: 'complete',
        result: { eventsStored: 1 },
      })
      expect(
        broadcasts.some((message) => message?.type === 'TRUST_GRAPH_UPDATED'),
      ).toBe(true)
    } finally {
      chromeApi.runtime.sendMessage = originalRuntimeSend
    }
  })

  it('does not broadcast TRUST_GRAPH_UPDATED when a sync stores nothing', async () => {
    const secretKey = generateSecretKey()
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: await repository('sync-no-broadcast'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 400_000,
    })

    const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
    const broadcasts: Array<{ type?: string }> = []
    const originalRuntimeSend = chromeApi.runtime.sendMessage
    chromeApi.runtime.sendMessage = (async (message: { type?: string }) => {
      broadcasts.push(message)
      return undefined
    }) as unknown as typeof chrome.runtime.sendMessage

    try {
      await backend.handleRequest({
        type: 'START_WOT_SYNC',
        version: 1,
        limits: {
          maxDepth: 0,
          maxTotalAuthors: 1,
          maxEvents: 10,
        },
      })

      let status: unknown
      for (let attempt = 0; attempt < 50; attempt += 1) {
        status = await backend.handleRequest({
          type: 'GET_WOT_SYNC_STATUS',
          version: 1,
        })
        if (
          typeof status === 'object' &&
          status !== null &&
          'state' in status &&
          status.state !== 'running'
        ) {
          break
        }
        await new Promise((resolve) => setTimeout(resolve, 0))
      }

      expect(status).toMatchObject({
        state: 'complete',
        result: { eventsStored: 0 },
      })
      expect(
        broadcasts.some((message) => message?.type === 'TRUST_GRAPH_UPDATED'),
      ).toBe(false)
    } finally {
      chromeApi.runtime.sendMessage = originalRuntimeSend
    }
  })

  it('does not broadcast TRUST_GRAPH_UPDATED when a running sync is aborted', async () => {
    const secretKey = generateSecretKey()
    const relay = new FakeRelay()
    relay.hangUntilAbort = true
    const backend = await AttentionXBackend.create({
      repository: await repository('sync-abort-no-broadcast'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 400_000,
    })

    const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
    const broadcasts: Array<{ type?: string }> = []
    const originalRuntimeSend = chromeApi.runtime.sendMessage
    chromeApi.runtime.sendMessage = (async (message: { type?: string }) => {
      broadcasts.push(message)
      return undefined
    }) as unknown as typeof chrome.runtime.sendMessage

    try {
      await backend.handleRequest({
        type: 'START_WOT_SYNC',
        version: 1,
        limits: {
          maxDepth: 0,
          maxTotalAuthors: 1,
          maxEvents: 10,
        },
      })
      await new Promise((resolve) => setTimeout(resolve, 0))
      await backend.handleRequest({ type: 'STOP_WOT_SYNC', version: 1 })

      let status: unknown
      for (let attempt = 0; attempt < 50; attempt += 1) {
        status = await backend.handleRequest({
          type: 'GET_WOT_SYNC_STATUS',
          version: 1,
        })
        if (
          typeof status === 'object' &&
          status !== null &&
          'state' in status &&
          status.state !== 'running'
        ) {
          break
        }
        await new Promise((resolve) => setTimeout(resolve, 0))
      }

      expect(status).toMatchObject({ state: 'stopped' })
      expect(
        broadcasts.some((message) => message?.type === 'TRUST_GRAPH_UPDATED'),
      ).toBe(false)
    } finally {
      chromeApi.runtime.sendMessage = originalRuntimeSend
    }
  })

  it('persists and validates the network refresh interval', async () => {
    const settings = new MemorySettings({
      secretKeyHex: hex(generateSecretKey()),
      relays: ['wss://relay.example'],
    })
    const backend = await AttentionXBackend.create({
      repository: await repository('sync-interval'),
      settingsStore: settings,
      relay: new FakeRelay(),
      now: () => 400_000,
    })

    expect(
      await backend.handleRequest({ type: 'GET_WOT_SYNC_INTERVAL', version: 1 }),
    ).toEqual({ intervalMinutes: 15 })

    expect(
      await backend.handleRequest({
        type: 'SET_WOT_SYNC_INTERVAL',
        version: 1,
        intervalMinutes: 30,
      }),
    ).toEqual({ intervalMinutes: 30 })
    expect(settings.value).toMatchObject({ syncIntervalMinutes: 30 })

    // Off-list values fall back to the default; 0 means paused.
    expect(
      await backend.handleRequest({
        type: 'SET_WOT_SYNC_INTERVAL',
        version: 1,
        intervalMinutes: 7,
      }),
    ).toEqual({ intervalMinutes: 15 })
    expect(
      await backend.handleRequest({
        type: 'SET_WOT_SYNC_INTERVAL',
        version: 1,
        intervalMinutes: 0,
      }),
    ).toEqual({ intervalMinutes: 0 })
    expect(settings.value).toMatchObject({ syncIntervalMinutes: 0 })
  })

  it('migrates missing sync strategy to interval and persists strategy changes', async () => {
    const settings = new MemorySettings({
      secretKeyHex: hex(generateSecretKey()),
      relays: ['wss://relay.example'],
    })
    const backend = await AttentionXBackend.create({
      repository: await repository('sync-strategy'),
      settingsStore: settings,
      relay: new FakeRelay(),
      now: () => 400_000,
    })

    expect(
      await backend.handleRequest({ type: 'GET_SYNC_STRATEGY', version: 1 }),
    ).toEqual({ strategy: 'frontier-interval' })
    expect(settings.value).toMatchObject({
      syncStrategy: 'frontier-interval',
      externalProfilesEnabled: true,
    })

    expect(
      await backend.handleRequest({
        type: 'SET_SYNC_STRATEGY',
        version: 1,
        strategy: 'frontier-continuous',
      }),
    ).toEqual({ strategy: 'frontier-continuous' })
    expect(settings.value).toMatchObject({
      syncStrategy: 'frontier-continuous',
    })
    await backend.handleRequest({ type: 'STOP_WOT_SYNC', version: 1 })

    await expect(
      backend.handleRequest({
        type: 'SET_SYNC_STRATEGY',
        version: 1,
        strategy: 'firehose' as never,
      }),
    ).rejects.toThrow('Invalid synchronization strategy')
  })

  it('keeps the worker warm for continuous sync and honors Stop', async () => {
    const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
    const createSpy = vi.spyOn(chromeApi.alarms, 'create').mockResolvedValue()
    const clearSpy = vi.spyOn(chromeApi.alarms, 'clear').mockResolvedValue()
    const getSpy = vi.spyOn(chromeApi.storage.local, 'get')

    try {
      const backend = await AttentionXBackend.create({
        repository: await repository('sync-keepalive'),
        settingsStore: new MemorySettings({
          secretKeyHex: hex(generateSecretKey()),
          relays: ['wss://relay.example'],
          syncIntervalMinutes: 0,
        }),
        relay: new FakeRelay(),
        now: () => 400_000,
      })

      await backend.handleRequest({
        type: 'SET_SYNC_STRATEGY',
        version: 1,
        strategy: 'frontier-continuous',
      })
      expect(createSpy).toHaveBeenCalledWith(LIVE_SYNC_KEEPALIVE_ALARM, {
        periodInMinutes: LIVE_SYNC_KEEPALIVE_PERIOD_MIN,
      })
      expect(createSpy).toHaveBeenCalledWith(MAINTENANCE_ALARM, {
        periodInMinutes: WOT_SYNC_INTERVAL_DEFAULT_MINUTES,
      })
      const started = await backend.handleRequest({
        type: 'GET_WOT_SYNC_STATUS',
        version: 1,
      })
      expect(started).toMatchObject({ strategy: 'frontier-continuous' })
      expect(
        started &&
          typeof started === 'object' &&
          'state' in started &&
          (started.state === 'connecting' || started.state === 'live'),
      ).toBe(true)

      await backend.handleRequest({ type: 'STOP_WOT_SYNC', version: 1 })
      expect(clearSpy).toHaveBeenCalledWith(LIVE_SYNC_KEEPALIVE_ALARM)

      getSpy.mockClear()
      await backend.keepLiveSyncWarm()
      expect(
        await backend.handleRequest({
          type: 'GET_WOT_SYNC_STATUS',
          version: 1,
        }),
      ).toMatchObject({ state: 'stopped' })
    } finally {
      createSpy.mockRestore()
      clearSpy.mockRestore()
      getSpy.mockRestore()
    }
  })

  it('reconnects continuous sync after a worker-style idle wake', async () => {
    const backend = await AttentionXBackend.create({
      repository: await repository('sync-keepalive-idle'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(generateSecretKey()),
        relays: ['wss://relay.example'],
        syncStrategy: 'global-continuous',
      }),
      relay: new FakeRelay(),
      now: () => 400_000,
    })

    await backend.keepLiveSyncWarm()
    const status = await backend.handleRequest({
      type: 'GET_WOT_SYNC_STATUS',
      version: 1,
    })
    expect(status).toMatchObject({ strategy: 'global-continuous' })
    expect(
      status &&
        typeof status === 'object' &&
        'state' in status &&
        (status.state === 'connecting' || status.state === 'live'),
    ).toBe(true)
  })

  it('counts avatar trust received from a relay, until its author cancels it', async () => {
    const secretKey = generateSecretKey()
    const relay = new FakeRelay()
    const received: Array<(event: Event) => void | Promise<void>> = []
    const subscribe = relay.subscribe
    relay.subscribe = (request) => {
      if (request.filter.kinds?.[0] === 37910) received.push(request.onEvent)
      return subscribe(request)
    }
    const backend = await AttentionXBackend.create({
      repository: await repository('sync-avatar-trust'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
        syncStrategy: 'global-continuous',
      }),
      relay,
      now: () => 2_000_000,
    })
    const query = () =>
      backend.handleRequest({
        type: 'QUERY_TRUST',
        version: 1,
        subject: { type: 'i', value: 'user:id:77' },
      })
    const statement = async (value: '1' | '', createdAt: number) =>
      finalizeEvent(
        await buildKind37910Event({
          subject: 'user:id:77',
          scope: 'x.com',
          value,
          context: 'rate:information',
          createdAt,
        }),
        secretKey,
      )

    await backend.keepLiveSyncWarm()
    await vi.waitFor(() => expect(received).toHaveLength(1))
    await received[0]!(await statement('1', 1_900))
    await vi.waitFor(async () => {
      expect(await query()).toMatchObject({ resolution: 'trusted' })
    })

    await received[0]!(await statement('', 1_950))
    await vi.waitFor(async () => {
      expect(await query()).toMatchObject({ resolution: 'none' })
    })
  })

  it('reconnects live sync when the active relay list changes', async () => {
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: await repository('sync-relay-list'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(generateSecretKey()),
        relays: ['wss://old.example'],
        syncStrategy: 'global-continuous',
      }),
      relay,
      now: () => 400_000,
    })

    await backend.keepLiveSyncWarm()
    await vi.waitFor(() => {
      expect(relay.subscribedUrls).toContain('wss://old.example')
    })
    const subscribedBefore = relay.subscribeCalls

    await backend.handleRequest({
      type: 'SAVE_RELAYS',
      relays: ['wss://new.example'],
    })

    expect(relay.released).toEqual(['wss://old.example'])
    expect(relay.subscribeCalls).toBeGreaterThan(subscribedBefore)
    expect(relay.subscribedUrls.at(-1)).toBe('wss://new.example')
    expect(relay.subscribedUrls.filter((url) => url === 'wss://old.example').length).toBe(
      relay.subscribedUrls.filter((url) => url === 'wss://new.example').length,
    )
  })

  it('keeps the relays the user picked when the event of its own first write comes late', async () => {
    await chrome.storage.sync.remove('relays')
    const backend = await AttentionXBackend.create({
      repository: await repository('sync-relay-own-event'),
      settingsStore: new MemorySettings({ relays: ['wss://default.example'] }),
      relay: new FakeRelay(),
      now: () => 400_000,
    })
    const firstWrite = (await chrome.storage.sync.get('relays')).relays
    expect(firstWrite).toBe('wss://default.example')

    // As in the browser: the event arrives while the choice is being saved.
    const saving = backend.handleRequest({
      type: 'SAVE_RELAYS',
      relays: ['wss://mine.example'],
    })
    await Promise.all([backend.applyStoredRelayChange(firstWrite), saving])

    expect((await backend.getPublicState()).relays).toEqual(['wss://mine.example'])
    expect((await chrome.storage.sync.get('relays')).relays).toBe('wss://mine.example')

    // Our own second write is not a choice either. The same list later, from
    // Network settings or another browser, is one.
    await backend.applyStoredRelayChange('wss://mine.example')
    await backend.applyStoredRelayChange('wss://default.example')
    expect((await backend.getPublicState()).relays).toEqual(['wss://default.example'])
  })

  it('leaves interval sync idle when the active relay list changes', async () => {
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: await repository('sync-relay-list-interval'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(generateSecretKey()),
        relays: ['wss://old.example'],
        syncStrategy: 'frontier-interval',
      }),
      relay,
      now: () => 400_000,
    })

    await backend.handleRequest({
      type: 'SAVE_RELAYS',
      relays: ['wss://new.example'],
    })

    expect(relay.subscribeCalls).toBe(0)
    expect(relay.released).toEqual([])
  })

  it('persists the external Nostr profiles toggle', async () => {
    const settings = new MemorySettings({
      secretKeyHex: hex(generateSecretKey()),
      relays: ['wss://relay.example'],
    })
    const backend = await AttentionXBackend.create({
      repository: await repository('external-profiles'),
      settingsStore: settings,
      relay: new FakeRelay(),
      now: () => 400_000,
    })

    expect(
      await backend.handleRequest({
        type: 'GET_EXTERNAL_PROFILES',
        version: 1,
      }),
    ).toEqual({ enabled: true })
    expect(
      await backend.handleRequest({
        type: 'SET_EXTERNAL_PROFILES',
        version: 1,
        enabled: false,
      }),
    ).toEqual({ enabled: false })
    expect(settings.value).toMatchObject({ externalProfilesEnabled: false })
  })

  it('looks up a pasted key on the relays also when external profiles are off', async () => {
    const strangerKey = generateSecretKey()
    const stranger = getPublicKey(strangerKey)
    const relay = new FakeRelay()
    relay.queryResults = [
      finalizeEvent(
        {
          kind: 0,
          created_at: 300,
          tags: [],
          content: JSON.stringify({ name: 'Pasted Person' }),
        },
        strangerKey,
      ),
    ]
    const backend = await AttentionXBackend.create({
      repository: await repository('pasted-key-lookup'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(generateSecretKey()),
        relays: ['wss://relay.example'],
        externalProfilesEnabled: false,
      }),
      relay,
      now: () => 400_000,
    })
    const profiles = (lookup: boolean) =>
      backend.handleRequest({
        type: 'GET_KIND0_PROFILES',
        version: 1,
        pubkeys: [stranger],
        ...(lookup ? { lookup } : {}),
      })
    expect(await profiles(false)).toEqual({ [stranger]: null })
    expect(relay.queryEventFilters).toEqual([])
    expect(await profiles(true)).toMatchObject({
      [stranger]: { name: 'Pasted Person' },
    })
    expect(relay.queryEventFilters).toMatchObject([
      { kinds: [0], authors: [stranger] },
    ])
    // It is stored now, so the picker finds it by name.
    expect(
      await backend.handleRequest({
        type: 'SEARCH_NOSTR_USERS',
        version: 1,
        query: 'pasted',
      }),
    ).toMatchObject([{ pubkey: stranger, name: 'Pasted Person' }])
  })

  it('defaults, clamps, and persists storage retention knobs', async () => {
    const settings = new MemorySettings({
      secretKeyHex: hex(generateSecretKey()),
      relays: ['wss://relay.example'],
    })
    const backend = await AttentionXBackend.create({
      repository: await repository('retention-knobs'),
      settingsStore: settings,
      relay: new FakeRelay(),
      now: () => 400_000,
      storageManager: {
        estimate: async () => ({ usage: 1024, quota: 10 * 1024 ** 3 }),
        persisted: async () => true,
        persist: async () => true,
      },
    })

    const initial = (await backend.handleRequest({
      type: 'GET_STORAGE_RETENTION',
      version: 1,
    })) as StorageRetentionState
    expect(initial.settings).toEqual(STORAGE_RETENTION_DEFAULTS)
    expect(initial.stats).toMatchObject({
      usageBytes: 1024,
      quotaBytes: 10 * 1024 ** 3,
      persisted: true,
      budgetStatus: 'ok',
    })

    const next = (await backend.handleRequest({
      type: 'SET_STORAGE_RETENTION',
      version: 1,
      settings: {
        softBudgetMb: 900,
        hardBudgetMb: 100,
        postIdleDays: 1,
        userIdleDays: 400,
      } as never,
    })) as StorageRetentionState
    expect(next.settings).toEqual({
      softBudgetMb: 900,
      hardBudgetMb: 900,
      postIdleDays: 7,
      prunePostEvents: false,
      pruneUserEvents: false,
    })
    expect(settings.value).toMatchObject({ storageRetention: next.settings })

    await expect(
      backend.handleRequest({
        type: 'SET_STORAGE_RETENTION',
        version: 1,
        settings: null as never,
      }),
    ).rejects.toThrow('Invalid storage retention settings')
  })

  it('keeps the prune alarm only while a prune toggle is on', async () => {
    const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
    const createSpy = vi.spyOn(chromeApi.alarms, 'create').mockResolvedValue()
    const clearSpy = vi.spyOn(chromeApi.alarms, 'clear').mockResolvedValue()
    try {
      const backend = await AttentionXBackend.create({
        repository: await repository('retention-alarm'),
        settingsStore: new MemorySettings({ relays: ['wss://relay.example'] }),
        relay: new FakeRelay(),
        now: () => 400_000,
        storageManager: {
          estimate: async () => ({}),
          persisted: async () => true,
          persist: async () => true,
        },
      })
      await backend.handleRequest({
        type: 'SET_STORAGE_RETENTION',
        version: 1,
        settings: { ...STORAGE_RETENTION_DEFAULTS, prunePostEvents: true },
      })
      expect(createSpy).toHaveBeenCalledWith(STORAGE_PRUNE_ALARM, {
        periodInMinutes: STORAGE_PRUNE_PERIOD_MIN,
      })

      clearSpy.mockClear()
      await backend.handleRequest({
        type: 'SET_STORAGE_RETENTION',
        version: 1,
        settings: { ...STORAGE_RETENTION_DEFAULTS },
      })
      expect(clearSpy).toHaveBeenCalledWith(STORAGE_PRUNE_ALARM)
    } finally {
      createSpy.mockRestore()
      clearSpy.mockRestore()
    }
  })

  it('prunes old outside-WoT events on a tick and reports them in stats first', async () => {
    const day = 24 * 60 * 60 * 1000
    const now = 400 * day
    const store = await repository('retention-prune-tick')
    const outside = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:900',
        scope: 'x.com',
        value: '1',
        context: 'rate:information',
        content: '',
        createdAt: 10,
      }),
      generateSecretKey(),
    )
    await store.ingestEvent({ event: outside, firstSeenAt: 1 })
    const backend = await AttentionXBackend.create({
      repository: store,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(generateSecretKey()),
        relays: ['wss://relay.example'],
        storageRetention: { pruneUserEvents: true },
      }),
      relay: new FakeRelay(),
      now: () => now,
      storageManager: {
        estimate: async () => ({ usage: 600 * 1024 * 1024 }),
        persisted: async () => true,
        persist: async () => true,
      },
    })

    const before = (await backend.handleRequest({
      type: 'GET_STORAGE_RETENTION',
      version: 1,
    })) as StorageRetentionState
    expect(before.stats.outsideWot).toMatchObject({ authors: 1, events: 1 })

    expect(await backend.runStoragePrune()).toMatchObject({ lastDeleted: 1 })
    expect(await store.getEvent(outside.id)).toBeUndefined()

    const after = (await backend.handleRequest({
      type: 'GET_STORAGE_RETENTION',
      version: 1,
    })) as StorageRetentionState
    expect(after.stats.outsideWot).toMatchObject({ authors: 0, events: 0 })
    expect(after.stats.prune).toMatchObject({ lastRunAt: now, totalDeleted: 1 })
  })

  it('keeps pruned post skeletons through orphan cleanup and evidence-less chrome upserts', async () => {
    const store = await repository('retention-skeleton')
    await store.upsertPostChrome({ postId: '99', headline: 'kept' }, 1)
    await store.markPostsPruned(['99'], 2)
    const backend = await AttentionXBackend.create({
      repository: store,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(generateSecretKey()),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 400_000,
    })

    await backend.handleRequest({
      type: 'PUBLISH_RATING_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'post:id:88' },
      score: '80',
    })
    expect(await store.getPost('99')).toMatchObject({ prunedAt: 2 })

    // The sighting is the rating query (see the reload test), not chrome.
    expect(
      await backend.handleRequest({
        type: 'UPSERT_X_POST_CHROME',
        version: 1,
        posts: [{ postId: '99', headline: 'seen again' }],
      }),
    ).toMatchObject({ upserted: 0 })
    expect(await store.getPost('99')).toMatchObject({
      prunedAt: 2,
      headline: 'kept',
    })
  })

  it('reloads a pruned post from relays when its rating is queried', async () => {
    const ownKey = generateSecretKey()
    const store = await repository('retention-reload')
    await store.upsertPostChrome({ postId: '77', headline: 'old' }, 1)
    await store.markPostsPruned(['77'], 2)
    const relay = new FakeRelay()
    const rating = finalizeEvent(
      await buildKind37914Event({
        subject: { type: 'i', value: 'post:id:77' },
        score: '80',
        scopes: ['x.com'],
        createdAt: 10,
      }),
      ownKey,
    )
    relay.queryResults = [rating]
    const backend = await AttentionXBackend.create({
      repository: store,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(ownKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 400_000,
      postReloadLimits: { debounceMs: 0, spacingMs: 0 },
    })
    const query = (postId: string) =>
      backend.handleRequest({
        type: 'QUERY_RATING_BATCH',
        version: 1,
        items: [{ key: postId, subject: { type: 'i', value: `post:id:${postId}` } }],
      }) as Promise<{ results: Record<string, RatingQueryResult> }>

    const first = await query('77')
    expect(first.results['77']?.rebuilding).toBe(true)
    expect((await query('88')).results['88']?.rebuilding).toBeUndefined()

    await vi.waitFor(async () => {
      expect(await store.getEvent(rating.id)).toBeDefined()
    })
    await vi.waitFor(async () => {
      expect((await query('77')).results['77']?.rebuilding).toBeUndefined()
    })
    const row = await store.getPost('77')
    expect(row?.prunedAt).toBeUndefined()
    expect(row?.headline).toBe('old')
    expect((await query('77')).results['77']?.claimCount).toBe(1)
    expect(relay.filters).toContainEqual(
      expect.objectContaining({ '#i': ['post:id:77'] }),
    )
    expect(relay.filters).not.toContainEqual(
      expect.objectContaining({ '#i': ['post:id:88'] }),
    )
  })

  it('keeps the pruned mark when a reload times out, and backs off without a stuck spinner', async () => {
    const store = await repository('retention-reload-fail')
    await store.upsertPostChrome({ postId: '77', headline: 'old' }, 1)
    await store.markPostsPruned(['77'], 2)
    const relay = new FakeRelay()
    relay.hangUntilAbort = true
    const backend = await AttentionXBackend.create({
      repository: store,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(generateSecretKey()),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 400_000,
      postReloadLimits: { debounceMs: 0, spacingMs: 0, timeoutMs: 20 },
    })
    const query = () =>
      backend.handleRequest({
        type: 'QUERY_RATING_BATCH',
        version: 1,
        items: [{ key: '77', subject: { type: 'i', value: 'post:id:77' } }],
      }) as Promise<{ results: Record<string, RatingQueryResult> }>

    expect((await query()).results['77']?.rebuilding).toBe(true)
    await vi.waitFor(async () => {
      expect((await query()).results['77']?.rebuilding).toBeUndefined()
    })
    expect(await store.getPost('77')).toMatchObject({ prunedAt: 2 })
    const filtersAfterFailure = relay.filters.length
    expect((await query()).results['77']?.rebuilding).toBeUndefined()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(relay.filters).toHaveLength(filtersAfterFailure)
  })

  it('requests persistent storage only when not yet persisted', async () => {
    const persist = vi.fn(async () => true)
    await AttentionXBackend.create({
      repository: await repository('retention-persist'),
      settingsStore: new MemorySettings({ relays: ['wss://relay.example'] }),
      relay: new FakeRelay(),
      storageManager: {
        estimate: async () => ({}),
        persisted: async () => false,
        persist,
      },
    })
    await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(1))

    const alreadyPersisted = vi.fn(async () => true)
    await AttentionXBackend.create({
      repository: await repository('retention-persisted'),
      settingsStore: new MemorySettings({ relays: ['wss://relay.example'] }),
      relay: new FakeRelay(),
      storageManager: {
        estimate: async () => ({}),
        persisted: async () => true,
        persist: alreadyPersisted,
      },
    })
    await Promise.resolve()
    expect(alreadyPersisted).not.toHaveBeenCalled()
  })

  it('counts idle post events and excludes the operator’s own statements', async () => {
    const day = 24 * 60 * 60 * 1000
    const now = 400 * day
    const ownKey = generateSecretKey()
    const store = await repository('retention-stats')
    const postTrust = async (key: Uint8Array, createdAt: number) =>
      finalizeEvent(
        await buildKind37914Event({
          subject: { type: 'i', value: 'post:id:77' },
          score: '80',
          context: '',
          scopes: ['x.com'],
          content: '',
          createdAt,
        }),
        key,
      )
    await store.ingestEvent({ event: await postTrust(generateSecretKey(), 10) })
    await store.ingestEvent({ event: await postTrust(ownKey, 11) })
    await store.upsertPostChrome({ postId: '77' }, now - 200 * day)
    await store.upsertPostChrome({ postId: '88' }, now - day)
    await store.putAvatar({
      twitterId: '500',
      handle: 'quiet',
      identityLink: '',
      createdAt: 1,
      updatedAt: 1,
      lastSeen: now - 400 * day,
    })
    await store.ingestEvent({
      event: finalizeEvent(
        await buildKind37910Event({
          subject: 'user:id:500',
        scope: 'x.com',
          value: '1',
          context: 'rate:information',
          content: '',
          createdAt: 12,
        }),
        generateSecretKey(),
      ),
    })

    const backend = await AttentionXBackend.create({
      repository: store,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(ownKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => now,
      storageManager: {
        estimate: async () => ({ usage: 600 * 1024 * 1024 }),
        persisted: async () => false,
        persist: async () => false,
      },
    })

    const { stats } = (await backend.handleRequest({
      type: 'GET_STORAGE_RETENTION',
      version: 1,
    })) as StorageRetentionState
    expect(stats.budgetStatus).toBe('overSoft')
    expect(stats.persisted).toBe(false)
    expect(stats.eventCount).toBe(3)
    expect(stats.avgEventBytes).toBeGreaterThan(0)
    expect(stats.idlePosts).toMatchObject({ rows: 1, seenOnce: 1, events: 1 })
    expect(stats.idlePosts.estimatedBytes).toBe(stats.avgEventBytes)
    expect(stats).not.toHaveProperty('idleUsers')

    const cockpit = await backend.getCockpitState()
    expect(cockpit.storage.retention?.stats.idlePosts.events).toBe(1)
    expect(cockpit.storage.idleBuckets).toHaveLength(4)
    expect(
      cockpit.storage.idleBuckets.find((bucket) => bucket.days === 365)?.users,
    ).toBe(1)
  })

  it('starts interval sync from the public local-account mirror while locked', async () => {
    const secretKey = generateSecretKey()
    const pubkey = getPublicKey(secretKey)
    await chrome.storage.local.set({
      accounts: [
        {
          id: 'acct-1',
          name: 'Locked',
          pubkey,
          type: 'generated',
          readOnly: false,
        },
      ],
      activeAccountId: 'acct-1',
    })
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: await repository('sync-locked'),
      settingsStore: new MemorySettings({
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 400_000,
    })

    expect(vault.isLocked()).toBe(true)
    expect(
      await backend.handleRequest({
        type: 'START_WOT_SYNC',
        version: 1,
        limits: {
          maxDepth: 0,
          maxTotalAuthors: 1,
          maxEvents: 10,
        },
      }),
    ).toMatchObject({ state: 'running' })

    let status: unknown
    for (let attempt = 0; attempt < 50; attempt += 1) {
      status = await backend.handleRequest({
        type: 'GET_WOT_SYNC_STATUS',
        version: 1,
      })
      if (
        typeof status === 'object' &&
        status !== null &&
        'state' in status &&
        status.state !== 'running'
      ) {
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect(status).toMatchObject({
      state: 'complete',
      result: { authors: [pubkey] },
    })
  })

  it('opens live frontier subscriptions after EOSE for continuous strategy', async () => {
    const secretKey = generateSecretKey()
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: await repository('sync-live'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
        syncStrategy: 'frontier-continuous',
      }),
      relay,
      now: () => 400_000,
    })

    const started = await backend.handleRequest({
      type: 'START_WOT_SYNC',
      version: 1,
    })
    expect(started).toMatchObject({
      state: 'connecting',
      strategy: 'frontier-continuous',
    })

    let status: unknown
    for (let attempt = 0; attempt < 50; attempt += 1) {
      status = await backend.handleRequest({
        type: 'GET_WOT_SYNC_STATUS',
        version: 1,
      })
      if (
        typeof status === 'object' &&
        status !== null &&
        'state' in status &&
        status.state === 'live'
      ) {
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect(status).toMatchObject({
      state: 'live',
      strategy: 'frontier-continuous',
    })
    expect(relay.subscribeCalls).toBeGreaterThan(0)

    expect(
      await backend.handleRequest({ type: 'STOP_WOT_SYNC', version: 1 }),
    ).toMatchObject({ state: 'stopped' })
  })

  it('reads what known people said earlier when continuous is the first to run', async () => {
    const secretKey = generateSecretKey()
    const friendKey = generateSecretKey()
    const storage = await repository('sync-live-first')
    await storage.ingestEvent({
      event: finalizeEvent(
        await buildKind37909Event({
          pubkey: getPublicKey(friendKey),
          value: '1',
          delegate: true,
          context: 'rate:information',
          content: '',
          createdAt: 10,
        }),
        secretKey,
      ),
    })
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
        syncStrategy: 'frontier-continuous',
      }),
      relay,
      now: () => 400_000,
    })
    await backend.handleRequest({ type: 'START_WOT_SYNC', version: 1 })
    await vi.waitFor(
      () =>
        expect(relay.filters).toContainEqual({
          ...buildAuthorTrustSyncFilter(getPublicKey(friendKey)),
          limit: 200,
        }),
      { timeout: 3_000 },
    )
    await backend.handleRequest({ type: 'STOP_WOT_SYNC', version: 1 })
  })

  it('opens author-unfiltered global subscriptions for subscribe-all', async () => {
    const secretKey = generateSecretKey()
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: await repository('sync-global'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
        syncStrategy: 'global-continuous',
      }),
      relay,
      now: () => 400_000,
    })

    await backend.handleRequest({ type: 'START_WOT_SYNC', version: 1 })
    let status: unknown
    for (let attempt = 0; attempt < 50; attempt += 1) {
      status = await backend.handleRequest({
        type: 'GET_WOT_SYNC_STATUS',
        version: 1,
      })
      if (
        typeof status === 'object' &&
        status !== null &&
        'state' in status &&
        status.state === 'live'
      ) {
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect(status).toMatchObject({
      state: 'live',
      strategy: 'global-continuous',
    })
    expect(relay.filters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kinds: [37909] }),
        expect.objectContaining({ kinds: [37914], '#s': ['x.com'] }),
      ]),
    )
    expect(relay.filters.some((filter) => filter.kinds?.[0] === 10011)).toBe(
      false,
    )
    // Relay lists (kind 10002) are asked by author beside the subscriptions.
    expect(
      relay.filters.some(
        (filter) =>
          filter.kinds?.[0] !== 10002 &&
          Array.isArray(filter.authors) &&
          filter.authors.length > 0,
      ),
    ).toBe(false)
    await backend.handleRequest({ type: 'STOP_WOT_SYNC', version: 1 })
  })

  it('reconciles the maintenance alarm when the refresh interval changes', async () => {
    const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
    const createSpy = vi.spyOn(chromeApi.alarms, 'create').mockResolvedValue()
    const clearSpy = vi.spyOn(chromeApi.alarms, 'clear').mockResolvedValue()

    try {
      const backend = await AttentionXBackend.create({
        repository: await repository('sync-interval-alarm'),
        settingsStore: new MemorySettings({
          secretKeyHex: hex(generateSecretKey()),
          relays: ['wss://relay.example'],
        }),
        relay: new FakeRelay(),
        now: () => 400_000,
      })

      await backend.handleRequest({
        type: 'SET_WOT_SYNC_INTERVAL',
        version: 1,
        intervalMinutes: 30,
      })
      expect(createSpy).toHaveBeenCalledWith(MAINTENANCE_ALARM, {
        periodInMinutes: 30,
      })

      await backend.handleRequest({
        type: 'SET_WOT_SYNC_INTERVAL',
        version: 1,
        intervalMinutes: 0,
      })
      expect(clearSpy).toHaveBeenCalledWith(MAINTENANCE_ALARM)

      await backend.handleRequest({
        type: 'SET_WOT_SYNC_INTERVAL',
        version: 1,
        intervalMinutes: 5,
      })
      expect(createSpy).toHaveBeenCalledWith(MAINTENANCE_ALARM, {
        periodInMinutes: 5,
      })
    } finally {
      createSpy.mockRestore()
      clearSpy.mockRestore()
    }
  })

  it('skips periodic sync when the refresh interval is paused', async () => {
    const secretKey = generateSecretKey()
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: await repository('sync-paused'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
        syncIntervalMinutes: 0,
      }),
      relay,
      now: () => 400_000,
    })

    await backend.runMaintenance()
    expect(relay.filters).toEqual([])
    expect(relay.queryEventsCalls).toBe(0)
  })

  it('runs periodic sync during maintenance with the default interval', async () => {
    const secretKey = generateSecretKey()
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: await repository('sync-default-interval'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 400_000,
    })

    await backend.runMaintenance()
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const status = (await backend.handleRequest({
        type: 'GET_WOT_SYNC_STATUS',
        version: 1,
      })) as { state?: string }
      if (status.state !== 'running') break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect(relay.filters.length).toBeGreaterThan(0)
  })

  it('persists the auto-lower guard toggle', async () => {
    const settings = new MemorySettings({
      secretKeyHex: hex(generateSecretKey()),
      relays: ['wss://relay.example'],
    })
    const backend = await AttentionXBackend.create({
      repository: await repository('auto-lower-setting'),
      settingsStore: settings,
      relay: new FakeRelay(),
      now: () => 400_000,
    })

    expect(
      await backend.handleRequest({ type: 'GET_WOT_AUTO_LOWER', version: 1 }),
    ).toEqual({ enabled: true })

    expect(
      await backend.handleRequest({
        type: 'SET_WOT_AUTO_LOWER',
        version: 1,
        enabled: false,
      }),
    ).toEqual({ enabled: false })
    expect(settings.value).toMatchObject({ wotAutoLower: false })
  })

  it('gates the auto-lower guard on the wotAutoLower setting', async () => {
    const secretKey = generateSecretKey()
    const settings = new MemorySettings({
      secretKeyHex: hex(secretKey),
      relays: ['wss://relay.example'],
      wotMaxDegree: 3,
      wotAutoLower: false,
    })
    const backend = await AttentionXBackend.create({
      repository: await repository('auto-lower-gated'),
      settingsStore: settings,
      relay: new FakeRelay(),
      now: () => 400_000,
    })

    // Simulate a slow cold resolve: first call starts the timer, the rest
    // report past the auto-lower threshold.
    let call = 0
    const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => {
      call += 1
      return call === 1 ? 0 : 5_000
    })
    try {
      await backend.handleRequest({
        type: 'QUERY_TRUST',
        version: 1,
        subject: { type: 'i', value: 'user:id:100' },
      })
      // Let any (suppressed) async auto-lower settle.
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(
        await backend.handleRequest({ type: 'GET_WOT_MAX_DEGREE', version: 1 }),
      ).toEqual({ degree: 3 })
    } finally {
      perfSpy.mockRestore()
    }
  })

  it('auto-lowers max degree on a slow resolve when the guard is on', async () => {
    const secretKey = generateSecretKey()
    const settings = new MemorySettings({
      secretKeyHex: hex(secretKey),
      relays: ['wss://relay.example'],
      wotMaxDegree: 3,
    })
    const backend = await AttentionXBackend.create({
      repository: await repository('auto-lower-on'),
      settingsStore: settings,
      relay: new FakeRelay(),
      now: () => 400_000,
    })

    let call = 0
    const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => {
      call += 1
      return call === 1 ? 0 : 5_000
    })
    try {
      await backend.handleRequest({
        type: 'QUERY_TRUST',
        version: 1,
        subject: { type: 'i', value: 'user:id:100' },
      })
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const after = (await backend.handleRequest({
          type: 'GET_WOT_MAX_DEGREE',
          version: 1,
        })) as { degree: number }
        if (after.degree === 2) return
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      throw new Error('auto-lower did not apply')
    } finally {
      perfSpy.mockRestore()
    }
  })

  it('publishes proofless kind 10011 from the active X ID without Bio evidence', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('independent-10011-binding')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 500_000,
    })

    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: 1,
      account: {
        handle: 'nasa',
        twitterId: '11348282',
        detectedAt: 1,
      },
    })
    await bindActiveVaultToX('11348282')

    expect((await storage.getAvatar('11348282'))?.identityLink).toBe('')

    const result = await backend.handleRequest({
      type: 'PUBLISH_X_BINDING',
      version: 1,
      handle: 'nasa',
      twitterId: '11348282',
    })
    expect(result).toMatchObject({
      status: 'published',
    })
    expect(result).not.toHaveProperty('proofPostId')

    const event = (await storage.getEventsByKind(37911))[0]
    expect(event?.tags).toEqual(
      expect.arrayContaining([
        ['i', 'user:id:11348282'],
        ['s', 'x.com'],
        ['p', getPublicKey(secretKey)],
      ]),
    )
    expect(await storage.getAvatar('11348282')).not.toHaveProperty(
      'nip39Npub',
    )
    expect(await storage.getAvatar('11348282')).not.toHaveProperty(
      'nip39PostId',
    )
    expect((await storage.getAvatar('11348282'))?.identityLink).toBe('')
  })

  it('prepares Update bio from live description and stored xNpub', async () => {
    const secretKey = generateSecretKey()
    const pubkey = getPublicKey(secretKey)
    const npub = nip19.npubEncode(pubkey)
    const otherNpub = `npub1${'z'.repeat(58)}`
    const storage = await repository('prepare-x-bio-edit')
    const chromeApi = chrome as unknown as {
      tabs: {
        query: typeof chrome.tabs.query
        sendMessage: typeof chrome.tabs.sendMessage
      }
    }
    const originalQuery = chromeApi.tabs.query
    const originalSend = chromeApi.tabs.sendMessage
    chromeApi.tabs.query = (async () => [
      { id: 11, active: true, url: 'https://x.com/nasa' },
    ]) as unknown as typeof chrome.tabs.query
    chromeApi.tabs.sendMessage = (async (
      _tabId: number,
      message: { type?: string; savedBioOnly?: boolean },
    ) => {
      if (message?.type === 'READ_ACTIVE_X_BIO') {
        if (message.savedBioOnly === true) return { found: false }
        return { found: true, bio: `Space agency.\n${otherNpub} (nostr)` }
      }
      return {}
    }) as unknown as typeof chrome.tabs.sendMessage

    try {
      await storage.putAvatar({
        twitterId: '11348282',
        handle: 'nasa',
        identityLink: '',
        createdAt: 1,
        updatedAt: 1,
        lastSeen: 1,
      })
      const backend = await AttentionXBackend.create({
        repository: storage,
        settingsStore: new MemorySettings({
          secretKeyHex: hex(secretKey),
          relays: ['wss://relay.example'],
        }),
        relay: new FakeRelay(),
        now: () => 500_000,
      })

      const unmatched = await backend.handleRequest({
        type: 'PREPARE_X_BIO_EDIT',
        version: 1,
        handle: 'nasa',
        twitterId: '11348282',
      })
      expect(unmatched).toMatchObject({
        handle: 'nasa',
        twitterId: '11348282',
        tabMatch: false,
        bioRead: false,
        npub,
        editProfileUrl: 'https://x.com/settings/profile',
      })

      await backend.handleRequest({
        type: 'REPORT_ACTIVE_X_ACCOUNT',
        version: 1,
        account: {
          handle: 'nasa',
          twitterId: '11348282',
          detectedAt: 1,
        },
      })

      const pending = await backend.handleRequest({
        type: 'PREPARE_X_BIO_EDIT',
        version: 1,
        handle: 'nasa',
        twitterId: '11348282',
      })
      expect(pending).toMatchObject({
        handle: 'nasa',
        twitterId: '11348282',
        mode: 'replace',
        otherNpub,
        bioRead: true,
        tabMatch: true,
        npub,
        suffixUsed: 'none',
        editProfileUrl: 'https://x.com/settings/profile',
      })
      expect((pending as { suggestedBio: string }).suggestedBio).toContain(
        'Space agency',
      )
      expect((pending as { suggestedBio: string }).suggestedBio).toContain(
        otherNpub,
      )

      const confirmed = await backend.handleRequest({
        type: 'PREPARE_X_BIO_EDIT',
        version: 1,
        handle: 'nasa',
        twitterId: '11348282',
        confirmReplace: true,
      })
      expect(confirmed).toMatchObject({
        mode: 'replace',
        suffixUsed: 'nostr',
        bioRead: true,
        tabMatch: true,
      })
      expect((confirmed as { suggestedBio: string }).suggestedBio).toContain(
        'Space agency',
      )
      expect((confirmed as { suggestedBio: string }).suggestedBio).toContain(
        npub,
      )
      expect(
        (confirmed as { suggestedBio: string }).suggestedBio,
      ).not.toContain(otherNpub)

      const savedOnly = await backend.handleRequest({
        type: 'PREPARE_X_BIO_EDIT',
        version: 1,
        handle: 'nasa',
        twitterId: '11348282',
        savedBioOnly: true,
      })
      expect(savedOnly).toMatchObject({
        bioRead: false,
        tabMatch: true,
      })
    } finally {
      chromeApi.tabs.query = originalQuery
      chromeApi.tabs.sendMessage = originalSend
    }
  })

  it('OPEN_X_PROFILE_EDIT returns not-found when the tab is missing', async () => {
    const storage = await repository('open-x-profile-edit-missing')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 500_000,
    })
    const result = await backend.handleRequest({
      type: 'OPEN_X_PROFILE_EDIT',
      version: 1,
      tabId: 999,
      handle: 'nasa',
    })
    expect(result).toEqual({ status: 'not-found' })
  })

  it('OPEN_X_PROFILE_EDIT retries until the content script answers', async () => {
    const storage = await repository('open-x-profile-edit-retry')
    const chromeApi = chrome as unknown as {
      tabs: { sendMessage: typeof chrome.tabs.sendMessage }
    }
    const originalSend = chromeApi.tabs.sendMessage
    let calls = 0
    chromeApi.tabs.sendMessage = (async (
      _tabId: number,
      message: { type?: string },
    ) => {
      if (message?.type !== 'OPEN_X_PROFILE_EDIT') return {}
      calls += 1
      if (calls < 3) throw new Error('Receiving end does not exist')
      return { status: 'opened' }
    }) as unknown as typeof chrome.tabs.sendMessage
    try {
      const backend = await AttentionXBackend.create({
        repository: storage,
        settingsStore: new MemorySettings({
          relays: ['wss://relay.example'],
        }),
        relay: new FakeRelay(),
        now: () => 500_000,
      })
      const result = await backend.handleRequest({
        type: 'OPEN_X_PROFILE_EDIT',
        version: 1,
        tabId: 1,
        handle: 'nasa',
      })
      expect(result).toEqual({ status: 'opened' })
      expect(calls).toBe(3)
    } finally {
      chromeApi.tabs.sendMessage = originalSend
    }
  })

  it('INGEST_SAVED_X_BIO writes xNpub from the saved profile description', async () => {
    const pubkey = getPublicKey(generateSecretKey())
    const npub = nip19.npubEncode(pubkey)
    const storage = await repository('ingest-saved-x-bio')
    const chromeApi = chrome as unknown as {
      tabs: { sendMessage: typeof chrome.tabs.sendMessage }
    }
    const originalSend = chromeApi.tabs.sendMessage
    chromeApi.tabs.sendMessage = (async (
      _tabId: number,
      message: { type?: string; savedBioOnly?: boolean },
    ) => {
      if (message?.type === 'READ_ACTIVE_X_BIO' && message.savedBioOnly === true) {
        return { found: true, bio: `Hello space.\n${npub} (nostr)` }
      }
      return {}
    }) as unknown as typeof chrome.tabs.sendMessage
    try {
      const backend = await AttentionXBackend.create({
        repository: storage,
        settingsStore: new MemorySettings({
          relays: ['wss://relay.example'],
        }),
        relay: new FakeRelay(),
        now: () => 500_000,
      })
      await backend.handleRequest({
        type: 'REPORT_ACTIVE_X_ACCOUNT',
        version: 1,
        account: {
          handle: 'nasa',
          twitterId: '11348282',
          detectedAt: 1,
        },
      })
      const result = await backend.handleRequest({
        type: 'INGEST_SAVED_X_BIO',
        version: 1,
        handle: 'nasa',
        twitterId: '11348282',
      })
      expect(result).toEqual({ bioRead: true, tabMatch: true })
      expect(await storage.getAvatar('11348282')).toMatchObject({
        identityLink: pubkey.toLowerCase(),
        identityLinkAt: 500_000,
      })
    } finally {
      chromeApi.tabs.sendMessage = originalSend
    }
  })

  it('clears identityLink when the bio npub does not decode', async () => {
    const storage = await repository('clear-bio-invalid-npub')
    const bound = getPublicKey(generateSecretKey()).toLowerCase()
    await storage.putAvatar({
      twitterId: '11348282',
      handle: 'nasa',
      identityLink: bound,
      identityLinkAt: 1_000,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 9_000,
    })
    await backend.handleRequest({
      type: 'REPORT_X_BIO_CANDIDATES',
      version: 1,
      candidates: [
        {
          twitterId: '11348282',
          handle: 'nasa',
          npubCount: 1,
          npub: `npub1${'a'.repeat(20)}`,
          observedAt: 5_000,
        },
      ],
    })
    expect(await storage.getAvatar('11348282')).toMatchObject({
      identityLink: '',
    })
    expect(await storage.getAvatar('11348282')).not.toHaveProperty('identityLinkAt')

    const otherKey = getPublicKey(generateSecretKey()).toLowerCase()
    const other = nip19.npubEncode(otherKey)
    await storage.putAvatar({
      twitterId: '11348282',
      handle: 'nasa',
      identityLink: bound,
      identityLinkAt: 1_000,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    await backend.handleRequest({
      type: 'REPORT_X_BIO_CANDIDATES',
      version: 1,
      candidates: [
        {
          twitterId: '11348282',
          handle: 'nasa',
          npubCount: 1,
          npub: other,
          observedAt: 6_000,
        },
      ],
    })
    expect(await storage.getAvatar('11348282')).toMatchObject({
      identityLink: otherKey,
      identityLinkAt: 6_000,
    })
  })

  it('clears identityLink when a newer profile sighting has no npub', async () => {
    const storage = await repository('clear-bio-empty-profile')
    const link = getPublicKey(generateSecretKey()).toLowerCase()
    await storage.putAvatar({
      twitterId: '11348282',
      handle: 'nasa',
      identityLink: link,
      identityLinkAt: 1_000,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 9_000,
    })

    await backend.handleRequest({
      type: 'REPORT_X_BIO_CANDIDATES',
      version: 1,
      candidates: [
        {
          twitterId: '11348282',
          handle: 'nasa',
          npubCount: 0,
          observedAt: 5_000,
        },
      ],
    })
    expect(await storage.getAvatar('11348282')).toMatchObject({
      identityLink: '',
    })
    expect(await storage.getAvatar('11348282')).not.toHaveProperty('identityLinkAt')

    await storage.putAvatar({
      twitterId: '11348282',
      handle: 'nasa',
      identityLink: link,
      identityLinkAt: 8_000,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    await backend.handleRequest({
      type: 'REPORT_X_BIO_CANDIDATES',
      version: 1,
      candidates: [
        {
          twitterId: '11348282',
          handle: 'nasa',
          npubCount: 0,
          postId: '100',
          postCreatedAt: 2_000,
          observedAt: 9_000,
        },
      ],
    })
    expect(await storage.getAvatar('11348282')).toMatchObject({
      identityLink: link,
      identityLinkAt: 8_000,
    })
  })

  it('checks local then relay kind-10011 before offering create proof', async () => {
    const secretKey = generateSecretKey()
    const pubkey = getPublicKey(secretKey)
    const npub = nip19.npubEncode(pubkey)
    const proofPostId = '2080659774136291424'
    const event = finalizeEvent(
      buildKind10011Event({
        handle: 'nasa',
        twitterId: '11348282',
        proofPostId,
        createdAt: 100,
      }),
      secretKey,
    )
    const storage = await repository('check-x-proof')
    const relay = new FakeRelay()
    relay.queryResults = [event]
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 500_000,


    })

    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: 1,
      account: {
        handle: 'nasa',
        twitterId: '11348282',
        detectedAt: 1,
      },
    })

    const missing = await backend.handleRequest({
      type: 'CHECK_X_PROOF',
      version: 1,
      handle: 'nasa',
      twitterId: '11348282',
      queryRelays: false,
    })
    expect(missing).toMatchObject({ status: 'not_found' })

    // A found post proof alone is already sufficient to verify.
    await storage.putAvatar({
      twitterId: '11348282',
      handle: 'nasa',
      identityLink: pubkey.toLowerCase(),
      identityLinkAt: 1,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })

    const found = await backend.handleRequest({
      type: 'CHECK_X_PROOF',
      version: 1,
      handle: 'nasa',
      twitterId: '11348282',
      queryRelays: true,
    })
    expect(found).toMatchObject({
      status: 'verified',
      proofPostId,
      source: 'relay',
    })
    expect(await storage.getAvatar('11348282')).toMatchObject({
      identityLink: pubkey.toLowerCase(),
    })
  })

  it('records revalidated GraphQL proof posts in xPosts and preserves them', async () => {
    const secretKey = generateSecretKey()
    const proofSecret = generateSecretKey()
    const proofNpub = nip19.npubEncode(getPublicKey(proofSecret))
    const proofPostId = '2080659774136291424'
    const storage = await repository('proof-post-chrome')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 500_000,

    })

    const result = await backend.handleRequest({
      type: 'REPORT_X_PROOF_CANDIDATES',
      version: 1,
      candidates: [
        {
          twitterId: '11348282',
          handle: 'nasa',
          postId: proofPostId,
          npub: proofNpub,
          fullText: `Linking my account to Nostr: ${proofNpub}`,
          postedAt: 400_000,
          observedAt: 400_001,
        },
      ],
    })
    expect(result).toEqual({ recorded: 1, skipped: 0 })
    expect(await storage.getPost(proofPostId)).toMatchObject({
      postId: proofPostId,
      authorTwitterId: '11348282',
      authorHandle: 'nasa',
    })

    await storage.putPost({
      postId: '999999',
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    await backend.handleRequest({
      type: 'PUBLISH_RATING_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'post:id:123' },
      score: '80',
    })
    await backend.handleRequest({
      type: 'CANCEL_RATING_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'post:id:123' },
    })

    expect(await storage.getPost(proofPostId)).toBeUndefined()
    expect(await storage.getPost('999999')).toBeUndefined()
  })

  it('fails fast when NIP-39 relays hang and returns not_found', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('check-x-proof-hang')
    const relay = new FakeRelay()
    relay.hangUntilAbort = true
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 500_000,
      nip39RelayRefreshMs: 40,

    })

    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: 1,
      account: {
        handle: 'nasa',
        twitterId: '11348282',
        detectedAt: 1,
      },
    })

    const started = Date.now()
    const result = await backend.handleRequest({
      type: 'CHECK_X_PROOF',
      version: 1,
      handle: 'nasa',
      twitterId: '11348282',
      queryRelays: true,
    })
    expect(Date.now() - started).toBeLessThan(1_500)
    expect(result).toMatchObject({ status: 'not_found' })
    expect(relay.queryEventsCalls).toBe(1)
  })

  it('keeps a resolved X numeric ID when the same handle is re-reported without one', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('active-x-no-downgrade')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 500_000,

    })

    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: 1,
      account: {
        handle: 'keutmann',
        twitterId: '42',
        detectedAt: 1,
      },
    })
    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: 1,
      account: {
        handle: 'keutmann',
        detectedAt: 2,
      },
    })

    const active = await backend.handleRequest({
      type: 'GET_ACTIVE_X_ACCOUNT',
      version: 1,
    })
    expect(active).toMatchObject({
      handle: 'keutmann',
      twitterId: '42',
    })

    const ensured = await backend.handleRequest({
      type: 'ENSURE_ACTIVE_X_ACCOUNT',
      version: 1,
    })
    expect(ensured).toMatchObject({
      status: 'ready',
      account: { handle: 'keutmann', twitterId: '42' },
    })
  })

  it('does not lose a stored active account when the live tab is unavailable', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('active-x-tab-miss')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 500_000,
    })

    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: 1,
      account: {
        handle: 'keutmann',
        twitterId: '22551796',
        detectedAt: 1,
      },
    })

    const ensured = await backend.handleRequest({
      type: 'ENSURE_ACTIVE_X_ACCOUNT',
      version: 1,
    })
    expect(ensured).toMatchObject({
      status: 'ready',
      account: { handle: 'keutmann', twitterId: '22551796' },
    })
  })

  it('keeps the signed-in X account while Advanced Zone is focused', async () => {
    const secretKey = generateSecretKey()
    const backend = await AttentionXBackend.create({
      repository: await repository('active-x-cockpit-focus'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 500_000,
    })

    await backend.handleRequest(
      {
        type: 'REPORT_ACTIVE_X_ACCOUNT',
        version: 1,
        account: {
          handle: 'TrustProtocol',
          twitterId: '22551796',
          detectedAt: 1,
        },
      },
      { senderTabId: 1, senderWindowId: 1 },
    )

    setChromeQueriedTabs([
      {
        id: 8,
        windowId: 1,
        url: 'chrome-extension://attentionx-test/src/cockpit/index.html',
      },
    ])
    clearCachedFocusedProductTab()

    const active = await backend.handleRequest({
      type: 'GET_ACTIVE_X_ACCOUNT',
      version: 1,
    })
    expect(active).toMatchObject({
      handle: 'trustprotocol',
      twitterId: '22551796',
    })
  })

  it('clears events and cursors for the admin operator and keeps users and posts', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('clear-sync-data')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['ws://127.0.0.1:7777'],
      }),
      relay: new FakeRelay(),
      now: () => 500_000,
    })
    await expect(
      backend.handleRequest({ type: 'CLEAR_SYNC_DATA', version: 1 }),
    ).rejects.toThrow(/TrustProtocol/)

    await backend.handleRequest(
      {
        type: 'REPORT_ACTIVE_X_ACCOUNT',
        version: 1,
        account: {
          handle: 'TrustProtocol',
          twitterId: '22551796',
          detectedAt: 1,
        },
      },
      { senderTabId: 1, senderWindowId: 1 },
    )
    setChromeQueriedTabs([
      {
        id: 8,
        windowId: 1,
        url: 'chrome-extension://attentionx-test/src/cockpit/index.html',
      },
    ])
    clearCachedFocusedProductTab()

    await storage.ingestEvent({
      event: {
        id: 'e'.repeat(64),
        pubkey: 'a'.repeat(64),
        created_at: 10,
        kind: 1,
        tags: [],
        content: '',
        sig: 'b'.repeat(128),
      },
      relayUrl: 'ws://127.0.0.1:7777',
      firstSeenAt: 50,
    })
    await storage.putSyncCursor({
      relayUrl: 'ws://127.0.0.1:7777',
      scopeHash: 'attentionx:kind:37909:global',
      lastSeenCreatedAt: 10,
      lastEoseAt: 20,
      retry: { attempts: 0 },
      updatedAt: 20,
    })
    await storage.putAvatar({
      twitterId: '44196397',
      handle: 'SpaceX',
      identityLink: '',
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    await storage.putPost({
      postId: '2104545486313247031',
      headline: 'webcast',
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })

    const cleared = await backend.handleRequest({
      type: 'CLEAR_SYNC_DATA',
      version: 1,
    })
    expect(cleared).toEqual({ events: 1, cursors: 1, observations: 1 })
    expect(await storage.getAllEvents()).toEqual([])
    expect(await storage.getSyncCursorsForRelay('ws://127.0.0.1:7777')).toEqual([])
    expect(await storage.getAvatar('44196397')).toMatchObject({
      handle: 'spacex',
    })
    expect(await storage.getPost('2104545486313247031')).toMatchObject({
      headline: 'webcast',
    })
  })

  it('identifies from the twid cookie when SideNav has no handle yet', async () => {
    const secretKey = generateSecretKey()
    const backend = await AttentionXBackend.create({
      repository: await repository('ensure-twid-without-handle'),
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
    })
    const chromeApi = chrome as typeof chrome & {
      cookies?: typeof chrome.cookies
    }
    const originalCookies = chromeApi.cookies
    const originalSend = chrome.tabs.sendMessage
    chromeApi.cookies = {
      get: async () => ({ value: 'u%3D44196397' }),
    } as unknown as typeof chrome.cookies
    chrome.tabs.sendMessage = (async () => ({
      account: null,
    })) as typeof chrome.tabs.sendMessage
    try {
      const ensured = await backend.handleRequest({
        type: 'ENSURE_ACTIVE_X_ACCOUNT',
        version: 1,
      })
      expect(ensured).toMatchObject({
        status: 'ready',
        account: { twitterId: '44196397' },
      })
    } finally {
      chromeApi.cookies = originalCookies
      chrome.tabs.sendMessage = originalSend
    }
  })

  it('does not search X for a linking post', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('check-x-proof-no-search')
    const relay = new FakeRelay()
    const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
    const originalSend = chromeApi.tabs.sendMessage
    let searchCalls = 0
    chromeApi.tabs.sendMessage = (async (
      _tabId: number,
      message: { type?: string },
    ) => {
      if (message?.type === 'SEARCH_PROOF_POST') searchCalls += 1
      return {}
    }) as unknown as typeof chrome.tabs.sendMessage
    try {
      const backend = await AttentionXBackend.create({
        repository: storage,
        settingsStore: new MemorySettings({
          secretKeyHex: hex(secretKey),
          relays: ['wss://relay.example'],
        }),
        relay,
        now: () => 500_000,
      })
      await backend.handleRequest({
        type: 'REPORT_ACTIVE_X_ACCOUNT',
        version: 1,
        account: { handle: 'keutmann', twitterId: '22551796', detectedAt: 1 },
      })
      const missing = await backend.handleRequest({
        type: 'CHECK_X_PROOF',
        version: 1,
        handle: 'keutmann',
        twitterId: '22551796',
        queryRelays: false,
      })
      expect(missing).toMatchObject({ status: 'not_found' })
      expect(searchCalls).toBe(0)
      expect((await storage.getAvatar('22551796'))?.identityLink).toBe('')
    } finally {
      chromeApi.tabs.sendMessage = originalSend
    }
  })


  it('stores kind 10011 alone without making it the hop', async () => {
    const secretKey = generateSecretKey()
    const pubkey = getPublicKey(secretKey)
    const storage = await repository('nip39-does-not-write-xproof')
    const relay = new FakeRelay()

    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 500_000,


    })

    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: 1,
      account: {
        handle: 'keutmann',
        twitterId: '22551796',
        detectedAt: 1,
      },
    })
    await bindActiveVaultToX('22551796')

    // Publish 10011 without a prior found X proof.
    const published = await backend.handleRequest({
      type: 'PUBLISH_X_BINDING',
      version: 1,
      handle: 'keutmann',
      twitterId: '22551796',
    })
    expect(published).toMatchObject({
      status: 'published',
    })
    const identityEvent = (await storage.getEventsByKind(37911))[0]!
    await publishOutboxNow(backend, identityEvent.id)

    const row = await storage.getAvatar('22551796')
    expect(identityEvent.pubkey).toBe(pubkey)
    expect(row).not.toHaveProperty('nip39Npub')
    expect(row).not.toHaveProperty('nip39PostId')
    expect(row?.identityLink).toBe('')
  })

  it('confirms the bio npub when that key’s stored 10011 names the X id', async () => {
    const secretKey = generateSecretKey()
    const pubkey = getPublicKey(secretKey)
    const npub = nip19.npubEncode(pubkey).toLowerCase()
    const storage = await repository('nip39-confirms-bio')
    const event = finalizeEvent(
      buildKind10011Event({
        handle: 'keutmann',
        twitterId: '22551796',
        createdAt: 40,
      }),
      secretKey,
    )
    await storage.ingestEvent({ event, observedAt: 40 })
    await storage.putAvatar({
      twitterId: '22551796',
      handle: 'keutmann',
      identityLink: pubkey.toLowerCase(),
      identityLinkAt: 10,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })

    await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 50_000,
    })

    expect(await storage.getAvatar('22551796')).toMatchObject({
      identityLink: pubkey.toLowerCase(),
      identityLinkAt: 10,
    })
  })

  it('does not create an xIdentities row from a kind 10011 alone', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('nip39-does-not-create-row')
    const event = finalizeEvent(
      buildKind10011Event({
        handle: 'keutmann',
        twitterId: '22551796',
        createdAt: 40,
      }),
      secretKey,
    )
    await storage.ingestEvent({ event, observedAt: 40 })

    await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 50_000,
    })

    expect(await storage.getEvent(event.id)).toBeTruthy()
    expect(await storage.getAvatar('22551796')).toBeUndefined()
  })

  it('does not invent a post proof from a check, and can still publish kind 10011', async () => {
    const secretKey = generateSecretKey()
    const pubkey = getPublicKey(secretKey)
    const npub = nip19.npubEncode(pubkey)
    const proofPostId = '2080659774136291424'
    const storage = await repository('check-x-proof-page-stage')
    const relay = new FakeRelay()
    const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
    const originalQuery = chromeApi.tabs.query
    const originalSend = chromeApi.tabs.sendMessage

    chromeApi.tabs.query = (async () => [
      { id: 7, url: 'https://x.com/home', status: 'complete' },
    ]) as unknown as typeof chrome.tabs.query
    chromeApi.tabs.sendMessage = (async (
      _tabId: number,
      message: { type?: string },
    ) => {
      if (message?.type === 'SEARCH_PROOF_POST') {
        return {
          postId: proofPostId,
          fullText: `Linking my account to Nostr: ${npub}`,
        }
      }
      return {}
    }) as unknown as typeof chrome.tabs.sendMessage

    try {
      const backend = await AttentionXBackend.create({
        repository: storage,
        settingsStore: new MemorySettings({
          secretKeyHex: hex(secretKey),
          relays: ['wss://relay.example'],
        }),
        relay,
        now: () => 500_000,


      })

      await backend.handleRequest({
        type: 'REPORT_ACTIVE_X_ACCOUNT',
        version: 1,
        account: {
          handle: 'nasa',
          twitterId: '11348282',
          detectedAt: 1,
        },
      })
      await bindActiveVaultToX('11348282')

      const staged = await backend.handleRequest({
        type: 'CHECK_X_PROOF',
        version: 1,
        handle: 'nasa',
        twitterId: '11348282',
        queryRelays: true,
      })
      expect(staged).toMatchObject({ status: 'not_found' })
      expect(relay.published).toHaveLength(0)
      expect(await storage.getEventsByKind(37911)).toHaveLength(0)
      expect((await storage.getAvatar('11348282'))?.identityLink).toBe('')

      const published = await backend.handleRequest({
        type: 'PUBLISH_X_BINDING',
        version: 1,
        handle: 'nasa',
        twitterId: '11348282',
      })
      expect(published).toMatchObject({
        status: 'published',
      })
      expect(relay.published).toHaveLength(0)
      const identityEvent = (await storage.getEventsByKind(37911))[0]!
      await publishOutboxNow(backend, identityEvent.id)
      expect(relay.published.length).toBeGreaterThan(0)
      expect(await storage.getEventsByKind(37911)).toHaveLength(1)
    } finally {
      chromeApi.tabs.query = originalQuery
      chromeApi.tabs.sendMessage = originalSend
    }
  })

  it('does not search X when trusting an account', async () => {
    const secretKey = generateSecretKey()
    const otherSecret = generateSecretKey()
    const otherPubkey = getPublicKey(otherSecret)
    const otherNpub = nip19.npubEncode(otherPubkey)
    const proofPostId = '2081383361348599871'
    const twitterId = '22551796'
    const storage = await repository('trust-triggers-proof-search')
    const relay = new FakeRelay()
    const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
    const originalQuery = chromeApi.tabs.query
    const originalSend = chromeApi.tabs.sendMessage
    let searchCalls = 0
    let lastNpub: string | undefined

    chromeApi.tabs.query = (async () => [
      { id: 11, url: 'https://x.com/home', status: 'complete' },
    ]) as unknown as typeof chrome.tabs.query
    chromeApi.tabs.sendMessage = (async (
      _tabId: number,
      message: { type?: string; npub?: string },
    ) => {
      if (message?.type === 'SEARCH_PROOF_POST') {
        searchCalls += 1
        lastNpub = message.npub
        return {
          postId: proofPostId,
          fullText: `Linking my account to Nostr: ${otherNpub}`,
        }
      }
      return {}
    }) as unknown as typeof chrome.tabs.sendMessage

    try {
      const backend = await AttentionXBackend.create({
        repository: storage,
        settingsStore: new MemorySettings({
          secretKeyHex: hex(secretKey),
          relays: ['wss://relay.example'],
        }),
        relay,
        now: () => 600_000,

      })

      await backend.handleRequest({
        type: 'PUBLISH_TRUST_STATEMENT',
        version: 1,
        subject: { type: 'i', value: `user:id:${twitterId}` },
        value: '1',
        hintHandle: 'keutmann',
      })

      expect(searchCalls).toBe(0)
      expect(lastNpub).toBeUndefined()
      expect((await storage.getAvatar(twitterId))?.identityLink ?? '').toBe('')
      const trustEvent = (await storage.getEventsByKind(37910))[0]!
      expect(trustEvent.tags).toContainEqual(['s', 'x.com'])
      expect(trustEvent.tags).toContainEqual(['i', `user:id:${twitterId}`])
    } finally {
      chromeApi.tabs.query = originalQuery
      chromeApi.tabs.sendMessage = originalSend
    }
  })

  it('does not search X when trusting a post', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('trust-post-no-search')
    const relay = new FakeRelay()
    const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
    const originalQuery = chromeApi.tabs.query
    const originalSend = chromeApi.tabs.sendMessage
    let searchCalls = 0

    chromeApi.tabs.query = (async () => [
      { id: 12, url: 'https://x.com/home', status: 'complete' },
    ]) as unknown as typeof chrome.tabs.query
    chromeApi.tabs.sendMessage = (async (
      _tabId: number,
      message: { type?: string },
    ) => {
      if (message?.type === 'SEARCH_PROOF_POST') {
        searchCalls += 1
        return {}
      }
      return {}
    }) as unknown as typeof chrome.tabs.sendMessage

    try {
      const backend = await AttentionXBackend.create({
        repository: storage,
        settingsStore: new MemorySettings({
          secretKeyHex: hex(secretKey),
          relays: ['wss://relay.example'],
        }),
        relay,
        now: () => 600_000,
      })

      await backend.handleRequest({
        type: 'PUBLISH_RATING_STATEMENT',
        version: 1,
        subject: { type: 'i', value: 'post:id:123' },
        score: '80',
      })
      expect(searchCalls).toBe(0)
    } finally {
      chromeApi.tabs.query = originalQuery
      chromeApi.tabs.sendMessage = originalSend
    }
  })

  it('kind 10011 does not write identityLink', async () => {
    const secretKey = generateSecretKey()
    const pubkey = getPublicKey(secretKey)
    const twitterId = '22551796'
    const storage = await repository('sync-status-aligned-columns')

    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 50_000,


    })

    await storage.putAvatar({
      twitterId,
      handle: 'keutmann',
      identityLink: '',
      createdAt: 1,
      updatedAt: 2,
      lastSeen: 2,
    })
    const event = finalizeEvent(
      buildKind10011Event({
        handle: 'keutmann',
        twitterId,
        createdAt: 40,
      }),
      secretKey,
    )
    await storage.ingestEvent({ event, observedAt: 40 })
    await backend.handleRequest({
      type: 'VERIFY_X_PROOF',
      version: 1,
      event,
    })
    expect(await storage.getAvatar(twitterId)).toMatchObject({
      identityLink: '',
    })
    expect(pubkey).toBe(event.pubkey)
  })

  it(
    'seeds and clears local-only demo WoT without publishing',
    async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('demo-wot')
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 300_000,
    })

    for (let i = 0; i < 16; i += 1) {
      await storage.putAvatar({
        twitterId: String(100 + i),
        handle: `user${100 + i}`,
        identityLink: '',
        createdAt: 1,
        updatedAt: 1,
        lastSeen: 1,
      })
    }

    await bindActiveVaultToX('100')

    // Observed chain posts: Elon's latest is 9002, SpaceX's latest is 8001.
    await storage.upsertPostChrome(
      {
        postId: '9001',
        authorTwitterId: '44196397',
        authorHandle: 'elonmusk',
        headline: 'Older Elon post',
      },
      100,
    )
    await storage.upsertPostChrome(
      {
        postId: '9002',
        authorTwitterId: '44196397',
        authorHandle: 'elonmusk',
        headline: 'Latest Elon post',
      },
      200,
    )
    await storage.upsertPostChrome(
      {
        postId: '8001',
        authorTwitterId: '34743251',
        authorHandle: 'spacex',
        headline: 'Latest SpaceX post',
      },
      150,
    )

    await backend.handleRequest({
      type: 'SET_APP_MODE',
      version: 1,
      mode: 'demo',
    })

    await storage.upsertPostChrome(
      {
        postId: '9002',
        authorTwitterId: '44196397',
        authorHandle: 'elonmusk',
        headline: 'Latest Elon post',
      },
      200,
    )
    await storage.upsertPostChrome(
      {
        postId: '8001',
        authorTwitterId: '34743251',
        authorHandle: 'spacex',
        headline: 'Latest SpaceX post',
      },
      150,
    )

    const seeded = (await backend.handleRequest({
      type: 'SEED_DEMO_WOT',
      version: 1,
    })) as {
      eventCount: number
      fakeAuthors: number
      maxDepth: number
      identitySubjects: number
      postSubjects: number
    }

    expect(seeded.maxDepth).toBe(4)
    expect(seeded.fakeAuthors).toBe(19)
    expect(seeded.identitySubjects).toBe(20)
    expect(seeded.postSubjects).toBe(2)
    expect(seeded.eventCount).toBeGreaterThan(60)
    expect(relay.published).toHaveLength(0)
    expect(await storage.getDueOutbox(Date.now() + 60_000)).toHaveLength(0)

    for (const member of DEMO_WOT_CHAIN) {
      expect(await storage.getAvatar(member.twitterId)).toMatchObject({
        handle: member.handle,
        displayName: member.displayName,
      })
    }
    const identity = planDemoIdentity()
    expect((await storage.getAvatar(identity.bioAvatarId))?.identityLink).toBe(
      demoActorPubkey(identity.bioAvatarId),
    )
    expect(
      (await storage.getAvatar(identity.verifiedAvatarId))?.identityLink,
    ).toBe(demoActorPubkey(identity.verifiedAvatarId))
    expect((await storage.getAvatar(identity.tallyAvatarId))?.identityLink).toBe(
      '',
    )
    expect((await storage.getAvatar('13298072'))?.identityLink).toBe(
      demoActorPubkey('13298072'),
    )
    const bioKey = demoActorPubkey(identity.bioAvatarId)
    const verifiedKey = demoActorPubkey(identity.verifiedAvatarId)
    const binds = await storage.getEventsByKind(37911)
    expect(
      binds.some(
        (event) =>
          event.pubkey === bioKey && event.i === `user:id:${identity.bioAvatarId}`,
      ),
    ).toBe(false)
    expect(
      binds.some(
        (event) =>
          event.pubkey === verifiedKey &&
          event.p === verifiedKey &&
          event.i === `user:id:${identity.verifiedAvatarId}` &&
          event.s === 'x.com' &&
          event.state === 'demo' &&
          event.addressKey.endsWith(':demo') &&
          /^[0-9a-f]{64}$/.test(event.d),
      ),
    ).toBe(true)
    const tallyBinds = binds.filter(
      (event) => event.i === `user:id:${identity.tallyAvatarId}`,
    )
    expect(
      tallyBinds.filter((event) => event.p === identity.tallyWinnerPubkey),
    ).toHaveLength(2)
    expect(
      tallyBinds.filter((event) => event.p === identity.tallyLoserPubkey),
    ).toHaveLength(1)
    expect(tallyBinds.every((event) => event.delegated === false)).toBe(true)
    const elonSigner = await storage.getSigner(demoActorPubkey('44196397'))
    expect(elonSigner).toMatchObject({
      displayName: 'Elon Musk',
      eventId: expect.any(String),
    })
    const elonEvents = (await storage.getEventsByKind(37909)).filter(
      (event) => event.pubkey === demoActorPubkey('44196397'),
    )
    expect(elonEvents.length).toBeGreaterThan(0)
    expect(elonEvents.every((event) => event.sig === '0'.repeat(128))).toBe(
      true,
    )
    // Demo never synthesizes posts. Elon's latest is rated by hop-1 extras
    // whose X users You trusts and whose keys are connected to them. SpaceX's
    // latest is rated by Elon. The older Elon post has no demo evidence, and
    // stays: Demo does not know whether Live has a rating of it.
    const xPosts = await storage.getAllPosts()
    expect(xPosts.map((row) => row.postId).sort()).toEqual(['8001', '9001', '9002'])

    const events = await storage.getEventsByKind(37909)
    expect(events.every((event) =>
      event.tags.some(
        (tag) => tag[0] === 'test' && tag[1] === 'attentionx-demo',
      ),
    )).toBe(true)

    expect(
      events.some((event) => event.tags.some((tag) => tag[0] === 'p')),
    ).toBe(true)
    const ratingEvents = await storage.getEventsByKind(37914)
    expect(ratingEvents.length).toBeGreaterThan(0)
    // Ratings only target the latest observed Elon / SpaceX posts — never
    // non-latest posts, never other users' posts, never synthetic posts.
    expect(
      ratingEvents.every((event) => {
        const i = event.tags.find((tag) => tag[0] === 'i')?.[1]
        return i === 'post:id:9002' || i === 'post:id:8001'
      }),
    ).toBe(true)
    expect(
      ratingEvents.every((event) =>
        event.tags.some(
          (tag) => tag[0] === 'test' && tag[1] === 'attentionx-demo',
        ),
      ),
    ).toBe(true)
    expect(
      ratingEvents.every((event) =>
        event.tags.some((tag) => tag[0] === 'i' && tag[1]?.startsWith('post:id:')),
      ),
    ).toBe(true)
    const pubkeyEvents = events.filter((event) =>
      event.tags.some((tag) => tag[0] === 'p'),
    )
    expect(pubkeyEvents.length).toBeGreaterThan(0)
    expect(
      pubkeyEvents.every((event) => {
        const pubkey = event.tags.find((tag) => tag[0] === 'p')?.[1]
        const context = event.tags.find((tag) => tag[0] === 'c')?.[1]
        const d = event.tags.find((tag) => tag[0] === 'd')?.[1]
        return (
          /^[0-9a-f]{64}$/.test(pubkey ?? '') &&
          context === 'rate:information' &&
          /^[0-9a-f]{64}$/.test(d ?? '') &&
          !event.tags.some((tag) => tag[0] === 'i' || tag[0] === 's')
        )
      }),
    ).toBe(true)
    const avatarEvents = await storage.getEventsByKind(37910)
    expect(avatarEvents.length).toBeGreaterThan(0)
    expect(
      avatarEvents.every((event) => {
        const i = event.tags.find((tag) => tag[0] === 'i')?.[1]
        const k = event.tags.find((tag) => tag[0] === 'k')?.[1]
        const s = event.tags.find((tag) => tag[0] === 's')?.[1]
        const context = event.tags.find((tag) => tag[0] === 'c')?.[1]
        return (
          /^user:id:\d+$/.test(i ?? '') &&
          k === 'user:id' &&
          s === 'x.com' &&
          context === 'rate:information'
        )
      }),
    ).toBe(true)
    expect(
      ratingEvents.every((event) => {
        const i = event.tags.find((tag) => tag[0] === 'i')?.[1]
        const k = event.tags.find((tag) => tag[0] === 'k')?.[1]
        const s = event.tags.find((tag) => tag[0] === 's')?.[1]
        return (
          /^post:id:\d+$/.test(i ?? '') &&
          k === 'post:id' &&
          s === 'x.com'
        )
      }),
    ).toBe(true)

    expect(
      events.every((event) => event.content.trim().length > 0),
    ).toBe(true)
    expect(
      events.some((event) => event.content === 'Trusted this account.'),
    ).toBe(false)

    const kind0 = await storage.getEventsByKind(0)
    const root = (await backend.handleRequest({
      type: 'GET_GRAPH_SNAPSHOT',
      version: 1,
    })) as { rootPubkey: string }
    expect(kind0).toHaveLength(
      seeded.fakeAuthors + 1 + DEMO_TALLY_WITNESS_IDS.length,
    )
    expect(kind0.some((event) => event.pubkey === root.rootPubkey)).toBe(true)
    expect(
      kind0.every((event) =>
        event.tags.some(
          (tag) => tag[0] === 'test' && tag[1] === 'attentionx-demo',
        ),
      ),
    ).toBe(true)
    const kind0Meta = kind0.map(
      (event) =>
        JSON.parse(event.content) as {
          name?: string
          display_name?: string
          picture?: string
        },
    )
    expect(
      new Set(
        kind0Meta.map((row) => row.display_name ?? row.name),
      ).size,
    ).toBe(seeded.fakeAuthors + 1 + DEMO_TALLY_WITNESS_IDS.length)
    // No picture: every UI falls back to the generic Nostr photo.
    expect(kind0Meta.every((row) => row.picture === undefined)).toBe(true)
    for (const event of kind0) {
      const parsed = JSON.parse(event.content) as { name: string }
      await expect(peekProfileMetadata(event.pubkey)).resolves.toMatchObject({
        name: parsed.name,
      })
    }

    await expectDemoChainDegrees(storage, root.rootPubkey)
    await expectDemoPanels(backend)

    // People in the lists are X users, NASA too: two witnesses name its key.
    const elonTrustedBy = (await backend.handleRequest({
      type: 'QUERY_INCOMING_TRUST',
      version: 1,
      subject: { type: 'i', value: 'user:id:44196397' },
    })) as { statements: { author: string }[] }
    const listed = [...new Set(elonTrustedBy.statements.map((row) => row.author))]
    const standIns = (await backend.handleRequest({
      type: 'GET_SIGNER_AVATARS',
      version: 1,
      pubkeys: [...listed, identity.tallyLoserPubkey],
    })) as Record<string, string[]>
    expect(listed.filter((author) => !standIns[author])).toEqual([])
    expect(standIns[root.rootPubkey]).toEqual(['user:id:100'])
    expect(standIns[identity.tallyLoserPubkey]).toBeUndefined()

    // SpaceX's key rests on a witness claim. On `confirmed` the walk still
    // finds SpaceX through Elon, but no longer goes on to Tesla.
    const setFollow = (follow: string) =>
      backend.handleRequest({ type: 'SET_WOT_BINDING_FOLLOW', version: 1, follow } as never)
    const resolutionOf = async (twitterId: string) =>
      ((await backend.handleRequest({
        type: 'QUERY_TRUST',
        version: 1,
        subject: { type: 'i', value: `user:id:${twitterId}` },
      })) as TrustQueryResult).resolution
    expect(await setFollow('confirmed')).toEqual({ follow: 'confirmed' })
    expect(await backend.handleRequest({ type: 'GET_STATE' })).toMatchObject({
      bindingFollow: 'confirmed',
    })
    expect(await resolutionOf('34743251')).toBe('trusted')
    expect(await resolutionOf('13298072')).not.toBe('trusted')
    expect(await setFollow('nonsense')).toEqual({ follow: 'network' })
    await expectDemoPanels(backend)

    // Elon's pair is confirmed by both sides. My newer choice, and "no
    // binding", are used instead. Withdrawing brings the pair back.
    const elonId = identity.verifiedAvatarId
    const elonPair = () =>
      backend.handleRequest({
        type: 'QUERY_BINDING',
        version: 1,
        subject: { type: 'i', value: `user:id:${elonId}` },
      }) as Promise<BindingQueryResult>
    const say = (pubkey: string, none?: boolean) =>
      backend.handleRequest({
        type: 'PUBLISH_AVATAR_BIND',
        version: 1,
        twitterId: elonId,
        pubkey,
        ...(none ? { none } : {}),
      })
    await say(identity.tallyWinnerPubkey)
    const chosen = await elonPair()
    expect(chosen).toMatchObject({
      verified: true,
      overruled: true,
      resolvedSigner: identity.tallyWinnerPubkey,
    })
    await say(identity.tallyWinnerPubkey)
    expect((await elonPair()).yours!.createdAt).toBeGreaterThan(
      chosen.yours!.createdAt,
    )
    await say('', true)
    const removed = await elonPair()
    expect(removed).toMatchObject({ overruled: true, none: { active: true } })
    expect(removed.resolvedSigner).toBeUndefined()
    await expect(say(identity.tallyWinnerPubkey, true)).rejects.toThrow()
    await say('')
    const restored = await elonPair()
    expect(restored).toMatchObject({
      verified: true,
      resolvedSigner: demoActorPubkey(elonId),
    })
    expect(restored.none).toBeUndefined()
    expect(restored.yours).toBeUndefined()

    // The picker finds stored profiles by name.
    const search = (query: string) =>
      backend.handleRequest({ type: 'SEARCH_NOSTR_USERS', version: 1, query } as never) as Promise<
        { pubkey: string; name?: string }[]
      >
    const everyone = await search('')
    expect(everyone.length).toBeGreaterThan(1)
    const someone = everyone.find((hit) => hit.name)!
    expect((await search(someone.name!.toUpperCase()))[0]!.name).toBe(someone.name)
    expect(await search('nobody has this name')).toEqual([])

    expect(
      avatarEvents.every(
        (event) =>
          event.content.trim().length > 0 &&
          event.state === 'demo' &&
          event.addressKey.endsWith(':demo') &&
          /^[0-9a-f]{64}$/.test(event.d) &&
          event.i.startsWith('user:id:'),
      ),
    ).toBe(true)
    expect(avatarEvents.some((event) => event.v === '1' && event.delegated)).toBe(
      true,
    )
    expect(
      avatarEvents.some((event) => event.content === 'Trusted this account.'),
    ).toBe(false)

    const youTrust = (await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'i', value: 'user:id:100' },
      bounds: { maxDepth: 5 },
    })) as { resolution: string; statements: unknown[] }
    expect(youTrust.resolution).toBe('none')
    expect(youTrust.statements).toEqual([])
    const youOut = (await backend.handleRequest({
      type: 'QUERY_OUTGOING_TRUST',
      version: 1,
      subject: { type: 'i', value: 'user:id:100' },
    })) as {
      unavailable?: boolean
      statements: { subject: { type: string; value: string } }[]
    }
    expect(youOut.unavailable).toBeUndefined()
    expect(youOut.statements.length).toBeGreaterThan(0)
    expect(
      youOut.statements.some(
        (row) => row.subject.type === 'i' && row.subject.value === 'user:id:44196397',
      ),
    ).toBe(true)
    expect(
      avatarEvents.some(
        (event) =>
          event.pubkey === demoActorPubkey('100') &&
          event.i === 'user:id:44196397' &&
          event.v === '1',
      ),
    ).toBe(true)

    const cleared = (await backend.handleRequest({
      type: 'CLEAR_DEMO_WOT',
      version: 1,
    })) as { deleted: number; eventCount: number }

    expect(cleared.deleted).toBeGreaterThan(0)
    expect(cleared.eventCount).toBe(0)
    expect(await storage.getEventsByKind(37909)).toHaveLength(0)
    expect(await storage.getEventsByKind(0)).toHaveLength(0)
    expect(relay.published).toHaveLength(0)
  },
    60_000,
  )

  it(
    'adopts a late signed-in X without re-seeding demo events',
    async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('demo-wot-reseed')
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 300_000,
    })

    for (let i = 0; i < 16; i += 1) {
      await storage.putAvatar({
        twitterId: String(100 + i),
        handle: `user${100 + i}`,
        identityLink: '',
        createdAt: 1,
        updatedAt: 1,
        lastSeen: 1,
      })
    }

    await backend.handleRequest({
      type: 'SET_APP_MODE',
      version: 1,
      mode: 'demo',
    })
    await backend.settleDemoGrowth()

    const sentinel = demoOperatorPubkey()
    const beforeIds = (await storage.getEventsByKind(37909))
      .map((event) => event.id)
      .sort()
    expect(beforeIds.length).toBeGreaterThan(0)
    expect(
      (await storage.getEventsByKind(37909)).some(
        (event) => event.pubkey === sentinel,
      ),
    ).toBe(true)

    const lateTwitterId = '888001'
    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: 1,
      account: {
        handle: 'lateuser',
        twitterId: lateTwitterId,
        detectedAt: 300_000,
      },
    })

    await backend.settleDemoGrowth()
    const afterEvents = await storage.getEventsByKind(37909)
    const afterIds = afterEvents.map((event) => event.id).sort()
    expect(beforeIds.every((id) => afterIds.includes(id))).toBe(true)
    expect(
      afterEvents.some(
        (event) =>
          event.pubkey === demoActorPubkey(lateTwitterId) &&
          event.p === `user:id:${lateTwitterId}`,
      ),
    ).toBe(false)
    const afterLogin = (await backend.handleRequest({
      type: 'GET_GRAPH_SNAPSHOT',
      version: 1,
    })) as { rootPubkey: string }
    expect(afterLogin.rootPubkey).toBe(demoActorPubkey(lateTwitterId))
    expect(relay.published).toHaveLength(0)

    const youTrust = (await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'i', value: `user:id:${lateTwitterId}` },
      bounds: { maxDepth: 5 },
    })) as { resolution: string; statements: unknown[] }
    expect(youTrust.resolution).toBe('none')
    expect(youTrust.statements).toEqual([])

    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: 1,
      account: {
        handle: 'lateuser',
        twitterId: lateTwitterId,
        detectedAt: 300_001,
      },
    })
    await backend.settleDemoGrowth()
    expect(
      (await storage.getEventsByKind(37909)).map((event) => event.id).sort(),
    ).toEqual(afterIds)
  },
    60_000,
  )

  it(
    'switches app mode, keeps production events, and publishes demo trusts locally only',
    async () => {
    const secretKey = generateSecretKey()
    const pubkey = getPublicKey(secretKey)
    const storage = await repository('app-mode')
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 400_000,
    })

    await storage.putAvatar({
      twitterId: '777',
      handle: 'demoUser',
      identityLink: '',
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    await bindActiveVaultToX('777')

    const liveTarget = getPublicKey(generateSecretKey())
    const liveTemplate = await buildKind37909Event({
      pubkey: liveTarget,
      value: '1',
      delegate: true,
      context: 'rate:information',
      content: '',
      createdAt: 100,
    })
    const liveEvent = finalizeEvent(liveTemplate, secretKey)
    await storage.ingestEvent({ event: liveEvent })

    const entered = (await backend.handleRequest({
      type: 'SET_APP_MODE',
      version: 1,
      mode: 'demo',
    })) as { mode: string; seeded: boolean }

    expect(entered.mode).toBe('demo')
    expect(entered.seeded).toBe(true)
    expect(await storage.getEvent(liveEvent.id)).toBeDefined()
    expect(
      (await storage.getEventIdsByState('demo')).length,
    ).toBeGreaterThan(0)

    const published = (await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'user:id:777' },
      value: '1',
    })) as {
      eventId: string
      localOnly?: boolean
      deliveredTo: number
      attemptedRelays: number
    }

    expect(published.localOnly).toBe(true)
    expect(published.deliveredTo).toBe(0)
    expect(published.attemptedRelays).toBe(0)
    expect(relay.published).toHaveLength(0)
    expect(await storage.getOutbox(published.eventId)).toBeUndefined()
    expect((await storage.getEvent(published.eventId))?.state).toBe('demo')
    expect((await storage.getEvent(published.eventId))?.addressKey).toMatch(
      /:demo$/,
    )

    const left = (await backend.handleRequest({
      type: 'SET_APP_MODE',
      version: 1,
      mode: 'production',
    })) as { mode: string }

    expect(left.mode).toBe('production')
    expect(await storage.getEventIdsByState('demo')).toEqual([])
    expect(await storage.getEvent(liveEvent.id)).toBeDefined()
    expect(await storage.getEvent(published.eventId)).toBeUndefined()

    // Production graph should see the live event, not demo leftovers.
    const queried = (await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'p', value: liveTarget },
      rootPubkey: pubkey,
    })) as { resolution: string }

    expect(queried.resolution).not.toBe('none')
  },
    30_000,
  )

  it('server mode keeps events, pauses relays, and scores from the resolver', async () => {
    const secretKey = generateSecretKey()
    const pubkey = getPublicKey(secretKey)
    const storage = await repository('server-mode')
    const relay = new FakeRelay()
    const resolver = new StubResolver()
    let now = 500_000
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay,
      resolver,
      now: () => now,
    })
    await storage.putAvatar({
      twitterId: '42',
      handle: 'ada',
      displayName: 'Ada',
      identityLink: '',
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    await bindActiveVaultToX('42')
    const live = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:888',
        scope: 'x.com',
        value: '1',
        context: 'rate:information',
        content: '',
        createdAt: 100,
      }),
      secretKey,
    )
    await storage.ingestEvent({ event: live })

    const entered = (await backend.handleRequest({
      type: 'SET_APP_MODE',
      version: 1,
      mode: 'server',
    })) as { mode: string; seeded: boolean }
    expect(entered).toEqual({ mode: 'server', seeded: false })
    expect(await storage.getEvent(live.id)).toBeDefined()

    const sync = await backend.handleRequest({
      type: 'START_WOT_SYNC',
      version: 1,
    })
    expect(sync).toEqual({ state: 'idle' })
    await backend.runMaintenance()
    expect(relay.subscribeCalls).toBe(0)
    expect(relay.queryEventsCalls).toBe(0)

    const batch = (await backend.handleRequest({
      type: 'QUERY_TRUST_BATCH',
      version: 1,
      items: [{ key: 'ada', subject: { type: 'i', value: 'user:id:42' } }],
    })) as { graphVersion: number; results: Record<string, { resolution: string; degree: number }> }
    expect(resolver.trustBatchCalls).toBe(1)
    expect(batch.graphVersion).toBe(11)
    expect(batch.results.ada).toMatchObject({ resolution: 'trusted', degree: 3 })

    const neighborhood = (await backend.handleRequest({
      type: 'GET_GRAPH_NEIGHBORHOOD',
      version: 1,
      centerId: 'i:user:id:42',
    })) as { identities: Record<string, { handle?: string }> }
    expect(resolver.neighborhoodCalls).toBe(1)
    expect(neighborhood.identities['42']?.handle).toBe('ada')

    await expect(
      backend.handleRequest({
        type: 'PUBLISH_TRUST_STATEMENT',
        version: 1,
        subject: { type: 'i', value: 'user:id:42' },
        value: '1',
      }),
    ).rejects.toThrow(SERVER_READ_ONLY_ERROR)
    expect(resolver.ingestCalls).toBe(0)
    expect(relay.published).toHaveLength(0)

    resolver.allowWrites = true
    const published = (await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'user:id:42' },
      value: '1',
    })) as { eventId: string; deliveryStatus?: string }
    expect(published.deliveryStatus).toBe('pending')
    expect(await storage.getEvent(published.eventId)).toBeDefined()
    expect(await storage.getOutbox(published.eventId)).toBeUndefined()
    expect(relay.published).toHaveLength(0)
    expect(resolver.ingestCalls).toBe(0)

    now += OUTBOX_HOLD_MS + 1
    await backend.runMaintenance()
    expect(resolver.ingestCalls).toBe(1)
    expect(pubkey.length).toBe(64)
  })

  it('production graph loads all live 37909; demo loads only demo', async () => {
    const operatorKey = generateSecretKey()
    const operatorPubkey = getPublicKey(operatorKey)
    const strangerKey = generateSecretKey()
    const verifiedKey = generateSecretKey()
    const verifiedPubkey = getPublicKey(verifiedKey)
    const verifiedNpub = nip19.npubEncode(verifiedPubkey)
    const storage = await repository('graph-author-scope')
    await storage.putAvatar({
      twitterId: '9001',
      handle: 'verifiedUser',
      identityLink: verifiedPubkey.toLowerCase(),
      identityLinkAt: 1,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })

    const operatorTarget = getPublicKey(generateSecretKey())
    const strangerTarget = getPublicKey(generateSecretKey())
    const verifiedTarget = getPublicKey(generateSecretKey())
    const operatorEvent = finalizeEvent(
      await buildKind37909Event({
        pubkey: operatorTarget,
        value: '1',
        delegate: true,
        context: 'rate:information',
        content: '',
        createdAt: 10,
      }),
      operatorKey,
    )
    const strangerEvent = finalizeEvent(
      await buildKind37909Event({
        pubkey: strangerTarget,
        value: '1',
        delegate: true,
        context: 'rate:information',
        content: '',
        createdAt: 11,
      }),
      strangerKey,
    )
    const verifiedEvent = finalizeEvent(
      await buildKind37909Event({
        pubkey: verifiedTarget,
        value: '1',
        delegate: true,
        context: 'rate:information',
        content: '',
        createdAt: 12,
      }),
      verifiedKey,
    )
    await storage.ingestEvent({ event: operatorEvent })
    await storage.ingestEvent({ event: strangerEvent })
    await storage.ingestEvent({ event: verifiedEvent })
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(operatorKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 450_000,
    })

    const operatorHit = (await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'p', value: operatorTarget },
      rootPubkey: operatorPubkey,
    })) as { resolution: string }
    expect(operatorHit.resolution).toBe('trusted')

    const strangerHit = (await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'p', value: strangerTarget },
      rootPubkey: getPublicKey(strangerKey),
    })) as { resolution: string }
    expect(strangerHit.resolution).toBe('trusted')

    const verifiedHit = (await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'p', value: verifiedTarget },
      rootPubkey: verifiedPubkey,
    })) as { resolution: string }
    expect(verifiedHit.resolution).toBe('trusted')

    await backend.handleRequest({
      type: 'SET_APP_MODE',
      version: 1,
      mode: 'demo',
    })

    const demoMiss = (await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'p', value: operatorTarget },
      rootPubkey: operatorPubkey,
    })) as { resolution: string }
    expect(demoMiss.resolution).toBe('none')
    expect(await storage.getEvent(operatorEvent.id)).toBeDefined()
  }, 30_000)

  it('skips kind 37909 WoT sync in demo mode while allowing idle status', async () => {
    const secretKey = generateSecretKey()
    const relay = new FakeRelay()
    const storage = await repository('demo-no-37909-sync')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
        mode: 'demo',
      }),
      relay,
      now: () => 500_000,
    })

    await storage.putAvatar({
      twitterId: '42',
      handle: 'someone',
      identityLink: '',
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })

    expect(
      await backend.handleRequest({
        type: 'START_WOT_SYNC',
        version: 1,
        limits: {
          maxDepth: 0,
          maxTotalAuthors: 1,
          maxEvents: 10,
        },
      }),
    ).toMatchObject({ state: 'idle' })

    expect(relay.filters).toEqual([])
    expect(relay.queryEventsCalls).toBe(0)

    await backend.runMaintenance()
    expect(relay.filters).toEqual([])
    expect(relay.queryEventsCalls).toBe(0)
  })

  it('applies Sync and Resolve max degree to queries and sync defaults', async () => {
    const secretKey = generateSecretKey()
    const settings = new MemorySettings({
      secretKeyHex: hex(secretKey),
      relays: ['wss://relay.example'],
      wotMaxDegree: 2,
    })
    const storage = await repository('wot-max-degree')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: settings,
      relay: new FakeRelay(),
      now: () => 600_000,
    })

    const state = (await backend.handleRequest({
      type: 'GET_STATE',
    })) as { wotMaxDegree: number }
    expect(state.wotMaxDegree).toBe(2)

    await backend.handleRequest({
      type: 'SET_WOT_MAX_DEGREE',
      version: 1,
      degree: 3,
    })
    expect(settings.value).toMatchObject({ wotMaxDegree: 3 })

    const after = (await backend.handleRequest({
      type: 'GET_WOT_MAX_DEGREE',
      version: 1,
    })) as { degree: number }
    expect(after.degree).toBe(3)

    // Lowering does not clear stored events.
    await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'user:id:999' },
      value: '1',
    })
    const beforeCount = (await storage.getEventsByKind(37909)).length
    await backend.handleRequest({
      type: 'SET_WOT_MAX_DEGREE',
      version: 1,
      degree: 1,
    })
    expect((await storage.getEventsByKind(37909)).length).toBe(beforeCount)

    const cockpit = (await backend.handleRequest({
      type: 'GET_COCKPIT_STATE',
    })) as {
      resolveTiming: {
        byDegree: Record<string, { samples: number }>
        noMatch: { samples: number }
      }
      resolveTimingStored: {
        byDegree: Record<string, { sumMs: number; samples: number }>
        noMatch: { sumMs: number; samples: number }
      }
      extension: { wotMaxDegree: number }
    }
    expect(cockpit.extension.wotMaxDegree).toBe(1)
    expect(cockpit.resolveTiming.byDegree['1']).toBeDefined()
    expect(cockpit.resolveTiming.noMatch).toBeDefined()
    expect(cockpit.resolveTimingStored.byDegree['1'].samples).toBe(
      cockpit.resolveTiming.byDegree['1'].samples,
    )
    expect(cockpit.resolveTimingStored.noMatch.samples).toBe(
      cockpit.resolveTiming.noMatch.samples,
    )
  })

  it('applies follow-trust threshold to queries and echoes it on results', async () => {
    const secretKey = generateSecretKey()
    const settings = new MemorySettings({
      secretKeyHex: hex(secretKey),
      relays: ['wss://relay.example'],
    })
    const storage = await repository('follow-trust-threshold')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: settings,
      relay: new FakeRelay(),
      now: () => 600_000,
    })

    const state = (await backend.handleRequest({
      type: 'GET_STATE',
    })) as { followTrustRed: number; followTrustGreen: number }
    expect(state.followTrustRed).toBe(25)
    expect(state.followTrustGreen).toBe(75)

    await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'user:id:55' },
      value: '1',
    })
    const first = (await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'i', value: 'user:id:55' },
    })) as { followTrustThreshold: number; followTrustRed: number }
    expect(first.followTrustThreshold).toBe(75)
    expect(first.followTrustRed).toBe(25)

    await backend.handleRequest({
      type: 'SET_WOT_FOLLOW_TRUST_BAND',
      version: 1,
      red: 25,
      green: 50,
    })
    expect(settings.value).toMatchObject({
      followTrustRed: 25,
      followTrustGreen: 50,
    })

    const after = (await backend.handleRequest({
      type: 'GET_WOT_FOLLOW_TRUST_BAND',
      version: 1,
    })) as { red: number; green: number }
    expect(after).toEqual({ red: 25, green: 50 })

    const second = (await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'i', value: 'post:id:55' },
    })) as { followTrustThreshold: number; followTrustRed: number }
    expect(second.followTrustThreshold).toBe(50)
    expect(second.followTrustRed).toBe(25)

    const cockpit = (await backend.handleRequest({
      type: 'GET_COCKPIT_STATE',
    })) as { extension: { followTrustRed: number; followTrustGreen: number } }
    expect(cockpit.extension.followTrustGreen).toBe(50)
    expect(cockpit.extension.followTrustRed).toBe(25)
  })

  it('migrates a stored single followTrustThreshold into a red/green band', async () => {
    const settings = new MemorySettings({
      secretKeyHex: hex(generateSecretKey()),
      relays: ['wss://relay.example'],
      followTrustThreshold: 50,
    })
    const storage = await repository('follow-trust-band-migrate')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: settings,
      relay: new FakeRelay(),
      now: () => 600_000,
    })

    expect(settings.value).toMatchObject({
      followTrustRed: 25,
      followTrustGreen: 50,
    })
    const state = (await backend.handleRequest({
      type: 'GET_STATE',
    })) as { followTrustRed: number; followTrustGreen: number }
    expect(state).toMatchObject({ followTrustRed: 25, followTrustGreen: 50 })
  })

  it('merges active-account profile into xIdentities only when data changes', async () => {
    const storage = await repository('active-account-profile')
    let now = 1_000
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(generateSecretKey()),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => now,
    })

    const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
    const identityUpdates: Array<{
      type?: string
      twitterId?: string
      identityLinkChanged?: boolean
    }> = []
    const originalRuntimeSend = chromeApi.runtime.sendMessage
    chromeApi.runtime.sendMessage = (async (message: {
      type?: string
      twitterId?: string
      identityLinkChanged?: boolean
    }) => {
      if (message?.type === 'X_IDENTITY_UPDATED') identityUpdates.push(message)
      return undefined
    }) as unknown as typeof chrome.runtime.sendMessage

    try {
    const reported = (await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: BACKGROUND_API_VERSION,
      account: {
        handle: 'nasa',
        twitterId: '11348282',
        detectedAt: now,
        displayName: 'NASA',
        iconPath: 'profile_images/11348282/nasa',
      },
    })) as {
      handle: string
      twitterId?: string
      displayName?: string
      iconPath?: string
    }
    expect(reported).toMatchObject({
      handle: 'nasa',
      twitterId: '11348282',
      displayName: 'NASA',
      iconPath: 'profile_images/11348282/nasa',
    })
    expect(await storage.getAvatar('11348282')).toMatchObject({
      handle: 'nasa',
      displayName: 'NASA',
      iconPath: 'profile_images/11348282/nasa',
      createdAt: 1_000,
      updatedAt: 1_000,
      lastSeen: 1_000,
    })
    // First write (new row / chrome) may include a status sync broadcast plus a
    // chrome-only ping — never claim statusChanged on lastSeen-only later.
    expect(
      identityUpdates.some(
        (m) => m.twitterId === '11348282' && m.identityLinkChanged === false,
      ),
    ).toBe(true)

    identityUpdates.length = 0
    now = 2_000
    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: BACKGROUND_API_VERSION,
      account: {
        handle: 'nasa',
        twitterId: '11348282',
        detectedAt: now,
        displayName: 'NASA',
        iconPath: 'profile_images/11348282/nasa',
      },
    })
    expect(await storage.getAvatar('11348282')).toMatchObject({
      updatedAt: 1_000,
      lastSeen: 2_000,
    })
    // lastSeen-only must not broadcast (was flashing timeline chip spinners).
    expect(identityUpdates).toHaveLength(0)

    now = 3_000
    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: BACKGROUND_API_VERSION,
      account: {
        handle: 'nasa',
        twitterId: '11348282',
        detectedAt: now,
        displayName: 'National Aeronautics',
        iconPath: 'profile_images/11348282/nasa_new',
      },
    })
    expect(await storage.getAvatar('11348282')).toMatchObject({
      displayName: 'National Aeronautics',
      iconPath: 'profile_images/11348282/nasa_new',
      updatedAt: 3_000,
      lastSeen: 3_000,
    })
    expect(identityUpdates).toEqual([
      expect.objectContaining({
        type: 'X_IDENTITY_UPDATED',
        twitterId: '11348282',
        identityLinkChanged: false,
      }),
    ])

    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: BACKGROUND_API_VERSION,
      account: {
        handle: 'someone',
        detectedAt: 4_000,
      },
    })
    expect(await storage.getAvatar('999')).toBeUndefined()
    expect(await storage.getAllAvatars()).toHaveLength(1)

    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: BACKGROUND_API_VERSION,
      account: null,
    })
    } finally {
      chromeApi.runtime.sendMessage = originalRuntimeSend
    }
    expect(
      await backend.handleRequest({
        type: 'GET_ACTIVE_X_ACCOUNT',
        version: BACKGROUND_API_VERSION,
      }),
    ).toBeUndefined()
    expect(await storage.getAvatar('11348282')).toMatchObject({
      displayName: 'National Aeronautics',
      iconPath: 'profile_images/11348282/nasa_new',
    })
  })

  it('preserves prior active profile fields across partial reports', async () => {
    const storage = await repository('active-account-partial')
    let now = 1_000
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(generateSecretKey()),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => now,
    })

    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: BACKGROUND_API_VERSION,
      account: {
        handle: 'nasa',
        twitterId: '11348282',
        detectedAt: now,
        displayName: 'NASA',
        iconPath: 'profile_images/11348282/nasa',
      },
    })

    now = 2_000
    const partial = (await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: BACKGROUND_API_VERSION,
      account: {
        handle: 'nasa',
        twitterId: '11348282',
        detectedAt: now,
        displayName: 'NASA',
      },
    })) as {
      displayName?: string
      iconPath?: string
    }
    expect(partial).toMatchObject({
      displayName: 'NASA',
      iconPath: 'profile_images/11348282/nasa',
    })
    expect(await storage.getAvatar('11348282')).toMatchObject({
      displayName: 'NASA',
      iconPath: 'profile_images/11348282/nasa',
    })
  })

  it('opens the Nostr user panel for a key, also one bound to an X user', async () => {
    const secretKey = generateSecretKey()
    const pubkeyHex = getPublicKey(secretKey)
    const npub = nip19.npubEncode(pubkeyHex).toLowerCase()
    const storage = await repository('normalize-p-subject')
    await storage.putAvatar({
      twitterId: '42',
      handle: 'bob',
      identityLink: pubkeyHex.toLowerCase(),
      identityLinkAt: 1,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
    })
    const open = vi.fn(async () => undefined)
    ;(chrome as unknown as { sidePanel: { open: typeof open } }).sidePanel.open =
      open

    const mapped = await backend.handleRequest(
      {
        type: 'OPEN_SIDE_PANEL',
        version: 1,
        subject: { type: 'p', value: pubkeyHex },
      },
      { senderTabId: 3 },
    )
    expect(mapped).toMatchObject({
      opened: true,
      subject: { type: 'p', value: pubkeyHex },
    })
    expect(open).not.toHaveBeenCalled()

    const unmappedHex = getPublicKey(generateSecretKey())
    const unmapped = await backend.handleRequest({
      type: 'SELECT_SUBJECT',
      version: 1,
      subject: { type: 'p', value: unmappedHex },
    })
    expect(unmapped).toEqual({
      subject: { type: 'p', value: unmappedHex },
    })
  })

  it('marks outgoing trust unavailable when a user:id has no author pubkey', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('outgoing-unavailable')
    await storage.putAvatar({
      twitterId: '7',
      handle: 'nobody',
      identityLink: '',
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
    })
    const result = await backend.handleRequest({
      type: 'QUERY_OUTGOING_TRUST',
      version: 1,
      subject: { type: 'i', value: 'user:id:7' },
    })
    expect(result).toMatchObject({
      statements: [],
      truncated: false,
      unavailable: true,
    })
  })

  it('prunes ineligible nostr-scope 37914 winners on graph rebuild', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('prune-rating')
    const ineligible = finalizeEvent(
      await buildKind37914Event({
        subject: { type: 'i', value: 'post:id:1' },
        score: '50',
        scopes: ['nostr'],
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    await storage.ingestEvent({ event: ineligible })
    expect(await storage.getEvent(ineligible.id)).toBeDefined()
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
    })
    await backend.handleRequest({
      type: 'QUERY_TRUST',
      version: 1,
      subject: { type: 'i', value: 'post:id:1' },
    })
    expect(await storage.getEvent(ineligible.id)).toBeUndefined()
  })

  it('exposes distinct connectionKeys for the same d from two authors', async () => {
    const alice = generateSecretKey()
    const bob = generateSecretKey()
    const storage = await repository('connection-keys')
    const aliceEvent = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:42',
        scope: 'x.com',
        value: '1',
        createdAt: 1_700_000_000,
      }),
      alice,
    )
    const bobEvent = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:42',
        scope: 'x.com',
        value: '1',
        createdAt: 1_700_000_001,
      }),
      bob,
    )
    await storage.ingestEvent({ event: aliceEvent })
    await storage.ingestEvent({ event: bobEvent })
    const aliceKey = (await storage.getEvent(aliceEvent.id))?.addressKey
    const bobKey = (await storage.getEvent(bobEvent.id))?.addressKey
    expect(aliceKey).toBeTruthy()
    expect(bobKey).toBeTruthy()
    expect(aliceKey).not.toBe(bobKey)

    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(alice),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
    })
    const aliceOutgoing = (await backend.handleRequest({
      type: 'QUERY_OUTGOING_TRUST',
      version: 1,
      subject: { type: 'p', value: getPublicKey(alice) },
    })) as { statements: { connectionKey?: string }[] }
    expect(aliceOutgoing.statements[0]?.connectionKey).toBe(aliceKey)
  })

  it('fills signed-in X chrome onto identity displays and vault pubkeys', async () => {
    const secretKey = generateSecretKey()
    const pubkey = getPublicKey(secretKey)
    const now = 1_700_000_000
    const storage = await repository('operator-display-chrome')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => now,
    })
    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: BACKGROUND_API_VERSION,
      account: {
        handle: 'me',
        twitterId: '42',
        detectedAt: now,
        displayName: 'Operator',
        iconPath: 'profile_images/42/me',
      },
    })
    await bindActiveVaultToX('42')
    await storage.putAvatar({
      twitterId: '42',
      handle: 'me',
      identityLink: '',
      createdAt: now,
      updatedAt: now,
      lastSeen: now,
    })

    const byTwitter = (await backend.handleRequest({
      type: 'GET_X_IDENTITY_DISPLAYS',
      version: BACKGROUND_API_VERSION,
      twitterIds: ['42'],
    })) as Record<string, { displayName?: string; iconPath?: string }>
    expect(byTwitter['42']).toMatchObject({
      twitterId: '42',
      handle: 'me',
      displayName: 'Operator',
      iconPath: 'profile_images/42/me',
    })

    const own = (await backend.handleRequest({
      type: 'GET_X_IDENTITY',
      version: BACKGROUND_API_VERSION,
      twitterId: '42',
    })) as { identity: { displayName?: string; iconPath?: string } }
    expect(own.identity).toMatchObject({
      displayName: 'Operator',
      iconPath: 'profile_images/42/me',
    })
    const stored = await storage.getAvatar('42')
    expect(stored?.displayName).toBeUndefined()
    expect(stored?.iconPath).toBeUndefined()

    const byPubkey = (await backend.handleRequest({
      type: 'GET_X_IDENTITY_DISPLAYS_FOR_PUBKEYS',
      version: BACKGROUND_API_VERSION,
      pubkeys: [pubkey],
    })) as Record<string, { twitterId?: string; displayName?: string }>
    expect(byPubkey[pubkey.toLowerCase()]).toMatchObject({
      twitterId: '42',
      handle: 'me',
      displayName: 'Operator',
      iconPath: 'profile_images/42/me',
    })
  })

  it('syncs operator kind 0 and 10011 locally without blocking bindings reads', async () => {
    const { account } = await accounts.generateNewAccount()
    if (!account.privkey) throw new Error('expected writable account')
    await vault.create('', {
      accounts: [account],
      activeAccountId: account.id,
    })
    const secret = hexToBytes(account.privkey)
    const pubkey = account.pubkey.toLowerCase()
    const older = finalizeEvent(
      {
        kind: 0,
        created_at: 50,
        tags: [],
        content: JSON.stringify({ name: 'Old' }),
      },
      secret,
    )
    const newer = finalizeEvent(
      {
        kind: 0,
        created_at: 80,
        tags: [],
        content: JSON.stringify({ name: 'New' }),
      },
      secret,
    )
    const stranger = generateSecretKey()
    const strangerEvent = finalizeEvent(
      {
        kind: 0,
        created_at: 90,
        tags: [],
        content: JSON.stringify({ name: 'Stranger' }),
      },
      stranger,
    )
    const nip39 = finalizeEvent(
      buildKind10011Event({
        handle: 'alice',
        twitterId: '42',
        proofPostId: '99',
        createdAt: 70,
      }),
      secret,
    )
    const storage = await repository('operator-meta-sync')
    const relay = new FakeRelay()
    relay.queryResults = [older, strangerEvent, newer, nip39]
    const sent: unknown[] = []
    vi.spyOn(chrome.runtime, 'sendMessage').mockImplementation((message) => {
      sent.push(message)
      return Promise.resolve()
    })
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 1_700_000_000,
    })

    const before = relay.queryEventsCalls
    const rows = (await backend.handleRequest({
      type: 'GET_OPERATOR_X_BINDINGS',
      version: BACKGROUND_API_VERSION,
    })) as { completeness?: { complete?: boolean } }[]
    expect(Array.isArray(rows)).toBe(true)
    expect(relay.queryEventsCalls).toBe(before)

    await backend.requestOperatorMetadataSync([pubkey])
    expect(relay.queryEventFilters[0]).toMatchObject({
      kinds: [0, 10011],
      authors: [pubkey],
    })
    expect(
      await storage.getEventByAddressKey(eventAddress(0, pubkey, '')),
    ).toMatchObject({ id: newer.id })
    await expect(peekProfileMetadata(pubkey)).resolves.toMatchObject({
      name: 'New',
    })
    expect(
      sent.some(
        (message) =>
          message &&
          typeof message === 'object' &&
          (message as { type?: string }).type ===
            PROFILE_METADATA_UPDATED_MESSAGE &&
          (message as { pubkey?: string }).pubkey === pubkey,
      ),
    ).toBe(true)
    expect(await storage.getEvent(strangerEvent.id)).toBeUndefined()
    expect(await storage.getEvent(nip39.id)).toBeTruthy()
    await forgetProfileMetadata([pubkey])
    vi.mocked(chrome.runtime.sendMessage).mockRestore()
  })

  it('keeps the active key when keys are saved to or opened from a recovery file', async () => {
    const first = (await accounts.generateNewAccount('First')).account
    const second = (await accounts.generateNewAccount('Second')).account
    Object.assign(first, { boundTwitterIds: ['1'], boundTwitterId: '1' })
    Object.assign(second, { boundTwitterIds: ['2'], boundTwitterId: '2' })
    await vault.create('', {
      accounts: [first, second],
      activeAccountId: first.id,
    })
    await writeLocalAccounts({
      accounts: [toLocalAccountEntry(first), toLocalAccountEntry(second)],
      activeAccountId: first.id,
    })
    const backend = await AttentionXBackend.create({
      repository: await repository('recovery-file-active-key'),
      settingsStore: new MemorySettings({ relays: ['wss://relay.example'] }),
      relay: new FakeRelay(),
      now: () => 1_700_000_000,
    })
    const backupOk = async () =>
      (
        (await backend.handleRequest({
          type: 'GET_OPERATOR_X_BINDINGS',
          version: BACKGROUND_API_VERSION,
        })) as { twitterId: string; completeness: { backupOk: boolean } }[]
      ).map((row) => [row.twitterId, row.completeness.backupOk])
    const activeKeys = async () => [
      vault.getActiveAccountId(),
      (await chrome.storage.local.get('activeAccountId')).activeAccountId,
    ]
    const file = (await vaultRpcHandlers.get('vault_buildRecoveryFile')!({})) as {
      text: string
    }
    expect(await backupOk()).toEqual([
      ['1', false],
      ['2', false],
    ])

    await backend.handleRequest({
      type: 'MARK_MASTER_BACKUP_DONE',
      version: BACKGROUND_API_VERSION,
    })
    expect(await activeKeys()).toEqual([first.id, first.id])
    expect(await backupOk()).toEqual([
      ['1', true],
      ['2', true],
    ])

    await vaultRpcHandlers.get('vault_removeAccount')!({ accountId: second.id })
    expect(await openRecoveryFile(file.text)).toMatchObject({ restored: 1 })
    expect(await activeKeys()).toEqual([first.id, first.id])
  })

  it('drops old-key setup stamps and completeness when the X id is rebound', async () => {
    googleCopy.on = true
    const first = await accounts.generateNewAccount('First')
    const second = await accounts.generateNewAccount('Second')
    await vault.create('', {
      accounts: [first.account, second.account],
      activeAccountId: first.account.id,
    })
    await writeLocalAccounts({
      accounts: [
        toLocalAccountEntry(first.account),
        toLocalAccountEntry(second.account),
      ],
      activeAccountId: first.account.id,
    })
    const firstNpub = nip19.npubEncode(first.account.pubkey).toLowerCase()
    const storage = await repository('rebind-operator-completeness')
    await storage.putAvatar({
      twitterId: '42',
      handle: 'alice',
      identityLink: first.account.pubkey.toLowerCase(),
      identityLinkAt: 10,
      createdAt: 10,
      updatedAt: 10,
      lastSeen: 10,
    })
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 1_700_000_000,
    })
    const bind = vaultRpcHandlers.get('bindAccountToX')
    if (!bind) throw new Error('bindAccountToX missing')
    await bind({ accountId: first.account.id, twitterId: '42' })
    await upsertXNostrBinding({
      twitterId: '42',
      pubkey: first.account.pubkey,
      updatedAt: 50,
      bioUpdatedAt: 50,
      publishedBindingAt: 50,
    })
    const identityMessages: unknown[] = []
    vi.spyOn(chrome.runtime, 'sendMessage').mockImplementation((message) => {
      identityMessages.push(message)
      return Promise.resolve()
    })

    await bind({
      accountId: second.account.id,
      twitterId: '42',
      reassign: true,
    })

    const sync = await readXNostrBindings()
    expect(sync.byTwitterId['42']?.pubkey).toBe(
      second.account.pubkey.toLowerCase(),
    )
    expect(sync.byTwitterId['42']?.bioUpdatedAt).toBeUndefined()
    expect(sync.byTwitterId['42']?.publishedBindingAt).toBeUndefined()
    expect(sync.byTwitterId['42']?.bioMismatchNpub).toBe(firstNpub)

    const rows = (await backend.handleRequest({
      type: 'GET_OPERATOR_X_BINDINGS',
      version: BACKGROUND_API_VERSION,
    })) as {
      twitterId: string
      completeness: {
        bioOk: boolean
        bioMismatch: boolean
        selfBindOk: boolean
      }
    }[]
    expect(rows.find((row) => row.twitterId === '42')?.completeness).toMatchObject({
      bioOk: false,
      bioMismatch: true,
      selfBindOk: false,
    })
    expect(
      identityMessages.some(
        (message) =>
          message &&
          typeof message === 'object' &&
          (message as { type?: string }).type === 'X_IDENTITY_UPDATED' &&
          (message as { twitterId?: string }).twitterId === '42',
      ),
    ).toBe(true)
    vi.mocked(chrome.runtime.sendMessage).mockRestore()
  })

  it('restamps Bio and 10011 when the new bound key already matches this X id', async () => {
    googleCopy.on = true
    const { account } = await accounts.generateNewAccount('Match')
    await vault.create('', {
      accounts: [account],
      activeAccountId: account.id,
    })
    await writeLocalAccounts({
      accounts: [toLocalAccountEntry(account)],
      activeAccountId: account.id,
    })
    const npub = nip19.npubEncode(account.pubkey).toLowerCase()
    if (!account.privkey) throw new Error('expected writable account')
    const storage = await repository('rebind-operator-restamp')
    await storage.putAvatar({
      twitterId: '77',
      handle: 'bob',
      identityLink: account.pubkey.toLowerCase(),
      identityLinkAt: 10,
      createdAt: 10,
      updatedAt: 10,
      lastSeen: 10,
    })
    await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 1_700_000_000,
    })
    const selfBind = finalizeEvent(
      await buildKind37911Event({
        subject: 'user:id:77',
        scope: 'x.com',
        pubkey: account.pubkey.toLowerCase(),
        createdAt: 70,
      }),
      hexToBytes(account.privkey),
    )
    await storage.ingestEvent({ event: selfBind, observedAt: 1_700_000_000 })
    const bind = vaultRpcHandlers.get('bindAccountToX')
    if (!bind) throw new Error('bindAccountToX missing')
    await bind({ accountId: account.id, twitterId: '77' })

    const sync = await readXNostrBindings()
    expect(sync.byTwitterId['77']?.bioUpdatedAt).toBeTypeOf('number')
    expect(sync.byTwitterId['77']?.publishedBindingAt).toBeTypeOf('number')
    expect(vault.getAccountById(account.id)?.bioUpdatedAt).toBeTypeOf('number')
    expect(vault.getAccountById(account.id)?.publishedBindingAt).toBeTypeOf(
      'number',
    )
  })

  it(
    'impersonates demo Elon as viewer, publishes locally, and restores on revert',
    async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('viewer-overlay-elon')
    const settings = new MemorySettings({
      secretKeyHex: hex(secretKey),
      relays: ['wss://relay.example'],
    })
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: settings,
      relay,
      now: () => 500_000,
    })
    for (let i = 0; i < 16; i += 1) {
      await storage.putAvatar({
        twitterId: String(100 + i),
        handle: `user${100 + i}`,
        identityLink: '',
        createdAt: 1,
        updatedAt: 1,
        lastSeen: 1,
      })
    }
    await backend.handleRequest({
      type: 'SET_APP_MODE',
      version: 1,
      mode: 'demo',
    })
    const elonPubkey = demoActorPubkey('44196397')
    expect((await storage.getAvatar('44196397'))?.identityLink).toBe(
      demoActorPubkey('44196397'),
    )
    await backend.handleRequest({
      type: 'SEED_DEMO_WOT',
      version: 1,
    })
    expect((await storage.getAvatar('44196397'))?.identityLink).toBe(
      demoActorPubkey('44196397'),
    )
    const viewer = (await backend.handleRequest({
      type: 'SET_VIEWER',
      version: 1,
      twitterId: '44196397',
    })) as {
      origin: string
      twitterId?: string
      pubkey?: string
      publish: string
      readOnly: boolean
    }
    expect(viewer).toMatchObject({
      origin: 'impersonation',
      twitterId: '44196397',
      pubkey: elonPubkey,
      publish: 'local',
      readOnly: false,
    })
    const snapshot = (await backend.handleRequest({
      type: 'GET_GRAPH_SNAPSHOT',
      version: 1,
    })) as { rootPubkey: string }
    expect(snapshot.rootPubkey).toBe(elonPubkey)
    const state = (await backend.handleRequest({
      type: 'GET_STATE',
    })) as { viewer?: { origin?: string; pubkey?: string } }
    expect(state.viewer?.origin).toBe('impersonation')
    expect(state.viewer?.pubkey).toBe(elonPubkey)

    const published = (await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'user:id:11348282' },
      value: '1',
    })) as { eventId: string; localOnly?: boolean }
    expect(published.localOnly).toBe(true)
    expect(relay.published).toHaveLength(0)
    const event = await storage.getEvent(published.eventId)
    expect(event?.pubkey).toBe(elonPubkey)
    expect(event?.sig).toBe('0'.repeat(128))
    expect(await storage.getDueOutbox(Date.now() + 60_000)).toHaveLength(0)

    const restarted = await AttentionXBackend.create({
      repository: storage,
      settingsStore: settings,
      relay,
      now: () => 500_000,
    })
    const restored = (await restarted.handleRequest({
      type: 'GET_VIEWER',
      version: 1,
    })) as { origin: string; pubkey?: string }
    expect(restored.origin).toBe('impersonation')
    expect(restored.pubkey).toBe(elonPubkey)

    const reverted = (await restarted.handleRequest({
      type: 'SET_VIEWER',
      version: 1,
      twitterId: null,
    })) as { origin: string; pubkey?: string }
    expect(reverted.origin).toBe('operator')
    expect(reverted.pubkey).toBe(demoOperatorPubkey())
  },
    15_000,
  )

  it('rejects live impersonation publish as read-only', async () => {
    const secretKey = generateSecretKey()
    const other = generateSecretKey()
    const otherPubkey = getPublicKey(other)
    const storage = await repository('viewer-overlay-live')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 500_000,
    })
    await storage.putAvatar({
      twitterId: '44196397',
      handle: 'elonmusk',
      identityLink: otherPubkey.toLowerCase(),
      identityLinkAt: 1,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    const viewer = (await backend.handleRequest({
      type: 'SET_VIEWER',
      version: 1,
      twitterId: '44196397',
    })) as { origin: string; readOnly: boolean; publish: string }
    expect(viewer.origin).toBe('impersonation')
    expect(viewer.readOnly).toBe(true)
    expect(viewer.publish).toBe('forbidden')
    await expect(
      backend.handleRequest({
        type: 'PUBLISH_TRUST_STATEMENT',
        version: 1,
        subject: { type: 'i', value: 'user:id:11348282' },
        value: '1',
      }),
    ).rejects.toThrow('Read-only Nostr accounts cannot publish X trust or proofs')
  })

  it('SET_VIEWER in demo uses the derived actor key stored as identityLink', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('viewer-overlay-reseed')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 500_000,
    })
    await backend.handleRequest({
      type: 'SET_APP_MODE',
      version: 1,
      mode: 'demo',
    })
    const viewer = (await backend.handleRequest({
      type: 'SET_VIEWER',
      version: 1,
      twitterId: '44196397',
    })) as { origin: string; pubkey?: string; publish: string }
    expect(viewer).toMatchObject({
      origin: 'impersonation',
      pubkey: demoActorPubkey('44196397'),
      publish: 'local',
    })
    expect((await storage.getAvatar('44196397'))?.identityLink).toBe(
      demoActorPubkey('44196397'),
    )
  })

  it('keeps impersonated and operator-gated xPosts while overlay is active', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('viewer-overlay-prune')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 500_000,
    })
    for (let i = 0; i < 16; i += 1) {
      await storage.putAvatar({
        twitterId: String(100 + i),
        handle: `user${100 + i}`,
        identityLink: '',
        createdAt: 1,
        updatedAt: 1,
        lastSeen: 1,
      })
    }
    await bindActiveVaultToX('101')
    await backend.handleRequest({
      type: 'SET_APP_MODE',
      version: 1,
      mode: 'demo',
    })
    await backend.handleRequest({
      type: 'PUBLISH_RATING_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'post:id:556' },
      score: '80',
    })
    expect(await storage.getPost('556')).toBeDefined()

    const extraId = '100'
    await backend.handleRequest({
      type: 'SET_VIEWER',
      version: 1,
      twitterId: extraId,
    })
    await backend.handleRequest({
      type: 'PUBLISH_RATING_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'post:id:555' },
      score: '80',
    })
    expect(await storage.getPost('555')).toBeDefined()
    expect(await storage.getPost('556')).toBeDefined()
  })

  it('treats signed-in X as revert and other vault-bound X as an error', async () => {
    const secretKey = generateSecretKey()
    const storage = await repository('viewer-overlay-bound')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        secretKeyHex: hex(secretKey),
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 500_000,
    })
    await backend.handleRequest({
      type: 'SET_APP_MODE',
      version: 1,
      mode: 'demo',
    })
    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: 1,
      account: {
        handle: 'me',
        twitterId: '999001',
        detectedAt: 500_000,
      },
    })
    await bindActiveVaultToX('999001')
    await vault.setAccountXBinding(
      vault.getActiveAccountId()!,
      '999002',
      Date.now(),
    )

    const restored = (await backend.handleRequest({
      type: 'SET_VIEWER',
      version: 1,
      twitterId: '999001',
    })) as { origin: string }
    expect(restored.origin).toBe('operator')

    await expect(
      backend.handleRequest({
        type: 'SET_VIEWER',
        version: 1,
        twitterId: '999002',
      }),
    ).rejects.toThrow(VIEWER_BOUND_ERROR)
  })
})

describe('Demo-first onboarding gates', () => {
  it('seeds Demo and publishes locally with no vault account', async () => {
    const storage = await repository('demo-first-no-vault')
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        relays: ['wss://relay.example'],
      }),
      relay,
      now: () => 500_000,
    })

    await backend.handleRequest({
      type: 'SET_APP_MODE',
      version: 1,
      mode: 'demo',
    })
    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: 1,
      account: {
        handle: 'alice',
        twitterId: '42',
        detectedAt: 500_000,
      },
    })

    const state = (await backend.handleRequest({
      type: 'GET_STATE',
    })) as {
      hasIdentity: boolean
      npub?: string
      pubkey?: string
    }
    expect(state.hasIdentity).toBe(true)
    expect(state.npub).toBeUndefined()
    expect(state.pubkey).toBeUndefined()
    expect(state.pubkey).not.toBe(demoOperatorPubkey())

    const published = (await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'user:id:44196397' },
      value: '1',
    })) as { localOnly?: boolean }
    expect(published.localOnly).toBe(true)
    expect(relay.published).toHaveLength(0)

    const sync = await chrome.storage.sync.get('myPubkey')
    expect(sync.myPubkey).toBeUndefined()
    expect(sync.myPubkey).not.toBe(demoOperatorPubkey())
  })

  it('Graph You in Demo is the signed-in X key, else the sentinel', async () => {
    const settings = new MemorySettings({
      relays: ['wss://relay.example'],
    })
    const storage = await repository('demo-first-graph')
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: settings,
      relay,
      now: () => 500_000,
    })

    for (let i = 0; i < 16; i += 1) {
      await storage.putAvatar({
        twitterId: String(100 + i),
        handle: `user${100 + i}`,
        identityLink: '',
        createdAt: 1,
        updatedAt: 1,
        lastSeen: 1,
      })
    }

    await backend.handleRequest({
      type: 'SET_APP_MODE',
      version: 1,
      mode: 'demo',
    })

    const sentinel = demoOperatorPubkey()
    const aliceId = '42'
    const bobId = '101'
    const noX = (await backend.handleRequest({
      type: 'GET_GRAPH_SNAPSHOT',
      version: 1,
    })) as { rootPubkey: string; rootIndex?: number }
    expect(noX.rootPubkey).toBe(sentinel)
    expect(noX.rootIndex).toBeTypeOf('number')
    if (typeof noX.rootIndex !== 'number') {
      throw new Error('expected Graph rootIndex')
    }
    await expectDemoChainDegrees(storage, noX.rootPubkey)
    await expectYouOutIncludesElon(backend, noX.rootPubkey)

    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: 1,
      account: {
        handle: 'alice',
        twitterId: aliceId,
        detectedAt: 500_000,
      },
    })
    await backend.handleRequest({
      type: 'SEED_DEMO_WOT',
      version: 1,
    })
    const alicePk = demoActorPubkey(aliceId)
    const asAlice = (await backend.handleRequest({
      type: 'GET_GRAPH_SNAPSHOT',
      version: 1,
    })) as { rootPubkey: string; rootIndex?: number }
    expect(asAlice.rootPubkey).toBe(alicePk)
    expect(asAlice.rootIndex).toBeTypeOf('number')
    if (typeof asAlice.rootIndex !== 'number') {
      throw new Error('expected Graph rootIndex')
    }
    await expectDemoChainDegrees(storage, asAlice.rootPubkey)
    await expectYouOutIncludesElon(backend, asAlice.rootPubkey)
    await backend.settleDemoGrowth()
    const aliceIds = (await storage.getEventsByKind(37909))
      .map((event) => event.id)
      .sort()

    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: 1,
      account: {
        handle: `user${bobId}`,
        twitterId: bobId,
        detectedAt: 500_001,
      },
    })
    await backend.settleDemoGrowth()
    const afterSwitch = await storage.getEventsByKind(37909)
    const afterSwitchIds = afterSwitch.map((event) => event.id).sort()
    expect(aliceIds.every((id) => afterSwitchIds.includes(id))).toBe(true)
    const avatarEvents = await storage.getEventsByKind(37910)
    expect(
      avatarEvents.some(
        (event) =>
          event.pubkey === demoActorPubkey(bobId) &&
          event.i === `user:id:${aliceId}`,
      ),
    ).toBe(true)
    expect(
      avatarEvents.some(
        (event) =>
          event.pubkey === alicePk &&
          event.i === `user:id:${aliceId}`,
      ),
    ).toBe(false)
    const asBob = (await backend.handleRequest({
      type: 'GET_GRAPH_SNAPSHOT',
      version: 1,
    })) as { rootPubkey: string }
    expect(asBob.rootPubkey).toBe(demoActorPubkey(bobId))
    const aliceOut = (await backend.handleRequest({
      type: 'QUERY_OUTGOING_TRUST',
      version: 1,
      subject: { type: 'i', value: `user:id:${aliceId}` },
    })) as {
      statements: { subject: { type: string; value: string } }[]
    }
    expect(aliceOut.statements.length).toBeGreaterThan(0)
    expect(
      aliceOut.statements.every(
        (row) =>
          row.subject.type === 'p' || row.subject.value.startsWith('user:id:'),
      ),
    ).toBe(true)
    expect(
      (await storage.getEventsByKind(37910)).some(
        (event) =>
          event.pubkey === alicePk &&
          event.i === 'user:id:44196397' &&
          event.v === '1',
      ),
    ).toBe(true)

    const restarted = await AttentionXBackend.create({
      repository: storage,
      settingsStore: settings,
      relay,
      now: () => 500_000,
    })
    const afterRestart = (await restarted.handleRequest({
      type: 'GET_GRAPH_SNAPSHOT',
      version: 1,
    })) as { rootPubkey: string; rootIndex?: number }
    expect(afterRestart.rootPubkey).toBe(demoActorPubkey(bobId))
    expect(afterRestart.rootIndex).toBeTypeOf('number')
    await restarted.settleDemoGrowth()
    await backend.settleDemoGrowth()
  }, 60_000)

  it(
    'grows a new X account without re-seeding and does not block Graph',
    async () => {
      const storage = await repository('demo-grow-append')
      const relay = new FakeRelay()
      const backend = await AttentionXBackend.create({
        repository: storage,
        settingsStore: new MemorySettings({ relays: ['wss://relay.example'] }),
        relay,
        now: () => 700_000,
      })
      await backend.handleRequest({ type: 'SET_APP_MODE', version: 1, mode: 'demo' })
      await backend.settleDemoGrowth()
      const seededIds = (await storage.getEventsByKind(37909)).map((event) => event.id)

      const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
      const broadcasts: Array<{ type?: string }> = []
      const originalRuntimeSend = chromeApi.runtime.sendMessage
      chromeApi.runtime.sendMessage = (async (message: { type?: string }) => {
        broadcasts.push(message)
        return undefined
      }) as unknown as typeof chrome.runtime.sendMessage

      try {
        const started = Date.now()
        for (let n = 0; n < 8; n += 1) {
          await backend.handleRequest({
            type: 'INGEST_X_IDENTITIES',
            version: 1,
            observations: [{
              handle: `grown${n}`,
              twitterId: String(910_000 + n),
              observedAt: 700_000,
              sourceOperation: 'UserByScreenName',
            }],
          })
        }
        const snapshotStarted = Date.now()
        await backend.handleRequest({ type: 'GET_GRAPH_SNAPSHOT', version: 1 })
        expect(Date.now() - snapshotStarted).toBeLessThan(1_000)
        expect(Date.now() - started).toBeLessThan(8_000)
        const mid = (await storage.getEventsByKind(37910)).length
        await backend.settleDemoGrowth()
        const trust = await storage.getEventsByKind(37909)
        const grown = await storage.getEventsByKind(37910)
        expect(grown.length).toBeGreaterThan(mid)
        expect(seededIds.every((id) => trust.some((event) => event.id === id))).toBe(true)
        expect(
          grown.some(
            (event) =>
              event.i === 'user:id:910000' &&
              event.pubkey === demoOperatorPubkey(),
          ),
        ).toBe(true)
        expect(await storage.getDueOutbox(Date.now() + 60_000)).toHaveLength(0)
        const graphBroadcasts = broadcasts.filter(
          (message) => message?.type === 'TRUST_GRAPH_UPDATED',
        )
        expect(graphBroadcasts.length).toBeGreaterThan(0)
        expect(graphBroadcasts.length).toBeLessThan(8)
      } finally {
        chromeApi.runtime.sendMessage = originalRuntimeSend
      }
    },
    30_000,
  )

  it('does not grow demo trust while Live', async () => {
    const storage = await repository('demo-grow-live')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({ relays: ['wss://relay.example'] }),
      relay: new FakeRelay(),
      now: () => 700_000,
    })
    await backend.handleRequest({
      type: 'INGEST_X_IDENTITIES',
      version: 1,
      observations: [{
        handle: 'liveuser',
        twitterId: '920001',
        observedAt: 700_000,
        sourceOperation: 'UserByScreenName',
      }],
    })
    await backend.settleDemoGrowth()
    expect(await storage.getEventsByKind(37909)).toHaveLength(0)
  })

  it('refuses Live when there is no real writable key', async () => {
    const storage = await repository('demo-first-no-live')
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: new MemorySettings({
        relays: ['wss://relay.example'],
      }),
      relay: new FakeRelay(),
      now: () => 500_000,
    })
    await backend.handleRequest({
      type: 'SET_APP_MODE',
      version: 1,
      mode: 'demo',
    })
    await expect(
      backend.handleRequest({
        type: 'SET_APP_MODE',
        version: 1,
        mode: 'production',
      }),
    ).rejects.toThrow(VIEWER_NO_IDENTITY_ERROR)
  })

  it('leaves Demo when the last key goes, and lets the user pick Demo again', async () => {
    const listeners: Array<
      Parameters<typeof chrome.storage.onChanged.addListener>[0]
    > = []
    const added = vi
      .spyOn(chrome.storage.onChanged, 'addListener')
      .mockImplementation((listener) => {
        listeners.push(listener)
      })
    try {
      const settings = new MemorySettings({ relays: ['wss://relay.example'] })
      const backend = await AttentionXBackend.create({
        repository: await repository('demo-last-key-gone'),
        settingsStore: settings,
        relay: new FakeRelay(),
        now: () => 500_000,
      })
      const demo = () =>
        backend.handleRequest({ type: 'SET_APP_MODE', version: 1, mode: 'demo' })
      const emit = (newValue: unknown) => {
        for (const listener of listeners) {
          listener({ [OPERATOR_LIFECYCLE_KEY]: { newValue } }, 'local')
        }
      }
      await demo()
      emit(nextLifecycleOnPersist(null, 1))
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(settings.value).toMatchObject({ mode: 'demo' })

      emit(nextLifecycleOnClear(null, 2, 'logout'))
      await vi.waitFor(async () => {
        const stored = await chrome.storage.local.get(APP_MODE_STORAGE_KEY)
        expect(stored[APP_MODE_STORAGE_KEY]).toBe('production')
      })
      expect(settings.value).toMatchObject({ mode: 'production' })

      await demo()
      expect(settings.value).toMatchObject({ mode: 'demo' })
    } finally {
      added.mockRestore()
    }
  })
})

describe('Outbox delivery', () => {
  const ONE = 'wss://one.example'
  const TWO = 'wss://two.example'
  const TARGET = 'b'.repeat(64)
  /** Longer than any retry delay, so a run only sees what the hold decides. */
  const HOLD_MS = 300_000

  async function liveOutbox(
    label: string,
    options: {
      relays?: string[]
      mode?: 'server'
      resolver?: StubResolver
      publishDelaySeconds?: number
    } = {},
  ) {
    const storage = await repository(label)
    const relay = new FakeRelay()
    const clock = { now: 1_000_000_000 }
    const settings = new MemorySettings({
      secretKeyHex: hex(generateSecretKey()),
      relays: options.relays ?? [ONE],
      syncIntervalMinutes: 0,
      publishDelaySeconds: options.publishDelaySeconds ?? HOLD_MS / 1_000,
      ...(options.mode ? { mode: options.mode } : {}),
    })
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: settings,
      relay,
      now: () => clock.now,
      ...(options.resolver ? { resolver: options.resolver } : {}),
    })
    const trust = async (value: '1' | '0' | '-1' | '', target = TARGET) =>
      (
        (await backend.handleRequest({
          version: 1,
          subject: { type: 'p', value: target },
          ...(value === ''
            ? { type: 'CANCEL_TRUST_STATEMENT' }
            : { type: 'PUBLISH_TRUST_STATEMENT', value }),
        })) as { eventId: string }
      ).eventId
    const setMode = (mode: 'demo' | 'production') =>
      backend.handleRequest({ type: 'SET_APP_MODE', version: 1, mode })
    const resolution = async () =>
      (
        (await backend.handleRequest({
          type: 'QUERY_TRUST',
          version: 1,
          subject: { type: 'p', value: TARGET },
        })) as TrustQueryResult
      ).resolution
    return { backend, storage, relay, clock, settings, trust, setMode, resolution }
  }

  it('sends only the last of several clicks, on its own, when the wait is over', async () => {
    const { relay, clock, trust } = await liveOutbox('outbox-last-click', {
      publishDelaySeconds: 1,
    })
    Object.defineProperty(clock, 'now', { get: () => Date.now() })
    await trust('1')
    await trust('-1')
    const last = await trust('0')
    expect(relay.published).toEqual([])
    await vi.waitFor(() => expect(relay.published).toHaveLength(1), {
      timeout: 4_000,
    })
    expect(relay.published[0]?.id).toBe(last)
  })

  it('publishes nothing when a click is taken back before it was sent', async () => {
    const { storage, relay, clock, trust, resolution } =
      await liveOutbox('outbox-take-back')
    await trust('1')
    await trust('-1')
    await trust('')
    expect(await resolution()).toBe('none')
    expect(await storage.getEventsByKind(37909)).toEqual([])
    expect(await storage.listOutbox()).toEqual([])
    clock.now += HOLD_MS + 1
    expect(relay.published).toEqual([])
  })

  it('publishes the Delete when a relay may have the statement', async () => {
    const { backend, relay, clock, trust } = await liveOutbox('outbox-offered')
    const accept = relay.publish
    relay.publish = async () => {
      throw new Error('blocked: try later')
    }
    await trust('1')
    clock.now += HOLD_MS + 1
    await backend.runMaintenance()
    // The relay did not confirm the first; the second never left.
    await trust('-1')
    const withdrawal = await trust('')
    relay.publish = accept
    clock.now += HOLD_MS + 1
    await backend.runMaintenance()
    expect(relay.published.map((event) => event.id)).toEqual([withdrawal])
  })

  it('keeps the network within the size the user sets, and tells what is left out', async () => {
    const secretKey = generateSecretKey()
    const friendKey = generateSecretKey()
    const trust = async (key: Uint8Array, pubkey: string) =>
      finalizeEvent(
        await buildKind37909Event({
          pubkey,
          value: '1',
          delegate: true,
          context: 'rate:information',
          content: '',
          createdAt: 10,
        }),
        key,
      )
    const storage = await repository('network-size')
    await storage.ingestEvent({
      event: await trust(secretKey, getPublicKey(friendKey)),
    })
    for (let index = 0; index < 150; index += 1) {
      await storage.ingestEvent({
        event: await trust(friendKey, getPublicKey(generateSecretKey())),
      })
    }
    const settings = new MemorySettings({
      secretKeyHex: hex(secretKey),
      relays: ['wss://relay.example'],
    })
    const relay = new FakeRelay()
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: settings,
      relay,
      now: () => 400_000,
    })
    const all = { people: 151, peopleFound: 151, claims: 151 }
    expect(
      await backend.handleRequest({ type: 'GET_NETWORK_SIZE', version: 1 }),
    ).toEqual({ maxPeople: 2_000, maxClaims: 50_000, ...all })

    const set = (size: { maxPeople: number; maxClaims: number }) =>
      backend.handleRequest({ type: 'SET_NETWORK_SIZE', version: 1, size })
    expect(await set({ maxPeople: 5, maxClaims: 9_999_999 })).toEqual({
      maxPeople: 100,
      maxClaims: 250_000,
      people: 100,
      peopleFound: 151,
      claims: 151,
      limitedBy: 'people',
    })
    expect(settings.value).toMatchObject({
      networkSize: { maxPeople: 100, maxClaims: 250_000 },
    })
    // The change starts a sync, and that keeps to the new size.
    await vi.waitFor(async () => {
      expect(
        await backend.handleRequest({ type: 'GET_WOT_SYNC_STATUS', version: 1 }),
      ).toMatchObject({
        state: 'complete',
        result: { truncationReasons: ['maxTotalAuthors'] },
      })
    })
    const asked = new Set(relay.filters.flatMap((filter) => filter.authors ?? []))
    expect(asked.size).toBe(101)
  })

  it('tells who publishes unusually much, and follows what the user answers', async () => {
    const DAY = 24 * 60 * 60
    const now = 20_000 * DAY + 100
    const [me, bob, alice, carol] = [0, 1, 2, 3].map(() => generateSecretKey()) as [
      Uint8Array, Uint8Array, Uint8Array, Uint8Array,
    ]
    const bobKey = getPublicKey(bob)
    const trust = async (key: Uint8Array, who: Uint8Array, createdAt = 10) =>
      finalizeEvent(
        await buildKind37909Event({
          pubkey: getPublicKey(who),
          value: '1',
          delegate: true,
          context: 'rate:information',
          content: '',
          createdAt,
        }),
        key,
      )
    const storage = await repository('signer-volume')
    // Alice leads to Bob. Bob then trusts 1,000 people in a day, Carol only a few.
    const known = [await trust(me, alice), await trust(me, carol), await trust(alice, bob)]
    for (let index = 0; index < 1_000; index += 1) {
      known.push(await trust(bob, generateSecretKey(), now - 50))
    }
    for (let index = 0; index < 5; index += 1) {
      known.push(await trust(carol, generateSecretKey(), now - 50))
    }
    for (const event of known) {
      await storage.ingestEvent({ event, firstSeenAt: now * 1_000 })
    }
    const cursor = {
      relayUrl: 'wss://relay.example',
      scopeHash: `attentionx-wot-v1:kind:37914:author:${bobKey}`,
      lastSeenCreatedAt: 5,
      lastEoseAt: now * 1_000,
      retry: { attempts: 0 },
      updatedAt: 1,
    }
    await storage.putSyncCursor(cursor)
    const settings = new MemorySettings({
      secretKeyHex: hex(me),
      relays: ['wss://relay.example'],
      syncIntervalMinutes: 0,
    })
    const backend = await AttentionXBackend.create({
      repository: storage,
      settingsStore: settings,
      relay: new FakeRelay(),
      now: () => now * 1_000,
    })
    const volumes = (pubkey?: string) =>
      backend.handleRequest({
        type: 'GET_SIGNER_VOLUMES',
        version: 1,
        ...(pubkey ? { pubkey } : {}),
      })
    const found = {
      pubkey: bobKey,
      claims: 1_000,
      inOneDay: 1_000,
      basis: 'dated',
      atLimit: false,
      through: truncateNpub(getPublicKey(alice)),
      name: truncateNpub(bobKey),
      ask: true,
    }
    expect(await volumes()).toEqual([found])
    expect(await volumes(getPublicKey(carol))).toEqual([])

    // Keeping everything reads Bob again from the start.
    expect(
      await backend.handleRequest({
        type: 'SET_SIGNER_VOLUME',
        version: 1,
        pubkey: bobKey,
        keep: 'all',
      }),
    ).toEqual([{ ...found, keep: 'all', ask: false }])
    expect(
      await storage.getSyncCursor(cursor.relayUrl, cursor.scopeHash),
    ).toBeUndefined()
    expect(settings.value).toMatchObject({
      signerVolume: { [bobKey]: { keep: 'all', inOneDay: 1_000 } },
    })
    expect(await volumes()).toEqual([])

    // Alice still trusts Bob. The user's distrust counts for the user.
    const size = () =>
      backend.handleRequest({ type: 'GET_NETWORK_SIZE', version: 1 })
    expect(await size()).toMatchObject({ people: 1_008 })
    await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'p', value: bobKey },
      value: '-1',
    })
    expect(await size()).toMatchObject({ people: 7 })
    expect(await volumes(bobKey)).toEqual([])
  })

  it('waits 3 seconds unless the user sets another time', async () => {
    const { backend, settings, clock, trust, storage } = await liveOutbox(
      'outbox-delay-setting',
      { publishDelaySeconds: Number.NaN },
    )
    const wait = async (id: string) =>
      (await storage.getOutbox(id))!.relays[ONE]!.nextAttemptAt! - clock.now
    const set = (seconds: number) =>
      backend.handleRequest({ type: 'SET_PUBLISH_DELAY', version: 1, seconds })
    expect(await wait(await trust('1'))).toBe(3_000)
    expect(await set(60)).toEqual({ seconds: 60 })
    expect(settings.value).toMatchObject({ publishDelaySeconds: 60 })
    expect(await wait(await trust('-1'))).toBe(60_000)
    expect(await set(0)).toEqual({ seconds: 1 })
    expect(await set(9_999)).toEqual({ seconds: 300 })
  })

  it('revives a refused relay on Publish now and Publish all, and counts only what a relay took', async () => {
    const { backend, storage, relay, clock, trust } = await liveOutbox('outbox-revive')
    const accept = relay.publish
    let calls = 0
    relay.publish = async () => {
      calls += 1
      throw new Error('blocked: try later')
    }
    const first = await trust('1')
    const second = await trust('1', 'c'.repeat(64))
    for (let run = 0; run < 4; run += 1) {
      clock.now += HOLD_MS + 1
      await backend.runMaintenance()
    }
    expect(calls).toBe(6)
    expect((await storage.getOutbox(first))?.relays[ONE]?.status).toBe('exhausted')

    expect(
      await backend.handleRequest({ type: 'PUBLISH_OUTBOX_ALL_NOW', version: 1 }),
    ).toMatchObject({ published: 0 })
    expect(calls).toBe(8)
    expect(await publishOutboxNow(backend, first)).toMatchObject({ deliveredTo: 0 })
    expect(calls).toBe(9)

    relay.publish = accept
    expect(await publishOutboxNow(backend, first)).toMatchObject({
      deliveredTo: 1,
      deliveryStatus: 'complete',
    })
    expect(
      await backend.handleRequest({ type: 'PUBLISH_OUTBOX_ALL_NOW', version: 1 }),
    ).toMatchObject({ published: 1 })
    expect(relay.published.map((event) => event.id)).toEqual([first, second])
  })

  it('sends a held statement to the relays that replaced the old ones', async () => {
    const { backend, storage, relay, clock, trust } = await liveOutbox('outbox-relays')
    const urls: string[] = []
    const accept = relay.publish.bind(relay)
    relay.publish = async (url, event) => {
      urls.push(url)
      await accept(url, event)
    }
    const id = await trust('1')
    clock.now += 60_000
    await backend.handleRequest({ type: 'SAVE_RELAYS', relays: [TWO] })
    await backend.runMaintenance()
    expect(urls).toEqual([])

    clock.now += HOLD_MS
    await backend.runMaintenance()
    expect(urls).toEqual([TWO])
    expect(Object.keys((await storage.getOutbox(id))!.relays)).toEqual([TWO])

    // Delivered: a relay added later does not get old statements.
    await backend.handleRequest({ type: 'SAVE_RELAYS', relays: [TWO, ONE] })
    clock.now += HOLD_MS + 1
    await backend.runMaintenance()
    expect(urls).toEqual([TWO])
  })

  it('arms the release alarm for the earliest statement that still waits', async () => {
    const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
    const alarms = new Map<string, number>()
    const createSpy = vi
      .spyOn(chromeApi.alarms, 'create')
      .mockImplementation((async (name: string, info: { when?: number }) => {
        if (info.when !== undefined) alarms.set(name, info.when)
      }) as never)
    const clearSpy = vi
      .spyOn(chromeApi.alarms, 'clear')
      .mockImplementation((async (name: string) => alarms.delete(name)) as never)
    try {
      const { backend, relay, clock, trust, setMode } = await liveOutbox('outbox-alarm')
      const start = clock.now
      await trust('1')
      clock.now += 120_000
      await trust('1', 'c'.repeat(64))
      expect(alarms.get(OUTBOX_HOLD_ALARM)).toBe(start + HOLD_MS)

      clock.now = start + HOLD_MS
      await backend.runMaintenance()
      expect(relay.published).toHaveLength(1)
      expect(alarms.get(OUTBOX_HOLD_ALARM)).toBe(start + 120_000 + HOLD_MS)

      await setMode('demo')
      expect(alarms.has(OUTBOX_HOLD_ALARM)).toBe(false)
      await setMode('production')
      expect(alarms.get(OUTBOX_HOLD_ALARM)).toBe(start + 120_000 + HOLD_MS)

      clock.now = start + 120_000 + HOLD_MS
      await backend.runMaintenance()
      expect(relay.published).toHaveLength(2)
      expect(alarms.has(OUTBOX_HOLD_ALARM)).toBe(false)
    } finally {
      createSpy.mockRestore()
      clearSpy.mockRestore()
    }
  })

  it('sends nothing in Demo, not on a schedule and not on request', async () => {
    const { backend, storage, relay, clock, trust, setMode } = await liveOutbox('outbox-demo')
    const id = await trust('1')
    await setMode('demo')
    clock.now += HOLD_MS + 1
    await backend.runMaintenance()
    await expect(publishOutboxNow(backend, id)).rejects.toThrow(OUTBOX_LIVE_ONLY_ERROR)
    await expect(
      backend.handleRequest({ type: 'PUBLISH_OUTBOX_ALL_NOW', version: 1 }),
    ).rejects.toThrow(OUTBOX_LIVE_ONLY_ERROR)
    expect(relay.published).toEqual([])
    expect((await storage.getOutbox(id))?.relays[ONE]?.status).toBe('pending')

    await setMode('production')
    await backend.runMaintenance()
    expect(relay.published.map((event) => event.id)).toEqual([id])
  })

  it('brings back the delivered statement when its held change is removed', async () => {
    const { backend, storage, clock, trust, resolution } = await liveOutbox('outbox-undo')
    const remove = (eventId: string) =>
      backend.handleRequest({ type: 'DELETE_OUTBOX_EVENT', version: 1, eventId })
    const delivered = await trust('1')
    await publishOutboxNow(backend, delivered)
    clock.now += 60_000

    await trust('')
    const held = await trust('-1')
    expect(await resolution()).toBe('distrusted')
    expect(await remove(held)).toEqual({ deleted: true })
    expect(await resolution()).toBe('trusted')
    expect((await storage.getEventsByKind(37909)).map((row) => row.id)).toEqual([
      delivered,
    ])

    // A change that a relay has cannot be undone here.
    const sent = await trust('-1')
    await publishOutboxNow(backend, sent)
    expect((await storage.getOutbox(sent))?.replaced).toBeUndefined()
    await remove(sent)
    expect(await resolution()).toBe('none')

    // A statement that was never sent leaves nothing behind.
    await remove(await trust('1'))
    expect(await storage.getEventsByKind(37909)).toEqual([])
  })

  it('keeps a server statement made while another is being sent, also after a browser restart', async () => {
    const resolver = new StubResolver()
    resolver.allowWrites = true
    const { backend, clock, trust } = await liveOutbox('server-holds', {
      mode: 'server',
      resolver,
    })
    await trust('1')
    clock.now += HOLD_MS + 1
    const ingest = resolver.ingestEvent.bind(resolver)
    let during: Promise<string> | undefined
    resolver.ingestEvent = async () => {
      during ??= trust('1', 'c'.repeat(64))
      await during
      return ingest()
    }
    await backend.runMaintenance()
    expect(resolver.ingestCalls).toBe(1)

    await chrome.storage.session.remove(
      Object.keys(await chrome.storage.session.get(null)),
    )
    clock.now += HOLD_MS + 1
    await backend.runMaintenance()
    expect(resolver.ingestCalls).toBe(2)
  })
})

describe('Relay sync schedule', () => {
  const RELAY = 'wss://relay.example'

  async function syncBackend(
    label: string,
    stored: Partial<StoredBackgroundSettings> = {},
  ) {
    const relay = new FakeRelay()
    const clock = { now: 1_000_000_000 }
    const settings = new MemorySettings({
      secretKeyHex: hex(generateSecretKey()),
      relays: [RELAY],
      ...stored,
    })
    const storage = await repository(label)
    const start = () =>
      AttentionXBackend.create({
        repository: storage,
        settingsStore: settings,
        relay,
        now: () => clock.now,
      })
    return { relay, clock, storage, start }
  }

  const syncState = async (backend: AttentionXBackend) =>
    (
      (await backend.handleRequest({
        type: 'GET_WOT_SYNC_STATUS',
        version: 1,
      })) as { state: string }
    ).state

  const settled = (backend: AttentionXBackend) =>
    vi.waitFor(async () => expect(await syncState(backend)).toBe('complete'))

  it('does not sync again on a worker start within the interval', async () => {
    const { relay, clock, start } = await syncBackend('sync-fresh', {
      syncIntervalMinutes: 60,
    })
    const first = await start()
    await first.runMaintenance()
    await settled(first)
    const queried = relay.filters.length
    expect(queried).toBeGreaterThan(0)

    clock.now += 10 * 60_000
    const second = await start()
    await second.runMaintenance()
    expect(await syncState(second)).toBe('idle')
    expect(relay.filters).toHaveLength(queried)

    clock.now += 50 * 60_000
    const third = await start()
    await third.runMaintenance()
    await settled(third)
    expect(relay.filters.length).toBeGreaterThan(queried)
  })

  it('syncs on the next worker start when no relay answered', async () => {
    const { relay, clock, start } = await syncBackend('sync-offline')
    const query = relay.query.bind(relay)
    relay.query = async () => {
      throw new Error('offline')
    }
    const first = await start()
    await first.runMaintenance()
    await vi.waitFor(
      async () => expect(await syncState(first)).not.toBe('running'),
      { timeout: 10_000 },
    )
    relay.query = query
    clock.now += 60_000
    const second = await start()
    await second.runMaintenance()
    await settled(second)
    expect(relay.filters.length).toBeGreaterThan(0)
  }, 15_000)

  it('stops relay sync in Demo and starts it again in Live', async () => {
    const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
    const alarms = new Set<string>()
    const createSpy = vi
      .spyOn(chromeApi.alarms, 'create')
      .mockImplementation((async (name: string) => void alarms.add(name)) as never)
    const clearSpy = vi
      .spyOn(chromeApi.alarms, 'clear')
      .mockImplementation((async (name: string) => alarms.delete(name)) as never)
    try {
      const { relay, start } = await syncBackend('sync-demo', {
        syncStrategy: 'global-continuous',
      })
      let open = 0
      const subscribe = relay.subscribe
      relay.subscribe = (request) => {
        const sub = subscribe(request)
        open += 1
        let closed = false
        return {
          close: () => {
            if (!closed) open -= 1
            closed = true
            sub.close()
          },
        }
      }
      const backend = await start()
      await backend.runMaintenance()
      await vi.waitFor(async () => expect(await syncState(backend)).toBe('live'))
      expect(open).toBe(4)

      await backend.handleRequest({ type: 'SET_APP_MODE', version: 1, mode: 'demo' })
      expect(await syncState(backend)).toBe('stopped')
      expect(open).toBe(0)
      expect(alarms.has(LIVE_SYNC_KEEPALIVE_ALARM)).toBe(false)

      await backend.handleRequest({
        type: 'SET_APP_MODE',
        version: 1,
        mode: 'production',
      })
      await vi.waitFor(async () => expect(await syncState(backend)).toBe('live'))
      expect(open).toBe(4)
      expect(alarms.has(LIVE_SYNC_KEEPALIVE_ALARM)).toBe(true)
      await backend.handleRequest({ type: 'STOP_WOT_SYNC', version: 1 })
    } finally {
      createSpy.mockRestore()
      clearSpy.mockRestore()
    }
  })

  describe('while X is on screen', () => {
    const windows = chrome.windows as unknown as {
      getAll?: () => Promise<Array<{ id: number; state: string }>>
    }
    const showX = (state: 'normal' | 'minimized') => {
      windows.getAll = async () => [{ id: 1, state }]
    }
    afterEach(() => {
      delete windows.getAll
    })

    it('connects after the pull and lets go when X has been away for a while', async () => {
      const { relay, clock, start } = await syncBackend('auto-live')
      showX('normal')
      const backend = await start()
      await backend.runMaintenance()
      await vi.waitFor(async () => expect(await syncState(backend)).toBe('live'))
      expect(relay.released).toEqual([])

      // A short look at something else keeps the connection.
      showX('minimized')
      clock.now += 60_000
      await backend.keepLiveSyncWarm()
      expect(await syncState(backend)).toBe('live')

      clock.now += 5 * 60_000
      await backend.keepLiveSyncWarm()
      expect(await syncState(backend)).toBe('complete')
      expect(relay.released).toEqual([RELAY])

      // Back on X: connected at once, and no new pull before its time.
      const calls = relay.subscribeCalls
      showX('normal')
      await backend.followX()
      await vi.waitFor(async () => expect(await syncState(backend)).toBe('live'))
      expect(relay.subscribeCalls).toBeGreaterThan(calls)
      await backend.handleRequest({ type: 'STOP_WOT_SYNC', version: 1 })
    })

    it('still pulls on the interval, and connects again after it', async () => {
      const { relay, clock, start } = await syncBackend('auto-live-pull')
      const query = vi.spyOn(relay, 'query')
      showX('normal')
      const backend = await start()
      await backend.runMaintenance()
      await vi.waitFor(async () => expect(await syncState(backend)).toBe('live'))
      const pulled = query.mock.calls.length
      await backend.keepLiveSyncWarm()
      expect(query.mock.calls.length).toBe(pulled)

      clock.now += 15 * 60_000
      await backend.keepLiveSyncWarm()
      await vi.waitFor(async () => {
        expect(query.mock.calls.length).toBeGreaterThan(pulled)
        expect(await syncState(backend)).toBe('live')
      })
      await backend.handleRequest({ type: 'STOP_WOT_SYNC', version: 1 })
    })

    it('connects and does not repeat a pull that nobody answered', async () => {
      const { relay, clock, start } = await syncBackend('auto-live-offline')
      relay.query = vi.fn(async () => {
        throw new Error('offline')
      })
      showX('normal')
      const backend = await start()
      await backend.runMaintenance()
      await vi.waitFor(
        async () => expect(await syncState(backend)).toBe('live'),
        { timeout: 20_000 },
      )
      const pulled = vi.mocked(relay.query).mock.calls.length
      clock.now += 30_000
      await backend.keepLiveSyncWarm()
      expect(await syncState(backend)).toBe('live')
      expect(relay.query).toHaveBeenCalledTimes(pulled)

      clock.now += 5 * 60_000
      await backend.keepLiveSyncWarm()
      await vi.waitFor(() =>
        expect(vi.mocked(relay.query).mock.calls.length).toBeGreaterThan(pulled),
      )
      await backend.handleRequest({ type: 'STOP_WOT_SYNC', version: 1 })
    }, 30_000)

    it('pulls at once on Sync now while connected', async () => {
      const { relay, start } = await syncBackend('auto-live-now')
      const query = vi.spyOn(relay, 'query')
      showX('normal')
      const backend = await start()
      await backend.runMaintenance()
      await vi.waitFor(async () => expect(await syncState(backend)).toBe('live'))
      const pulled = query.mock.calls.length
      expect(
        await backend.handleRequest({ type: 'START_WOT_SYNC', version: 1 }),
      ).toMatchObject({ state: 'running' })
      await vi.waitFor(async () => expect(await syncState(backend)).toBe('live'))
      expect(query.mock.calls.length).toBeGreaterThan(pulled)
      await backend.handleRequest({ type: 'STOP_WOT_SYNC', version: 1 })
    })

    it('stays off after Stop, and when the interval is paused', async () => {
      const { start } = await syncBackend('auto-live-stop')
      showX('normal')
      const backend = await start()
      await backend.runMaintenance()
      await vi.waitFor(async () => expect(await syncState(backend)).toBe('live'))
      await backend.handleRequest({ type: 'STOP_WOT_SYNC', version: 1 })
      await backend.followX()
      await backend.keepLiveSyncWarm()
      expect(await syncState(backend)).toBe('stopped')

      const paused = await syncBackend('auto-live-paused', {
        syncIntervalMinutes: 0,
      })
      const quiet = await paused.start()
      await quiet.runMaintenance()
      await quiet.followX()
      expect(await syncState(quiet)).toBe('idle')
      expect(paused.relay.subscribeCalls).toBe(0)
    })

    it('fetches what a newly trusted person said before', async () => {
      const { relay, clock, start } = await syncBackend('auto-live-new-author')
      clock.now = 1_800_000_000_000
      const seconds = Math.floor(clock.now / 1_000)
      const friend = generateSecretKey()
      const target = getPublicKey(generateSecretKey())
      const earlier = finalizeEvent(
        await buildKind37909Event({
          pubkey: target,
          value: '1',
          context: 'rate:information',
          delegate: true,
          createdAt: seconds - 40 * 86_400,
        }),
        friend,
      )
      const query = relay.query.bind(relay)
      relay.query = async (request) => {
        await query(request)
        const { authors, kinds } = request.filter
        if (kinds?.includes(37909) && authors?.includes(getPublicKey(friend))) {
          await request.onEvent(earlier)
        }
      }
      showX('normal')
      const backend = await start()
      await backend.runMaintenance()
      await vi.waitFor(async () => expect(await syncState(backend)).toBe('live'))
      const seen = async () =>
        ((await backend.handleRequest({
          type: 'QUERY_TRUST',
          version: 1,
          subject: { type: 'p', value: target },
        })) as TrustQueryResult).resolution
      expect(await seen()).toBe('none')

      await backend.handleRequest({
        type: 'PUBLISH_TRUST_STATEMENT',
        version: 1,
        subject: { type: 'p', value: getPublicKey(friend) },
        value: '1',
      })
      await vi.waitFor(async () => expect(await seen()).toBe('trusted'), {
        timeout: 4_000,
      })
      expect(await syncState(backend)).toBe('live')
      await backend.handleRequest({ type: 'STOP_WOT_SYNC', version: 1 })
    })
  })

  it('asks again for the time a statement is held before it is sent', async () => {
    const { relay, clock, storage, start } = await syncBackend('sync-overlap', {
      syncStrategy: 'global-continuous',
    })
    const seconds = Math.floor(clock.now / 1_000)
    await storage.putSyncCursor({
      relayUrl: RELAY,
      scopeHash: 'attentionx-wot-v1:kind:37909:global',
      lastSeenCreatedAt: seconds,
      lastEoseAt: clock.now,
      retry: { attempts: 0 },
      updatedAt: clock.now,
    })
    const backend = await start()
    await backend.keepLiveSyncWarm()
    const trustFilter = () =>
      relay.filters.find((row) => row.kinds?.[0] === 37909)
    await vi.waitFor(() => expect(trustFilter()).toBeDefined())
    expect(seconds - trustFilter()!.since!).toBeGreaterThan(OUTBOX_HOLD_MAX_MS / 1_000)
    await backend.handleRequest({ type: 'STOP_WOT_SYNC', version: 1 })
  })
})

describe('Avatar rows and bindings', () => {
  async function liveBackend(
    label: string,
    stored: Partial<StoredBackgroundSettings> = {},
  ) {
    const secretKey = generateSecretKey()
    const storage = await repository(label)
    const clock = { now: 1_000_000_000 }
    const settings = new MemorySettings({
      secretKeyHex: hex(secretKey),
      relays: ['wss://relay.example'],
      syncIntervalMinutes: 0,
      ...stored,
    })
    const start = () =>
      AttentionXBackend.create({
        repository: storage,
        settingsStore: settings,
        relay: new FakeRelay(),
        now: () => clock.now,
      })
    const backend = await start()
    return {
      backend,
      storage,
      clock,
      settings,
      start,
      secretKey,
      pubkey: getPublicKey(secretKey),
    }
  }

  const signIn = async (backend: AttentionXBackend, twitterId: string) => {
    await backend.handleRequest({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: 1,
      account: { handle: 'alice', twitterId, detectedAt: 1 },
    })
    await bindActiveVaultToX(twitterId)
  }

  const binding = (backend: AttentionXBackend, twitterId: string) =>
    backend.handleRequest({
      type: 'QUERY_BINDING',
      version: 1,
      subject: { type: 'i', value: `user:id:${twitterId}` },
    }) as Promise<BindingQueryResult>

  /** Counts TRUST_GRAPH_UPDATED on the extension bus while `run` works. */
  async function graphUpdates(run: () => Promise<unknown>): Promise<number> {
    const chromeApi = (globalThis as { chrome: typeof chrome }).chrome
    let count = 0
    const spy = vi
      .spyOn(chromeApi.runtime, 'sendMessage')
      .mockImplementation((async (message: { type?: string }) => {
        if (message?.type === 'TRUST_GRAPH_UPDATED') count += 1
      }) as never)
    try {
      await run()
    } finally {
      spy.mockRestore()
    }
    return count
  }

  it('keeps the name and the bio link when both arrive at once', async () => {
    const { backend, storage, clock } = await liveBackend('avatar-race')
    const ids = Array.from({ length: 20 }, (_, index) => String(9_000 + index))
    const key = getPublicKey(generateSecretKey())
    const npub = nip19.npubEncode(key)
    const names = () =>
      backend.handleRequest({
        type: 'INGEST_X_IDENTITIES',
        version: 1,
        observations: ids.map((twitterId) => ({
          twitterId,
          handle: `user${twitterId}`,
          displayName: `Name ${twitterId}`,
          observedAt: clock.now,
          sourceOperation: 'HomeTimeline',
        })),
      })
    const bios = () =>
      backend.handleRequest({
        type: 'REPORT_X_BIO_CANDIDATES',
        version: 1,
        candidates: ids.map((twitterId) => ({
          twitterId,
          handle: `user${twitterId}`,
          npubCount: 1 as const,
          npub,
          observedAt: clock.now,
        })),
      })
    await Promise.all([names(), bios()])
    const rows = [...(await storage.getAvatars(ids)).values()]
    expect(rows).toHaveLength(20)
    expect(rows.filter((row) => !row.displayName)).toEqual([])
    expect(rows.filter((row) => row.identityLink !== key)).toEqual([])
  })

  it('leaves no demo key and loses no Live post after a visit to Demo', async () => {
    const { backend, storage, clock } = await liveBackend('demo-leftovers')
    await signIn(backend, '42')
    const real = getPublicKey(generateSecretKey())
    await storage.putAvatar({
      twitterId: '77',
      handle: 'bob',
      identityLink: real,
      identityLinkAt: 1,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    await storage.putPost({
      postId: '500',
      headline: 'a rated live post',
      createdAt: clock.now,
      updatedAt: clock.now,
      lastSeen: clock.now,
    })
    const setMode = (mode: 'demo' | 'production') =>
      backend.handleRequest({ type: 'SET_APP_MODE', version: 1, mode })
    await setMode('demo')
    expect((await storage.getAvatar('42'))?.identityLink).toBe(demoActorPubkey('42'))
    await backend.handleRequest({
      type: 'PUBLISH_RATING_STATEMENT',
      version: 1,
      subject: { type: 'i', value: 'post:id:501' },
      score: '80',
    })
    await setMode('production')

    const linked = (await storage.getAllAvatars()).filter((row) => row.identityLink)
    expect(linked.map((row) => row.twitterId)).toEqual(['77'])
    expect(linked[0]?.identityLink).toBe(real)
    expect((await storage.getAvatar('42'))?.identityLinkAt).toBeUndefined()
    expect((await storage.getPost('500'))?.headline).toBe('a rated live post')
    expect((await binding(backend, '44196397')).identityLink).toBe('')
  })

  it('shows a published binding as verified at once and tells open pages', async () => {
    const { backend, storage, secretKey, pubkey } = await liveBackend('bind-verified')
    await signIn(backend, '42')
    // An old kind 10011 for this X user is not the binding.
    await storage.ingestEvent({
      event: finalizeEvent(
        buildKind10011Event({ handle: 'alice', twitterId: '42', createdAt: 100 }),
        secretKey,
      ),
    })
    await backend.handleRequest({
      type: 'REPORT_X_BIO_CANDIDATES',
      version: 1,
      candidates: [
        {
          twitterId: '42',
          handle: 'alice',
          npubCount: 1,
          npub: nip19.npubEncode(pubkey),
          observedAt: 1_000_000_000,
        },
      ],
    })
    expect((await binding(backend, '42')).verified).toBe(false)

    const publish = (force?: boolean) =>
      backend.handleRequest({
        type: 'PUBLISH_X_BINDING',
        version: 1,
        handle: 'alice',
        twitterId: '42',
        ...(force ? { force } : {}),
      })
    let result: unknown
    expect(
      await graphUpdates(async () => {
        result = await publish()
      }),
    ).toBe(1)
    expect(result).toMatchObject({ status: 'published' })
    expect((await binding(backend, '42')).verified).toBe(true)
    expect(await publish()).toMatchObject({ status: 'already_published' })
    expect(await publish(true)).toMatchObject({ status: 'published' })
    expect(await storage.getEventsByKind(37911)).toHaveLength(1)
  })

  it('tells open pages when a pair is confirmed', async () => {
    const { backend } = await liveBackend('bind-broadcast')
    await signIn(backend, '42')
    expect(
      await graphUpdates(() =>
        backend.handleRequest({
          type: 'PUBLISH_AVATAR_BIND',
          version: 1,
          twitterId: '77',
          pubkey: 'd'.repeat(64),
        }),
      ),
    ).toBe(1)
  })

  it('keeps the self-bind choice through other changes and a restart', async () => {
    const { backend, settings, start } = await liveBackend('auto-self-bind')
    await backend.handleRequest({
      type: 'SET_AUTO_SELF_BIND',
      version: 1,
      enabled: false,
    })
    await backend.handleRequest({
      type: 'SET_WOT_AUTO_LOWER',
      version: 1,
      enabled: false,
    })
    expect(settings.value).toMatchObject({ autoSelfBind: false })
    const again = await start()
    expect(settings.value).toMatchObject({ autoSelfBind: false })
    expect(
      await again.handleRequest({ type: 'GET_AUTO_SELF_BIND', version: 1 }),
    ).toEqual({ enabled: false })
  })

  it('does not report an X user as bound when only Browser Sync knows the key', async () => {
    googleCopy.on = true
    const { backend, pubkey } = await liveBackend('bound-sync-only')
    await signIn(backend, '42')
    await upsertXNostrBinding({
      twitterId: '99',
      pubkey: 'e'.repeat(64),
      updatedAt: 1,
    })
    const rows = (await backend.handleRequest({
      type: 'GET_OPERATOR_X_BINDINGS',
      version: 1,
    })) as Array<{ twitterId: string; pubkey?: string; completeness: { bound: boolean } }>
    const row = (id: string) => rows.find((item) => item.twitterId === id)
    expect(row('42')).toMatchObject({ pubkey, completeness: { bound: true } })
    expect(row('99')).toMatchObject({
      pubkey: 'e'.repeat(64),
      completeness: { bound: false },
    })
  })

  it('describes trust in an X user and confirmed pairs in the outbox and event lists', async () => {
    const { backend } = await liveBackend('statement-previews')
    await signIn(backend, '42')
    const key = 'd'.repeat(64)
    const avatar = (twitterId: string) => ({
      type: 'i' as const,
      value: `user:id:${twitterId}`,
    })
    await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: avatar('77'),
      value: '1',
    })
    await backend.handleRequest({
      type: 'PUBLISH_TRUST_STATEMENT',
      version: 1,
      subject: { type: 'p', value: key },
      value: '-1',
    })
    await backend.handleRequest({
      type: 'PUBLISH_AVATAR_BIND',
      version: 1,
      twitterId: '78',
      pubkey: key,
    })
    const outbox = (await backend.handleRequest({
      type: 'GET_OUTBOX',
      version: 1,
    })) as OutboxState
    const events = (await backend.handleRequest({
      type: 'GET_EVENTS',
      version: 1,
    })) as EventsState
    const avatarTrust = { kind: 37910, trustValue: '1' }
    const bind = { kind: 37911, bindPubkey: key }
    const signerTrust = { kind: 37909, trustValue: '-1' }
    const byKind = <T extends { kind?: number }>(rows: T[], kind: number) =>
      rows.find((row) => row.kind === kind)
    expect(byKind(outbox.items, 37910)).toMatchObject({
      ...avatarTrust,
      subjectSummary: 'i:user:id:77',
    })
    expect(byKind(outbox.items, 37911)).toMatchObject({
      ...bind,
      subjectSummary: 'i:user:id:78',
    })
    expect(byKind(outbox.items, 37909)).toMatchObject({
      ...signerTrust,
      subjectSummary: `p:${key}`,
    })
    expect(byKind(events.events, 37910)).toMatchObject({
      ...avatarTrust,
      subjectId: 'i:user:id:77',
      subjectKind: 'twitter_id',
    })
    expect(byKind(events.events, 37911)).toMatchObject({
      ...bind,
      subjectId: 'i:user:id:78',
      subjectKind: 'twitter_id',
    })
    expect(byKind(events.events, 37909)).toMatchObject({
      ...signerTrust,
      subjectId: `p:${key}`,
    })
    // Trust in a key and trust in an X user are both trust statements.
    expect(await backend.handleRequest({ type: 'GET_STATE' })).toMatchObject({
      cachedEventCount: 2,
    })
  })
})
