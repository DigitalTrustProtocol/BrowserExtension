/**
 * Product context (`c`) for kind 37909 and kind 37910.
 *
 * Both kinds publish and query `rate:information`. The heap walks that
 * path to `rate`, then to the omitted `c`. Kind 37911 has no context.
 * Kind 37914 omits `c` and resolves that empty context only.
 */

export const RATE_INFORMATION_CONTEXT = 'rate:information'

export type TrustContextSubject = {
  type: 'p' | 'e' | 'i'
  value: string
}

export function isPersonTrustSubject(subject: TrustContextSubject): boolean {
  if (subject.type === 'p') return true
  return subject.type === 'i' && subject.value.startsWith('user:id:')
}

export function isPostTrustSubject(subject: TrustContextSubject): boolean {
  return subject.type === 'i' && subject.value.startsWith('post:id:')
}

/** Kind 37909 / 37910 query context. */
export function trustQueryContextForSubject(
  _subject: TrustContextSubject,
): string {
  return RATE_INFORMATION_CONTEXT
}

export function trustPublishContextForSubject(
  subject: TrustContextSubject,
): string {
  return isPersonTrustSubject(subject) ? RATE_INFORMATION_CONTEXT : ''
}

/** Kind 37914 query/publish context. Product ratings omit `c`. */
export function ratingQueryContextForSubject(
  _subject: TrustContextSubject,
): string {
  return ''
}

export function ratingPublishContextForSubject(
  subject: TrustContextSubject,
): string {
  return ratingQueryContextForSubject(subject)
}

/** Spread onto RPC payloads; omit the field when context is empty. */
export function contextField(context: string | undefined): {
  context?: string
} {
  return context ? { context } : {}
}

/**
 * Kind 37909 / 37910 hop bit.
 * Trust writes `delegate="1"` when the field is omitted. `false` is an
 * endpoint (no tag). Neutral, distrust, and delete omit the tag.
 */
export function trustStatementDelegates(
  value: '1' | '0' | '-1' | '',
  delegate?: boolean,
): boolean {
  return value === '1' && delegate !== false
}

/** Composer field. Trust sends the checkbox. Other values omit `delegate`. */
export function trustDelegateField(
  value: '1' | '0' | '-1' | '',
  checked: boolean,
): { delegate?: boolean } {
  if (value !== '1') return {}
  return { delegate: checked }
}
