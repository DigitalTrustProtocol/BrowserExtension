import { describe, expect, it } from 'vitest'
import type { BindingPair, BindingQueryResult } from '../../../graph'
import en from '../../../../public/locales/en.json'
import {
  connectionAnswer,
  connectionFor,
  connectionNote,
  pairEvidence,
  type ConnectionState,
} from './connection-state'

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

describe('connectionFor, with a statement of my own', () => {
  it('is not in use when my newer choice overrules both sides', () => {
    const overruled = result({
      identityLink: ada,
      verified: true,
      overruled: true,
      pairs: [pair(ada), pair(bea, { active: true, own: true })],
    })
    expect(connectionFor(overruled, ada).state).toBe('other')
    expect(connectionFor(overruled, bea).state).toBe('people')
  })

  it('is removed, whoever is shown, until the account confirms again', () => {
    const none = { eventId: 'e', createdAt: 5, active: true }
    const removed = result({ identityLink: ada, pairs: [pair(ada)], none })
    expect(connectionFor(removed, '').state).toBe('removed')
    expect(connectionFor(removed, ada).state).toBe('removed')
    const later = { ...removed, verified: true, none: { ...none, active: false } }
    expect(connectionFor(later, ada).state).toBe('verified')
  })

  it('does not call a bio key in use when I chose another', () => {
    const mine = result({
      identityLink: ada,
      pairs: [pair(bea, { active: true, own: true }), pair(ada, { count: 0 })],
    })
    expect(connectionFor(mine, ada).state).toBe('other')
  })
})

describe('pairEvidence', () => {
  it('reads each side on its own', () => {
    const half = result({ identityLink: ada, selfClaims: [bea] })
    expect(pairEvidence(half, ada.toUpperCase())).toEqual({ bio: true, claim: false })
    expect(pairEvidence(half, bea)).toEqual({ bio: false, claim: true })
    expect(pairEvidence(half, '')).toEqual({ bio: false, claim: false })
  })
})

describe('connectionAnswer', () => {
  const words = en as Record<string, string>
  const translate = (key: string, params?: Record<string, string | number>): string =>
    (words[key] ?? key).replace('{count}', String(params?.count))
  it('always says something', () => {
    const answer = (state: ConnectionState, own = false, contested = false) =>
      connectionAnswer({ state, count: 2, contested, own }, translate)
    expect(answer('verified', true)).toEqual({ text: 'Verified', resolution: 'trusted' })
    expect(answer('people', true)).toEqual({ text: 'Confirmed by you', resolution: 'trusted' })
    expect(answer('people')).toEqual({ text: 'Confirmed by 2', resolution: 'trusted' })
    // No pair is in use, so it is not green.
    expect(answer('people', false, true).resolution).toBe('mixed')
    expect(answer('bio')).toEqual({ text: 'From X bio' })
    expect(answer('other', true)).toEqual({ text: 'Not in use' })
    expect(answer('removed')).toEqual({ text: 'Removed by you' })
    expect(answer('none')).toEqual({ text: 'Not confirmed' })
    expect(answer('empty')).toEqual({ text: 'Not connected' })
  })
})

describe('connectionNote', () => {
  it('names the reason in plain words', () => {
    expect(connectionNote({ state: 'verified', count: 1 }, translate)).toBe('Verified')
    expect(connectionNote({ state: 'bio', count: 0 }, translate)).toBe('From X bio')
    expect(connectionNote({ state: 'people', count: 2 }, translate)).toBe('Confirmed by 2')
    expect(connectionNote({ state: 'other', count: 1 }, translate)).toBe('Not in use')
    expect(connectionNote({ state: 'removed', count: 0 }, translate)).toBe('Removed by you')
    expect(connectionNote({ state: 'none', count: 0 }, translate)).toBe('')
  })
})
