/**
 * Shared addressable-event helpers for kinds 32009, 32010, 32011, and 32014.
 * Each kind builds its own `d` material.
 */

import { getEventHash, nip19, validateEvent, verifyEvent, type Event } from 'nostr-tools'
import { parseCanonicalTwitterSubject } from '../../shared/x-identity'
import { sanitizeTrustContent } from '../../shared/trust-content'

export const ADDRESSABLE_CONTENT_LIMIT = 1024
export const ADDRESSABLE_CONTEXT_BYTE_LIMIT = 128
export const ADDRESSABLE_SCOPE_BYTE_LIMIT = 128
export const ADDRESSABLE_LABEL_BYTE_LIMIT = ADDRESSABLE_CONTEXT_BYTE_LIMIT

export const HEX_64 = /^[0-9a-f]{64}$/

const CONTEXT_GRAMMAR =
  /^[a-z0-9][a-z0-9._-]*(?::[a-z0-9][a-z0-9._-]*)*$/
const IDENTIFIER_CLASS_GRAMMAR =
  /^[a-z0-9][a-z0-9._-]*(?::[a-z0-9][a-z0-9._-]*)*$/
const HINT_NAME_GRAMMAR = /^[a-z0-9][a-z0-9._-]*$/
const PLATFORM_SCOPE_GRAMMAR = /^[a-z0-9][a-z0-9._-]*$/
const UNIX_SECONDS = /^\d+$/

export type StatementSubject =
  | { type: 'p'; value: string }
  | { type: 'e'; value: string }
  | { type: 'i'; value: string }

export interface StructuredTrustHint {
  class: string
  property: string
  value: string
}

export type SubjectHint =
  | { kind: 'structured'; class: string; property: string; value: string }
  | { kind: 'npub'; npub: string }

export type AddressableActiveStatus =
  | 'active'
  | 'cancelled'
  | 'not_yet_active'
  | 'expired'

export function utf8Length(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

export function unicodeCharacterLength(value: string): number {
  return [...value].length
}

function bytesToHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  )
  return bytesToHex(digest)
}

export function isCanonicalTrustContext(context: string): boolean {
  return (
    context === '' ||
    (utf8Length(context) <= ADDRESSABLE_CONTEXT_BYTE_LIMIT &&
      CONTEXT_GRAMMAR.test(context))
  )
}

/** Loose scope used by ratings (`*` is global). */
export function isCanonicalTrustScope(scope: string): boolean {
  return (
    scope.length > 0 &&
    utf8Length(scope) <= ADDRESSABLE_SCOPE_BYTE_LIMIT &&
    scope === scope.toLowerCase()
  )
}

/** Platform scope on kinds 32010 and 32011. `*` is not a scope. */
export function isPlatformScope(scope: string): boolean {
  return (
    scope !== '*' &&
    utf8Length(scope) <= ADDRESSABLE_SCOPE_BYTE_LIMIT &&
    PLATFORM_SCOPE_GRAMMAR.test(scope)
  )
}

export function isCanonicalTrustLabel(label: string): boolean {
  return (
    label.length > 0 &&
    utf8Length(label) <= ADDRESSABLE_LABEL_BYTE_LIMIT &&
    CONTEXT_GRAMMAR.test(label)
  )
}

export function isIdentifierClass(value: string): boolean {
  return IDENTIFIER_CLASS_GRAMMAR.test(value)
}

export function canonicalTrustLabels(labels: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const label of labels) {
    if (seen.has(label)) continue
    seen.add(label)
    result.push(label)
  }
  return result
}

export function cloneLabelHints(
  hints: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (hints === undefined) return undefined
  const next: Record<string, string> = {}
  for (const [key, value] of Object.entries(hints)) {
    if (key !== '' && value !== '') next[key] = value
  }
  return Object.keys(next).length === 0 ? undefined : next
}

export function parseHumanLabelTags(
  labelTags: string[][],
  errors: string[],
  isCanonicalLabel: (label: string) => boolean,
): { labels: string[]; labelHints?: Record<string, string> } {
  const labels: string[] = []
  const labelHints: Record<string, string> = {}
  for (const tag of labelTags) {
    if (tag.length < 2 || tag[1] === '') {
      errors.push('Each l tag must contain a non-empty label')
      continue
    }
    if (!isCanonicalLabel(tag[1])) {
      errors.push('Label is not canonical')
      continue
    }
    const value = tag[1]
    if (!labels.includes(value)) labels.push(value)
    const rawHint = tag[2]
    if (
      typeof rawHint === 'string' &&
      rawHint !== '' &&
      labelHints[value] === undefined
    ) {
      const hint = sanitizeTrustContent(rawHint, ADDRESSABLE_CONTENT_LIMIT)
      if (hint !== '') labelHints[value] = hint
    }
  }
  const hints = cloneLabelHints(labelHints)
  return {
    labels: canonicalTrustLabels(labels),
    ...(hints !== undefined ? { labelHints: hints } : {}),
  }
}

