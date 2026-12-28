/**
 * Kind 37910 — trust of one platform avatar (`i` + `s`).
 * A hop when `v` is `"1"`, `delegate` is `"1"`, and this author's kind 37911
 * names the pubkey. Otherwise an endpoint.
 */

import type { Event, EventTemplate } from 'nostr-tools'
import { sanitizeTrustContent } from '../../shared/trust-content'
import {
  ADDRESSABLE_CONTENT_LIMIT,
  assertExtraTags,
  assertTimeOrder,
  contentLimitError,
  deriveIdentifierClass,
  formatUnixSeconds,
  getTrustSubjectValidationError,
  isCanonicalTrustContext,
  isCanonicalTrustLabel,
  isPlatformScope,
  parseHumanLabelTags,
  parsePlatformScopeTag,
  parseUnixSecondsTag,
  requireDTag,
  sha256Hex,
  signedEventErrors,
  singleTagValue,
  tagsNamed,
  } from './addressable-tags'
import { isTrustValue, readDelegate, type TrustValue } from './kind-37909'

export const AVATAR_TRUST_KIND = 37910

const RESERVED_TAGS = new Set(['d', 'i', 's', 'v', 'k', 'c', 'delegate', 'l', 'x', 'y'])

export interface BuildKind37910Input {
  /** `i` value, for example `user:id:11348282`. */
  subject: string
  scope: string
  value: TrustValue
  context?: string
  /** Published only when `value` is `"1"`. Omitted means the walk stops. */
  delegate?: boolean
  k?: string
  labels?: string[]
  activationTime?: number
  expirationTime?: number
  content?: string
  createdAt: number
  extraTags?: string[][]
}

export interface ParsedKind37910 {
  event: Event
  d: string
  subject: string
  scope: string
  value: TrustValue
  context: string
  /** True only when `v` is `"1"` and `delegate` is `"1"`. */
  delegate: boolean
  labels: string[]
  labelHints?: Record<string, string>
  k?: string
  activationTime?: number
  expirationTime?: number
  content: string
}

export interface Kind37910ValidationOptions {
  verifyEvent?: boolean
}

export type Kind37910ValidationResult =
  | { valid: true; statement: ParsedKind37910 }
  | { valid: false; errors: string[] }

export class Kind37910ValidationError extends Error {
  readonly errors: string[]

  constructor(errors: string[]) {
    super(errors.join('; '))
    this.name = 'Kind37910ValidationError'
    this.errors = errors
  }
}

export function buildKind37910Material(
  subject: string,
  scope: string,
  context = '',
): string {
  return `${subject}:${scope}:${context}`
}

export async function buildKind37910D(
  subject: string,
  scope: string,
  context = '',
): Promise<string> {
  const subjectError = getTrustSubjectValidationError({ type: 'i', value: subject })
  if (subjectError) throw new Error(subjectError)
  if (!isPlatformScope(scope)) throw new Error('Scope is not a platform scope')
  if (!isCanonicalTrustContext(context)) throw new Error('Context is not canonical')
  return sha256Hex(buildKind37910Material(subject, scope, context))
}

function validateBuildInput(input: BuildKind37910Input): void {
  const subjectError = getTrustSubjectValidationError({
    type: 'i',
    value: input.subject,
  })
  if (subjectError) throw new Error(subjectError)
  if (!isPlatformScope(input.scope)) throw new Error('Scope is not a platform scope')
  if (!isTrustValue(input.value)) {
    throw new Error('Trust value must be 1, 0, -1, or empty')
  }
  if (!isCanonicalTrustContext(input.context ?? '')) {
    throw new Error('Context is not canonical')
  }
  for (const label of input.labels ?? []) {
    if (!isCanonicalTrustLabel(label)) throw new Error('Label is not canonical')
  }
  if (input.k === '') throw new Error('Identifier class must not be empty')
  const contentError = contentLimitError(input.content ?? '')
  if (contentError) throw new Error(contentError)
  formatUnixSeconds(input.createdAt, 'createdAt')
  if (input.activationTime !== undefined) {
    formatUnixSeconds(input.activationTime, 'activationTime')
  }
  if (input.expirationTime !== undefined) {
    formatUnixSeconds(input.expirationTime, 'expirationTime')
  }
  assertTimeOrder(input.activationTime, input.expirationTime)
  assertExtraTags(input.extraTags, RESERVED_TAGS)
}

