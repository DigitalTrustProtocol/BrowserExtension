import { describe, expect, it } from 'vitest'
import { nextPageFaultRecord, readPageFaultRecord, shownPageFault, type PageFaultRecord } from './page-fault'

const after = (...results: Array<'ok' | 'accounts' | 'marks'>) =>
  results.reduce<PageFaultRecord | undefined>((record, result) => nextPageFaultRecord(record, result, 'b1'), undefined)

describe('page faults', () => {
  it('is shown after two page loads in a row, and gone after a good one', () => {
    expect(shownPageFault(after('accounts'))).toEqual({})
    expect(shownPageFault(after('accounts', 'marks'))).toEqual({ fault: 'marks' })
    expect(shownPageFault(after('accounts', 'ok', 'accounts'))).toEqual({})
    expect(shownPageFault(after('accounts', 'accounts', 'ok'))).toEqual({})
  })

  it('starts again with a new version', () => {
    const record = after('accounts', 'accounts')
    expect(readPageFaultRecord(record, 'b1')).toEqual(record)
    expect(readPageFaultRecord(record, 'b2')).toBeUndefined()
    expect(readPageFaultRecord({ fault: 'other', loads: 2, build: 'b1' }, 'b1')).toBeUndefined()
    expect(readPageFaultRecord('x', 'b1')).toBeUndefined()
  })
})
