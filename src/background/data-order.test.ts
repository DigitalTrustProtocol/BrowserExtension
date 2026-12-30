import 'fake-indexeddb/auto'
import { finalizeEvent, generateSecretKey, getPublicKey, nip19, type Event } from 'nostr-tools'
import { expect, it, vi } from 'vitest'
import * as accounts from '../accounts/accounts.ts'
import { buildKind37909Event } from '../lib/nostr/kind-37909'
import { buildKind37911Event } from '../lib/nostr/kind-37911'
import { APP_MODE_STORAGE_KEY } from '../shared/app-mode'
import { giveDataConsent } from '../shared/data-consent'
import { demoActorPubkey } from '../shared/demo-actor-key'
import { isModeQuestionOpen, mayAskRelays, MODE_QUESTION_KEY } from '../shared/mode-question'
import * as vault from '../vault/vault.ts'
import { AttentionXBackend } from './backend'
import { FakeRelay, live, MemorySettings } from './test-live-backend'

// The order of things: what is stored, deleted, or switched while something else runs.

const URL = 'wss://one.example'

async function run(deleteWhileRunning: boolean) {
  const { call, relay, storage, secret } = await live(`cache-sync-${deleteWhileRunning}`)
  const friend = getPublicKey(generateSecretKey())
  const now = Math.floor(Date.now() / 1000)
  const own = finalizeEvent(
    await buildKind37909Event({
      pubkey: friend,
      value: '1',
      context: 'rate:information',
      createdAt: now - 30 * 86_400,
    } as never),
    secret,
  )
  const recent = finalizeEvent(
    await buildKind37909Event({
      pubkey: getPublicKey(generateSecretKey()),
      value: '1',
      context: 'rate:information',
      createdAt: now - 60,
    } as never),
    secret,
  )
  const answer = async (request: any) => {
    const { kinds, authors, since = 0, until = Infinity } = request.filter
    for (const event of [own, recent] as Event[]) {
      if (kinds && !kinds.includes(event.kind)) continue
      if (authors && !authors.includes(event.pubkey)) continue
      if (event.created_at < since || event.created_at > until) continue
      await request.onEvent(event)
    }
  }
  const trust = async () =>
    (await call('QUERY_TRUST', { subject: { type: 'p', value: friend } })).resolution
  const pull = async () => {
    await call('START_WOT_SYNC')
    await expect
      .poll(async () => (await call('GET_WOT_SYNC_STATUS')).state, { timeout: 8_000 })
      .toMatch(/complete|partial/)
  }
  relay.query = answer
  await pull()
  expect(await trust()).toBe('trusted')

  if (deleteWhileRunning) {
    let asked = false
    relay.query = (request) =>
      new Promise((_, reject) => {
        if (request.signal?.aborted) return reject(new Error("aborted"))
        asked = true
        request.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })
    await call('START_WOT_SYNC')
    await expect.poll(() => asked).toBe(true)
  }
  await call('DELETE_USER_DATA', { mode: 'cache' })
  await new Promise((resolve) => setTimeout(resolve, 300))
  relay.query = answer
  await pull()
  const cursors = await storage.getSyncCursorsForRelay(URL)
  return { trust: await trust(), cursors: cursors.length }
}

it('own older trust comes back after "Delete cached data"', async () => {
  expect((await run(false)).trust).toBe('trusted')
}, 30_000)

it('own older trust comes back when a sync was running at that moment', async () => {
  expect((await run(true)).trust).toBe('trusted')
}, 30_000)

// "Clear local events, identities, and sync cache. Your keys stay." says nothing about this.
it('"Delete cached data" does not silently drop a statement no relay has', async () => {
  const { call, storage, relay } = await live('cache-unsent')
  const { eventId } = await call('PUBLISH_TRUST_STATEMENT', {
    subject: { type: 'p', value: 'b'.repeat(64) },
    value: '1',
  })
  await call('DELETE_USER_DATA', { mode: 'cache' })
  const kept = (await storage.getOutbox(eventId)) !== undefined
  expect(kept || relay.published.length > 0).toBe(true)
})

it('Demo still has its example network after "Delete cached data"', async () => {
  const { call, backend, storage } = await live('cache-demo')
  await call('SET_APP_MODE', { mode: 'demo' })
  await backend.settleDemoGrowth()
  await call('DELETE_USER_DATA', { mode: 'cache' })
  const { mode } = await call('GET_APP_MODE')
  const elon = await call('QUERY_TRUST', {
    subject: { type: 'i', value: 'user:id:44196397' },
  })
  expect(mode === 'demo' ? elon.resolution : 'trusted').toBe('trusted')
}, 60_000)

