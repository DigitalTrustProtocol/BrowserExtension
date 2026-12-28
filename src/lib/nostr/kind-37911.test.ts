import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools'
import { describe, expect, it } from 'vitest'
import {
  buildKind37911D,
  buildKind37911Event,
  buildKind37911Material,
  parseKind37911Event,
  validateKind37911Event,
} from './kind-37911'
import { fillEventRecordColumns } from './nip37909'

const secretKey = generateSecretKey()
const author = getPublicKey(secretKey)
const subject = 'user:id:11348282'
const other = '2'.repeat(64)

describe('kind 37911 protocol', () => {
  it('hashes avatar and scope and ignores the pubkey', async () => {
    expect(buildKind37911Material(subject, 'x.com')).toBe(`${subject}:x.com`)
    expect(await buildKind37911D(subject, 'x.com')).toBe(
      'dc5e6baf3260806f93482bf6e9e51fe1f757272f8ea5b2bdfaabcea71c995452',
    )
    const bound = await buildKind37911Event({
      subject,
      scope: 'x.com',
      pubkey: other,
      createdAt: 1,
    })
    const cleared = await buildKind37911Event({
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
      await buildKind37911Event({
        subject,
        scope: 'x.com',
        pubkey: author,
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    const parsed = await parseKind37911Event(event)
    expect(parsed.selfBind).toBe(true)
    expect(parsed.pubkey).toBe(author)

    const external = finalizeEvent(
      await buildKind37911Event({
        subject,
        scope: 'x.com',
        pubkey: other,
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    expect((await parseKind37911Event(external)).selfBind).toBe(false)
  })

  it('names the pubkey with v 1', async () => {
    const event = finalizeEvent(
      await buildKind37911Event({
        subject,
        scope: 'x.com',
        pubkey: other,
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    expect(event.tags.slice(1)).toEqual([
      ['i', subject],
      ['s', 'x.com'],
      ['p', other],
      ['v', '1'],
    ])
    expect(fillEventRecordColumns(event)).toMatchObject({ p: other, v: '1' })
  })

  it('says "no binding" with v 0 and no p', async () => {
    const input = { subject, scope: 'x.com', createdAt: 1_700_000_000, none: true }
    const event = finalizeEvent(
      await buildKind37911Event({ ...input, pubkey: '' }),
      secretKey,
    )
    // Many relays refuse a p tag that is not a key, so there is none.
    expect(event.tags.filter((tag) => tag[0] === 'p')).toEqual([])
    expect(event.tags).toContainEqual(['v', '0'])
    expect(await parseKind37911Event(event)).toMatchObject({
      pubkey: '',
      none: true,
      selfBind: false,
    })
    expect(fillEventRecordColumns(event)).toMatchObject({ p: '', v: '0' })
    await expect(
      buildKind37911Event({ ...input, pubkey: other }),
    ).rejects.toThrow('has no p')
  })

  it('takes the statement back with an empty v and no p', async () => {
    const event = finalizeEvent(
      await buildKind37911Event({
        subject,
        scope: 'x.com',
        pubkey: '',
        createdAt: 1_700_000_000,
      }),
      secretKey,
    )
    const parsed = await parseKind37911Event(event)
    expect(parsed.pubkey).toBe('')
    expect(parsed.selfBind).toBe(false)
    expect(parsed.none).toBe(false)
    expect(event.tags.filter((tag) => tag[0] === 'p')).toEqual([])
    expect(event.tags).toContainEqual(['v', ''])
    expect(fillEventRecordColumns(event)).toMatchObject({ p: '', v: '' })
  })

  it('reads p only with v 1, and refuses every other value', async () => {
    const d = await buildKind37911D(subject, 'x.com')
    const read = async (...tags: string[][]) => {
      const event = finalizeEvent(
        {
          kind: 37911,
          created_at: 1,
          content: '',
          tags: [['d', d], ['i', subject], ['s', 'x.com'], ...tags],
        },
        secretKey,
      )
      const result = await validateKind37911Event(event)
      return result.valid
        ? { value: result.statement.value, pubkey: result.statement.pubkey }
        : 'invalid'
    }
    expect(await read(['v', '1'], ['p', other])).toEqual({ value: '1', pubkey: other })
    for (const value of ['0', '']) {
      for (const p of [[], [['p', other]], [['p', '']], [['p', other], ['p', author]]]) {
        expect(await read(['v', value], ...p)).toEqual({ value, pubkey: '' })
      }
    }
    expect(await read(['p', other])).toBe('invalid')
    expect(await read(['v', '1'])).toBe('invalid')
    expect(await read(['v', '1'], ['p', ''])).toBe('invalid')
    expect(await read(['v', '1'], ['p', other], ['p', author])).toBe('invalid')
    expect(await read(['v', '1'], ['v', '0'], ['p', other])).toBe('invalid')
    // Reserved: "this avatar is not that pubkey".
    expect(await read(['v', '-1'], ['p', other])).toBe('invalid')
  })
})
