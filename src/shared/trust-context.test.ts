import { describe, expect, it } from 'vitest'
import {
  CURATE_INFORMATION_CONTEXT,
  contextField,
  isPersonTrustSubject,
  trustDelegateField,
  trustStatementDelegates,
  isPostTrustSubject,
  ratingPublishContextForSubject,
  ratingQueryContextForSubject,
  trustPublishContextForSubject,
  trustQueryContextForSubject,
} from './trust-context'

describe('trust-context', () => {
  it('classifies person vs post subjects', () => {
    expect(isPersonTrustSubject({ type: 'p', value: 'ab'.repeat(32) })).toBe(
      true,
    )
    expect(
      isPersonTrustSubject({ type: 'i', value: 'user:id:11348282' }),
    ).toBe(true)
    expect(isPostTrustSubject({ type: 'i', value: 'post:id:99' })).toBe(true)
    expect(isPersonTrustSubject({ type: 'i', value: 'post:id:99' })).toBe(
      false,
    )
    expect(isPersonTrustSubject({ type: 'e', value: 'cd'.repeat(32) })).toBe(
      false,
    )
  })

  it('queries trust as curate:information and publishes posts without c', () => {
    const user = { type: 'i' as const, value: 'user:id:1' }
    const post = { type: 'i' as const, value: 'post:id:2' }
    const pubkey = { type: 'p' as const, value: 'ab'.repeat(32) }
    expect(trustQueryContextForSubject(user)).toBe(CURATE_INFORMATION_CONTEXT)
    expect(trustQueryContextForSubject(post)).toBe(CURATE_INFORMATION_CONTEXT)
    expect(trustPublishContextForSubject(pubkey)).toBe(CURATE_INFORMATION_CONTEXT)
    expect(trustPublishContextForSubject(user)).toBe(CURATE_INFORMATION_CONTEXT)
    expect(trustPublishContextForSubject(post)).toBe('')
    expect(ratingQueryContextForSubject(post)).toBe('')
    expect(ratingPublishContextForSubject(post)).toBe('')
    expect(contextField(CURATE_INFORMATION_CONTEXT)).toEqual({
      context: CURATE_INFORMATION_CONTEXT,
    })
    expect(contextField('')).toEqual({})
  })

  it('defaults Trust delegate on and omits it for every other value', () => {
    expect(trustStatementDelegates('1', undefined)).toBe(true)
    expect(trustStatementDelegates('1', true)).toBe(true)
    expect(trustStatementDelegates('1', false)).toBe(false)
    expect(trustStatementDelegates('0', true)).toBe(false)
    expect(trustStatementDelegates('-1', undefined)).toBe(false)
    expect(trustStatementDelegates('', true)).toBe(false)
    expect(trustDelegateField('1', true)).toEqual({ delegate: true })
    expect(trustDelegateField('1', false)).toEqual({ delegate: false })
    expect(trustDelegateField('0', true)).toEqual({})
    expect(trustDelegateField('-1', false)).toEqual({})
    expect(trustDelegateField('', true)).toEqual({})
  })
})
