import { describe, expect, it } from 'vitest'
import en from '../../../../public/locales/en.json'
import type { AccountType } from '../../../vault/types'
import { accountTypeLabelKey } from './account-type-label'

describe('accountTypeLabelKey', () => {
  // A new AccountType must be added here, or this does not compile.
  const labels: Record<AccountType, string> = {
    generated: 'Generated',
    nsec: 'Imported',
    npub: 'Watch-Only',
    nip46: 'Nostr Connect (NIP-46)',
    external: 'Watch-Only',
  }

  it.each(Object.entries(labels))('has a text for %s', (type, label) => {
    const key = accountTypeLabelKey(type as AccountType)
    expect((en as Record<string, string>)[key]).toBe(label)
  })
})
