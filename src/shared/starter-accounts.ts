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
 * The wizard shows the step when the list has somebody in it. See
 * docs/design.md § 3.1.
 *
 * PLACEHOLDERS, to see the step with real faces. They do not use Attention.
 * Replace them before the first release with people who do, and give each an npub.
 */
export const STARTER_ACCOUNTS: readonly StarterAccount[] = [
  {
    twitterId: '44196397',
    name: 'Elon Musk',
    handle: 'elonmusk',
    picture:
      'https://pbs.twimg.com/profile_images/2122506092437504001/NSS4RHyZ_normal.jpg',
  },
  {
    twitterId: '11348282',
    name: 'NASA',
    handle: 'NASA',
    picture:
      'https://pbs.twimg.com/profile_images/1321163587679784960/0ZxKlEKB_normal.jpg',
  },
  {
    twitterId: '34743251',
    name: 'SpaceX',
    handle: 'SpaceX',
    picture:
      'https://pbs.twimg.com/profile_images/1697749409851985920/HbrI04tM_normal.jpg',
  },
]
