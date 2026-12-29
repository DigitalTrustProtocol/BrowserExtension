/**
 * Someone in the network who publishes unusually much: docs/trust-warnings.md.
 * Many claims are not wrong in themselves. This states a fact and offers a
 * choice. It never changes a score.
 */

/** A person does not click this often in a day. A program does. */
export const BUSY_DAY_CLAIMS = 1_000

/** How far back a busy day is still worth telling. */
export const BUSY_DAY_WINDOW_DAYS = 30

/**
 * Claims of one kind that sync takes from one person, newest first, unless the
 * user keeps everything. One person must not use up the room of all others.
 */
export const NEWEST_PER_KIND = 2_000

/** An answer holds until someone publishes this many times more in a day. */
const ASK_AGAIN_FACTOR = 2

const DAY_MS = 24 * 60 * 60 * 1_000

export type SignerVolumeKeep = 'all' | 'newest'

export interface SignerVolumeChoice {
  keep: SignerVolumeKeep
  /** Claims in the busiest day when the user answered. */
  inOneDay: number
}

export type SignerVolumeChoices = Record<string, SignerVolumeChoice>

export interface ClaimVolume {
  claims: number
  /** The most claims in one day. Zero when no day was busy. */
  inOneDay: number
  /**
   * `dated`: the claims carry that day's date. `arrived`: they reached this
   * device in one day with other dates, which can be backdating or a new relay.
   */
  basis: 'dated' | 'arrived'
  /** At least one kind is at the limit, so older claims may be missing. */
  atLimit: boolean
}

export interface SignerVolume extends ClaimVolume {
  pubkey: string
  name: string
  /** Who leads to them. Absent when the user trusts them directly. */
  through?: string
  keep?: SignerVolumeKeep
  /** Whether to bring it up. False once the user has answered. */
  ask: boolean
}

export interface CountedClaim {
  kind: number
  /** Seconds, as the author wrote it. */
  created_at: number
  /** Milliseconds, when it reached this device. */
  firstSeenAt: number
}

export function claimVolume(
  claims: Iterable<CountedClaim>,
  nowMs: number,
): ClaimVolume {
  const kinds = new Map<number, number>()
  const dated = new Map<number, number>()
  const arrived = new Map<number, number>()
  const add = (map: Map<number, number>, key: number) =>
    map.set(key, (map.get(key) ?? 0) + 1)
  const oldest = Math.floor(nowMs / DAY_MS) - BUSY_DAY_WINDOW_DAYS
  let total = 0
  let firstDay = Number.POSITIVE_INFINITY
  for (const claim of claims) {
    total += 1
    add(kinds, claim.kind)
    const datedDay = Math.floor((claim.created_at * 1_000) / DAY_MS)
    if (datedDay >= oldest) add(dated, datedDay)
    const arrivedDay = Math.floor(claim.firstSeenAt / DAY_MS)
    firstDay = Math.min(firstDay, arrivedDay)
    if (arrivedDay >= oldest) add(arrived, arrivedDay)
  }
  // The first day brings everything they ever wrote. That says nothing.
  arrived.delete(firstDay)
  const mostDated = Math.max(0, ...dated.values())
  const mostArrived = Math.max(0, ...arrived.values())
  const basis = mostDated >= BUSY_DAY_CLAIMS || mostDated >= mostArrived
    ? 'dated'
    : 'arrived'
  const most = basis === 'dated' ? mostDated : mostArrived
  return {
    claims: total,
    inOneDay: most >= BUSY_DAY_CLAIMS ? most : 0,
    basis,
    atLimit: Math.max(0, ...kinds.values()) >= NEWEST_PER_KIND,
  }
}

/** Whether there is something the user has not answered yet. */
export function asksAboutVolume(
  volume: ClaimVolume,
  choice: SignerVolumeChoice | undefined,
): boolean {
  if (volume.inOneDay === 0 && !volume.atLimit) return false
  return (
    choice === undefined ||
    volume.inOneDay > Math.max(choice.inOneDay, BUSY_DAY_CLAIMS) * ASK_AGAIN_FACTOR
  )
}

export function normalizeSignerVolumeChoices(value: unknown): SignerVolumeChoices {
  const out: SignerVolumeChoices = {}
  if (typeof value !== 'object' || value === null) return out
  for (const [pubkey, row] of Object.entries(value)) {
    const { keep, inOneDay } = (row ?? {}) as Partial<SignerVolumeChoice>
    if (!/^[0-9a-f]{64}$/.test(pubkey)) continue
    if (keep !== 'all' && keep !== 'newest') continue
    out[pubkey] = {
      keep,
      inOneDay: Number.isSafeInteger(inOneDay) ? Math.max(0, inOneDay!) : 0,
    }
  }
  return out
}
