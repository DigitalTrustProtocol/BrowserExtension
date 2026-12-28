import { finalizeEvent, generateSecretKey } from 'nostr-tools'
import { describe, expect, it } from 'vitest'
import {
  buildKind37910D,
  buildKind37910Event,
  buildKind37910Material,
  parseKind37910Event,
  validateKind37910Event,
} from './kind-37910'
import { sha256Hex } from './addressable-tags'

const secretKey = generateSecretKey()
const subject = 'user:id:11348282'

describe('kind 37910 protocol', () => {
  it('hashes avatar, scope, and context', async () => {
    expect(buildKind37910Material(subject, 'x.com')).toBe(`${subject}:x.com:`)
    expect(await buildKind37910D(subject, 'x.com')).toBe(
      'b1a4da4011db02632bcdec3f662e553c03c6888d27868d755e64fe57bbf07775',
    )
    expect(await buildKind37910D(subject, 'x.com', 'curate:information')).toBe(
      await sha256Hex(`${subject}:x.com:curate:information`),
    )
  })

  it('rejects a star scope and builds a local trust statement', async () => {
    await expect(buildKind37910D(subject, '*')).rejects.toThrow(/platform scope/i)
    const event = finalizeEvent(
      await buildKind37910Event({
        subject,
        scope: 'x.com',
        value: '1',
        context: 'curate:information',
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    const parsed = await parseKind37910Event(event)
    expect(parsed).toMatchObject({
      subject,
      scope: 'x.com',
      value: '1',
      context: 'curate:information',
      delegate: false,
      k: 'user:id',
    })
    expect(event.tags.some((tag) => tag[0] === 'delegate')).toBe(false)
  })

  it('publishes delegate only for a hop and keeps it out of d', async () => {
    const d = await buildKind37910D(subject, 'x.com', 'curate:information')
    const hop = finalizeEvent(
      await buildKind37910Event({
        subject,
        scope: 'x.com',
        value: '1',
        delegate: true,
        context: 'curate:information',
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    const endpoint = finalizeEvent(
      await buildKind37910Event({
        subject,
        scope: 'x.com',
        value: '1',
        context: 'curate:information',
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    const neutral = finalizeEvent(
      await buildKind37910Event({
        subject,
        scope: 'x.com',
        value: '0',
        delegate: true,
        context: 'curate:information',
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    expect(hop.tags).toContainEqual(['d', d])
    expect(hop.tags).toContainEqual(['delegate', '1'])
    expect(endpoint.tags.some((tag) => tag[0] === 'delegate')).toBe(false)
    expect(neutral.tags.some((tag) => tag[0] === 'delegate')).toBe(false)
    expect((await parseKind37910Event(hop)).delegate).toBe(true)
    expect((await parseKind37910Event(endpoint)).delegate).toBe(false)
    expect((await parseKind37910Event(neutral)).delegate).toBe(false)
    const duplicate = {
      ...hop,
      tags: [...hop.tags, ['delegate', '1']],
    }
    const rejected = await validateKind37910Event(duplicate, { verifyEvent: false })
    expect(rejected.valid).toBe(false)
  })

  it('clears the same slot with an empty v', async () => {
    const d = await buildKind37910D(subject, 'x.com', 'curate:information')
    const event = finalizeEvent(
      await buildKind37910Event({
        subject,
        scope: 'x.com',
        value: '',
        context: 'curate:information',
        createdAt: 1_700_000_001,
      }),
      secretKey,
    )
    expect(event.tags).toContainEqual(['d', d])
    expect(event.tags).toContainEqual(['v', ''])
    const stray = {
      ...event,
      tags: [...event.tags, ['p', '2'.repeat(64)]],
    }
    const result = await validateKind37910Event(stray, { verifyEvent: false })
    expect(result.valid).toBe(true)
  })
})
