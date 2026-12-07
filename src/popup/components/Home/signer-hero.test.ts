import { describe, expect, it } from 'vitest'
import type { BindingPair, BindingQueryResult } from '../../../graph/types'
import { npubFromPubkey } from '../../../identity/x-identity-row'
import {
  currentHeroPubkey,
  externalSignerQuery,
  pubkeyFromSignerQuery,
  searchableSignerPubkeys,
  signerHeroBindingState,
  signerHeroLabel,
  signerHeroOwnControl,
  signerPubkeysToLoad,
  signerSearchHits,
} from './signer-hero'

const subject = { type: 'i' as const, value: 'user:id:1' }
const ada = 'ab'.repeat(32)
const bea = 'cd'.repeat(32)
const cy = 'ef'.repeat(32)

function result(partial: Partial<BindingQueryResult>): BindingQueryResult {
  return {
    subject,
    identityLink: '',
    verified: false,
    ...partial,
  }
}

function pair(
  pubkey: string,
  extra: Partial<BindingPair> = {},
): BindingPair {
  return {
    pubkey,
    count: 1,
    authors: [],
    own: false,
    active: false,
    ...extra,
  }
}

describe('currentHeroPubkey', () => {
  it('starts on the active pair ahead of the identity link', () => {
    expect(
      currentHeroPubkey(
        result({
          identityLink: ada,
          resolvedSigner: ada,
          pairs: [pair(bea, { active: true, count: 2 }), pair(ada, { count: 4 })],
        }),
      ),
    ).toBe(bea)
  })

  it('uses the identity link when no pair is active', () => {
    expect(
      currentHeroPubkey(
        result({
          identityLink: ada.toUpperCase(),
          pairs: [pair(bea)],
        }),
      ),
    ).toBe(ada)
  })

  it('uses the resolved signer when the link is empty', () => {
    expect(currentHeroPubkey(result({ resolvedSigner: ` ${bea} ` }))).toBe(bea)
  })

  it('is empty when nothing is bound', () => {
    expect(currentHeroPubkey(result({ pairs: [pair(ada)] }))).toBeUndefined()
    expect(currentHeroPubkey(null)).toBeUndefined()
  })
})

describe('searchableSignerPubkeys', () => {
  it('lists pairs before network signers and drops duplicates', () => {
    expect(
      searchableSignerPubkeys(
        result({
          pairs: [pair(bea), pair(ada.toUpperCase())],
          networkSigners: [ada, cy, bea],
        }),
      ),
    ).toEqual([bea, ada, cy])
  })
})

describe('signerPubkeysToLoad', () => {
  it('puts a current signer that is not in the lists first', () => {
    expect(
      signerPubkeysToLoad(
        result({
          identityLink: cy,
          pairs: [pair(ada)],
          networkSigners: [bea],
        }),
      ),
    ).toEqual([cy, ada, bea])
  })
})

describe('pubkeyFromSignerQuery', () => {
  const npub = npubFromPubkey(ada)

  it('decodes an npub and a 64-hex pubkey', () => {
    expect(npub).toBeTruthy()
    expect(pubkeyFromSignerQuery(npub!.toUpperCase())).toBe(ada)
    expect(pubkeyFromSignerQuery(ada.toUpperCase())).toBe(ada)
  })

  it('rejects a name and a partial key', () => {
    expect(pubkeyFromSignerQuery('Ada')).toBeUndefined()
    expect(pubkeyFromSignerQuery(ada.slice(0, 16))).toBeUndefined()
    expect(pubkeyFromSignerQuery(npub!.slice(0, 12))).toBeUndefined()
  })
})

describe('externalSignerQuery', () => {
  const npub = npubFromPubkey(cy)!

  it('asks for a key that is not already on the avatar', () => {
    const known = new Set([ada, bea])
    expect(externalSignerQuery(npub, known)).toBe(cy)
    expect(externalSignerQuery(cy, known)).toBe(cy)
  })

  it('skips a key that pairs or network signers already name', () => {
    expect(externalSignerQuery(npub, new Set([cy]))).toBeUndefined()
    expect(externalSignerQuery('Ada', new Set([cy]))).toBeUndefined()
  })
})

describe('signerSearchHits', () => {
  const npub = npubFromPubkey(ada)!

  it('matches a kind 0 name or an npub among the given signers', () => {
    const names = { [ada]: 'Ada Lovelace', [bea]: 'Bea' }
    expect(
      signerSearchHits({
        query: 'love',
        pubkeys: [ada, bea],
        names,
      }),
    ).toEqual([ada])
    expect(
      signerSearchHits({
        query: npub.slice(0, 16),
        pubkeys: [bea, ada],
        names,
      }),
    ).toEqual([ada])
  })

  it('appends an external pubkey and ignores a blank query', () => {
    expect(
      signerSearchHits({
        query: npubFromPubkey(cy)!,
        pubkeys: [ada],
        names: {},
        external: cy,
      }),
    ).toEqual([cy])
    expect(
      signerSearchHits({
        query: '  ',
        pubkeys: [ada],
        names: { [ada]: 'Ada' },
        external: cy,
      }),
    ).toEqual([])
  })
})

