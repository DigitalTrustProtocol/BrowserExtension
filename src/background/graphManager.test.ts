import 'fake-indexeddb/auto'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRuntimeContext } from './runtimeContext'
import { npubFromPubkey } from '../identity/x-identity-row'
import { demoActorPubkey } from '../shared/demo-actor-key.ts'
import { buildKind37909Event } from '../lib/nostr/kind-37909'
import { buildKind37910Event } from '../lib/nostr/kind-37910'
import { buildKind37914Event } from '../lib/nostr/kind-37914'
import {
  AttentionXRepository,
  deleteAttentionXDatabase,
} from '../storage'
import { resetChromeStorage } from './test-chrome-mock'

const names: string[] = []
let sequence = 0

afterEach(async () => {
  for (const name of names.splice(0)) {
    await deleteAttentionXDatabase(name)
  }
  resetChromeStorage()
})

async function openRepo(): Promise<AttentionXRepository> {
  const name = `attentionx-gm-${sequence++}`
  names.push(name)
  return AttentionXRepository.open({ name })
}

describe('GraphManager load', () => {
  it('loads live 37909, skips demo, and does not walk 37914 as hops', async () => {
    const repository = await openRepo()
    const liveKey = generateSecretKey()
    const livePubkey = getPublicKey(liveKey)
    const liveTarget = getPublicKey(generateSecretKey())
    const demoKey = generateSecretKey()
    const demoPubkey = getPublicKey(demoKey)
    const demoTarget = getPublicKey(generateSecretKey())
    const raterKey = generateSecretKey()

    const live = finalizeEvent(
      await buildKind37909Event({
        pubkey: liveTarget,
        value: '1',
        delegate: true,
        context: 'rate:information',
        content: '',
        createdAt: 10,
      }),
      liveKey,
    )
    const demo = finalizeEvent(
      await buildKind37909Event({
        pubkey: demoTarget,
        value: '1',
        delegate: true,
        context: 'rate:information',
        content: '',
        createdAt: 11,
      }),
      demoKey,
    )
    const rating = finalizeEvent(
      await buildKind37914Event({
        subject: { type: 'i', value: 'post:id:9' },
        score: '80',
        context: '',
        scopes: ['x.com'],
        k: 'post:id',
        content: '',
        createdAt: 12,
      }),
      raterKey,
    )

    await repository.ingestEvent({ event: live })
    await repository.ingestEvent({ event: demo, state: 'demo' })
    await repository.ingestEvent({ event: rating })

    const ctx = createRuntimeContext({
      repository,
      appMode: 'production',
    })
    await ctx.graphManager.load()

    const liveHit = ctx.graphManager.query({
      rootPubkey: livePubkey,
      subject: { type: 'p', value: liveTarget },
      context: 'rate:information',
      now: 20,
    })
    expect(liveHit.resolution).toBe('trusted')

    const demoMiss = ctx.graphManager.query({
      rootPubkey: demoPubkey,
      subject: { type: 'p', value: demoTarget },
      context: 'rate:information',
      now: 20,
    })
    expect(demoMiss.resolution).toBe('none')

    const ratingTrust = ctx.graphManager.query({
      rootPubkey: getPublicKey(raterKey),
      subject: { type: 'i', value: 'post:id:9' },
      context: '',
      now: 20,
    })
    expect(ratingTrust.resolution).toBe('none')
    expect(ctx.graphManager.listClaims()).toHaveLength(1)

    ctx.appMode = 'server'
    await ctx.graphManager.load()
    expect(ctx.graphManager.listStatements()).toHaveLength(0)
    expect(ctx.graphManager.listClaims()).toHaveLength(0)
    expect(await repository.getEvent(live.id)).toBeDefined()

    ctx.appMode = 'demo'
    await ctx.graphManager.load()
    const demoHit = ctx.graphManager.query({
      rootPubkey: demoPubkey,
      subject: { type: 'p', value: demoTarget },
      context: 'rate:information',
      now: 20,
    })
    expect(demoHit.resolution).toBe('trusted')
    expect(
      ctx.graphManager.query({
        rootPubkey: livePubkey,
        subject: { type: 'p', value: liveTarget },
        context: 'rate:information',
        now: 20,
      }).resolution,
    ).toBe('none')

    repository.close()
  })

  it('loads avatar and post chrome and streams identityLink without aliasing', async () => {
    const repository = await openRepo()
    const key = generateSecretKey()
    const pubkey = getPublicKey(key)
    const npub = npubFromPubkey(pubkey)
    expect(npub).toBeTruthy()
    await repository.putAvatar({
      twitterId: '16224',
      handle: 'neve',
      displayName: 'Neve',
      identityLink: pubkey.toLowerCase(),
      identityLinkAt: 1,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    await repository.upsertPostChrome(
      { postId: '9', headline: 'hello', authorHandle: 'neve' },
      1,
    )
    const ctx = createRuntimeContext({
      repository,
      appMode: 'production',
    })
    await ctx.graphManager.load()
    expect(ctx.graphManager.identityDisplay('16224')).toMatchObject({
      twitterId: '16224',
      handle: 'neve',
      displayName: 'Neve',
      identityLink: pubkey.toLowerCase(),
    })
    expect(ctx.graphManager.postDisplay('9')).toMatchObject({
      headline: 'hello',
      authorHandle: 'neve',
    })
    expect(ctx.graphManager.pubkeyForTwitterId('16224')).toBeUndefined()
    repository.close()
  })
})

describe('GraphManager incomingRecords', () => {
  it('returns post trust without c, identity trust, and ratings per subject', async () => {
    const repository = await openRepo()
    const trusterKey = generateSecretKey()
    const raterKey = generateSecretKey()
    const postTrust = finalizeEvent(
      await buildKind37914Event({
        subject: { type: 'i', value: 'post:id:9' },
        score: '80',
        context: '',
        scopes: ['x.com'],
        content: '',
        createdAt: 10,
      }),
      trusterKey,
    )
    const rating = finalizeEvent(
      await buildKind37914Event({
        subject: { type: 'i', value: 'post:id:9' },
        score: '80',
        context: '',
        scopes: ['x.com'],
        k: 'post:id',
        content: '',
        createdAt: 11,
      }),
      raterKey,
    )
    const userTrust = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:100',
        scope: 'x.com',
        value: '0',
        context: 'rate:information',
        content: '',
        createdAt: 12,
      }),
      trusterKey,
    )
    for (const event of [postTrust, rating, userTrust]) {
      await repository.ingestEvent({ event })
    }
    const ctx = createRuntimeContext({ repository, appMode: 'production' })
    await ctx.graphManager.load()

    expect(
      ctx.graphManager
        .incomingRecords(['post:id:9'])
        .map((record) => record.id)
        .sort(),
    ).toEqual([postTrust.id, rating.id].sort())
    expect(
      ctx.graphManager.incomingRecords(['user:id:100']).map((r) => r.id),
    ).toEqual([userTrust.id])
    expect(ctx.graphManager.incomingRecords(['post:id:404'])).toEqual([])
    repository.close()
  })

  it('keeps a bound user:id apart from follows aimed at its pubkey', async () => {
    const repository = await openRepo()
    const boundKey = generateSecretKey()
    const boundPubkey = getPublicKey(boundKey)
    const trusterKey = generateSecretKey()
    await repository.putAvatar({
      twitterId: '100',
      handle: 'bound',
      identityLink: boundPubkey.toLowerCase(),
      identityLinkAt: 1,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    const aboutXUser = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:100',
        scope: 'x.com',
        value: '1',
        context: 'rate:information',
        content: '',
        createdAt: 10,
      }),
      trusterKey,
    )
    const follow = finalizeEvent(
      await buildKind37909Event({
        pubkey: boundPubkey,
        value: '1',
        delegate: true,
        context: 'rate:information',
        content: '',
        createdAt: 11,
      }),
      trusterKey,
    )
    await repository.ingestEvent({ event: aboutXUser })
    await repository.ingestEvent({ event: follow })
    const ctx = createRuntimeContext({ repository, appMode: 'production' })
    await ctx.graphManager.load()
    expect(ctx.graphManager.pubkeyForTwitterId('100')).toBeUndefined()
    ctx.graphManager.bindTwitterIdentity('100', boundPubkey)
    expect(ctx.graphManager.pubkeyForTwitterId('100')).toBe(boundPubkey.toLowerCase())

    expect(
      ctx.graphManager.incomingRecords(['user:id:100']).map((r) => r.id),
    ).toEqual([aboutXUser.id])
    expect(
      ctx.graphManager.incomingRecords([boundPubkey]).map((r) => r.id),
    ).toEqual([follow.id])
    repository.close()
  })
})

