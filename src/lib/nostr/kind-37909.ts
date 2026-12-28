/**
 * Kind 37909 — global pubkey trust. Subject is one `p`. No scope.
 * Avatar trust is kind 37910. Avatar bind is kind 37911. Ratings are 37914.
 */

import type { Event, EventTemplate } from 'nostr-tools'
import { sanitizeTrustContent } from '../../shared/trust-content'
import {
  ADDRESSABLE_CONTENT_LIMIT,
  HEX_64,
  addressableActiveStatus,
  assertExtraTags,
  assertTimeOrder,
  contentLimitError,
  contextFallbackChain,
  formatUnixSeconds,
  isCanonicalTrustContext,
  isCanonicalTrustLabel,
  isNewerAddressable,
  parseHumanLabelTags,
  parseUnixSecondsTag,
  requireDTag,
  sha256Hex,
  signedEventErrors,
  singleTagValue,
  tagsNamed,
  type AddressableActiveStatus,
} from './addressable-tags'

export {
  ADDRESSABLE_CONTENT_LIMIT as TRUST_STATEMENT_CONTENT_LIMIT,
  ADDRESSABLE_CONTEXT_BYTE_LIMIT as TRUST_CONTEXT_BYTE_LIMIT,
  ADDRESSABLE_LABEL_BYTE_LIMIT as TRUST_LABEL_BYTE_LIMIT,
  ADDRESSABLE_SCOPE_BYTE_LIMIT as TRUST_SCOPE_BYTE_LIMIT,
  canonicalizeNpubHint,
  canonicalizeWebUrl,
  canonicalScopeString,
  canonicalTrustLabels,
  cloneLabelHints,
  contextFallbackChain,
  deriveIdentifierClass,
  getStructuredTrustHintValidationError,
  getTrustSubjectValidationError,
  isCanonicalTrustContext,
  isCanonicalTrustLabel,
  isCanonicalTrustScope,
  parseHumanLabelTags,
  parseSingleScopeTags,
  parseStructuredTrustHint,
  parseSubjectHint,
  serializeStructuredTrustHint,
  serializeSubjectHint,
  sha256Hex,
  subjectNpubFromHints,
  type StatementSubject as TrustSubject,
  type SubjectHint,
  type StructuredTrustHint,
} from './addressable-tags'

export const TRUST_STATEMENT_KIND = 37909

const RESERVED_TAGS = new Set([
  'd',
  'p',
  'v',
  'c',
  'delegate',
  'l',
  'x',
  'y',
])

export type TrustValue = '1' | '0' | '-1' | ''
export type TrustStatementActiveStatus = AddressableActiveStatus

export interface BuildKind37909Input {
  /** 64-character lowercase hex pubkey. */
  pubkey: string
  value: TrustValue
  context?: string
  /** Published only when `value` is `"1"`. Omitted means the walk stops. */
  delegate?: boolean
  labels?: string[]
  activationTime?: number
  expirationTime?: number
  content?: string
  createdAt: number
  /** The platform account the author was looking at. Information only: not in `d`. */
  account?: { id: string; scope: string }
  extraTags?: string[][]
}

export interface ParsedKind37909 {
  event: Event
  d: string
  /** Subject pubkey. */
  pubkey: string
  /** Same pubkey, kept so callers can read a subject tuple. */
  subject: { type: 'p'; value: string }
  value: TrustValue
  context: string
  /** True only when `v` is `"1"` and `delegate` is `"1"`. */
  delegate: boolean
  labels: string[]
  labelHints?: Record<string, string>
  activationTime?: number
  expirationTime?: number
  content: string
}

export interface Kind37909ValidationOptions {
  verifyEvent?: boolean
}

export type Kind37909ValidationResult =
  | { valid: true; statement: ParsedKind37909 }
  | { valid: false; errors: string[] }

export interface ReducedKind37909 {
  statements: ParsedKind37909[]
  rejected: Array<{ event: Event; errors: string[] }>
}

export class Kind37909ValidationError extends Error {
  readonly errors: string[]

