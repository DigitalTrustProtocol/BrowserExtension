import { describe, expect, it } from 'vitest'
import {
  compareKind0ToX,
  liveSetupIssues,
  npubsEqual,
  resolveOperatorBindingCompleteness,
} from './operator-binding-status.ts'

const NPUB_A =
  'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq5s8x3'
const NPUB_B =
  'npub1llllllllllllllllllllllllllllllllllllllllllllllllllllm2dx7h'

describe('npubsEqual', () => {
  it('matches case-insensitively and rejects mixed values', () => {
    expect(npubsEqual(NPUB_A.toUpperCase(), NPUB_A)).toBe(true)
    expect(npubsEqual(NPUB_A, NPUB_B)).toBe(false)
    expect(npubsEqual('hexkey', NPUB_A)).toBe(false)
  })
})

describe('compareKind0ToX', () => {
  it('reports missing, mismatch, and match', () => {
    expect(compareKind0ToX(null, { name: 'NASA' })).toBe('missing')
    expect(
      compareKind0ToX({ name: 'Other' }, { name: 'NASA' }),
    ).toBe('mismatch')
    expect(
      compareKind0ToX({ name: 'NASA', nip05: 'a@b.c' }, { name: 'NASA' }),
    ).toBe('match')
  })
})

describe('resolveOperatorBindingCompleteness', () => {
  it('is incomplete when unbound', () => {
    const status = resolveOperatorBindingCompleteness({
      bound: false,
      boundNpub: NPUB_A,
      xNpub: NPUB_A,
      selfBindOk: true,
    })
    expect(status.complete).toBe(false)
    expect(liveSetupIssues(status)).toEqual(['unbound'])
  })

  it('requires bio and a self-bind', () => {
    const partial = resolveOperatorBindingCompleteness({
      bound: true,
      boundNpub: NPUB_A,
      xNpub: NPUB_B,
      selfBindOk: false,
    })
    expect(partial.bioOk).toBe(false)
    expect(partial.bioMismatch).toBe(true)
    expect(partial.selfBindOk).toBe(false)
    expect(liveSetupIssues(partial)).toEqual(['backup', 'bio', 'selfBind'])

    const complete = resolveOperatorBindingCompleteness({
      bound: true,
      boundNpub: NPUB_A,
      xNpub: NPUB_A,
      selfBindOk: true,
      backupOk: true,
    })
    expect(complete.complete).toBe(true)
    expect(complete.backupOk).toBe(true)
    expect(liveSetupIssues(complete)).toEqual([])
  })

  it('treats bio and the self-bind as independent flags', () => {
    const bindOnly = resolveOperatorBindingCompleteness({
      bound: true,
      boundNpub: NPUB_A,
      selfBindOk: true,
      backupOk: true,
    })
    expect(bindOnly.selfBindOk).toBe(true)
    expect(bindOnly.bioOk).toBe(false)
    expect(bindOnly.complete).toBe(false)
    expect(liveSetupIssues(bindOnly)).toEqual(['bio'])
  })
})
