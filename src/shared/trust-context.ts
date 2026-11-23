/**
 * Product context (`c`) for kind 32009 and kind 32010.
 *
 * Both kinds publish and query `curate:information`. The heap walks that
 * path to `curate`, then to the omitted `c`. Kind 32011 has no context.
 * Kind 32014 omits `c` and resolves that empty context only.
 */

export const CURATE_INFORMATION_CONTEXT = 'curate:information'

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

/** Kind 32009 / 32010 query context. */
export function trustQueryContextForSubject(
  _subject: TrustContextSubject,
): string {
  return CURATE_INFORMATION_CONTEXT
}

export function trustPublishContextForSubject(
  subject: TrustContextSubject,
): string {
  return isPersonTrustSubject(subject) ? CURATE_INFORMATION_CONTEXT : ''
}

/** Kind 32014 query/publish context. Product ratings omit `c`. */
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
 * Kind 32009 / 32010 hop bit.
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
