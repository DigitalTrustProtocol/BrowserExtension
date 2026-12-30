import { parseCanonicalTwitterSubject } from '../shared/x-identity'
import { cloneLabelHints, TRUST_STATEMENT_KIND } from '../lib/nostr/kind-37909'
import { eventRecordSubject } from '../lib/nostr/nip37909'
import { currentStatement, trustEdgeValue } from './trust/Edge'
import type { EventRecord } from '../storage/types'
import type { ResolvedStatement, TrustSubject } from './types'

/** Cap for incoming 1-hop statements returned to Notes Trusted By, newest first. */
export const MAX_INCOMING_TRUST_STATEMENTS = 1_000

function pubkeyKey(value: string): string {
  return value.trim().toLowerCase()
}

/**
 * True when this winner targets the Notes user: `i:user:id` and/or a bound
 * npub (`p`). Graph neighborhood draws these 1-hop edges even when the
 * authors are outside the operator's last-degree WoT resolve.
 */
export function isIncomingUserStatement(
  statement: EventRecord,
  options: {
    twitterId?: string
    pubkeyHexes: ReadonlySet<string>
  },
): boolean {
  const value = trustEdgeValue(statement)
  if (value === undefined) return false
  const subject = eventRecordSubject(statement)
  if (!subject) return false
  switch (subject.type) {
    case 'i': {
      if (!options.twitterId) return false
      const parsed = parseCanonicalTwitterSubject(subject.value)
      return parsed?.type === 'account' && parsed.twitterId === options.twitterId
    }
    case 'p':
      return options.pubkeyHexes.has(pubkeyKey(subject.value))
    case 'e':
      return false
    default: {
      const _exhaustive: never = subject
      return _exhaustive
    }
  }
}

export function toIncomingResolvedStatement(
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
    distance: 1,
  }
}

export function incomingSubjectKeys(subject: TrustSubject): {
  twitterId?: string
  pubkeyHexes: Set<string>
} {
  const pubkeyHexes = new Set<string>()
  switch (subject.type) {
    case 'p': {
      const hex = pubkeyKey(subject.value)
      if (/^[0-9a-f]{64}$/.test(hex)) pubkeyHexes.add(hex)
      return { pubkeyHexes }
    }
    case 'i': {
      const parsed = parseCanonicalTwitterSubject(subject.value)
      if (parsed?.type === 'account') {
        return { twitterId: parsed.twitterId, pubkeyHexes }
      }
      return { pubkeyHexes }
    }
    case 'e':
      return { pubkeyHexes }
    default: {
      const _exhaustive: never = subject
      return _exhaustive
    }
  }
}

/**
 * Map Graph.in winners to Notes rows.
 * A derived nostr key is the only issuer. An X id is a subject, not an author.
 * An X user and its key are one person: an author with a statement about each
 * is listed once, with the current one (`currentStatement`).
 */
export function selectIncomingUserStatements(
  statements: readonly EventRecord[],
): {
  statements: ResolvedStatement[]
  truncated: boolean
} {
  const active = statements.filter(
    (statement) =>
      trustEdgeValue(statement) !== undefined && eventRecordSubject(statement),
  )
  const listed = newestFirst(currentPerAuthor(active)).map(
    toIncomingResolvedStatement,
  )
  const truncated = listed.length > MAX_INCOMING_TRUST_STATEMENTS
  return {
    statements: truncated
      ? listed.slice(0, MAX_INCOMING_TRUST_STATEMENTS)
      : listed,
    truncated,
  }
}

/** So a cut leaves out the oldest. */
export function newestFirst(statements: readonly EventRecord[]): EventRecord[] {
  return [...statements].sort((a, b) => b.created_at - a.created_at)
}

/** One row per author: about the account or its key, and in the context that counts. */
function currentPerAuthor(statements: readonly EventRecord[]): EventRecord[] {
  const spoken = new Map<string, { account?: EventRecord; key?: EventRecord }>()
  for (const statement of statements) {
    const author = pubkeyKey(statement.pubkey)
    const said = spoken.get(author) ?? {}
    const side = statement.kind === TRUST_STATEMENT_KIND ? 'key' : 'account'
    // Within one side the more specific context counts, like in the walk.
    const known = said[side]
    if (
      !known ||
      statement.c.length > known.c.length ||
      (statement.c.length === known.c.length &&
        statement.created_at > known.created_at)
    ) {
      said[side] = statement
    }
    spoken.set(author, said)
  }
  return statements.filter((statement) => {
    const { account, key } = spoken.get(pubkeyKey(statement.pubkey))!
    return currentStatement(account, key) === statement
  })
}