export async function buildKind37910Event(
  input: BuildKind37910Input,
): Promise<EventTemplate> {
  validateBuildInput(input)
  const context = input.context ?? ''
  const k = input.k ?? deriveIdentifierClass(input.subject)
  const tags: string[][] = [
    ['d', await buildKind37910D(input.subject, input.scope, context)],
    ['i', input.subject],
    ['s', input.scope],
    ['v', input.value],
  ]
  if (input.value === '1' && input.delegate === true) {
    tags.push(['delegate', '1'])
  }
  if (k !== undefined) tags.push(['k', k])
  if (context !== '') tags.push(['c', context])
  const seen = new Set<string>()
  for (const label of input.labels ?? []) {
    if (seen.has(label)) continue
    seen.add(label)
    tags.push(['l', label])
  }
  if (input.activationTime !== undefined) {
    tags.push(['x', formatUnixSeconds(input.activationTime, 'activationTime')])
  }
  if (input.expirationTime !== undefined) {
    tags.push(['y', formatUnixSeconds(input.expirationTime, 'expirationTime')])
  }
  tags.push(...(input.extraTags ?? []).map((tag) => [...tag]))
  return {
    kind: AVATAR_TRUST_KIND,
    created_at: input.createdAt,
    content: input.content ?? '',
    tags,
  }
}

async function inspectKind37910(
  event: Event,
  options: Kind37910ValidationOptions,
): Promise<{ errors: string[]; statement?: ParsedKind37910 }> {
  const shapeErrors = signedEventErrors(event, AVATAR_TRUST_KIND, options)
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
  const value = singleTagValue(tagsNamed(event.tags, 'v'), 'v', errors, 'required')
  if (value !== undefined && !isTrustValue(value)) {
    errors.push('Trust value must be 1, 0, -1, or empty')
  }
  const delegate = readDelegate(event.tags, value, errors)
  const contextTags = tagsNamed(event.tags, 'c')
  const context = singleTagValue(contextTags, 'c', errors, 'optional') ?? ''
  if (contextTags.length <= 1 && !isCanonicalTrustContext(context)) {
    errors.push('Context is not canonical')
  }
  const k = tagsNamed(event.tags, 'k')[0]?.[1] || undefined // Only a hint for filters
  const { labels, labelHints } = parseHumanLabelTags(
    tagsNamed(event.tags, 'l'),
    isCanonicalTrustLabel,
  )
  const activationTime = parseUnixSecondsTag(tagsNamed(event.tags, 'x')[0], 'x', errors)
  const expirationTime = parseUnixSecondsTag(tagsNamed(event.tags, 'y')[0], 'y', errors)
  if (
    activationTime !== undefined &&
    expirationTime !== undefined &&
    activationTime > expirationTime
  ) {
    errors.push('x must be less than or equal to y')
  }
  if (
    d &&
    scope &&
    subject &&
    isCanonicalTrustContext(context)
  ) {
    const expected = await buildKind37910D(subject, scope, context)
    if (d !== expected) errors.push('d tag does not match the avatar, scope, and context')
  }
  if (
    errors.length === 0 &&
    d &&
    scope &&
    isTrustValue(value ?? '')
  ) {
    return {
      errors,
      statement: {
        event,
        d,
        subject,
        scope,
        value: value as TrustValue,
        context,
        delegate,
        labels,
        ...(labelHints !== undefined ? { labelHints } : {}),
        ...(k !== undefined ? { k } : {}),
        content: sanitizeTrustContent(event.content, ADDRESSABLE_CONTENT_LIMIT),
        ...(activationTime !== undefined ? { activationTime } : {}),
        ...(expirationTime !== undefined ? { expirationTime } : {}),
      },
    }
  }
  return { errors }
}

export async function validateKind37910Event(
  event: unknown,
  options: Kind37910ValidationOptions = {},
): Promise<Kind37910ValidationResult> {
  if (
    typeof event !== 'object' ||
    event === null ||
    !('id' in event) ||
    !('sig' in event)
  ) {
    return { valid: false, errors: ['A complete signed Nostr event is required'] }
  }
  const inspection = await inspectKind37910(event as Event, options)
  return inspection.statement
    ? { valid: true, statement: inspection.statement }
    : { valid: false, errors: inspection.errors }
}

export async function parseKind37910Event(
  event: Event,
  options: Kind37910ValidationOptions = {},
): Promise<ParsedKind37910> {
  const result = await validateKind37910Event(event, options)
  if (!result.valid) throw new Kind37910ValidationError(result.errors)
  return result.statement
}

