import { finalizeEvent, generateSecretKey } from 'nostr-tools'
import { describe, expect, it } from 'vitest'
import { isXAccountStatement, isXRatingStatement } from '../../shared/x-identity'
import { buildKind37909Event, validateKind37909Event } from './kind-37909'
import { buildKind37910Event, validateKind37910Event } from './kind-37910'
import { buildKind37911Event, validateKind37911Event } from './kind-37911'
import { buildKind37914Event, validateKind37914Event } from './kind-37914'
import { fillEventRecordColumns } from './nip37909'
import { getXSubjectValidationError } from './x-domain'

const secret = generateSecretKey()
const KEY = 'a1'.repeat(32)
const OTHER = 'b2'.repeat(32)
const NASA = 'user:id:11348282'
const CHANNEL = 'user:id:UC_x5XG1OV2P6uZZ5FSM9Ttw'
const at = 1_700_000_000

type Template = Awaited<ReturnType<typeof buildKind37909Event>>
const sign = (template: Template, change = (tags: string[][]) => tags) =>
  finalizeEvent({ ...template, tags: change(template.tags.map((tag) => [...tag])) }, secret)
/** Every tag gets a value that no reader knows. */
const longer = (tags: string[][]) => tags.map((tag) => [...tag, 'later'])
const plus = (...extra: string[][]) => (tags: string[][]) => [...tags, ...extra]
const swap = (name: string, ...next: string[][]) => (tags: string[][]) =>
  tags.flatMap((tag) => (tag[0] === name ? next : [tag]))

const key = await buildKind37909Event({
  pubkey: KEY, value: '1', context: 'rate:information', delegate: true, createdAt: at,
})
const account = await buildKind37910Event({
  subject: NASA, scope: 'x.com', value: '-1', context: 'rate:information', createdAt: at,
})
const binding = await buildKind37911Event({
  subject: NASA, scope: 'x.com', pubkey: KEY, createdAt: at,
})
const rate = (value: string, scope: string) =>
  buildKind37914Event({ subject: { type: 'i', value }, score: '80', scopes: [scope], createdAt: at })
const rating = await rate('post:id:1', 'x.com')

const statements = [
  ['37909', key, validateKind37909Event],
  ['37910', account, validateKind37910Event],
  ['37911', binding, validateKind37911Event],
  ['37914', rating, validateKind37914Event],
] as const

describe('a statement is open: required tags make it valid, the rest is ignored', () => {
  it.each(statements)('kind %s ignores extra values and unknown tags', async (_kind, template, validate) => {
    const plain = fillEventRecordColumns(sign(template))
    for (const change of [longer, plus(['future', 'x'], ['l'], ['l', 'NOT a label'])]) {
      const event = sign(template, change)
      expect(await validate(event)).toMatchObject({ valid: true })
      expect(fillEventRecordColumns(event)).toEqual(plain)
    }
  })

  it.each(statements)('kind %s still needs a d that matches', async (_kind, template, validate) => {
    const event = sign(template, swap('d', ['d', 'c'.repeat(64)]))
    expect((await validate(event)).valid).toBe(false)
  })

  it('keeps the first subject when a second one adds information', async () => {
    const trust = sign(key, plus(['p', OTHER], ['i', NASA], ['s', 'x.com']))
    expect(await validateKind37909Event(trust)).toMatchObject({ statement: { pubkey: KEY } })
    expect(fillEventRecordColumns(trust).p).toBe(KEY)

    const post = sign(rating, plus(['i', NASA], ['p', KEY]))
    expect(await validateKind37914Event(post)).toMatchObject({
      statement: { subject: { type: 'i', value: 'post:id:1' } },
    })
    expect(fillEventRecordColumns(post).i).toBe('post:id:1')
  })

  it('does not let extra information take the place of the subject', async () => {
    const post = sign(rating, (tags) => [['i', NASA], ...tags])
    expect((await validateKind37914Event(post)).valid).toBe(false)
  })

  it('rejects two values where only one can count', async () => {
    expect((await validateKind37909Event(sign(key, plus(['v', '-1'])))).valid).toBe(false)
    expect((await validateKind37911Event(sign(binding, plus(['p', OTHER])))).valid).toBe(false)
    expect((await validateKind37914Event(sign(rating, plus(['score', '0'])))).valid).toBe(false)
  })
})

describe('an id is any text, and the scope says how to read it', () => {
  it('accepts ids of other platforms, with their capitals', async () => {
    const trust = sign(await buildKind37910Event({
      subject: CHANNEL, scope: 'youtube.com', value: '1', createdAt: at,
    }))
    expect(await validateKind37910Event(trust)).toMatchObject({ statement: { subject: CHANNEL } })
  })

  it('uses the Nostr name of a web page and a book', async () => {
    const page = await rate('https://example.com/a', 'web')
    expect(page.tags).toContainEqual(['k', 'web'])
    expect((await validateKind37914Event(sign(page))).valid).toBe(true)
    expect((await validateKind37914Event(sign(await rate('isbn:9780765382030', '*')))).valid).toBe(true)
    await expect(rate('https://example.com/a#part', 'web')).rejects.toThrow(/not canonical/)
  })

  it('reads only X ids for x.com, and never another platform as X', async () => {
    const strange = sign(await buildKind37910Event({
      subject: CHANNEL, scope: 'x.com', value: '1', createdAt: at,
    }))
    const github = sign(await buildKind37910Event({
      subject: NASA, scope: 'github.com', value: '1', createdAt: at,
    }))
    expect(isXAccountStatement(strange.tags)).toBe(false)
    expect(isXAccountStatement(github.tags)).toBe(false)
    expect(isXAccountStatement(account.tags)).toBe(true)
    expect(isXRatingStatement(rating.tags)).toBe(true)
    expect(isXRatingStatement([['i', 'post:id:abc'], ['s', 'x.com']])).toBe(false)
    expect(getXSubjectValidationError({ type: 'i', value: CHANNEL })).toMatch(/digits/)
    expect(getXSubjectValidationError({ type: 'i', value: NASA })).toBeUndefined()
  })
})
