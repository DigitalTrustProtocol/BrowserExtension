/** A person the wizard offers to trust, so a new user sees results at once. */
export interface StarterAccount {
  /** The numeric X ID. A handle can change hands. */
  twitterId: string
  name: string
  /** X handle without the at sign. */
  handle: string
  /** Shown until this browser has seen the account on X. */
  picture?: string
  /**
   * When set, the key is what gets trusted, and sync fetches what that person
   * has said. Without it only the X account is trusted, and that alone shows a
   * new user nothing from others.
   */
  npub?: string
}

export const STARTER_ACCOUNTS_MAX = 3

/**
 * One to three people. This is Attention's choice and not part of the protocol.
 * See docs/design.md § 3.1.
 *
 * EMPTY FOR NOW, and that hides the wizard page and the list in Settings. Whom
 * everybody can trust is not known before the app has been used for a while.
 * Add people who use Attention, each with an npub, and both show up again.
 */
export const STARTER_ACCOUNTS: readonly StarterAccount[] = []