describe('GraphManager applyRecord', () => {
  it('applies ingest without a Dexie rescan and unapplies Delete', async () => {
    const repository = await openRepo()
    const key = generateSecretKey()
    const pubkey = getPublicKey(key)
    const trust = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:100',
        scope: 'x.com',
        value: '1',
        context: 'rate:information',
        content: '',
        createdAt: 10,
      }),
      key,
    )
    const tombstone = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:100',
        scope: 'x.com',
        value: '',
        context: 'rate:information',
        content: '',
        createdAt: 11,
      }),
      key,
    )
    const rating = finalizeEvent(
      await buildKind37914Event({
        subject: { type: 'i', value: 'post:id:9' },
        score: '80',
        context: '',
        scopes: ['x.com'],
        k: 'post:id',
        content: '',
        createdAt: 12,
      }),
      key,
    )

    const ctx = createRuntimeContext({
      repository,
      appMode: 'production',
    })
    await ctx.graphManager.load()
    const iterate = vi.spyOn(repository, 'iterateEvents')
    const versionAfterLoad = ctx.graphManager.graphVersion

    const storedTrust = await repository.ingestEvent({ event: trust })
    expect(ctx.graphManager.applyRecord(storedTrust)).toBe(true)
    expect(ctx.graphManager.graphVersion).toBe(versionAfterLoad + 1)
    expect(iterate).not.toHaveBeenCalled()
    expect(
      ctx.graph
        .in('user:id:100', {
          kind: 37910,
          context: 'rate:information',
          now: 20,
        })
        .some((row) => row.edge.value === 1),
    ).toBe(true)

    const storedRating = await repository.ingestEvent({ event: rating })
    expect(ctx.graphManager.applyRecord(storedRating)).toBe(true)
    expect(ctx.graphManager.listClaims()).toHaveLength(1)
    expect(iterate).not.toHaveBeenCalled()

    const storedDelete = await repository.ingestEvent({ event: tombstone })
    expect(ctx.graphManager.applyRecord(storedDelete)).toBe(true)
    expect(
      ctx.graphManager.query({
        rootPubkey: pubkey,
        subject: { type: 'i', value: 'user:id:100' },
        now: 20,
      }).resolution,
    ).toBe('none')
    const deleted = ctx.graph.edgesList.find(
      (row) => row?.i === 'user:id:100',
    )
    expect(deleted?.v).toBe('')
    expect(deleted?.id).toBe(storedDelete.id)

    iterate.mockRestore()
    repository.close()
  })

  it('keeps leftover native p-trust on the heap when applying user:id distrust', async () => {
    const repository = await openRepo()
    const rootKey = generateSecretKey()
    const rootPubkey = getPublicKey(rootKey)
    const neveKey = generateSecretKey()
    const nevePubkey = getPublicKey(neveKey)

    const nativeP = finalizeEvent(
      await buildKind37909Event({
        pubkey: nevePubkey,
        value: '1',
        delegate: true,
        context: 'rate:information',
        content: '',
        createdAt: 10,
      }),
      rootKey,
    )
    const distrust = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:16224',
        scope: 'x.com',
        value: '-1',
        context: 'rate:information',
        content: '',
        createdAt: 11,
      }),
      rootKey,
    )

    const ctx = createRuntimeContext({
      repository,
      appMode: 'production',
    })
    await ctx.graphManager.load()

    ctx.graphManager.applyRecord(await repository.ingestEvent({ event: nativeP }))
    ctx.graphManager.applyRecord(
      await repository.ingestEvent({ event: distrust }),
    )

    expect(
      ctx.graphManager
        .listStatements()
        .some(
          (row) =>
            row.p === nevePubkey.toLowerCase() &&
            row.v === '1',
        ),
    ).toBe(true)
    expect(
      ctx.graphManager.query({
        rootPubkey: rootPubkey,
        subject: { type: 'p', value: nevePubkey },
        context: 'rate:information',
        now: 20,
      }).resolution,
    ).toBe('trusted')
    expect(
      ctx.graph.edgesList.some(
        (row) =>
          row?.i === 'user:id:16224' &&
          row.kind === 37910 &&
          row.v === '-1',
      ),
    ).toBe(true)
    expect(
      ctx.graphManager.query({
        rootPubkey: rootPubkey,
        subject: { type: 'i', value: 'user:id:16224' },
        now: 20,
      }).resolution,
    ).toBe('distrusted')

    repository.close()
  })
})