export function assertSingleCanonicalScope(scopes: readonly string[]): void {
  if (scopes.length !== 1) {
    throw new Error('Event must contain exactly one scope')
  }
  if (!isCanonicalTrustScope(scopes[0] ?? '')) {
    throw new Error('Scope is not canonical')
  }
}

export function canonicalScopeString(scopes: readonly string[]): string {
  assertSingleCanonicalScope(scopes)
  return scopes[0] ?? ''
}

export function parseSingleScopeTags(
  scopeTags: readonly string[][],
  errors: string[],
): string[] {
  if (scopeTags.length !== 1) {
    errors.push('Event must contain exactly one s tag')
    return []
  }
  const tag = scopeTags[0] ?? []
  if (tag.length !== 2) {
    errors.push('Each s tag must contain exactly one scope value')
    return []
  }
  if (!isCanonicalTrustScope(tag[1] ?? '')) {
    errors.push('Scope is not canonical')
    return []
  }
  return [tag[1] ?? '']
}

export function parsePlatformScopeTag(
  scopeTags: readonly string[][],
  errors: string[],
): string | undefined {
  if (scopeTags.length !== 1 || scopeTags[0]?.length !== 2) {
    errors.push('Event must contain exactly one s tag')
    return undefined
  }
  const scope = scopeTags[0]?.[1] ?? ''
  if (!isPlatformScope(scope)) {
    errors.push('Scope is not a platform scope')
    return undefined
  }
  return scope
}

export function getStructuredTrustHintValidationError(
  hint: StructuredTrustHint,
): string | undefined {
  if (typeof hint.class !== 'string' || !HINT_NAME_GRAMMAR.test(hint.class)) {
    return 'Hint class must be a lowercase protocol name'
  }
  if (
    typeof hint.property !== 'string' ||
    !HINT_NAME_GRAMMAR.test(hint.property)
  ) {
    return 'Hint property must be a lowercase protocol name'
  }
  if (typeof hint.value !== 'string' || hint.value.length === 0) {
    return 'Hint value must be non-empty'
  }
  return undefined
}

export function serializeStructuredTrustHint(hint: StructuredTrustHint): string {
  const error = getStructuredTrustHintValidationError(hint)
  if (error) throw new Error(error)
  return `${hint.class}:${hint.property}:${hint.value}`
}

export function parseStructuredTrustHint(
  value: string,
): StructuredTrustHint | undefined {
  const firstSeparator = value.indexOf(':')
  const secondSeparator = value.indexOf(':', firstSeparator + 1)
  if (firstSeparator <= 0 || secondSeparator <= firstSeparator + 1) {
    return undefined
  }
  const hint = {
    class: value.slice(0, firstSeparator),
    property: value.slice(firstSeparator + 1, secondSeparator),
    value: value.slice(secondSeparator + 1),
  }
  return getStructuredTrustHintValidationError(hint) === undefined
    ? hint
    : undefined
}

export function canonicalizeNpubHint(value: string): string | undefined {
  const trimmed = value.trim()
  if (!trimmed.toLowerCase().startsWith('npub1')) return undefined
  try {
    const decoded = nip19.decode(trimmed)
    if (decoded.type !== 'npub') return undefined
    const hex =
      typeof decoded.data === 'string' ? decoded.data.toLowerCase() : undefined
    if (!hex || !HEX_64.test(hex)) return undefined
    return nip19.npubEncode(hex).toLowerCase()
  } catch {
    return undefined
  }
}

export function serializeSubjectHint(hint: SubjectHint): string {
  if (hint.kind === 'npub') {
    const npub = canonicalizeNpubHint(hint.npub)
    if (!npub) throw new Error('Subject npub hint is not a valid npub')
    return npub
  }
  return serializeStructuredTrustHint({
    class: hint.class,
    property: hint.property,
    value: hint.value,
  })
}

export function parseSubjectHint(value: string): SubjectHint | undefined {
  const npub = canonicalizeNpubHint(value)
  if (npub) return { kind: 'npub', npub }
  const structured = parseStructuredTrustHint(value)
  if (!structured) return undefined
  return { kind: 'structured', ...structured }
}

export function subjectNpubFromHints(
  hints: readonly SubjectHint[],
): string | undefined {
  for (const hint of hints) {
    if (hint.kind === 'npub') return hint.npub
  }
  return undefined
}

