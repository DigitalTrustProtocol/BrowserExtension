/**
 * Kind 32011 — what one author says about the pubkey of an avatar (`i` + `s`).
 * `v` decides, as on kind 32009: `"1"` it is `p`, `"0"` it has none, `""` the
 * author says nothing any more. `p` is read only with `"1"`. A self-bind is
 * `p` equal to the author.
 */

import type { Event, EventTemplate } from 'nostr-tools'
import { sanitizeTrustContent } from '../../shared/trust-content'
import {
  ADDRESSABLE_CONTENT_LIMIT,
  HEX_64,
  assertExtraTags,
  contentLimitError,
  getTrustSubjectValidationError,
  isPlatformScope,
  parsePlatformScopeTag,
  requireDTag,
  sha256Hex,
  signedEventErrors,
  tagsNamed,
} from './addressable-tags'

export const BINDING_STATEMENT_KIND = 32011

/** `v`: the avatar is the pubkey in `p`. */
export const BINDING_VALUE = '1'
/** `v`: the author says this avatar has no pubkey. */
export const NO_BINDING_VALUE = '0'
/** `v`: the author takes their statement back. */
export const WITHDRAWN_BINDING_VALUE = ''

export type BindingValue =
  | typeof BINDING_VALUE
  | typeof NO_BINDING_VALUE
  | typeof WITHDRAWN_BINDING_VALUE

const RESERVED_TAGS = new Set(['d', 'i', 's', 'p', 'v'])

/**
 * What the tags say, or the reason they say nothing valid. `pubkey` is empty
 * unless `value` is `"1"`. `"-1"` is reserved and not valid yet.
 */
export function readBindingTags(
  tags: readonly string[][],
): { value: BindingValue; pubkey: string } | { error: string } {
  const v = tagsNamed(tags, 'v')
  const value = v[0]?.[1]
  if (v.length !== 1 || value === undefined) {
    return { error: 'Event must contain exactly one v tag' }
  }
  if (value === NO_BINDING_VALUE || value === WITHDRAWN_BINDING_VALUE) {
    return { value, pubkey: '' }
  }
  if (value !== BINDING_VALUE) return { error: 'v must be 1, 0, or empty' }
  const p = tagsNamed(tags, 'p')
  // d does not cover p, so a second one would make the binding unclear.
  if (p.length !== 1) return { error: 'Event must contain exactly one p tag' }
  const pubkey = p[0]?.[1] ?? ''
  if (!HEX_64.test(pubkey)) return { error: 'p must be 64 lowercase hex' }
  return { value, pubkey }
}

export interface BuildKind32011Input {
  /** `i` value, for example `user:id:11348282`. */
  subject: string
  scope: string
  /** 64-character hex pubkey, or `""` to take the statement back. */
  pubkey: string
  /** With an empty `pubkey`: say the avatar has no pubkey instead. */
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
  value: BindingValue
  /** Bound pubkey. Empty unless `value` is `"1"`. */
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
    throw new Error('A no-binding statement has no p')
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
    ...(input.pubkey !== ''
      ? [
          ['p', input.pubkey],
          ['v', BINDING_VALUE],
        ]
      : [['v', input.none ? NO_BINDING_VALUE : WITHDRAWN_BINDING_VALUE]]),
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
  // The first i is the subject, and d proves it. Another one is extra information.
  const subject = iTags[0]?.[1] ?? ''
  const subjectError = getTrustSubjectValidationError({ type: 'i', value: subject })
  if (subjectError) errors.push(subjectError)
  const scope = parsePlatformScopeTag(tagsNamed(event.tags, 's'), errors)
  const binding = readBindingTags(event.tags)
  if ('error' in binding) errors.push(binding.error)
  if (
    d &&
    scope &&
    subject
  ) {
    const expected = await buildKind32011D(subject, scope)
    if (d !== expected) errors.push('d tag does not match the avatar and scope')
  }
  if (errors.length === 0 && d && scope && !('error' in binding)) {
    const { value, pubkey } = binding
    return {
      errors,
      statement: {
        event,
        d,
        subject,
        scope,
        value,
        pubkey,
        selfBind: pubkey === event.pubkey,
        none: value === NO_BINDING_VALUE,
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