  constructor(errors: string[]) {
    super(errors.join('; '))
    this.name = 'Kind37909ValidationError'
    this.errors = errors
  }
}

export function isTrustValue(value: string): value is TrustValue {
  return value === '1' || value === '0' || value === '-1' || value === ''
}

export function buildKind37909Material(pubkey: string, context = ''): string {
  return `p:${pubkey}:${context}`
}

export async function buildKind37909D(
  pubkey: string,
  context = '',
): Promise<string> {
  if (!HEX_64.test(pubkey)) {
    throw new Error('p subject must contain 64 lowercase hexadecimal characters')
  }
  if (!isCanonicalTrustContext(context)) {
    throw new Error('Context is not canonical')
  }
  return sha256Hex(buildKind37909Material(pubkey, context))
}

function validateBuildInput(input: BuildKind37909Input): void {
  if (!HEX_64.test(input.pubkey)) {
    throw new Error('p subject must contain 64 lowercase hexadecimal characters')
  }
  if (!isTrustValue(input.value)) {
    throw new Error('Trust value must be 1, 0, -1, or empty')
  }
  if (!isCanonicalTrustContext(input.context ?? '')) {
    throw new Error('Context is not canonical')
  }
  for (const label of input.labels ?? []) {
    if (!isCanonicalTrustLabel(label)) throw new Error('Label is not canonical')
  }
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

export async function buildKind37909Event(
  input: BuildKind37909Input,
): Promise<EventTemplate> {
  validateBuildInput(input)
  const context = input.context ?? ''
  const tags: string[][] = [
    ['d', await buildKind37909D(input.pubkey, context)],
    ['p', input.pubkey],
    ['v', input.value],
  ]
  if (context !== '') tags.push(['c', context])
  if (input.value === '1' && input.delegate === true) {
    tags.push(['delegate', '1'])
  }
  for (const label of input.labels ?? []) {
    if (!tags.some((tag) => tag[0] === 'l' && tag[1] === label)) {
      tags.push(['l', label])
    }
  }
  if (input.account) tags.push(['i', input.account.id], ['s', input.account.scope])
  if (input.activationTime !== undefined) {
    tags.push(['x', formatUnixSeconds(input.activationTime, 'activationTime')])
  }
  if (input.expirationTime !== undefined) {
    tags.push(['y', formatUnixSeconds(input.expirationTime, 'expirationTime')])
  }
  tags.push(...(input.extraTags ?? []).map((tag) => [...tag]))
  return {
    kind: TRUST_STATEMENT_KIND,
    created_at: input.createdAt,
    content: input.content ?? '',
    tags,
  }
}

export function readDelegate(
  tags: string[][],
  value: string | undefined,
  errors: string[],
): boolean {
  const delegateTags = tagsNamed(tags, 'delegate')
  if (delegateTags.length > 1) {
    errors.push('Event must contain at most one delegate tag')
    return false
  }
  if (value !== '1' || delegateTags.length === 0) return false
  return delegateTags[0]?.[1] === '1'
}

async function inspectKind37909(
  event: Event,
  options: Kind37909ValidationOptions,
): Promise<{ errors: string[]; statement?: ParsedKind37909 }> {
  const shapeErrors = signedEventErrors(event, TRUST_STATEMENT_KIND, options)
  if (shapeErrors.length === 1 && shapeErrors[0] === 'Event does not have a valid Nostr event shape') {
    return { errors: shapeErrors }
  }
  const errors = [...shapeErrors]
  const d = requireDTag(tagsNamed(event.tags, 'd'), errors)
  // The first p is the subject, and d proves it. Another one is extra information.
  const pTags = tagsNamed(event.tags, 'p')
  if (pTags.length === 0) errors.push('Event must contain a p tag')
  const pubkey = (pTags[0]?.[1] ?? '').toLowerCase()
  if (pTags.length > 0 && !HEX_64.test(pubkey)) {
    errors.push('p subject must contain 64 lowercase hexadecimal characters')
  }
  const value = singleTagValue(tagsNamed(event.tags, 'v'), 'v', errors, 'required')
  if (value !== undefined && !isTrustValue(value)) {
    errors.push('Trust value must be 1, 0, -1, or empty')
  }
  const contextTags = tagsNamed(event.tags, 'c')
  const context = singleTagValue(contextTags, 'c', errors, 'optional') ?? ''
  if (contextTags.length <= 1 && !isCanonicalTrustContext(context)) {
    errors.push('Context is not canonical')
  }
  const delegate = readDelegate(event.tags, value, errors)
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
    HEX_64.test(pubkey) &&
    isCanonicalTrustContext(context)
  ) {
    const expected = await buildKind37909D(pubkey, context)
    if (d !== expected) {
      errors.push('d tag does not match the pubkey and context')
    }
  }
  if (errors.length === 0 && d && isTrustValue(value ?? '')) {
    return {
      errors,
      statement: {
        event,
        d,
        pubkey,
        subject: { type: 'p', value: pubkey },
        value: value as TrustValue,
        context,
        delegate,
        labels,
        ...(labelHints !== undefined ? { labelHints } : {}),
        content: sanitizeTrustContent(event.content, ADDRESSABLE_CONTENT_LIMIT),
        ...(activationTime !== undefined ? { activationTime } : {}),
        ...(expirationTime !== undefined ? { expirationTime } : {}),
      },
    }
  }
  return { errors }
}