export function contextFallbackChain(context: string): string[] {
  if (!isCanonicalTrustContext(context)) {
    throw new Error('Context is not canonical')
  }
  if (context === '') return ['']
  const segments = context.split(':')
  const contexts: string[] = []
  for (let length = segments.length; length > 0; length -= 1) {
    contexts.push(segments.slice(0, length).join(':'))
  }
  contexts.push('')
  return contexts
}

export function canonicalizeWebUrl(value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('Web subject must contain an absolute URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Web subject URL must use http or https')
  }
  url.hash = ''
  if (
    (url.protocol === 'http:' && url.port === '80') ||
    (url.protocol === 'https:' && url.port === '443')
  ) {
    url.port = ''
  }
  return url.toString()
}

export function deriveIdentifierClass(iValue: string): string | undefined {
  if (/^user:id:\d+$/.test(iValue)) return 'user:id'
  if (/^post:id:\d+$/.test(iValue)) return 'post:id'
  if (/^hash:[0-9a-f]{64}$/.test(iValue)) return 'hash'
  if (iValue.startsWith('web:')) return 'web'
  if (/^nostr:profile:[0-9a-f]{64}$/.test(iValue)) return 'nostr:profile'
  if (/^nostr:pubkey:[0-9a-f]{64}$/.test(iValue)) return 'nostr:pubkey'
  if (iValue.startsWith('nostr:addr:')) return 'nostr:addr'
  return undefined
}

function validateIdentifierSubject(value: string): string | undefined {
  if (parseCanonicalTwitterSubject(value)) return undefined
  if (/^ext:(?:twitter|x)[._:]/.test(value) || /^ext:twitter_/.test(value)) {
    return 'Identifier subjects must not use ext:twitter_* or ext:x:* forms'
  }
  if (value.startsWith('user:id:') && !/^user:id:\d+$/.test(value)) {
    return 'user:id subject must end in decimal digits'
  }
  if (value.startsWith('post:id:') && !/^post:id:\d+$/.test(value)) {
    return 'post:id subject must end in decimal digits'
  }
  if (/^hash:[0-9a-f]{64}$/.test(value)) return undefined
  if (value.startsWith('hash:')) {
    return 'Hash subject must contain 64 lowercase hexadecimal characters'
  }
  if (value.startsWith('web:')) {
    const rawUrl = value.slice(4)
    try {
      return canonicalizeWebUrl(rawUrl) === rawUrl
        ? undefined
        : 'Web subject URL is not canonical'
    } catch (error) {
      return error instanceof Error ? error.message : 'Invalid web subject'
    }
  }
  if (/^nostr:(?:profile|pubkey):[0-9a-f]{64}$/.test(value)) return undefined
  if (value.startsWith('nostr:addr:')) {
    const address = /^(0|[1-9]\d*):([0-9a-f]{64}):(.*)$/.exec(
      value.slice('nostr:addr:'.length),
    )
    if (address && Number.isSafeInteger(Number(address[1]))) return undefined
    return 'Nostr address subject must contain a canonical kind:pubkey:identifier coordinate'
  }
  return 'Identifier subject must be a normalized typed identifier'
}

export function getTrustSubjectValidationError(
  subject: StatementSubject,
): string | undefined {
  if (subject.type === 'p' || subject.type === 'e') {
    return HEX_64.test(subject.value)
      ? undefined
      : `${subject.type} subject must contain 64 lowercase hexadecimal characters`
  }
  if (subject.type === 'i') return validateIdentifierSubject(subject.value)
  return 'Unsupported subject tag'
}

export function tagsNamed(tags: readonly string[][], name: string): string[][] {
  return tags.filter((tag) => tag[0] === name)
}

