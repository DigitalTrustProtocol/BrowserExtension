/**
 * How sure the walk must be of an X account's key before it follows that key
 * to the next degree. Weakest accepted evidence, strictest first. Each level
 * accepts everything before it. See docs/binding-design.md.
 *
 * - `confirmed`: the X bio names the key and the key claims the account.
 * - `own`: also the asker's own kind 37911.
 * - `network`: also claims by people the walk trusts, nearest degree only.
 * - `bio`: also a key that only the X bio names. Anyone can write that.
 */
export const BINDING_FOLLOW_LEVELS = ['confirmed', 'own', 'network', 'bio'] as const

export type BindingFollow = (typeof BINDING_FOLLOW_LEVELS)[number]

export const BINDING_FOLLOW_DEFAULT: BindingFollow = 'network'

/** Unknown or missing values fall back to the default, never to `bio`. */
export function normalizeBindingFollow(value: unknown): BindingFollow {
  return BINDING_FOLLOW_LEVELS.find((level) => level === value) ?? BINDING_FOLLOW_DEFAULT
}