describe('signerHeroLabel', () => {
  it('prefers the kind 0 name and otherwise shortens the npub', () => {
    expect(signerHeroLabel(ada, '  Ada  ')).toBe('Ada')
    const shortened = signerHeroLabel(ada, undefined)
    expect(shortened.startsWith('npub1')).toBe(true)
    expect(shortened).toContain('...')
  })
})

describe('signerHeroBindingState', () => {
  it('calls the active pair the current binding', () => {
    expect(
      signerHeroBindingState(ada, [pair(bea), pair(ada, { active: true })]),
    ).toBe('current')
  })

  it('calls any other pair a subbinding', () => {
    expect(
      signerHeroBindingState(bea.toUpperCase(), [
        pair(bea),
        pair(ada, { active: true }),
      ]),
    ).toBe('subbinding')
  })

  it('calls a signer who is not a pair not in use', () => {
    expect(signerHeroBindingState(cy, [pair(ada, { active: true })])).toBe(
      'subbinding',
    )
  })

  it('is no binding when the hero has no signer', () => {
    expect(
      signerHeroBindingState(undefined, [pair(ada, { active: true })]),
    ).toBe('none')
  })

  it('does not treat an identity link without kind 32011 as the binding in use', () => {
    expect(
      signerHeroBindingState(bea, [
        pair(bea, { count: 0, authors: [], active: true }),
      ]),
    ).toBe('none')
  })
})

describe('signerHeroOwnControl', () => {
  const viewer = ada

  it('is absent when nobody is signed in', () => {
    const pairs = [pair(bea, { own: true, authors: [viewer] })]
    expect(
      signerHeroOwnControl({ signer: bea, viewerPubkey: undefined, pairs }),
    ).toBeUndefined()
    expect(
      signerHeroOwnControl({ signer: undefined, viewerPubkey: undefined, pairs }),
    ).toBeUndefined()
  })

  it('says they have no binding when the hero has no signer', () => {
    const pairs = [pair(bea, { own: true, authors: [viewer] })]
    expect(
      signerHeroOwnControl({ signer: undefined, viewerPubkey: viewer, pairs }),
    ).toEqual({ action: 'noBinding' })
    expect(
      signerHeroOwnControl({
        signer: '  ',
        viewerPubkey: viewer,
        pairs,
        yoursPubkey: cy,
      }),
    ).toEqual({ action: 'noBinding' })
  })

  it('does not cancel an identity link that has no kind 32011', () => {
    expect(
      signerHeroOwnControl({
        signer: bea,
        viewerPubkey: viewer,
        pairs: [pair(bea, { count: 0, authors: [], active: true, own: true })],
      }),
    ).toEqual({ action: 'noBinding' })
  })

  it('says the signed-in user has no binding', () => {
    expect(
      signerHeroOwnControl({
        signer: bea,
        viewerPubkey: viewer,
        pairs: [pair(bea, { active: true })],
      }),
    ).toEqual({ action: 'noBinding' })
  })

  it('cancels when they published the signer on the hero', () => {
    expect(
      signerHeroOwnControl({
        signer: bea.toUpperCase(),
        viewerPubkey: viewer,
        pairs: [pair(bea, { own: true })],
      }),
    ).toEqual({ action: 'cancel' })
  })

  it('points at their binding when the hero shows someone else', () => {
    expect(
      signerHeroOwnControl({
        signer: cy,
        viewerPubkey: viewer,
        pairs: [
          pair(cy, { active: true }),
          pair(bea, { own: true, authors: [viewer] }),
        ],
      }),
    ).toEqual({ action: 'hasBinding', pubkey: bea })
  })

  it('counts yours when that pubkey is not already a pair', () => {
    expect(
      signerHeroOwnControl({
        signer: cy,
        viewerPubkey: viewer,
        pairs: [pair(cy, { active: true })],
        yoursPubkey: bea,
      }),
    ).toEqual({ action: 'hasBinding', pubkey: bea })
  })

  it('does not double-count yours and the same pair', () => {
    expect(
      signerHeroOwnControl({
        signer: bea,
        viewerPubkey: viewer,
        pairs: [pair(bea, { own: true })],
        yoursPubkey: bea.toUpperCase(),
      }),
    ).toEqual({ action: 'cancel' })
  })

  it('uses one cancel when more than one pair is theirs', () => {
    expect(
      signerHeroOwnControl({
        signer: bea,
        viewerPubkey: viewer,
        pairs: [
          pair(bea, { own: true, authors: [viewer] }),
          pair(cy, { own: true, authors: [viewer] }),
        ],
      }),
    ).toEqual({ action: 'cancelAll' })
    expect(
      signerHeroOwnControl({
        signer: ada,
        viewerPubkey: viewer,
        pairs: [pair(bea, { own: true })],
        yoursPubkey: cy,
      }),
    ).toEqual({ action: 'cancelAll' })
  })

  it('treats an author match as their pair', () => {
    expect(
      signerHeroOwnControl({
        signer: bea,
        viewerPubkey: ` ${viewer.toUpperCase()} `,
        pairs: [pair(bea, { authors: [viewer] })],
      }),
    ).toEqual({ action: 'cancel' })
  })
})
