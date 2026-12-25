import { describe, expect, it } from 'vitest'
import type { BindingPair, BindingQueryResult } from '../../../graph'
import en from '../../../../public/locales/en.json'
import { connectionFor, connectionNote } from './connection-state'

const ada = 'ab'.repeat(32)
const bea = 'cd'.repeat(32)

function result(partial: Partial<BindingQueryResult>): BindingQueryResult {
  return {
    subject: { type: 'i', value: 'user:id:1' },
    identityLink: '',
    verified: false,
    ...partial,
  }
}

function pair(pubkey: string, extra: Partial<BindingPair> = {}): BindingPair {
  return { pubkey, count: 1, authors: [], own: false, active: false, ...extra }
}

function translate(
  key: string,
  params?: Record<string, string | number>,
): string {
  const text = en[key as keyof typeof en] ?? key
  return text.replace('{count}', String(params?.count))
}

describe('connectionFor', () => {
  it('is empty before a Nostr user is picked', () => {
    expect(connectionFor(null, undefined).state).toBe('empty')
    expect(connectionFor(result({}), ' ').state).toBe('empty')
  })

  it('is verified only for the Nostr user the X bio names', () => {
    const verified = result({
      identityLink: ada,
      verified: true,
      pairs: [pair(ada, { active: true })],
    })
    expect(connectionFor(verified, ada.toUpperCase())).toEqual({
      state: 'verified',
      count: 1,
    })
    expect(connectionFor(verified, bea).state).toBe('other')
  })

  it('says the bio is the only source when nobody confirmed the pair', () => {
    expect(
      connectionFor(
        result({
          identityLink: ada,
          pairs: [pair(ada, { count: 0, active: true })],
        }),
        ada,
      ),
    ).toEqual({ state: 'bio', count: 0 })
  })

  it('separates the pair in use from another suggested one', () => {
    const tally = result({
      pairs: [pair(ada, { active: true, count: 2 }), pair(bea)],
    })
    expect(connectionFor(tally, ada)).toEqual({ state: 'people', count: 2 })
    expect(connectionFor(tally, bea)).toEqual({ state: 'other', count: 1 })
  })

  it('counts people when claims exist but none is in use', () => {
    const tied = result({ pairs: [pair(ada), pair(bea)] })
    expect(connectionFor(tied, ada).state).toBe('people')
  })

  it('is none when nobody named this Nostr user', () => {
    expect(connectionFor(result({}), ada).state).toBe('none')
  })
})

describe('connectionNote', () => {
  it('names the reason in plain words', () => {
    expect(connectionNote({ state: 'verified', count: 1 }, translate)).toBe('Verified')
    expect(connectionNote({ state: 'bio', count: 0 }, translate)).toBe('From X bio')
    expect(connectionNote({ state: 'people', count: 2 }, translate)).toBe('Confirmed by 2')
    expect(connectionNote({ state: 'other', count: 1 }, translate)).toBe('Not in use')
    expect(connectionNote({ state: 'none', count: 0 }, translate)).toBe('')
  })
})