export async function validateKind37909Event(
  event: unknown,
  options: Kind37909ValidationOptions = {},
): Promise<Kind37909ValidationResult> {
  if (
    typeof event !== 'object' ||
    event === null ||
    !('id' in event) ||
    !('sig' in event)
  ) {
    return { valid: false, errors: ['A complete signed Nostr event is required'] }
  }
  const inspection = await inspectKind37909(event as Event, options)
  return inspection.statement
    ? { valid: true, statement: inspection.statement }
    : { valid: false, errors: inspection.errors }
}

export async function parseKind37909Event(
  event: Event,
  options: Kind37909ValidationOptions = {},
): Promise<ParsedKind37909> {
  const result = await validateKind37909Event(event, options)
  if (!result.valid) throw new Kind37909ValidationError(result.errors)
  return result.statement
}

export function isNewerKind37909Replacement(
  candidate: ParsedKind37909,
  current: ParsedKind37909,
): boolean {
  if (
    candidate.event.pubkey !== current.event.pubkey ||
    candidate.d !== current.d
  ) {
    throw new Error('Replacement candidates must have the same author and d tag')
  }
  return isNewerAddressable(candidate.event, current.event)
}

export async function reduceKind37909Events(
  events: readonly Event[],
  options: Kind37909ValidationOptions = {},
): Promise<ReducedKind37909> {
  const byAddress = new Map<string, ParsedKind37909>()
  const rejected: ReducedKind37909['rejected'] = []
  for (const event of events) {
    const result = await validateKind37909Event(event, options)
    if (!result.valid) {
      rejected.push({ event, errors: result.errors })
      continue
    }
    const key = `${event.pubkey}:${result.statement.d}`
    const current = byAddress.get(key)
    if (!current || isNewerKind37909Replacement(result.statement, current)) {
      byAddress.set(key, result.statement)
    }
  }
  return {
    statements: [...byAddress.values()].sort(
      (left, right) =>
        right.event.created_at - left.event.created_at ||
        left.event.id.localeCompare(right.event.id),
    ),
    rejected,
  }
}

export function getTrustStatementActiveStatus(
  statement: ParsedKind37909,
  now: number,
): TrustStatementActiveStatus {
  return addressableActiveStatus(
    statement.value === '',
    statement.activationTime,
    statement.expirationTime,
    now,
  )
}

export function resolveTrustStatementContext(
  statements: readonly ParsedKind37909[],
  requestedContext: string,
): ParsedKind37909 | undefined {
  for (const context of contextFallbackChain(requestedContext)) {
    const statement = statements.find((candidate) => candidate.context === context)
    if (statement && statement.value !== '') return statement
  }
  return undefined
}

