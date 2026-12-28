export const NIP39_EVENT_KIND = 10011
export const X_TRUST_SCOPE = 'x.com'
/** Global scope. Applies in every app that queries `*`, including X. */
export const GLOBAL_TRUST_SCOPE = '*'
export type StatementScopeSubject = {
  type: 'p' | 'e' | 'i'
  value: string
}

/**
 * One scope for a published statement.
 * `p`, `e`, and `nostr:` subjects are global (`*`).
 * `user:id` and `post:id` are `x.com`. `hash:` is `hash`, and a web page is `web`.
 * Any other subject is global (`*`).
 */
export function statementScopeForSubject(subject: StatementScopeSubject): string {
  if (subject.type === 'p' || subject.type === 'e') return GLOBAL_TRUST_SCOPE
  if (
    subject.value.startsWith('user:id:') ||
    subject.value.startsWith('post:id:')
  ) {
    return X_TRUST_SCOPE
  }
  if (subject.value.startsWith('hash:')) return 'hash'
  if (/^https?:\/\//.test(subject.value)) return 'web'
  return GLOBAL_TRUST_SCOPE
}

/**
 * Scopes that apply on x.com: global `*` and explicit `x.com`.
 * Missing `s` and `s=nostr` do not. See docs/architecture.md § Scope policy.
 */
export function isEligibleXTrustScope(scopes: readonly string[]): boolean {
  return (
    scopes.length === 1 &&
    (scopes[0] === GLOBAL_TRUST_SCOPE || scopes[0] === X_TRUST_SCOPE)
  )
}

/** Kind 37914 on X requires the single scope `s=x.com`. */
export function isEligibleXRatingScope(scopes: readonly string[]): boolean {
  return scopes.length === 1 && scopes[0] === X_TRUST_SCOPE
}

/** Higher rank wins when both `*` and `x.com` exist for the same slot. */
export function xTrustScopeRank(scopes: readonly string[]): number {
  if (scopes.length !== 1) return 0
  if (scopes[0] === X_TRUST_SCOPE) return 2
  if (scopes[0] === GLOBAL_TRUST_SCOPE) return 1
  return 0
}

/** The one `s` tag, lowercased. Missing or repeated `s` tags yield an empty list. */
export function scopesFromEventTags(
  tags: readonly (readonly string[])[],
): string[] {
  let scope: string | undefined
  for (const tag of tags) {
    if (tag[0] !== 's') continue
    if (scope !== undefined) return []
    const value = tag[1]
    if (typeof value !== 'string' || value.length === 0) return []
    scope = value.toLowerCase()
  }
  return scope === undefined ? [] : [scope]
}

export function normalizeTwitterHandle(handle: string): string {
  return handle.replace(/^@/, '').toLowerCase()
}

export function isCanonicalTwitterHandle(value: string): boolean {
  return /^[a-z0-9_]{1,15}$/.test(value)
}

export function isTwitterNumericId(value: string): boolean {
  return /^\d+$/.test(value)
}

function requireTwitterNumericId(value: string, name: string): string {
  if (!isTwitterNumericId(value)) {
    throw new Error(`${name} must contain only decimal digits`)
  }

  return value
}

function requireTwitterHandle(handle: string): string {
  const normalized = normalizeTwitterHandle(handle)
  if (!isCanonicalTwitterHandle(normalized)) {
    throw new Error('Twitter handle must be 1-15 letters, digits, or underscores')
  }

  return normalized
}

export function parseTwitterIdFromAuthorMeta(
  authorIdentifier?: string,
): string | undefined {
  if (!authorIdentifier || !isTwitterNumericId(authorIdentifier)) {
    return undefined
  }

  return authorIdentifier
}

export function canonicalTwitterProfileUrl(options: {
  handle?: string
  twitterId?: string
}): string {
  if (options.twitterId !== undefined) {
    return `https://x.com/i/user/${requireTwitterNumericId(options.twitterId, 'twitterId')}`
  }

  if (options.handle) {
    return `https://x.com/${requireTwitterHandle(options.handle)}`
  }

  throw new Error('Twitter profile requires handle or twitterId')
}

export function canonicalTwitterProfileId(options: {
  handle?: string
  twitterId?: string
}): string {
  if (options.twitterId !== undefined) {
    return requireTwitterNumericId(options.twitterId, 'twitterId')
  }

  if (options.handle) {
    return requireTwitterHandle(options.handle)
  }

  throw new Error('Twitter profile requires handle or twitterId')
}

export function canonicalTwitterAccountSubject(twitterId: string): string {
  return `user:id:${requireTwitterNumericId(twitterId, 'twitterId')}`
}

/** `user:id` trust subject when `twitterId` is decimal digits; otherwise omit. */
export function xAccountTrustSubject(
  twitterId: string | undefined,
): { type: 'i'; value: string } | undefined {
  if (typeof twitterId !== 'string' || !isTwitterNumericId(twitterId)) {
    return undefined
  }
  return { type: 'i', value: canonicalTwitterAccountSubject(twitterId) }
}

export function canonicalTwitterPostSubject(postId: string): string {
  return `post:id:${requireTwitterNumericId(postId, 'postId')}`
}

export function canonicalTwitterAccountClass(): 'user:id' {
  return 'user:id'
}

export function canonicalTwitterPostClass(): 'post:id' {
  return 'post:id'
}

export function canonicalTwitterPostUrl(postId: string): string {
  return `https://x.com/i/web/status/${requireTwitterNumericId(postId, 'postId')}`
}

export function canonicalNip39TwitterProofHint(proofPostId: string): string {
  return `post:id:${requireTwitterNumericId(proofPostId, 'proofPostId')}`
}

export function isCanonicalNip39TwitterProofHint(
  hint: string | undefined,
  proofPostId: string,
): boolean {
  return isTwitterNumericId(proofPostId) && hint === `post:id:${proofPostId}`
}

export function parseCanonicalTwitterSubject(
  subject: string,
):
  | { type: 'account'; twitterId: string }
  | { type: 'post'; postId: string }
  | undefined {
  const account = /^user:id:(\d+)$/.exec(subject)
  if (account) {
    return { type: 'account', twitterId: account[1] }
  }

  const post = /^post:id:(\d+)$/.exec(subject)
  if (post) {
    return { type: 'post', postId: post[1] }
  }

  return undefined
}

/** A statement about an X account: the one scope is `x.com` and the id is an X account id. */
export function isXAccountStatement(tags: readonly (readonly string[])[]): boolean {
  const scopes = scopesFromEventTags(tags)
  const subject = tags.find((tag) => tag[0] === 'i')?.[1] ?? ''
  return (
    scopes.length === 1 &&
    scopes[0] === X_TRUST_SCOPE &&
    parseCanonicalTwitterSubject(subject)?.type === 'account'
  )
}

/** A rating Attention reads: the one scope is `x.com` and the id is an X account or post id. */
export function isXRatingStatement(tags: readonly (readonly string[])[]): boolean {
  const subject = tags.find((tag) => tag[0] === 'p' || tag[0] === 'e' || tag[0] === 'i')
  return (
    isEligibleXRatingScope(scopesFromEventTags(tags)) &&
    subject?.[0] === 'i' &&
    isXIdentitySubject(subject[1] ?? '')
  )
}

/** True for an X account or post id. */
export function isXIdentitySubject(subject: string): boolean {
  return parseCanonicalTwitterSubject(subject) !== undefined
}

export function buildNip39TwitterLinkTags(
  handle: string,
  twitterId: string,
  proofTweetId?: string,
): string[][] {
  const normalizedHandle = requireTwitterHandle(handle)
  requireTwitterNumericId(twitterId, 'twitterId')
  if (proofTweetId === undefined) {
    return [
      ['i', `twitter:${normalizedHandle}`],
      ['i', `twitter_id:${twitterId}`],
    ]
  }

  requireTwitterNumericId(proofTweetId, 'proofTweetId')
  return [
    [
      'i',
      `twitter:${normalizedHandle}`,
      proofTweetId,
      canonicalNip39TwitterProofHint(proofTweetId),
    ],
    [
      'i',
      `twitter_id:${twitterId}`,
      proofTweetId,
      canonicalNip39TwitterProofHint(proofTweetId),
    ],
  ]
}
