import {
  finalizeEvent,
  generateSecretKey,
  type Event,
  type VerifiedEvent,
} from 'nostr-tools'
import { describe, expect, it } from 'vitest'
import {
  buildKind37909D,
  buildKind37909Event,
  buildKind37909Material,
  contextFallbackChain,
  getTrustStatementActiveStatus,
  isCanonicalTrustContext,
  parseKind37909Event,
  reduceKind37909Events,
  resolveTrustStatementContext,
  sha256Hex,
  validateKind37909Event,
  type BuildKind37909Input,
} from './kind-37909'

const secretKey = generateSecretKey()
const pubkey = '1'.repeat(64)

async function signedStatement(
  overrides: Partial<BuildKind37909Input> = {},
): Promise<VerifiedEvent> {
  return finalizeEvent(
    await buildKind37909Event({
      pubkey,
      value: '1',
      context: 'curate:information',
      createdAt: 1_700_000_000,
      ...overrides,
    }),
    secretKey,
  )
}

function withTags(event: Event, tags: string[][]): Event {
  return { ...event, tags }
}

describe('kind 37909 protocol', () => {
  it('hashes pubkey and context and ignores scope', async () => {
    expect(buildKind37909Material(pubkey)).toBe(`p:${pubkey}:`)
    expect(await buildKind37909D(pubkey)).toBe(
      'b532978ec6700050692667713a2c893fda9646caddb8675183bb632aa1d2d474',
    )
    expect(buildKind37909Material(pubkey, 'curate:information')).toBe(
      `p:${pubkey}:curate:information`,
    )
    expect(await buildKind37909D(pubkey, 'curate:information')).toBe(
      await sha256Hex(`p:${pubkey}:curate:information`),
    )
  })

  it('rejects an avatar-only event and ignores a stray i tag', async () => {
    const event = await signedStatement({ delegate: true })
    const avatarOnly = withTags(event, [
      ['d', event.tags.find((tag) => tag[0] === 'd')?.[1] ?? ''],
      ['i', 'user:id:11348282'],
      ['s', 'x.com'],
      ['v', '1'],
    ])
    const avatarResult = await validateKind37909Event(avatarOnly, {
      verifyEvent: false,
    })
    expect(avatarResult.valid).toBe(false)

    const withIgnored = withTags(event, [...event.tags, ['i', 'user:id:1'], ['s', 'x.com']])
    const parsed = await parseKind37909Event(withIgnored, { verifyEvent: false })
    expect(parsed.subject).toEqual({ type: 'p', value: pubkey })
    expect(parsed.delegate).toBe(true)
    expect(event.tags.some((tag) => tag[0] === 's')).toBe(false)
  })

  it('publishes delegate only for a hop', async () => {
    const hop = await signedStatement({ value: '1', delegate: true })
    const endpoint = await signedStatement({ value: '1' })
    const neutral = await signedStatement({ value: '0', delegate: true })
    expect(hop.tags).toContainEqual(['delegate', '1'])
    expect(endpoint.tags.some((tag) => tag[0] === 'delegate')).toBe(false)
    expect(neutral.tags.some((tag) => tag[0] === 'delegate')).toBe(false)
    expect((await parseKind37909Event(endpoint)).delegate).toBe(false)
    expect((await parseKind37909Event(neutral, { verifyEvent: true })).delegate).toBe(
      false,
    )
  })

  it('builds, signs, parses, and verifies a statement', async () => {
    const event = await signedStatement({
      value: '-1',
      context: 'curate:information',
      activationTime: 1_699_999_999,
      expirationTime: 1_700_000_001,
      content: 'Stops here.',
      extraTags: [['source', 'manual']],
    })
    const parsed = await parseKind37909Event(event)
    expect(parsed).toMatchObject({
      pubkey,
      value: '-1',
      context: 'curate:information',
      delegate: false,
      activationTime: 1_699_999_999,
      expirationTime: 1_700_000_001,
    })
    expect(event.tags).toContainEqual(['source', 'manual'])
    expect(event.tags).toContainEqual(['c', 'curate:information'])
  })

  it('treats a missing and an empty c tag as the general slot', async () => {
    const withoutContext = await signedStatement({ context: undefined })
    const emptyContext = finalizeEvent(
      {
        ...(await buildKind37909Event({
          pubkey,
          value: '1',
          createdAt: 1_700_000_001,
        })),
        tags: [
          ['d', await buildKind37909D(pubkey)],
          ['p', pubkey],
          ['v', '1'],
          ['c', ''],
        ],
      },
      secretKey,
    )
    await expect(parseKind37909Event(withoutContext)).resolves.toMatchObject({
      context: '',
    })
    await expect(parseKind37909Event(emptyContext)).resolves.toMatchObject({
      context: '',
    })
  })

  it('walks context parents down to the empty statement', () => {
    expect(isCanonicalTrustContext('curate:information')).toBe(true)
    expect(contextFallbackChain('curate:information')).toEqual([
      'curate:information',
      'curate',
      '',
    ])
  })

  it('rejects a bad value, a second c tag, a bad window, and a mismatched d', async () => {
    const valid = await signedStatement()
    const fixtures: Event[] = [
      withTags(
        valid,
        valid.tags.map((tag) => (tag[0] === 'v' ? ['v', '2'] : tag)),
      ),
      withTags(valid, [...valid.tags, ['c', 'curate']]),
      withTags(valid, [...valid.tags, ['x', '20'], ['y', '10']]),
      withTags(
        valid,
        valid.tags.map((tag) => (tag[0] === 'd' ? ['d', '0'.repeat(64)] : tag)),
      ),
    ]
    for (const fixture of fixtures) {
      const result = await validateKind37909Event(fixture, { verifyEvent: false })
      expect(result.valid).toBe(false)
    }
  })

  it('keeps labels and delegate out of d', async () => {
    const d = await buildKind37909D(pubkey, 'curate:information')
    const neutral = await signedStatement({
      value: '0',
      labels: ['reviewer', 'reviewer'],
    })
    const deleted = await signedStatement({ value: '' })
    expect(neutral.tags).toContainEqual(['d', d])
    expect(neutral.tags).toContainEqual(['l', 'reviewer'])
    expect(neutral.tags.filter((tag) => tag[0] === 'l')).toHaveLength(1)
    expect(deleted.tags).toContainEqual(['v', ''])
    expect(deleted.tags).toContainEqual(['d', d])
  })

  it('reports active windows and treats empty v as deleted', async () => {
    const active = await parseKind37909Event(
      await signedStatement({ activationTime: 10, expirationTime: 20 }),
    )
    expect(getTrustStatementActiveStatus(active, 9)).toBe('not_yet_active')
    expect(getTrustStatementActiveStatus(active, 10)).toBe('active')
    expect(getTrustStatementActiveStatus(active, 21)).toBe('expired')
    const deleted = await parseKind37909Event(await signedStatement({ value: '' }))
    expect(getTrustStatementActiveStatus(deleted, 10)).toBe('cancelled')
  })

  it('resolves the nearest occupied parent and skips a delete', async () => {
    const general = await parseKind37909Event(
      await signedStatement({ context: undefined, createdAt: 1 }),
    )
    const curate = await parseKind37909Event(
      await signedStatement({ context: 'curate', createdAt: 2 }),
    )
    const deleted = await parseKind37909Event(
      await signedStatement({
        context: 'curate:information',
        value: '',
        createdAt: 3,
      }),
    )
    expect(
      resolveTrustStatementContext([general, curate, deleted], 'curate:information'),
    ).toBe(curate)
    expect(resolveTrustStatementContext([general], 'curate:information')).toBe(general)
  })

  it('keeps the newest event, then the lower id', async () => {
    const older = await signedStatement({ value: '-1', createdAt: 10 })
    const newestA = await signedStatement({ value: '1', createdAt: 11, content: 'a' })
    const newestB = await signedStatement({ value: '0', createdAt: 11, content: 'b' })
    const expected = [newestA, newestB].sort((left, right) =>
      left.id.localeCompare(right.id),
    )[0]
    const reduced = await reduceKind37909Events([
      expected === newestA ? newestB : newestA,
      older,
      expected,
    ])
    expect(reduced.rejected).toEqual([])
    expect(reduced.statements[0]?.event.id).toBe(expected.id)
  })
})
