/**
 * Kind 32009 — global pubkey trust. Subject is one `p`. No scope.
 * Avatar trust is kind 32010. Avatar bind is kind 32011. Ratings are 32014.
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

export const TRUST_STATEMENT_KIND = 32009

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

export interface BuildKind32009Input {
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
  extraTags?: string[][]
}

export interface ParsedKind32009 {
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

export interface Kind32009ValidationOptions {
  verifyEvent?: boolean
}

export type Kind32009ValidationResult =
  | { valid: true; statement: ParsedKind32009 }
  | { valid: false; errors: string[] }

export interface ReducedKind32009 {
  statements: ParsedKind32009[]
  rejected: Array<{ event: Event; errors: string[] }>
}

export class Kind32009ValidationError extends Error {
  readonly errors: string[]

  constructor(errors: string[]) {
    super(errors.join('; '))
    this.name = 'Kind32009ValidationError'
    this.errors = errors
  }
}

export function isTrustValue(value: string): value is TrustValue {
  return value === '1' || value === '0' || value === '-1' || value === ''
}

export function buildKind32009Material(pubkey: string, context = ''): string {
  return `p:${pubkey}:${context}`
}

export async function buildKind32009D(
  pubkey: string,
  context = '',
): Promise<string> {
  if (!HEX_64.test(pubkey)) {
    throw new Error('p subject must contain 64 lowercase hexadecimal characters')
  }
  if (!isCanonicalTrustContext(context)) {
    throw new Error('Context is not canonical')
  }
  return sha256Hex(buildKind32009Material(pubkey, context))
}

function validateBuildInput(input: BuildKind32009Input): void {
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

export async function buildKind32009Event(
  input: BuildKind32009Input,
): Promise<EventTemplate> {
  validateBuildInput(input)
  const context = input.context ?? ''
  const tags: string[][] = [
    ['d', await buildKind32009D(input.pubkey, context)],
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
  const tag = delegateTags[0] ?? []
  if (tag.length !== 2) {
    errors.push('delegate tag must contain one value')
    return false
  }
  return tag[1] === '1'
}

async function inspectKind32009(
  event: Event,
  options: Kind32009ValidationOptions,
): Promise<{ errors: string[]; statement?: ParsedKind32009 }> {
  const shapeErrors = signedEventErrors(event, TRUST_STATEMENT_KIND, options)
  if (shapeErrors.length === 1 && shapeErrors[0] === 'Event does not have a valid Nostr event shape') {
    return { errors: shapeErrors }
  }
  const errors = [...shapeErrors]
  const d = requireDTag(tagsNamed(event.tags, 'd'), errors)
  const pTags = tagsNamed(event.tags, 'p')
  if (pTags.length !== 1 || (pTags[0]?.length ?? 0) < 2) {
    errors.push('Event must contain exactly one p tag')
  }
  const pubkey = (pTags[0]?.[1] ?? '').toLowerCase()
  if (pTags.length === 1 && !HEX_64.test(pubkey)) {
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
    errors,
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
    isCanonicalTrustContext(context) &&
    pTags.length === 1
  ) {
    const expected = await buildKind32009D(pubkey, context)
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

export async function validateKind32009Event(
  event: unknown,
  options: Kind32009ValidationOptions = {},
): Promise<Kind32009ValidationResult> {
  if (
    typeof event !== 'object' ||
    event === null ||
    !('id' in event) ||
    !('sig' in event)
  ) {
    return { valid: false, errors: ['A complete signed Nostr event is required'] }
  }
  const inspection = await inspectKind32009(event as Event, options)
  return inspection.statement
    ? { valid: true, statement: inspection.statement }
    : { valid: false, errors: inspection.errors }
}

export async function parseKind32009Event(
  event: Event,
  options: Kind32009ValidationOptions = {},
): Promise<ParsedKind32009> {
  const result = await validateKind32009Event(event, options)
  if (!result.valid) throw new Kind32009ValidationError(result.errors)
  return result.statement
}

export function isNewerKind32009Replacement(
  candidate: ParsedKind32009,
  current: ParsedKind32009,
): boolean {
  if (
    candidate.event.pubkey !== current.event.pubkey ||
    candidate.d !== current.d
  ) {
    throw new Error('Replacement candidates must have the same author and d tag')
  }
  return isNewerAddressable(candidate.event, current.event)
}

export async function reduceKind32009Events(
  events: readonly Event[],
  options: Kind32009ValidationOptions = {},
): Promise<ReducedKind32009> {
  const byAddress = new Map<string, ParsedKind32009>()
  const rejected: ReducedKind32009['rejected'] = []
  for (const event of events) {
    const result = await validateKind32009Event(event, options)
    if (!result.valid) {
      rejected.push({ event, errors: result.errors })
      continue
    }
    const key = `${event.pubkey}:${result.statement.d}`
    const current = byAddress.get(key)
    if (!current || isNewerKind32009Replacement(result.statement, current)) {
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
  statement: ParsedKind32009,
  now: number,
): TrustStatementActiveStatus {
  return addressableActiveStatus(
    statement.value === '',
    statement.activationTime,
    statement.expirationTime,
    now,
  )
}

export function isTrustStatementActive(
  statement: ParsedKind32009,
  now: number,
): boolean {
  return getTrustStatementActiveStatus(statement, now) === 'active'
}

export function resolveTrustStatementContext(
  statements: readonly ParsedKind32009[],
  requestedContext: string,
): ParsedKind32009 | undefined {
  for (const context of contextFallbackChain(requestedContext)) {
    const statement = statements.find((candidate) => candidate.context === context)
    if (statement && statement.value !== '') return statement
  }
  return undefined
}

export const buildTrustStatementEvent = buildKind32009Event
export const parseTrustStatementEvent = parseKind32009Event
export const validateTrustStatementEvent = validateKind32009Event
export const reduceTrustStatementEvents = reduceKind32009Events
