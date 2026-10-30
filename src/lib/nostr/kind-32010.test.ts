import { finalizeEvent, generateSecretKey } from 'nostr-tools'
import { describe, expect, it } from 'vitest'
import {
  buildKind32010D,
  buildKind32010Event,
  buildKind32010Material,
  parseKind32010Event,
  validateKind32010Event,
} from './kind-32010'
import { sha256Hex } from './addressable-tags'

const secretKey = generateSecretKey()
const subject = 'user:id:11348282'

describe('kind 32010 protocol', () => {
  it('hashes avatar, scope, and context', async () => {
    expect(buildKind32010Material(subject, 'x.com')).toBe(`${subject}:x.com:`)
    expect(await buildKind32010D(subject, 'x.com')).toBe(
      'b1a4da4011db02632bcdec3f662e553c03c6888d27868d755e64fe57bbf07775',
    )
    expect(await buildKind32010D(subject, 'x.com', 'curate:information')).toBe(
      await sha256Hex(`${subject}:x.com:curate:information`),
    )
  })

  it('rejects a star scope and builds a local trust statement', async () => {
    await expect(buildKind32010D(subject, '*')).rejects.toThrow(/platform scope/i)
    const event = finalizeEvent(
      await buildKind32010Event({
        subject,
        scope: 'x.com',
        value: '1',
        context: 'curate:information',
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    const parsed = await parseKind32010Event(event)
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
    const d = await buildKind32010D(subject, 'x.com', 'curate:information')
    const hop = finalizeEvent(
      await buildKind32010Event({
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
      await buildKind32010Event({
        subject,
        scope: 'x.com',
        value: '1',
        context: 'curate:information',
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    const neutral = finalizeEvent(
      await buildKind32010Event({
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
    expect((await parseKind32010Event(hop)).delegate).toBe(true)
    expect((await parseKind32010Event(endpoint)).delegate).toBe(false)
    expect((await parseKind32010Event(neutral)).delegate).toBe(false)
    const duplicate = {
      ...hop,
      tags: [...hop.tags, ['delegate', '1']],
    }
    const rejected = await validateKind32010Event(duplicate, { verifyEvent: false })
    expect(rejected.valid).toBe(false)
  })

  it('clears the same slot with an empty v', async () => {
    const d = await buildKind32010D(subject, 'x.com', 'curate:information')
    const event = finalizeEvent(
      await buildKind32010Event({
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
    const result = await validateKind32010Event(stray, { verifyEvent: false })
    expect(result.valid).toBe(true)
  })
})
