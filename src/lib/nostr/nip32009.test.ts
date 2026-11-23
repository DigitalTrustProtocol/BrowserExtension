import { describe, expect, it } from 'vitest'
import { fillEventRecordColumns, KIND_TRUST } from './nip32009'
import type { SignedNostrEvent } from '../../storage/types'
import { AVATAR_TRUST_KIND } from './kind-32010'
import { RATING_STATEMENT_KIND } from './kind-32014'

function record(
  overrides: Partial<SignedNostrEvent> & Pick<SignedNostrEvent, 'tags'>,
): SignedNostrEvent {
  return {
    id: 'aa'.repeat(32),
    pubkey: 'bb'.repeat(32),
    created_at: 10,
    kind: KIND_TRUST,
    content: '',
    sig: 'cc'.repeat(64),
    ...overrides,
  }
}

describe('fillEventRecordColumns', () => {
  it('fills heap fields from a stored 32009 winner', () => {
    const pubkey = 'ab'.repeat(32)
    const subject = 'cd'.repeat(32)
    const columns = fillEventRecordColumns(
      record({
        pubkey,
        tags: [
          ['d', 'ff'.repeat(32)],
          ['p', subject],
          ['v', '1'],
          ['c', 'identity'],
        ],
      }),
    )
    expect(columns).toMatchObject({
      d: 'ff'.repeat(32),
      p: subject,
      i: '',
      c: 'identity',
      v: '1',
      score: '',
      delegated: false,
    })
  })

  it('keeps an empty v on Delete', () => {
    const columns = fillEventRecordColumns(
      record({
        tags: [
          ['d', 'ff'.repeat(32)],
          ['p', 'cd'.repeat(32)],
          ['v', ''],
        ],
      }),
    )
    expect(columns.v).toBe('')
    expect(columns.p).toBe('cd'.repeat(32))
    expect(columns.delegated).toBe(false)
    expect(columns.score).toBe('')
  })

  it('fills 32014 score and keeps Delete as an empty score', () => {
    const columns = fillEventRecordColumns(
      record({
        kind: RATING_STATEMENT_KIND,
        tags: [
          ['d', 'ff'.repeat(32)],
          ['i', 'post:id:9'],
          ['score', '80'],
        ],
      }),
    )
    expect(columns).toMatchObject({
      i: 'post:id:9',
      p: '',
      score: '80',
      v: '',
      c: '',
      s: '',
      delegated: false,
    })
  })

  it('stores one s tag on both kinds and leaves scope empty otherwise', () => {
    const trust = fillEventRecordColumns(
      record({
        tags: [
          ['d', 'ff'.repeat(32)],
          ['p', 'cd'.repeat(32)],
          ['v', '1'],
          ['s', '*'],
        ],
      }),
    )
    const rating = fillEventRecordColumns(
      record({
        kind: RATING_STATEMENT_KIND,
        tags: [
          ['d', 'ff'.repeat(32)],
          ['i', 'post:id:9'],
          ['score', '1'],
          ['s', 'x.com'],
        ],
      }),
    )
    const repeated = fillEventRecordColumns(
      record({
        tags: [
          ['d', 'ff'.repeat(32)],
          ['p', 'cd'.repeat(32)],
          ['v', '1'],
          ['s', 'x.com'],
          ['s', '*'],
        ],
      }),
    )
    const upper = fillEventRecordColumns(
      record({
        tags: [
          ['d', 'ff'.repeat(32)],
          ['p', 'cd'.repeat(32)],
          ['v', '1'],
          ['s', 'X.COM'],
        ],
      }),
    )
    expect(trust.s).toBe('')
    expect(rating.s).toBe('x.com')
    expect(repeated.s).toBe('')
    expect(upper.s).toBe('')
  })

  it('stores delegate on a kind 32010 hop and ignores it otherwise', () => {
    const hop = fillEventRecordColumns(
      record({
        kind: AVATAR_TRUST_KIND,
        tags: [
          ['d', 'ff'.repeat(32)],
          ['i', 'user:id:11348282'],
          ['s', 'x.com'],
          ['v', '1'],
          ['delegate', '1'],
        ],
      }),
    )
    const neutral = fillEventRecordColumns(
      record({
        kind: AVATAR_TRUST_KIND,
        tags: [
          ['d', 'ff'.repeat(32)],
          ['i', 'user:id:11348282'],
          ['s', 'x.com'],
          ['v', '0'],
          ['delegate', '1'],
        ],
      }),
    )
    expect(hop).toMatchObject({
      i: 'user:id:11348282',
      s: 'x.com',
      v: '1',
      delegated: true,
    })
    expect(neutral.delegated).toBe(false)
    expect(neutral.v).toBe('0')
  })
})
