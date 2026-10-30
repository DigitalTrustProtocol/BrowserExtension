import { describe, expect, it } from 'vitest'
import { fillEventRecordColumns, KIND_TRUST } from './nip32009'
import type { EventRecord } from '../../storage/types'
import { AVATAR_TRUST_KIND } from './kind-32010'
import { RATING_STATEMENT_KIND } from './kind-32014'

function record(
  overrides: Partial<EventRecord> & Pick<EventRecord, 'tags'>,
): EventRecord {
  return {
    id: 'aa'.repeat(32),
    pubkey: 'bb'.repeat(32),
    created_at: 10,
    kind: KIND_TRUST,
    content: '',
    sig: 'cc'.repeat(64),
    firstSeenAt: 1,
    addressKey: 'k',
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
      subject,
      subjectType: 'p',
      nValue: 1,
      c_tag: 'identity',
    })
    expect(columns?.addressableId).toBeUndefined()
  })

  it('omits nValue on tombstones with empty v', () => {
    const columns = fillEventRecordColumns(
      record({
        tags: [
          ['d', 'ff'.repeat(32)],
          ['p', 'cd'.repeat(32)],
          ['v', ''],
        ],
      }),
    )
    expect(columns?.nValue).toBeUndefined()
    expect(columns?.subjectType).toBe('p')
    expect(columns?.addressableId).toBeUndefined()
  })

  it('fills 32014 score into nValue', () => {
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
      subject: 'post:id:9',
      subjectType: 'i',
      nValue: 80,
      c_tag: '',
      scope: '',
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
    expect(trust?.scope).toBeUndefined()
    expect(rating?.scope).toBe('x.com')
    expect(repeated?.scope).toBeUndefined()
    expect(upper?.scope).toBeUndefined()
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
      subject: 'user:id:11348282',
      subjectType: 'i',
      scope: 'x.com',
      nValue: 1,
      delegate: true,
    })
    expect(neutral?.delegate).toBeUndefined()
    expect(neutral?.nValue).toBe(0)
  })
})
