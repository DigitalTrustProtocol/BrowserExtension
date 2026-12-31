/** Somebody without a network of their own needs one thing first, and is told only that. */
export type FirstStep = 'trust' | 'wait'

/** The network of somebody new is fetched within seconds. Before that nobody can say it is empty. */
export const NETWORK_WAIT_MS = 2 * 60_000

export function firstStepOf(
  own: {
    /** People the user trusts. */
    trusted: number
    /** When the newest of these was said, in milliseconds. */
    newestAt: number
    /** People in the network whose words count: they have a key, and it is theirs. */
    people: number
  },
  now: number,
): FirstStep | undefined {
  if (own.trusted === 0) return 'trust'
  if (own.people === 0 && now - own.newestAt >= NETWORK_WAIT_MS) return 'wait'
  return undefined
}
