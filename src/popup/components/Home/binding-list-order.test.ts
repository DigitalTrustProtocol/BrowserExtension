import { describe, expect, it } from 'vitest'
import type { BindingQueryResult } from '../../../graph/types'
import {
  currentBindingPubkey,
  orderedBindingPubkeys,
} from './binding-list-order'

const subject = { type: 'i' as const, value: 'user:id:1' }

function result(partial: Partial<BindingQueryResult>): BindingQueryResult {
  return {
    subject,
    identityLink: '',
    verified: false,
    ...partial,
  }
}

describe('orderedBindingPubkeys', () => {
  it('puts the resolved signer first and keeps the other claims', () => {
    const pubkeys = orderedBindingPubkeys(
      result({
        resolvedSigner: 'aa',
        tally: [
          { pubkey: 'bb', count: 2, selfBind: false, degree: 1 },
          { pubkey: 'AA', count: 4, selfBind: true, degree: 0 },
        ],
        yours: { pubkey: 'cc', eventId: 'e', createdAt: 1 },
      }),
    )
    expect(pubkeys).toEqual(['aa', 'bb', 'cc'])
    expect(currentBindingPubkey(result({ resolvedSigner: 'AA' }))).toBe('aa')
  })

  it('uses the identity link when the tally is omitted', () => {
    expect(
      orderedBindingPubkeys(
        result({ identityLink: 'dd', verified: true, resolvedSigner: 'dd' }),
      ),
    ).toEqual(['dd'])
  })

  it('lists claims when nothing has won yet', () => {
    expect(
      orderedBindingPubkeys(
        result({
          tally: [
            { pubkey: 'ee', count: 1, selfBind: false, degree: 1 },
            { pubkey: 'ff', count: 1, selfBind: false, degree: 1 },
          ],
        }),
      ),
    ).toEqual(['ee', 'ff'])
  })
})