export function formatUnixSeconds(value: number, name: string): string {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative safe integer`)
  }
  return String(value)
}

export function parseUnixSecondsTag(
  tag: string[] | undefined,
  name: string,
  errors: string[],
): number | undefined {
  if (!tag) return undefined
  if (tag.length !== 2 || !UNIX_SECONDS.test(tag[1] ?? '')) {
    errors.push(`${name} tag must contain one base-10 Unix-second integer`)
    return undefined
  }
  const parsed = Number(tag[1])
  if (!Number.isSafeInteger(parsed)) {
    errors.push(`${name} tag exceeds the safe integer range`)
    return undefined
  }
  return parsed
}

export function assertTimeOrder(
  activationTime: number | undefined,
  expirationTime: number | undefined,
): void {
  if (
    activationTime !== undefined &&
    expirationTime !== undefined &&
    activationTime > expirationTime
  ) {
    throw new Error('activationTime must be less than or equal to expirationTime')
  }
}

export function contentLimitError(
  content: string,
  limit = ADDRESSABLE_CONTENT_LIMIT,
): string | undefined {
  if (unicodeCharacterLength(content) > limit) {
    return `Content must not exceed ${limit} Unicode characters`
  }
  return undefined
}

export function assertExtraTags(
  extraTags: readonly string[][] | undefined,
  reserved: ReadonlySet<string>,
): void {
  for (const tag of extraTags ?? []) {
    if (
      !Array.isArray(tag) ||
      tag.length === 0 ||
      tag.some((part) => typeof part !== 'string')
    ) {
      throw new Error('Extra tags must be non-empty arrays of strings')
    }
    if (reserved.has(tag[0] ?? '')) {
      throw new Error(`Extra tags must not contain reserved ${tag[0]} tags`)
    }
  }
}

export function signedEventErrors(
  event: Event,
  expectedKind: number,
  options: { verifyEvent?: boolean; contentLimit?: number } = {},
): string[] {
  const errors: string[] = []
  const contentLimit = options.contentLimit ?? ADDRESSABLE_CONTENT_LIMIT
  if (!validateEvent(event)) {
    return ['Event does not have a valid Nostr event shape']
  }
  if (event.kind !== expectedKind) {
    errors.push(`Event kind must be ${expectedKind}`)
  }
  if (!Number.isSafeInteger(event.created_at) || event.created_at < 0) {
    errors.push('created_at must be a non-negative safe integer')
  }
  const contentError = contentLimitError(event.content, contentLimit)
  if (contentError) errors.push(contentError)
  if (options.verifyEvent === false) return errors
  if (!HEX_64.test(event.id)) {
    errors.push('Event id must be 64 lowercase hexadecimal characters')
    return errors
  }
  const uncached = {
    id: event.id,
    pubkey: event.pubkey,
    created_at: event.created_at,
    kind: event.kind,
    tags: event.tags.map((tag) => [...tag]),
    content: event.content,
    sig: event.sig,
  }
  if (getEventHash(uncached) !== event.id) {
    errors.push('Event id does not match its serialized event hash')
  } else if (!verifyEvent(uncached)) {
    errors.push('Event signature is invalid')
  }
  return errors
}

/** How far ahead of the reader's clock an event may be dated. */
export const MAX_FUTURE_SECONDS = 600

/**
 * A newer date wins the slot, so an event dated far ahead would lock it. Such
 * an event is not stored. It can be accepted later, when its date is reached.
 */
export function isFutureDated(createdAt: number, nowSeconds: number): boolean {
  return createdAt > nowSeconds + MAX_FUTURE_SECONDS
}

export function isNewerAddressable(
  candidate: { created_at: number; id: string },
  current: { created_at: number; id: string },
): boolean {
  return (
    candidate.created_at > current.created_at ||
    (candidate.created_at === current.created_at && candidate.id < current.id)
  )
}

export function addressableActiveStatus(
  cleared: boolean,
  activationTime: number | undefined,
  expirationTime: number | undefined,
  now: number,
): AddressableActiveStatus {
  if (!Number.isSafeInteger(now) || now < 0) {
    throw new Error('now must be a non-negative safe integer')
  }
  if (cleared) return 'cancelled'
  if (activationTime !== undefined && now < activationTime) return 'not_yet_active'
  if (expirationTime !== undefined && now > expirationTime) return 'expired'
  return 'active'
}

export function singleTagValue(
  tags: readonly string[][],
  name: string,
  errors: string[],
  presence: 'required' | 'optional',
): string | undefined {
  if (tags.length > 1) {
    errors.push(`Event must contain at most one ${name} tag`)
    return undefined
  }
  if (tags.length === 0) {
    if (presence === 'required') {
      errors.push(`Event must contain exactly one ${name} tag`)
    }
    return undefined
  }
  const tag = tags[0] ?? []
  if (tag.length !== 2) {
    errors.push(`Event must contain exactly one two-element ${name} tag`)
    return undefined
  }
  return tag[1] ?? ''
}

export function requireDTag(tags: readonly string[][], errors: string[]): string | undefined {
  if (tags.length !== 1 || tags[0]?.length !== 2) {
    errors.push('Event must contain exactly one two-element d tag')
    return undefined
  }
  const value = tags[0]?.[1] ?? ''
  if (!HEX_64.test(value)) {
    errors.push('d tag must be 64 lowercase hexadecimal characters')
    return undefined
  }
  return value
}

/** Rating `d` material. Scope is required. Empty context still ends with `:`. */
export function ratingMaterial(
  subject: StatementSubject,
  scope: string,
  context: string,
): string {
  if (subject.type === 'p') return `p:${subject.value}:${scope}:${context}`
  if (subject.type === 'e') return `e:${subject.value}:${scope}:${context}`
  return `${subject.value}:${scope}:${context}`
}

export async function ratingD(
  subject: StatementSubject,
  scope: string,
  context: string,
): Promise<string> {
  return sha256Hex(ratingMaterial(subject, scope, context))
}