it('"Delete all" gives the same relays before and after a restart', async () => {
  const { call, storage, settings, relay } = await live('delete-all')
  await call('SAVE_SETTINGS', { relays: ['wss://custom.example'] }).catch((e) => console.log(e.message))
  await chrome.storage.sync.set({ relays: 'wss://custom.example' })
  await chrome.storage.local.set({ inactiveRelays: ['wss://old.example'] })
  await call('DELETE_USER_DATA', { mode: 'all' })
  const now = (await call('GET_STATE')).relays
  const again = await AttentionXBackend.create({
    repository: storage, settingsStore: settings as MemorySettings, relay: relay as FakeRelay as never,
  })
  const later = ((await again.handleRequest({ type: 'GET_STATE', version: 1 } as never)) as any).relays
  expect(later).toEqual(now)
})

const observe = (n: number) => ({
  observations: [
    {
      handle: `feed${n}`,
      twitterId: String(910_000 + n),
      observedAt: Date.now(),
      sourceOperation: 'UserByScreenName',
    },
  ],
})

// The X tab keeps reporting accounts and asking for trust while the user leaves Demo.
it('leaves no demo rows in Live, so the next Demo is seeded again', async () => {
  const { storage, backend, call } = await live('demo-left')
  for (let n = 0; n < 40; n += 1) await call('INGEST_X_IDENTITIES', observe(n))
  await call('SET_APP_MODE', { mode: 'demo' })
  await backend.settleDemoGrowth()
  const full = await storage.countEventsByState('demo')

  let left = false
  const leaving = call('SET_APP_MODE', { mode: 'production' }).then(() => {
    left = true
  })
  for (let n = 100; !left; n += 1) {
    await call('INGEST_X_IDENTITIES', observe(n))
    await call('QUERY_TRUST', { subject: { type: 'i', value: 'user:id:44196397' } })
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  await leaving
  await backend.settleDemoGrowth()
  const leftovers = await storage.countEventsByState('demo')

  await call('SET_APP_MODE', { mode: 'demo' })
  await backend.settleDemoGrowth()
  const again = await storage.countEventsByState('demo')
  const elon = await call('QUERY_TRUST', {
    subject: { type: 'i', value: 'user:id:44196397' },
  })
  expect(leftovers).toBe(0)
  expect(elon.resolution).toBe('trusted')
}, 60_000)

it('fills Demo again when the first fill stopped halfway', async () => {
  const { storage, backend, call } = await live('demo-half')
  for (let n = 0; n < 40; n += 1) await call('INGEST_X_IDENTITIES', observe(n))
  const ingest = storage.ingestEvent.bind(storage)
  let writes = 0
  storage.ingestEvent = async (input) => {
    writes += 1
    if (writes === 20) throw new Error('worker stopped')
    return ingest(input)
  }
  await expect(call('SET_APP_MODE', { mode: 'demo' })).rejects.toThrow('worker stopped')
  await call('SET_APP_MODE', { mode: 'demo' })
  await backend.settleDemoGrowth()
  const elon = await call('QUERY_TRUST', {
    subject: { type: 'i', value: 'user:id:44196397' },
  })
  expect(elon.resolution).toBe('trusted')
}, 60_000)

it('worker, stored mode and X tabs agree after Live is chosen while Demo is filled', async () => {
  const { storage, backend, call, settings } = await live('mode-overlap')
  const demo = call('SET_APP_MODE', { mode: 'demo' }).catch((e) => e)
  await new Promise((resolve) => setTimeout(resolve, 30))
  const production = call('SET_APP_MODE', { mode: 'production' })
  await Promise.all([demo, production])
  await backend.settleDemoGrowth()
  const { mode } = await call('GET_APP_MODE')
  const mirror = (await chrome.storage.local.get(APP_MODE_STORAGE_KEY))[APP_MODE_STORAGE_KEY]
  const rows = await storage.countEventsByState('demo')
  expect(mirror).toBe(mode)
  expect(mode === 'demo' ? 0 : rows).toBe(0)
}, 60_000)

it('graph and database agree when a handle moves to another account', async () => {
  const { call, storage } = await live('handle')
  await call('GET_GRAPH_SNAPSHOT')
  const see = (twitterId: string, observedAt: number) =>
    call('INGEST_X_IDENTITIES', {
      observations: [
        { handle: 'nasa', twitterId, observedAt, sourceOperation: 'UserByScreenName' },
      ],
    })
  await see('501', Date.now() - 10_000)
  await see('502', Date.now())
  const shown = await call('GET_X_IDENTITY_DISPLAYS', { twitterIds: ['501', '502'] })
  const stored = await storage.getAvatar('501')
  expect(shown['501']?.handle ?? '').toBe(stored?.handle)
})

it('a rating by the other account keeps the post rows of the first', async () => {
  const { call, storage } = await live('post-accounts')
  const rate = (id: string) =>
    call('PUBLISH_RATING_STATEMENT', {
      subject: { type: 'i', value: `post:id:${id}` },
      score: '80',
    })
  await rate('111')
  await call('UPSERT_X_POST_CHROME', {
    posts: [{ postId: '111', authorHandle: 'nasa', headline: 'rated by A' }],
  })
  expect((await storage.getPost('111'))?.headline).toBe('rated by A')
  const second = await accounts.generateNewAccount('B').catch(() => undefined)
  if (!second) throw new Error('setup')
  await vault.addAccount((second as any).account ?? second)
  await vault.setActiveAccount(((second as any).account ?? second).id)
  await rate('222')
  const row = await storage.getPost('111')
  expect(row?.headline).toBe('rated by A')
})

const say = (value: string, p: string) => ({ subject: { type: 'p', value: p }, value })

it.each(['production', 'demo'])('%s: the last of two quick choices counts', async (mode) => {
  const { call, storage } = await live(`quick-${mode}`)
  if (mode === 'demo') await call('SET_APP_MODE', { mode })
  for (let i = 0; i < 6; i += 1) {
    const p = demoActorPubkey(String(5_000 + i))
    await Promise.all([
      call('PUBLISH_TRUST_STATEMENT', say('1', p)),
      call('PUBLISH_TRUST_STATEMENT', say('-1', p)),
    ])
    const now = (await storage.getEventsByKind(37909)).filter((event) => event.p === p)
    expect(now.map((event) => event.v)).toEqual(['-1'])
  }
})

it('a statement removed during a send does not stop the others', async () => {
  const { call, backend, clock, relay } = await live('outbox-removed')
  clock.now = 1_800_000_000_000
  const ids: string[] = []
  for (const letter of ['a', 'b', 'c']) {
    ids.push((await call('PUBLISH_TRUST_STATEMENT', say('1', letter.repeat(64)))).eventId)
    clock.now += 1_000
  }
  clock.now += 301_000
  const publish = relay.publish.bind(relay)
  relay.publish = async (url, event) => {
    if (event.id === ids[0]) await call('DELETE_OUTBOX_EVENT', { eventId: ids[1] })
    await publish(url, event)
  }
  await backend.runMaintenance()
  expect(relay.published.map((event) => event.id)).toEqual([ids[0], ids[2]])
})

async function accountOf(name: string, twitterId?: string) {
  const { account } = await accounts.generateNewAccount(name)
  await vault.addAccount(account)
  if (twitterId) await vault.setAccountXBinding(account.id, twitterId, 1)
  return account
}

it('disconnecting another X account is signed by the key of that account', async () => {
  const { call, storage } = await live('disconnect-other')
  const mine = vault.getActiveAccount()!
  await vault.setAccountXBinding(mine.id, '111', 1)
  const other = await accountOf('Other', '222')
  await vault.setActiveAccount(mine.id)
  const answer = await call('CLEAR_X_IDENTITY_SIDES', { twitterId: '222', bio: true, selfBind: true })
  expect(answer.cleared.selfBind).toBe(true)
  const claims = await storage.getEventsByKind(37911)
  expect(claims.map((event) => event.pubkey)).toEqual([other.pubkey])
})

it('an X account without a key does not take over the active key', async () => {
  const { call, secret } = await live('second-x')
  await vault.setAccountXBinding(vault.getActiveAccountId()!, '111', 1)
  const see = (twitterId: string, handle: string) =>
    call('INGEST_X_IDENTITIES', {
      observations: [{ handle, twitterId, observedAt: Date.now(), sourceOperation: 'UserByScreenName' }],
    })
  await see('111', 'first')
  await see('222', 'second')
  await call('PUBLISH_TRUST_STATEMENT', say('1', demoActorPubkey('5000')))
  for (const [twitterId, handle] of [['111', 'first'], ['222', 'second'], ['111', 'first']] as const) {
    await call('REPORT_ACTIVE_X_ACCOUNT', { account: { twitterId, handle, detectedAt: 1 } })
    await call('QUERY_TRUST', { subject: { type: 'p', value: demoActorPubkey('5000') } })
    const mine = getPublicKey(secret)
    const faces = await call('GET_X_IDENTITY_DISPLAYS_FOR_PUBKEYS', { pubkeys: [mine] })
    expect(faces[mine]?.handle).toBe('first')
    const theirs = await call('QUERY_OUTGOING_TRUST', { subject: { type: 'i', value: 'user:id:222' } })
    expect(theirs.statements).toEqual([])
  }
})

it('a statement ends at its end date while nothing else changes', async () => {
  const { call, clock } = await live('expiry')
  clock.now = 1_800_000_000_000
  const p = demoActorPubkey('5000')
  await call('PUBLISH_TRUST_STATEMENT', { ...say('1', p), expirationTime: 1_800_000_060 })
  const trust = async () => (await call('QUERY_TRUST', { subject: { type: 'p', value: p } })).resolution
  const at = vi.spyOn(Date, 'now').mockImplementation(() => clock.now!)
  try {
    expect(await trust()).toBe('trusted')
    clock.now += 120_000
    expect(await trust()).toBe('none')
  } finally {
    at.mockRestore()
  }
})

it.each(['signed in as somebody without a key', 'in Demo'])(
  'Disconnect takes the public claim back when %s',
  async (when) => {
    const { call, storage } = await live('disconnect-from-elsewhere')
    const see = (twitterId: string, handle: string) =>
      call('REPORT_ACTIVE_X_ACCOUNT', { account: { twitterId, handle, detectedAt: 1 } })
    const mine = vault.getActiveAccount()!
    await vault.setAccountXBinding(mine.id, '111', 1)
    await see('111', 'first')
    await call('PUBLISH_X_BINDING', { handle: 'first', twitterId: '111' })
    if (when === 'in Demo') await call('SET_APP_MODE', { mode: 'demo' })
    else await see('333', 'third')
    const answer = await call('CLEAR_X_IDENTITY_SIDES', { twitterId: '111', bio: true, selfBind: true })
    expect(answer.cleared.selfBind).toBe(true)
    const claims = (await storage.getEventsByKind(37911)).filter((event) => event.pubkey === mine.pubkey)
    expect(claims.map((event) => event.p)).toEqual([''])
  },
)

it('Demo keeps the network of the signed-in X user after "Delete cached data"', async () => {
  const { call, backend } = await live('cache-demo-user')
  await call('REPORT_ACTIVE_X_ACCOUNT', { account: { twitterId: '888001', handle: 'me', detectedAt: Date.now() } })
  await call('SET_APP_MODE', { mode: 'demo' })
  await backend.settleDemoGrowth()
  await call('DELETE_USER_DATA', { mode: 'cache' })
  const elon = await call('QUERY_TRUST', { subject: { type: 'i', value: 'user:id:44196397' } })
  expect(elon.resolution).toBe('trusted')
}, 60_000)

it('"Keep everything" chosen while a pull runs reads that person in full', async () => {
  const { call, relay } = await live('keep-all', { syncIntervalMinutes: 30 })
  const bob = demoActorPubkey('5000')
  await call('PUBLISH_TRUST_STATEMENT', { ...say('1', bob), delegate: true })
  let waiting = () => {}
  let sinceBob: unknown = 'not asked'
  relay.query = async (request) => {
    if (request.signal?.aborted) throw new Error('aborted')
    if (!request.filter.authors?.includes(bob) || !request.filter.kinds?.includes(37914)) return
    sinceBob = request.filter.since
    await new Promise<void>((resolve, reject) => {
      waiting = resolve
      request.signal?.addEventListener('abort', () => reject(new Error('aborted')))
    })
  }
  await call('START_WOT_SYNC')
  await expect.poll(() => sinceBob).toBeUndefined()
  sinceBob = 'not asked'
  const chosen = call('SET_SIGNER_VOLUME', { pubkey: bob, keep: 'all' })
  setTimeout(() => waiting(), 100)
  await chosen
  await expect.poll(() => sinceBob, { timeout: 3_000 }).toBeUndefined()
  waiting()
})

it('a locked vault still reads trust, but signs nothing', async () => {
  const { call, storage, settings, relay, secret } = await live('locked')
  const pubkey = getPublicKey(secret)
  const p = demoActorPubkey('5000')
  await call('PUBLISH_TRUST_STATEMENT', say('1', p))
  await chrome.storage.local.set({
    accounts: [{ id: 'mine', name: 'Mine', pubkey, type: 'generated', readOnly: false }],
    activeAccountId: 'mine',
  })
  await vault.reEncrypt('a long password')
  vault.lock()
  const again = await AttentionXBackend.create({
    repository: storage,
    settingsStore: settings,
    relay: relay as never,
  })
  const ask = (type: string, rest: object) =>
    again.handleRequest({ type, version: 1, ...rest } as never) as Promise<{ resolution: string }>
  expect((await ask('QUERY_TRUST', { subject: { type: 'p', value: p } })).resolution).toBe('trusted')
  expect(await ask('GET_VIEWER', {})).toMatchObject({ pubkey, publish: 'forbidden', readOnly: true })
  await expect(ask('PUBLISH_TRUST_STATEMENT', say('-1', p))).rejects.toThrow('Unlock')
})

it('taking trust back on the Nostr user also takes back the older trust of the X user', async () => {
  const { call, storage } = await live('take-back-both')
  const key = generateSecretKey()
  const pubkey = getPublicKey(key)
  const account = { type: 'i', value: 'user:id:424242' }
  // The X user was trusted before the key was known.
  await call('PUBLISH_TRUST_STATEMENT', { subject: account, value: '1' })
  await storage.ingestEvent({
    event: finalizeEvent(
      await buildKind37911Event({ subject: account.value, scope: 'x.com', pubkey, createdAt: 1 }),
      key,
    ),
  })
  await call('REPORT_X_BIO_CANDIDATES', {
    candidates: [{
      twitterId: '424242', handle: 'person', npubCount: 1,
      npub: nip19.npubEncode(pubkey), observedAt: Date.now(),
    }],
  })
  const see = async () => (await call('QUERY_TRUST', { subject: account })).resolution
  await call('PUBLISH_AVATAR_BIND', { twitterId: '424242', pubkey })
  await call('PUBLISH_TRUST_STATEMENT', { subject: { type: 'p', value: pubkey }, value: '-1' })
  expect(await see()).toBe('distrusted')
  await call('CANCEL_TRUST_STATEMENT', { subject: { type: 'p', value: pubkey } })
  expect(await see()).toBe('none')
  const own = await storage.getEventsByKind(37910)
  expect(own.filter((event) => event.v)).toEqual([])
})

it('taking trust back on a Nostr user leaves an impostor with that key in the bio alone', async () => {
  const { call } = await live('take-back-impostor')
  const pubkey = getPublicKey(generateSecretKey())
  const impostor = { type: 'i', value: 'user:id:666' }
  await call('PUBLISH_TRUST_STATEMENT', { subject: impostor, value: '-1' })
  await call('REPORT_X_BIO_CANDIDATES', {
    candidates: [{
      twitterId: '666', handle: 'impostor', npubCount: 1,
      npub: nip19.npubEncode(pubkey), observedAt: Date.now(),
    }],
  })
  await call('PUBLISH_TRUST_STATEMENT', { subject: { type: 'p', value: pubkey }, value: '1' })
  await call('CANCEL_TRUST_STATEMENT', { subject: { type: 'p', value: pubkey } })
  expect((await call('QUERY_TRUST', { subject: impostor })).resolution).toBe('distrusted')
})

it.each(['production', 'demo'] as const)(
  'asks no relay before Live or Demo is chosen, and after %s only in Live',
  async (choice) => {
    await giveDataConsent(1)
    const { call, relay, backend } = await live(
      `mode-question-${choice}`,
      { syncIntervalMinutes: 60 },
      mayAskRelays,
    )
    // A user from before has a key and is asked nothing.
    expect(await mayAskRelays()).toBe(true)
    await chrome.storage.local.set({ [MODE_QUESTION_KEY]: true })
    const asked: string[] = []
    relay.query = async () => void asked.push('query')
    const subscribe = relay.subscribe
    relay.subscribe = (request) => {
      asked.push('subscribe')
      return subscribe(request)
    }
    await call('START_WOT_SYNC')
    await call('SET_SYNC_STRATEGY', { strategy: 'frontier-continuous' })
    await backend.runMaintenance()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(asked).toEqual([])
    expect((await call('GET_WOT_SYNC_STATUS')).state).toBe('idle')

    await call('SET_APP_MODE', { mode: choice })
    expect(await isModeQuestionOpen()).toBe(false)
    if (choice === 'demo') {
      await new Promise((resolve) => setTimeout(resolve, 100))
      expect(asked).toEqual([])
      await call('SET_APP_MODE', { mode: 'production' })
    }
    await vi.waitFor(() => expect(asked.length).toBeGreaterThan(0))
  },
  30_000,
)
