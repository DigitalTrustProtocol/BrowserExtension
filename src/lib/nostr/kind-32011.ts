/**
 * Kind 32011 — one author's acceptance that an avatar (`i` + `s`) is a pubkey.
 * Empty `p` clears the slot. A self-bind is `p` equal to the author.
 * Empty `p` with `v = "-1"` says the avatar has no pubkey. A reader that does
 * not know `v` sees an ordinary clear.
 */

import type { Event, EventTemplate } from 'nostr-tools'
import { sanitizeTrustContent } from '../../shared/trust-content'
import {
  ADDRESSABLE_CONTENT_LIMIT,
  HEX_64,
  assertExtraTags,
  contentLimitError,
  getTrustSubjectValidationError,
  isNewerAddressable,
  isPlatformScope,
  parsePlatformScopeTag,
  requireDTag,
  sha256Hex,
  signedEventErrors,
  tagsNamed,
} from './addressable-tags'

export const BINDING_STATEMENT_KIND = 32011

/** `v` on an event with an empty `p`: the author says there is no pubkey. */
export const NO_BINDING_VALUE = '-1'

const RESERVED_TAGS = new Set(['d', 'i', 's', 'p', 'v'])

/** True when these tags say "no pubkey", not just "I withdraw". */
export function isNoBindingTags(tags: readonly string[][]): boolean {
  const p = tagsNamed(tags, 'p')
  const v = tagsNamed(tags, 'v')
  return (
    p.length === 1 &&
    p[0]?.[1] === '' &&
    v.length === 1 &&
    v[0]?.[1] === NO_BINDING_VALUE
  )
}

export interface BuildKind32011Input {
  /** `i` value, for example `user:id:11348282`. */
  subject: string
  scope: string
  /** 64-character hex pubkey, or `""` to unbind. */
  pubkey: string
  /** With an empty `pubkey`: say the avatar has no pubkey. */
  none?: boolean
  content?: string
  createdAt: number
  extraTags?: string[][]
}

export interface ParsedKind32011 {
  event: Event
  d: string
  subject: string
  scope: string
  /** Bound pubkey, or `""` when this event clears the slot. */
  pubkey: string
  /** True when `pubkey` is non-empty and equals the author. */
  selfBind: boolean
  /** The author says this avatar has no pubkey. */
  none: boolean
  content: string
}

export interface Kind32011ValidationOptions {
  verifyEvent?: boolean
}

export type Kind32011ValidationResult =
  | { valid: true; statement: ParsedKind32011 }
  | { valid: false; errors: string[] }

export class Kind32011ValidationError extends Error {
  readonly errors: string[]

  constructor(errors: string[]) {
    super(errors.join('; '))
    this.name = 'Kind32011ValidationError'
    this.errors = errors
  }
}

export function isBindingPubkey(value: string): boolean {
  return value === '' || HEX_64.test(value)
}

export function buildKind32011Material(subject: string, scope: string): string {
  return `${subject}:${scope}`
}

export async function buildKind32011D(
  subject: string,
  scope: string,
): Promise<string> {
  const subjectError = getTrustSubjectValidationError({ type: 'i', value: subject })
  if (subjectError) throw new Error(subjectError)
  if (!isPlatformScope(scope)) throw new Error('Scope is not a platform scope')
  return sha256Hex(buildKind32011Material(subject, scope))
}

function validateBuildInput(input: BuildKind32011Input): void {
  const subjectError = getTrustSubjectValidationError({
    type: 'i',
    value: input.subject,
  })
  if (subjectError) throw new Error(subjectError)
  if (!isPlatformScope(input.scope)) throw new Error('Scope is not a platform scope')
  if (!isBindingPubkey(input.pubkey)) {
    throw new Error('p must be 64 lowercase hex or empty')
  }
  if (input.none && input.pubkey !== '') {
    throw new Error('A no-binding statement must have an empty p')
  }
  const contentError = contentLimitError(input.content ?? '')
  if (contentError) throw new Error(contentError)
  if (!Number.isSafeInteger(input.createdAt) || input.createdAt < 0) {
    throw new Error('createdAt must be a non-negative safe integer')
  }
  assertExtraTags(input.extraTags, RESERVED_TAGS)
}

