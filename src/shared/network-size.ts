/**
 * How much of the trusted network Attention keeps. The people the user trusts
 * directly are always included; the limits stop the walk after them, so the
 * people farthest away are the ones left out.
 */
export const NETWORK_PEOPLE_DEFAULT = 2_000
export const NETWORK_PEOPLE_MIN = 100
/** Above this, live subscriptions no longer fit in what relays accept. */
export const NETWORK_PEOPLE_MAX = 5_000

export const NETWORK_CLAIMS_DEFAULT = 50_000
export const NETWORK_CLAIMS_MIN = 1_000
/** 250,000 claims took 7 seconds to load at start and 356 MB of memory. */
export const NETWORK_CLAIMS_MAX = 250_000

export interface NetworkSize {
  maxPeople: number
  maxClaims: number
}

/** What the limits let in, for the settings screen. The user is not counted. */
export interface NetworkSizeState extends NetworkSize {
  people: number
  /** People found so far, those left out included. */
  peopleFound: number
  claims: number
  /** The limit that left people out. */
  limitedBy?: 'people' | 'claims'
  /** Claims of new people are being read, and they may reveal more people. */
  settling?: boolean
}

function within(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

export function normalizeNetworkSize(value: unknown): NetworkSize {
  const { maxPeople, maxClaims } = (value ?? {}) as Partial<NetworkSize>
  return {
    maxPeople: within(
      maxPeople,
      NETWORK_PEOPLE_MIN,
      NETWORK_PEOPLE_MAX,
      NETWORK_PEOPLE_DEFAULT,
    ),
    maxClaims: within(
      maxClaims,
      NETWORK_CLAIMS_MIN,
      NETWORK_CLAIMS_MAX,
      NETWORK_CLAIMS_DEFAULT,
    ),
  }
}
