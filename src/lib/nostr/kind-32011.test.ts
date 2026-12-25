import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools'
import { describe, expect, it } from 'vitest'
import {
  buildKind32011D,
  buildKind32011Event,
  buildKind32011Material,
  NO_BINDING_VALUE,
  parseKind32011Event,
} from './kind-32011'
import { fillEventRecordColumns } from './nip32009'

const secretKey = generateSecretKey()
const author = getPublicKey(secretKey)
const subject = 'user:id:11348282'
const other = '2'.repeat(64)

describe('kind 32011 protocol', () => {
  it('hashes avatar and scope and ignores the pubkey', async () => {
    expect(buildKind32011Material(subject, 'x.com')).toBe(`${subject}:x.com`)
    expect(await buildKind32011D(subject, 'x.com')).toBe(
      'dc5e6baf3260806f93482bf6e9e51fe1f757272f8ea5b2bdfaabcea71c995452',
    )
    const bound = await buildKind32011Event({
      subject,
      scope: 'x.com',
      pubkey: other,
      createdAt: 1,
    })
    const cleared = await buildKind32011Event({
      subject,
      scope: 'x.com',
      pubkey: '',
      createdAt: 2,
    })
    expect(bound.tags.find((tag) => tag[0] === 'd')?.[1]).toBe(
      cleared.tags.find((tag) => tag[0] === 'd')?.[1],
    )
  })

  it('marks a self-bind when p equals the author', async () => {
    const event = finalizeEvent(
      await buildKind32011Event({
        subject,
        scope: 'x.com',
        pubkey: author,
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    const parsed = await parseKind32011Event(event)
    expect(parsed.selfBind).toBe(true)
    expect(parsed.pubkey).toBe(author)

    const external = finalizeEvent(
      await buildKind32011Event({
        subject,
        scope: 'x.com',
        pubkey: other,
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    expect((await parseKind32011Event(external)).selfBind).toBe(false)
  })

  it('says "no binding" with an empty p and v -1', async () => {
    const input = { subject, scope: 'x.com', createdAt: 1_700_000_000, none: true }
    const event = finalizeEvent(
      await buildKind32011Event({ ...input, pubkey: '' }),
      secretKey,
    )
    // A reader that does not know v sees a plain unbind.
    expect(event.tags.filter((tag) => tag[0] === 'p')).toEqual([['p', '']])
    expect(event.tags).toContainEqual(['v', NO_BINDING_VALUE])
    expect(await parseKind32011Event(event)).toMatchObject({
      pubkey: '',
      none: true,
      selfBind: false,
    })
    expect(fillEventRecordColumns(event)).toMatchObject({ p: '', v: '-1' })
    await expect(
      buildKind32011Event({ ...input, pubkey: other }),
    ).rejects.toThrow('empty p')
  })

  it('clears the bind with an empty p', async () => {
    const event = finalizeEvent(
      await buildKind32011Event({
        subject,
        scope: 'x.com',
        pubkey: '',
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    const parsed = await parseKind32011Event(event)
    expect(parsed.pubkey).toBe('')
    expect(parsed.selfBind).toBe(false)
    expect(parsed.none).toBe(false)
  })
})
