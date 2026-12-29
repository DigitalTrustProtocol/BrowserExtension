/**
 * Shared domain types for Attention vault / NIP-07 (ported from nostr-wot-extension).
 */

// ── Nostr Events ──

export interface UnsignedEvent {
  pubkey?: string
  created_at: number
  kind: number
  tags: string[][]
  content: string
}

export interface SignedEvent extends UnsignedEvent {
  id: string
  pubkey: string
  sig: string
}

// ── Accounts ──

export type AccountType = 'generated' | 'nsec' | 'npub' | 'nip46' | 'external'

export interface Nip46Config {
  bunkerUrl: string
  relay: string | null
  secret: string | null
  localPrivkey?: string
  localPubkey?: string
}

export interface Account {
  id: string
  name: string
  type: AccountType
  pubkey: string
  privkey: string | null
  mnemonic: string | null
  nip46Config: Nip46Config | null
  readOnly: boolean
  createdAt: number
  derivationIndex?: number
  /**
   * X numeric ids this vault account is bound to (1 Nostr → N X allowed).
   * Empty / omitted when unbound.
   */
  boundTwitterIds?: string[]
  /**
   * Last-touched X id. Migrated into `boundTwitterIds` on read; kept in sync
   * as a compat alias for older mirrors.
   */
  boundTwitterId?: string | null
  /** Epoch ms when the last-touched binding changed. */
  boundUpdatedAt?: number | null
  /** Per-X setup stamps (bio / kind 37911). Keyed by twitterId. */
  xBindingMeta?: Record<string, XBindingMeta>
  /**
   * @deprecated Legacy single-slot Bio stamp. Migrated into xBindingMeta.
   */
  bioUpdatedAt?: number | null
  /**
   * @deprecated Legacy single-slot bio mismatch. Migrated into xBindingMeta.
   */
  bioMismatchNpub?: string | null
  /**
   * @deprecated Legacy single-slot binding stamp. Migrated into xBindingMeta.
   */
  publishedBindingAt?: number | null
}

/** Per-X operator binding metadata stored on the vault account. */
export interface XBindingMeta {
  boundUpdatedAt: number
  bioUpdatedAt?: number | null
  bioMismatchNpub?: string | null
  publishedBindingAt?: number | null
}

/** Account without private key — safe to expose */
export type SafeAccount = Omit<Account, 'privkey' | 'mnemonic'>

/** Account with private key as Uint8Array — used in vault memory only */
export interface MemoryAccount extends Omit<Account, 'privkey' | 'mnemonic'> {
  privkeyBytes: Uint8Array | null
  mnemonicBytes: Uint8Array | null
}

/** Vault payload with Uint8Array keys — in-memory only */
export interface MemoryVaultPayload {
  accounts: MemoryAccount[]
  activeAccountId: string | null
}

// ── Vault ──

export interface VaultPayload {
  accounts: Account[]
  activeAccountId: string | null
}

// ── Permissions ──

export type PermissionDecision = 'allow' | 'deny' | 'ask'

// ── i18n ──

export interface SupportedLanguage {
  code: string
  name: string
  native: string
  flag: string
  prompt: string
}