export async function buildKind32011Event(
  input: BuildKind32011Input,
): Promise<EventTemplate> {
  validateBuildInput(input)
  const tags: string[][] = [
    ['d', await buildKind32011D(input.subject, input.scope)],
    ['i', input.subject],
    ['s', input.scope],
    ['p', input.pubkey],
    ...(input.none ? [['v', NO_BINDING_VALUE]] : []),
  ]
  tags.push(...(input.extraTags ?? []).map((tag) => [...tag]))
  return {
    kind: BINDING_STATEMENT_KIND,
    created_at: input.createdAt,
    content: input.content ?? '',
    tags,
  }
}

async function inspectKind32011(
  event: Event,
  options: Kind32011ValidationOptions,
): Promise<{ errors: string[]; statement?: ParsedKind32011 }> {
  const shapeErrors = signedEventErrors(event, BINDING_STATEMENT_KIND, options)
  if (
    shapeErrors.length === 1 &&
    shapeErrors[0] === 'Event does not have a valid Nostr event shape'
  ) {
    return { errors: shapeErrors }
  }
  const errors = [...shapeErrors]
  const d = requireDTag(tagsNamed(event.tags, 'd'), errors)
  const iTags = tagsNamed(event.tags, 'i')
  if (iTags.length !== 1 || (iTags[0]?.length ?? 0) < 2) {
    errors.push('Event must contain exactly one i tag')
  }
  const subject = iTags[0]?.[1] ?? ''
  if (iTags.length === 1 && subject !== '') {
    const subjectError = getTrustSubjectValidationError({ type: 'i', value: subject })
    if (subjectError) errors.push(subjectError)
  }
  const scope = parsePlatformScopeTag(tagsNamed(event.tags, 's'), errors)
  const pTags = tagsNamed(event.tags, 'p')
  if (pTags.length !== 1 || pTags[0]?.length !== 2) {
    errors.push('Event must contain exactly one two-element p tag')
  }
  const pubkey = pTags[0]?.[1] ?? ''
  if (pTags.length === 1 && !isBindingPubkey(pubkey)) {
    errors.push('p must be 64 lowercase hex or empty')
  }
  if (
    d &&
    scope &&
    subject &&
    !getTrustSubjectValidationError({ type: 'i', value: subject })
  ) {
    const expected = await buildKind32011D(subject, scope)
    if (d !== expected) errors.push('d tag does not match the avatar and scope')
  }
  if (errors.length === 0 && d && scope && isBindingPubkey(pubkey)) {
    return {
      errors,
      statement: {
        event,
        d,
        subject,
        scope,
        pubkey,
        selfBind: pubkey !== '' && pubkey === event.pubkey,
        none: isNoBindingTags(event.tags),
        content: sanitizeTrustContent(event.content, ADDRESSABLE_CONTENT_LIMIT),
      },
    }
  }
  return { errors }
}

export async function validateKind32011Event(
  event: unknown,
  options: Kind32011ValidationOptions = {},
): Promise<Kind32011ValidationResult> {
  if (
    typeof event !== 'object' ||
    event === null ||
    !('id' in event) ||
    !('sig' in event)
  ) {
    return { valid: false, errors: ['A complete signed Nostr event is required'] }
  }
  const inspection = await inspectKind32011(event as Event, options)
  return inspection.statement
    ? { valid: true, statement: inspection.statement }
    : { valid: false, errors: inspection.errors }
}

export async function parseKind32011Event(
  event: Event,
  options: Kind32011ValidationOptions = {},
): Promise<ParsedKind32011> {
  const result = await validateKind32011Event(event, options)
  if (!result.valid) throw new Kind32011ValidationError(result.errors)
  return result.statement
}

export function isNewerKind32011Replacement(
  candidate: ParsedKind32011,
  current: ParsedKind32011,
): boolean {
  if (candidate.event.pubkey !== current.event.pubkey || candidate.d !== current.d) {
    throw new Error('Replacement candidates must have the same author and d tag')
  }
  return isNewerAddressable(candidate.event, current.event)
}
