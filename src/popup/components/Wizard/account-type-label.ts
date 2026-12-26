import type { AccountType } from '../../../vault/types'

/** The text for how a key came into the vault. */
export function accountTypeLabelKey(type: AccountType): string {
  switch (type) {
    case 'generated':
      return 'wizard.type.generated'
    case 'nsec':
      return 'wizard.type.imported'
    // Neither has its secret key here, so both can only be watched.
    case 'npub':
    case 'external':
      return 'wizard.type.watch-only'
    case 'nip46':
      return 'wizard.type.nip46'
  }
}