describe('GraphManager person bind (one heap index)', () => {
  it('holds unbound user:id as i, then rewrites Node.id in place when bound', async () => {
    const repository = await openRepo()
    const rootKey = generateSecretKey()
    const subjectKey = generateSecretKey()
    const subjectPubkey = getPublicKey(subjectKey)
    const trust = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:100',
        scope: 'x.com',
        value: '1',
        context: 'rate:information',
        content: '',
        createdAt: 10,
      }),
      rootKey,
    )
    const ctx = createRuntimeContext({
      repository,
      appMode: 'production',
    })
    await ctx.graphManager.load()
    expect(ctx.graphManager.pubkeyForTwitterId('100')).toBeUndefined()

    expect(
      ctx.graphManager.applyRecord(await repository.ingestEvent({ event: trust })),
    ).toBe(true)
    const before = ctx.graph.getNode('user:id:100')
    expect(before?.type).toBe('i')
    expect(before?.id).toBe('user:id:100')
    const index = before!.index

    ctx.graphManager.bindTwitterIdentity('100', subjectPubkey)
    const after = ctx.graph.getNode('user:id:100')
    expect(after?.index).toBe(index)
    expect(after?.type).toBe('p')
    expect(after?.id).toBe(subjectPubkey.toLowerCase())
    expect(ctx.graph.getNode(subjectPubkey)?.index).toBe(index)

    repository.close()
  })

  it('does not alias an avatar whose identityLink is empty', async () => {
    const repository = await openRepo()
    await repository.putAvatar({
      twitterId: '100',
      handle: 'nobody',
      identityLink: '',
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    const ctx = createRuntimeContext({
      repository,
      appMode: 'production',
    })
    await ctx.graphManager.load()
    expect(ctx.graphManager.pubkeyForTwitterId('100')).toBeUndefined()
    repository.close()
  })

  it('in demo streams the bio link and does not alias the avatar', async () => {
    const repository = await openRepo()
    const bioKey = generateSecretKey()
    const bioPubkey = getPublicKey(bioKey)
    await repository.putAvatar({
      twitterId: '44196397',
      handle: 'elonmusk',
      identityLink: bioPubkey.toLowerCase(),
      identityLinkAt: 1,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    const ctx = createRuntimeContext({
      repository,
      appMode: 'demo',
    })
    await ctx.graphManager.load()
    expect(ctx.graphManager.pubkeyForTwitterId('44196397')).toBeUndefined()
    expect(ctx.graph.identityLinks.get('user:id:44196397')).toBe(
      bioPubkey.toLowerCase(),
    )
    expect(ctx.graphManager.identityDisplay('44196397')).toMatchObject({
      identityLink: bioPubkey.toLowerCase(),
      nostrConfirmed: true,
    })
    repository.close()
  })

  it('in demo streams an empty identity link and does not alias the avatar', async () => {
    const repository = await openRepo()
    await repository.putAvatar({
      twitterId: '42',
      handle: 'alice',
      identityLink: '',
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    const ctx = createRuntimeContext({
      repository,
      appMode: 'demo',
      demoRootTwitterId: '42',
    })
    await ctx.graphManager.load()
    expect(ctx.graphManager.pubkeyForTwitterId('42')).toBeUndefined()
    expect(ctx.graph.identityLinks.has('user:id:42')).toBe(false)
    expect(ctx.graphManager.identityDisplay('42')?.identityLink).toBeUndefined()
    expect(ctx.graphManager.identityDisplay('42')?.nostrConfirmed).toBeUndefined()
    repository.close()
  })

  it('in production does not bind a stored identity link', async () => {
    const repository = await openRepo()
    await repository.putAvatar({
      twitterId: '100',
      handle: 'nobody',
      identityLink: demoActorPubkey('100'),
      identityLinkAt: 1,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    })
    const ctx = createRuntimeContext({
      repository,
      appMode: 'production',
    })
    await ctx.graphManager.load()
    expect(ctx.graphManager.identityDisplay('100')?.identityLink).toBe(
      demoActorPubkey('100'),
    )
    expect(ctx.graph.identityLinks.get('user:id:100')).toBe(demoActorPubkey('100'))
    expect(ctx.graphManager.pubkeyForTwitterId('100')).toBeUndefined()
    repository.close()
  })

  it('raises graphVersion for a changed bio link or alias, not for the same one', async () => {
    const repository = await openRepo()
    const ctx = createRuntimeContext({ repository, appMode: 'production' })
    const { graphManager } = ctx
    await graphManager.load()
    const row = {
      twitterId: '100',
      handle: 'nobody',
      identityLink: demoActorPubkey('100'),
      identityLinkAt: 1,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    }
    const steps: Array<[() => void, number]> = [
      [() => graphManager.putIdentityChrome(row), 1],
      [() => graphManager.putIdentityChrome({ ...row, identityLinkAt: 2, lastSeen: 2 }), 0],
      [() => graphManager.putIdentityChrome({ ...row, identityLink: '' }), 1],
      [() => graphManager.putIdentityChrome({ ...row, identityLink: '' }), 0],
      [() => graphManager.bindTwitterIdentity('100', demoActorPubkey('1')), 1],
      [() => graphManager.bindTwitterIdentity('100', demoActorPubkey('1')), 0],
    ]
    for (const [step, raised] of steps) {
      const before = graphManager.graphVersion
      step()
      expect(graphManager.graphVersion - before).toBe(raised)
    }
    repository.close()
  })

  it('lists for one of two linked accounts only its own incoming trust', async () => {
    const repository = await openRepo()
    const ctx = createRuntimeContext({ repository, appMode: 'production' })
    await ctx.graphManager.load()
    const friend = generateSecretKey()
    for (const [twitterId, value] of [['1', '1'], ['2', '-1']] as const) {
      const event = finalizeEvent(
        await buildKind37910Event({
          subject: `user:id:${twitterId}`,
          scope: 'x.com',
          value,
          context: 'rate:information',
          createdAt: 10,
        }),
        friend,
      )
      ctx.graphManager.applyRecord(await repository.ingestEvent({ event }))
      ctx.graphManager.bindTwitterIdentity(twitterId, demoActorPubkey('1'))
    }
    const listed = ctx.graphManager.incomingUserRecords({ twitterId: '2', pubkeyHexes: new Set() })
    expect(listed.map((record) => record.i)).toEqual(['user:id:2'])
    repository.close()
  })

  it('aliases operator user:id onto the existing vault p index', async () => {
    const repository = await openRepo()
    const rootKey = generateSecretKey()
    const rootPubkey = getPublicKey(rootKey)
    const hop = finalizeEvent(
      await buildKind37910Event({
        subject: 'user:id:999',
        scope: 'x.com',
        value: '1',
        context: 'rate:information',
        content: '',
        createdAt: 10,
      }),
      rootKey,
    )
    const ctx = createRuntimeContext({
      repository,
      appMode: 'production',
    })
    await ctx.graphManager.load()
    ctx.graphManager.applyRecord(await repository.ingestEvent({ event: hop }))
    const rootIndex = ctx.graph.getNode(rootPubkey)?.index
    expect(rootIndex).toBeDefined()

    ctx.graphManager.bindTwitterIdentity('555', rootPubkey)
    expect(ctx.graph.getNode('user:id:555')?.index).toBe(rootIndex)
    expect(ctx.graph.getNode(rootPubkey)?.index).toBe(rootIndex)

    repository.close()
  })

  it('expands positive children through verified X-to-Nostr aliases', async () => {
    const repository = await openRepo()
    const rootKey = generateSecretKey()
    const rootPubkey = getPublicKey(rootKey)
    const boundKey = generateSecretKey()
    const boundPubkey = getPublicKey(boundKey)
    const hop = finalizeEvent(
      await buildKind37909Event({
        pubkey: boundPubkey,
        value: '1',
        delegate: true,
        context: 'rate:information',
        content: '',
        createdAt: 10,
      }),
      rootKey,
    )
    const ctx = createRuntimeContext({
      repository,
      appMode: 'production',
    })
    await ctx.graphManager.load()
    ctx.graphManager.applyRecord(await repository.ingestEvent({ event: hop }))
    ctx.graphManager.bindTwitterIdentity('777', boundPubkey)

    expect(
      ctx.graphManager.trustNetwork(
        [rootPubkey],
        { maxDepth: 1, maxTotalAuthors: 10, maxEvents: 10 },
        20,
      ),
    ).toMatchObject({
      levels: [[rootPubkey], [boundPubkey]],
      claims: 1,
      peopleFound: 1,
      reasons: [],
    })
    expect(ctx.graphManager.referencedTwitterIds()).toContain('777')
    repository.close()
  })
})
