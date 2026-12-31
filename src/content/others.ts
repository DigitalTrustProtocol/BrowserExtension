/**
 * What others said about one post or account, for the cards and windows on X. It is asked
 * for when one of them is about to open, never for a whole timeline, and kept until
 * something changes, so the window after a click has what the card had.
 */

import type { OthersResult } from '../graph'
import { BACKGROUND_API_VERSION } from '../shared/contracts'
import { descriptorKey, sendMessage } from './trust-store'
import type { TrustDescriptor } from './types'

/** Notes in a card. The panel has them all. */
export const NOTES_SHOWN = 3
const KEPT = 100

const kept = new Map<string, OthersResult | Promise<OthersResult | undefined>>()

/** The cards and windows that are open. */
const open = new Set<() => void>()

/**
 * Trust or a rating has changed, somewhere. What is open asks again: after the user's own
 * answer the score stays the same, and only this tells that somebody is not listed any more.
 */
export function forgetOthers(): void {
  kept.clear()
  for (const refresh of [...open]) refresh()
}

export function loadOthers(
  descriptor: TrustDescriptor,
): OthersResult | Promise<OthersResult | undefined> {
  const key = descriptorKey(descriptor)
  const known = kept.get(key)
  if (known) return known
  const asked = sendMessage<OthersResult | undefined>({
    type: 'QUERY_OTHERS',
    version: BACKGROUND_API_VERSION,
    subject: descriptor.subject,
    limit: NOTES_SHOWN,
    notesOnly: true,
  })
    .catch(() => undefined)
    .then((result) => {
      // Without an answer the card shows what the score has, and the next card asks again.
      const answer = Array.isArray(result?.others) ? result : undefined
      if (kept.get(key) === asked) {
        if (answer) kept.set(key, answer)
        else kept.delete(key)
      }
      return answer
    })
  if (kept.size >= KEPT) kept.clear()
  kept.set(key, asked)
  return asked
}

export interface OthersView {
  /** The last answer. An older one stays until the new one is there. */
  get(): OthersResult | undefined
  /** Asks again when something has changed. */
  refresh(): void
  stop(): void
}

/** `onAnswer` is not called for what is known at once. */
export function viewOthers(
  descriptor: TrustDescriptor | undefined,
  onAnswer: (first: boolean) => void,
): OthersView {
  let current: OthersResult | undefined
  let stopped = false
  const refresh = (): void => {
    if (!descriptor || stopped) return
    const answer = loadOthers(descriptor)
    if (!(answer instanceof Promise)) {
      current = answer
      return
    }
    void answer.then((result) => {
      if (stopped || !result || result === current) return
      const first = current === undefined
      current = result
      onAnswer(first)
    })
  }
  refresh()
  open.add(refresh)
  return {
    get: () => current,
    refresh,
    stop() {
      stopped = true
      open.delete(refresh)
    },
  }
}
