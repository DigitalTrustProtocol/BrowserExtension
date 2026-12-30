import { parseCanonicalTwitterSubject } from '../shared/x-identity'
import { cloneLabelHints } from '../lib/nostr/kind-37909'
import { eventRecordSubject } from '../lib/nostr/nip37909'
import { newestFirst } from './incoming'
import { trustEdgeValue } from './trust/Edge'
import type { EventRecord } from '../storage/types'
import type { ResolvedStatement } from './types'

/** Cap for outgoing statements about people returned to Notes, newest first. */
export const MAX_OUTGOING_TRUST_STATEMENTS = 1_000

function authorKey(author: string): string {
  return author.trim().toLowerCase()
}

/** True when one of `authorPubkeys` made this active statement about an X user or a key. */
export function isOutgoingUserStatement(
  statement: EventRecord,
  authorPubkeys: ReadonlySet<string>,
): boolean {
  if (!authorPubkeys.has(authorKey(statement.pubkey))) return false
  if (trustEdgeValue(statement) === undefined) return false
  const subject = eventRecordSubject(statement)
  if (!subject) return false
  if (subject.type === 'p') return true
  return (
    subject.type === 'i' &&
    parseCanonicalTwitterSubject(subject.value)?.type === 'account'
  )
}

export function toOutgoingResolvedStatement(
  statement: EventRecord,
): ResolvedStatement {
  const subject = eventRecordSubject(statement)!
  const labelHints = cloneLabelHints(statement.labelHints)
  const value = trustEdgeValue(statement) ?? 0
  return {
    eventId: statement.id,
    connectionKey: statement.addressKey,
    author: statement.pubkey,
    subject: { ...subject },
    context: statement.c,
    requestedContext: statement.c,
    contextMatch: 'exact',
    value,
    createdAt: statement.created_at,
    ...(statement.x !== undefined
      ? { activeFrom: statement.x }
      : {}),
    ...(statement.y !== undefined
      ? { activeUntil: statement.y }
      : {}),
    ...(statement.content !== undefined && statement.content !== ''
      ? { content: statement.content }
      : {}),
    ...(statement.l.length > 0
      ? { labels: [...statement.l] }
      : {}),
    ...(labelHints !== undefined ? { labelHints } : {}),
    distance: 0,
  }
}

export function selectOutgoingUserStatements(
  statements: readonly EventRecord[],
  authorPubkeys: ReadonlySet<string>,
): {
  statements: ResolvedStatement[]
  truncated: boolean
} {
  const authors = new Set(
    [...authorPubkeys].map((pubkey) => authorKey(pubkey)).filter(Boolean),
  )
  if (authors.size === 0) {
    return { statements: [], truncated: false }
  }
  // About one subject the author's most specific context counts, like in the walk.
  const current = new Map<string, EventRecord>()
  for (const statement of statements) {
    if (!isOutgoingUserStatement(statement, authors)) continue
    const slot = `${authorKey(statement.pubkey)}:${statement.kind}:${statement.p || statement.i}`
    const known = current.get(slot)
    if (!known || statement.c.length > known.c.length) current.set(slot, statement)
  }
  const matched = newestFirst([...current.values()]).map(toOutgoingResolvedStatement)
  const truncated = matched.length > MAX_OUTGOING_TRUST_STATEMENTS
  return {
    statements: truncated
      ? matched.slice(0, MAX_OUTGOING_TRUST_STATEMENTS)
      : matched,
    truncated,
  }
}

export function outgoingTargetTwitterId(
  statement: Pick<ResolvedStatement, 'subject'>,
): string | undefined {
  if (statement.subject.type !== 'i') return undefined
  const parsed = parseCanonicalTwitterSubject(statement.subject.value)
  return parsed?.type === 'account' ? parsed.twitterId : undefined
}
