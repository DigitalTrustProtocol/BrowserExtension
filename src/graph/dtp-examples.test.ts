/**
 * The public examples in docs/examples/dtp-examples.json, answered by the app.
 * They are made from the NIP documents alone (scripts/dtp-examples.mjs), so a
 * failure here means that the documents and the app disagree.
 */
import type { Event } from 'nostr-tools'
import { describe, expect, it } from 'vitest'
import examples from '../../docs/examples/dtp-examples.json'
import { isFutureDated } from '../lib/nostr/addressable-tags'
import { validateKind32009Event } from '../lib/nostr/kind-32009'
import { validateKind32010Event } from '../lib/nostr/kind-32010'
import { validateKind32011Event } from '../lib/nostr/kind-32011'
import { validateKind32014Event } from '../lib/nostr/kind-32014'
import { fillEventRecordColumns } from '../lib/nostr/nip32009'
import { addressKeyForEvent } from '../storage/repository'
import type { EventRecord } from '../storage/types'
import { HeapTrustHarness } from './heap-test-harness'

interface Claim {
  name: string
  event: Event
  valid: boolean
  receivedAt?: number
  reads?: Record<string, unknown>
}
interface Answer {
  name: string
  asker: string
  now: number
  question: { account?: { id: string }; rating?: { id: string }; context: string }
  answer: string | number | null
  claims: Event[]
}
const file = examples as unknown as { claims: Claim[]; answers: Answer[] }

/** What the app reads, in the words of the examples. Undefined when it rejects the claim. */
async function read(event: Event): Promise<Record<string, unknown> | undefined> {
  if (event.kind === 32009 || event.kind === 32010) {
    const result =
      event.kind === 32009 ? await validateKind32009Event(event) : await validateKind32010Event(event)
    if (!result.valid) return undefined
    const s = result.statement
    return {
      ...('scope' in s ? { id: s.subject, scope: s.scope } : { key: s.pubkey }),
      value: s.value,
      context: s.context,
      delegate: s.delegate,
      ...(s.activationTime !== undefined ? { from: s.activationTime } : {}),
      ...(s.expirationTime !== undefined ? { until: s.expirationTime } : {}),
    }
  }
  if (event.kind === 32011) {
    const result = await validateKind32011Event(event)
    if (!result.valid) return undefined
    const { subject, scope, pubkey, selfBind, none } = result.statement
    return { id: subject, scope, key: pubkey, byOwner: selfBind, saysNoKey: none }
  }
  const result = await validateKind32014Event(event)
  if (!result.valid) return undefined
  const { subject, scopes, score, context, labels } = result.statement
  return { id: subject.value, scope: scopes[0], score, context, labels }
}

describe('public DTP examples', () => {
  it.each(file.claims)('$name', async ({ event, valid, reads, receivedAt }) => {
    if (receivedAt !== undefined) {
      expect(await read(event)).toBeDefined()
      expect(isFutureDated(event.created_at, receivedAt)).toBe(true)
      return
    }
    expect(await read(event)).toEqual(valid ? reads : undefined)
  })

  it.each(file.answers)('$name', async ({ asker, now, question, answer, claims }) => {
    const harness = new HeapTrustHarness()
    for (const event of claims) {
      expect(await read(event)).toBeDefined()
      const record: EventRecord = {
        ...event,
        ...fillEventRecordColumns(event),
        firstSeenAt: 0,
        addressKey: addressKeyForEvent(event),
      }
      if (event.kind === 32011) harness.trustGraph.applyBinding(record)
      else harness.upsert(record)
    }
    if (question.rating) {
      const result = harness.queryRating({
        rootPubkey: asker,
        subject: { type: 'i', value: question.rating.id },
        context: question.context,
        now,
      })
      expect(result.averageScore).toBe(answer)
      return
    }
    const result = harness.query({
      rootPubkey: asker,
      subject: { type: 'i', value: question.account!.id },
      context: question.context,
      now,
    })
    const said = { trusted: 'trust', distrusted: 'distrust' }[result.resolution as string]
    expect(said ?? (result.direct ? 'neutral' : 'nothing')).toBe(answer)
  })
})
