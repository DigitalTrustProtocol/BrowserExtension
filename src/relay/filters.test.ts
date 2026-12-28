import { describe, expect, it } from 'vitest'
import {
  batchXTrustSubjectIds,
  buildAuthorRatingSyncFilter,
  buildAuthorTrustSyncFilter,
  buildGlobalKindSyncFilter,
  buildTrustSlotFilter,
  buildXAccountTrustDiscoveryFilter,
  buildXPostSubjectFilter,
  buildXScopedTrustFilter,
  frontierKindSyncScope,
  globalKindSyncScope,
  xSubjectSyncScope,
} from './filters'

describe('buildXPostSubjectFilter', () => {
  it('asks for trust and ratings about the posts by #i and eligible scopes', () => {
    expect(buildXPostSubjectFilter(['9', ' 10 ', '9'])).toEqual({
      kinds: [37914],
      '#i': ['post:id:9', 'post:id:10'],
      '#s': ['x.com'],
    })
    expect(buildXPostSubjectFilter(['9'], 50)).toEqual({
      kinds: [37914],
      '#i': ['post:id:9'],
      '#s': ['x.com'],
      since: 50,
    })
  })

  it('rejects non-numeric post ids', () => {
    expect(() => buildXPostSubjectFilter([])).toThrow(/numeric X post id/i)
    expect(() => buildXPostSubjectFilter(['abc'])).toThrow(/numeric X post id/i)
  })
})

describe('relay trust filters', () => {
  const author = 'a'.repeat(64)
  const d = 'b'.repeat(64)

  it('builds author pubkey trust sync without a scope filter', () => {
    expect(buildAuthorTrustSyncFilter(author)).toEqual({
      kinds: [37909],
      authors: [author],
    })
    expect(buildAuthorTrustSyncFilter(author, 100)).toEqual({
      kinds: [37909],
      authors: [author],
      since: 100,
    })
  })

  it('builds a separate author rating sync for kind 37914', () => {
    expect(buildAuthorRatingSyncFilter(author)).toEqual({
      kinds: [37914],
      authors: [author],
      '#s': ['x.com'],
    })
    expect(buildAuthorRatingSyncFilter(author, 100)).toEqual({
      kinds: [37914],
      authors: [author],
      '#s': ['x.com'],
      since: 100,
    })
  })

  it('builds X account discovery for avatar trust and binds', () => {
    expect(buildXAccountTrustDiscoveryFilter(['42', '11348282'])).toEqual({
      kinds: [37910, 37911],
      '#i': ['user:id:42', 'user:id:11348282'],
      '#s': ['x.com'],
    })
    expect(
      buildXAccountTrustDiscoveryFilter(['42', '42'], 50),
    ).toEqual({
      kinds: [37910, 37911],
      '#i': ['user:id:42'],
      '#s': ['x.com'],
      since: 50,
    })
  })

  it('builds an explicit x.com-scoped companion filter', () => {
    expect(
      buildXScopedTrustFilter({
        authors: [author],
      }),
    ).toEqual({
      kinds: [37909],
      authors: [author],
      '#s': ['x.com'],
    })
  })

  it('rejects empty X subject discovery batches', () => {
    expect(() => buildXAccountTrustDiscoveryFilter([])).toThrow(
      /numeric X user id/i,
    )
    expect(() => buildXAccountTrustDiscoveryFilter(['nasa'])).toThrow(
      /numeric X user id/i,
    )
  })

  it('builds slot refresh filters', () => {
    expect(buildTrustSlotFilter(author, d)).toEqual({
      kinds: [37909],
      authors: [author],
      '#d': [d],
    })
  })

  it('batches observed X ids for relay subject filters', () => {
    expect(batchXTrustSubjectIds(['1', '2', '3'], 2)).toEqual([
      ['1', '2'],
      ['3'],
    ])
    expect(xSubjectSyncScope('attentionx-wot-v1')).toBe(
      'attentionx-wot-v1:x-subjects',
    )
  })

  it('builds global allowlist filters without authors', () => {
    expect(buildGlobalKindSyncFilter(37909, 50)).toEqual({
      kinds: [37909],
      since: 50,
    })
    expect(globalKindSyncScope('attentionx-wot-v1', 37911)).toBe(
      'attentionx-wot-v1:kind:37911:global',
    )
    expect(frontierKindSyncScope('attentionx-wot-v1', 37914)).toBe(
      'attentionx-wot-v1:kind:37914:frontier-live',
    )
  })
})
