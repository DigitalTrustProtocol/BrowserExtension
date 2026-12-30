import { dTagValue, fillEventRecordColumns } from '../lib/nostr/nip37909'
import { signerRecordFromKind0 } from '../lib/nostr/kind-0'
import {
  getEventHash,
  validateEvent,
  verifyEvent,
  type Event,
} from 'nostr-tools'
import { validateKind37909Event } from '../lib/nostr/kind-37909'
import { validateKind37910Event } from '../lib/nostr/kind-37910'
import { validateKind37911Event } from '../lib/nostr/kind-37911'
import { validateKind37914Event } from '../lib/nostr/kind-37914'
import { STATEMENT_KINDS } from '../lib/nostr/statement-kinds'
import { RELAY_LIST_KIND } from '../lib/nostr/kind-10002'
import { isFutureDated } from '../lib/nostr/addressable-tags'
import {
  isXAccountStatement,
  isXRatingStatement,
} from '../shared/x-identity'
import { isDemoWotEvent } from '../shared/demo-wot'
import {
  isOutboxClaimActive,
  OUTBOX_HOLD_MS,
} from '../relay/outbox-hold'
import {
  AttentionXDB,
  DEMO_EVENT_STATE,
  formatEventAddress,
  openAttentionXDatabase,
  type OpenStorageOptions,
} from './schema'
import { portableTables, type PortableTables } from './portable-export'
import { DAY_MS, nextSeenDays } from './seen-days'
import { estimateJsonBytes } from '../shared/format/bytes'
import { STORAGE_IDLE_BUCKET_DAYS } from '../shared/storage-retention'
import type { StorageIdleBucket } from '../shared/contracts'
import type {
  AvatarRecord,
  EventIngestion,
  EventRecord,
  IdleSubjectScan,
  OutboxAttemptResult,
  OutboxRecord,
  OutboxRelayState,
  PostRecord,
  RawEventExport,
  RawEventImportResult,
  RelayErrorLogRecord,
  RelayFailureKind,
  RelayHealthRecord,
  RelayHealthStatus,
  RelayObservationRecord,
  SignedNostrEvent,
  SignerRecord,
  StoreEventAndEnqueueOptions,
  SyncCursorRecord,
} from './types'
import type { Table } from 'dexie'

const RAW_EXPORT_VERSION = 1
const MAX_RELAY_ERROR_LOG = 200
const EVENT_SIZE_SAMPLE = 200

async function scanIdleRows<T extends { lastSeen: number; seenDays?: number }>(
  table: Table<T, string>,
  cutoff: number,
  keyOf: (row: T) => string,
  options: { skip?: (row: T) => boolean; limit?: number } = {},
): Promise<IdleSubjectScan> {
  const ids: string[] = []
  let seenOnce = 0
  let collection = table.where('lastSeen').below(cutoff)
  if (options.skip) {
    const skip = options.skip
    collection = collection.filter((row) => !skip(row))
  }
  if (options.limit !== undefined) collection = collection.limit(options.limit)
  await collection.each((row) => {
    ids.push(keyOf(row))
    if ((row.seenDays ?? 1) <= 1) seenOnce += 1
  })
  return { ids, seenOnce }
}

const ATTENTIONX_STORE_NAMES = [
  'nEvents',
  'avatars',
  'signers',
  'posts',
  'relayObservations',
  'syncCursors',
  'outbox',
  'relayHealth',
  'relayErrorLog',
] as const

export function eventAddress(
  kind: number,
  pubkey: string,
  dTag: string,
): string {
  return formatEventAddress(kind, pubkey, dTag)
}

export function normalizeHandle(handle: string): string {
  return handle.trim().replace(/^@/, '').toLowerCase()
}

function relayObservationKey(relayUrl: string, eventId: string): string {
  return `${relayUrl}:${eventId}`
}

function syncCursorKey(relayUrl: string, scopeHash: string): string {
  return `${relayUrl}:${scopeHash}`
}

function dTagFromEvent(event: SignedNostrEvent): string {
  return dTagValue(event.tags)
}

/** Local-only suffix so demo slots never collide with production addressKeys. */
export const DEMO_ADDRESS_KEY_SUFFIX = ':demo' as const

function resolveEventState(
  event: SignedNostrEvent,
  explicit?: string,
): string | undefined {
  if (explicit !== undefined && explicit !== '') return explicit
  if (isDemoWotEvent(event)) return DEMO_EVENT_STATE
  return undefined
}

export function addressKeyForEvent(
  event: SignedNostrEvent,
  options: { state?: string } = {},
): string {
  const base = eventAddress(event.kind, event.pubkey, dTagFromEvent(event))
  const state = resolveEventState(event, options.state)
  if (state === DEMO_EVENT_STATE) {
    return `${base}${DEMO_ADDRESS_KEY_SUFFIX}`
  }
  return base
}

function isNewerSignedEvent(
  candidate: SignedNostrEvent,
  current: SignedNostrEvent,
): boolean {
  return (
    candidate.created_at > current.created_at ||
    (candidate.created_at === current.created_at &&
      candidate.id < current.id)
  )
}

function eventRecord(
  event: SignedNostrEvent,
  firstSeenAt: number,
  options: { state?: string; addressKey?: string } = {},
): EventRecord {
  const state = resolveEventState(event, options.state)
  return {
    id: event.id,
    pubkey: event.pubkey,
    created_at: event.created_at,
    kind: event.kind,
    tags: event.tags.map((tag) => [...tag]),
    content: event.content,
    sig: event.sig,
    ...fillEventRecordColumns(event),
    firstSeenAt,
    addressKey: options.addressKey ?? addressKeyForEvent(event, { state }),
    ...(state !== undefined ? { state } : {}),
  }
}

/**
 * Drop heap-only fields and fill `nEvents` columns from the signed tags.
 * A put must not store a row whose columns were never filled.
 */
function persistableEventRecord(record: EventRecord): EventRecord {
  const { index: _index, ...rest } = record as EventRecord & { index?: number }
  return {
    ...rest,
    ...fillEventRecordColumns(rest),
  }
}

/**
 * Write one slot winner plus the `signers` row a kind 0 carries. Callers run
 * this inside a transaction over `nEvents` and `signers`.
 */
async function putEventWinner(
  db: AttentionXDB,
  record: EventRecord,
): Promise<void> {
  await db.nEvents.put(persistableEventRecord(record))
  const signer = signerRecordFromKind0(record)
  if (signer) await db.signers.put(signer)
}

/** Drop the `signers` row that came from this kind 0 event. */
async function deleteSignerForEvent(
  db: AttentionXDB,
  record: Pick<EventRecord, 'id' | 'kind' | 'pubkey'>,
): Promise<void> {
  if (record.kind !== 0) return
  const pubkey = record.pubkey.toLowerCase()
  const signer = await db.signers.get(pubkey)
  if (signer?.eventId === record.id) await db.signers.delete(pubkey)
}

function pendingRelayState(
  now = Date.now(),
  holdMs = OUTBOX_HOLD_MS,
): OutboxRelayState {
  return {
    status: 'pending',
    attempts: 0,
    nextAttemptAt: now + holdMs,
  }
}

function isWaitingRelay(state: OutboxRelayState): boolean {
  return state.status === 'pending' || state.status === 'failed'
}

function hasPublishedRelay(record: OutboxRecord): boolean {
  return Object.values(record.relays).some(
    (state) => state.status === 'published',
  )
}

/** A relay may have a statement of this slot, even when it did not confirm. */
function wasOffered(record: OutboxRecord): boolean {
  return (
    record.offered === true ||
    Object.values(record.relays).some(
      (state) =>
        state.lastAttemptAt !== undefined || state.publishedAt !== undefined,
    )
  )
}

function isEventRecord(value: unknown): value is EventRecord {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Partial<EventRecord>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.pubkey === 'string' &&
    Number.isSafeInteger(candidate.created_at) &&
    Number.isSafeInteger(candidate.kind) &&
    Array.isArray(candidate.tags) &&
    candidate.tags.every(
      (tag) =>
        Array.isArray(tag) && tag.every((part) => typeof part === 'string'),
    ) &&
    typeof candidate.content === 'string' &&
    typeof candidate.sig === 'string' &&
    Number.isSafeInteger(candidate.firstSeenAt) &&
    (candidate.firstSeenAt ?? -1) >= 0
  )
}

function normalizeImportedEventRecord(record: EventRecord): EventRecord {
  const state = resolveEventState(record, record.state)
  const addressKey =
    typeof record.addressKey === 'string' &&
    record.addressKey.length > 0 &&
    (state !== DEMO_EVENT_STATE ||
      record.addressKey.endsWith(DEMO_ADDRESS_KEY_SUFFIX))
      ? record.addressKey
      : addressKeyForEvent(record, { state })
  return eventRecord(record, record.firstSeenAt, { state, addressKey })
}

async function isValidSupportedRawEvent(
  value: unknown,
): Promise<boolean> {
  if (!isEventRecord(value) || !STATEMENT_KINDS.includes(value.kind)) {
    return false
  }
  if (isFutureDated(value.created_at, Math.floor(Date.now() / 1_000))) {
    return false
  }
  const event: Event = {
    id: value.id,
    pubkey: value.pubkey,
    created_at: value.created_at,
    kind: value.kind,
    tags: value.tags.map((tag) => [...tag]),
    content: value.content,
    sig: value.sig,
  }
  try {
    const skipSignature =
      value.state === DEMO_EVENT_STATE || isDemoWotEvent(value)
    const validSignature =
      validateEvent(event) &&
      getEventHash(event) === event.id &&
      (skipSignature || verifyEvent(event))
    if (!validSignature) return false
    const verify = skipSignature ? false : undefined
    if (event.kind === 37909) {
      return (await validateKind37909Event(event, { verifyEvent: verify }))
        .valid
    }
    if (event.kind === 37910) {
      return (
        isXAccountStatement(event.tags) &&
        (await validateKind37910Event(event, { verifyEvent: verify })).valid
      )
    }
    if (event.kind === 37911) {
      return (
        isXAccountStatement(event.tags) &&
        (await validateKind37911Event(event, { verifyEvent: verify })).valid
      )
    }
    if (event.kind === 37914) {
      if (
        !(await validateKind37914Event(event, { verifyEvent: verify })).valid
      ) {
        return false
      }
      return isXRatingStatement(event.tags)
    }
    return false
  } catch {
    return false
  }
}

export class AttentionXRepository {
  private readonly db: AttentionXDB

  constructor(database: AttentionXDB) {
    this.db = database
  }

  static async open(
    options: OpenStorageOptions = {},
  ): Promise<AttentionXRepository> {
    return new AttentionXRepository(await openAttentionXDatabase(options))
  }

  close(): void {
    this.db.close()
  }

  async ingestEvent(input: EventIngestion): Promise<EventRecord> {
    const firstSeenAt = input.firstSeenAt ?? Date.now()
    const observedAt = input.observedAt ?? firstSeenAt
    const addressKey = addressKeyForEvent(input.event, { state: input.state })
    return this.db.transaction(
      'rw',
      [
        this.db.nEvents,
        this.db.signers,
        this.db.relayObservations,
        this.db.outbox,
      ],
      async () => {
        const sameId = await this.db.nEvents.get(input.event.id)
        const slotWinner = await this.db.nEvents
          .where('addressKey')
          .equals(addressKey)
          .first()

        if (
          slotWinner !== undefined &&
          slotWinner.id !== input.event.id &&
          !isNewerSignedEvent(input.event, slotWinner)
        ) {
          if (input.relayUrl !== undefined) {
            const key = relayObservationKey(input.relayUrl, slotWinner.id)
            const previous = await this.db.relayObservations.get(key)
            await this.db.relayObservations.put({
              key,
              relayUrl: input.relayUrl,
              eventId: slotWinner.id,
              firstSeenAt:
                previous === undefined
                  ? observedAt
                  : Math.min(previous.firstSeenAt, observedAt),
              lastSeenAt:
                previous === undefined
                  ? observedAt
                  : Math.max(previous.lastSeenAt, observedAt),
            })
          }
          return slotWinner
        }

        if (slotWinner !== undefined && slotWinner.id !== input.event.id) {
          await this.db.nEvents.delete(slotWinner.id)
          await this.db.outbox.delete(slotWinner.id)
          await this.db.relayObservations
            .where('eventId')
            .equals(slotWinner.id)
            .delete()
        }

        const record = eventRecord(
          input.event,
          sameId === undefined
            ? firstSeenAt
            : Math.min(firstSeenAt, sameId.firstSeenAt),
          { state: input.state, addressKey },
        )
        await putEventWinner(this.db, record)

        if (input.relayUrl !== undefined) {
          const key = relayObservationKey(input.relayUrl, input.event.id)
          const previous = await this.db.relayObservations.get(key)
          await this.db.relayObservations.put({
            key,
            relayUrl: input.relayUrl,
            eventId: input.event.id,
            firstSeenAt:
              previous === undefined
                ? observedAt
                : Math.min(previous.firstSeenAt, observedAt),
            lastSeenAt:
              previous === undefined
                ? observedAt
                : Math.max(previous.lastSeenAt, observedAt),
          })
        }

        return record
      },
    )
  }

  /** Stored kind 10002 winner of each author that has one. */
  async getRelayLists(authors: readonly string[]): Promise<EventRecord[]> {
    return this.db.nEvents
      .where('addressKey')
      .anyOf(authors.map((author) => eventAddress(RELAY_LIST_KIND, author, '')))
      .toArray()
  }

  /** Relay lists of authors who left the web of trust. */
  async deleteRelayLists(authors: ReadonlySet<string>): Promise<void> {
    if (authors.size === 0) return
    await this.db.nEvents
      .where('addressKey')
      .anyOf([...authors].map((author) => eventAddress(RELAY_LIST_KIND, author, '')))
      .delete()
  }

  async getEvent(eventId: string): Promise<EventRecord | undefined> {
    return this.db.nEvents.get(eventId)
  }

  async hasEvent(eventId: string): Promise<boolean> {
    return (await this.db.nEvents.get(eventId)) !== undefined
  }

  async getAllEvents(): Promise<EventRecord[]> {
    return this.db.nEvents.toArray()
  }

  /** Signed events (demo rows omitted), avatar rows, and post chrome. */
  async readPortableExport(): Promise<PortableTables> {
    const [events, avatars, posts] = await Promise.all([
      this.db.nEvents.toArray(),
      this.db.avatars.toArray(),
      this.db.posts.toArray(),
    ])
    return portableTables({ events, avatars, posts })
  }

  /** `keepUnsent` spares the statements that no relay has yet. */
  async clearAllStores(options: { keepUnsent?: boolean } = {}): Promise<void> {
    await this.db.transaction('rw', this.db.tables, async () => {
      const unsent = options.keepUnsent
        ? await this.db.outbox.filter((row) => !hasPublishedRelay(row)).toArray()
        : []
      const events = await this.db.nEvents.bulkGet(unsent.map((row) => row.eventId))
      await Promise.all(this.db.tables.map((table) => table.clear()))
      await this.db.outbox.bulkPut(unsent)
      await this.db.nEvents.bulkPut(events.filter((event) => event !== undefined))
    })
  }

  /**
   * Drop signed events, the kind 0 `signers` cache they fill, and the sync
   * bookkeeping that points at them. Avatars, posts, outbox, and relay
   * health stay.
   */
  async clearSyncData(): Promise<{
    events: number
    cursors: number
    observations: number
  }> {
    return this.db.transaction(
      'rw',
      [
        this.db.nEvents,
        this.db.signers,
        this.db.syncCursors,
        this.db.relayObservations,
      ],
      async () => {
        const [events, cursors, observations] = await Promise.all([
          this.db.nEvents.count(),
          this.db.syncCursors.count(),
          this.db.relayObservations.count(),
        ])
        await Promise.all([
          this.db.nEvents.clear(),
          this.db.signers.clear(),
          this.db.syncCursors.clear(),
          this.db.relayObservations.clear(),
        ])
        return { events, cursors, observations }
      },
    )
  }

  /** Index counts and a bounded sample only; never loads the event table. */
  async getStorageStats(now = Date.now()): Promise<{
    databaseName: string
    databaseVersion: number
    stores: Record<string, number>
    eventsByKind: Record<string, number>
    outboxByStatus: Record<string, number>
    idleBuckets: StorageIdleBucket[]
    avgEventBytes: number
  }> {
    const stores: Record<string, number> = {}
    await Promise.all(
      ATTENTIONX_STORE_NAMES.map(async (name) => {
        stores[name] = await this.db.table(name).count()
      }),
    )

    const eventsByKind: Record<string, number> = {}
    const kinds = await this.db.nEvents.orderBy('kind').uniqueKeys()
    await Promise.all(
      kinds.map(async (kind) => {
        eventsByKind[String(kind)] = await this.db.nEvents
          .where('kind')
          .equals(kind)
          .count()
      }),
    )

    const outbox = await this.db.outbox.toArray()
    const outboxByStatus: Record<string, number> = {
      pending: 0,
      published: 0,
      failed: 0,
      exhausted: 0,
    }
    for (const record of outbox) {
      for (const state of Object.values(record.relays)) {
        outboxByStatus[state.status] =
          (outboxByStatus[state.status] ?? 0) + 1
      }
    }

    const [idleBuckets, avgEventBytes] = await Promise.all([
      this.#countIdleBuckets(now),
      this.#sampleAverageEventBytes(),
    ])

    return {
      databaseName: this.db.name,
      databaseVersion: this.db.verno,
      stores,
      eventsByKind,
      outboxByStatus,
      idleBuckets,
      avgEventBytes,
    }
  }

  #countIdleBuckets(now: number): Promise<StorageIdleBucket[]> {
    return Promise.all(
      STORAGE_IDLE_BUCKET_DAYS.map(async (days) => {
        const cutoff = now - days * DAY_MS
        const [posts, users] = await Promise.all([
          this.db.posts.where('lastSeen').below(cutoff).count(),
          this.db.avatars.where('lastSeen').below(cutoff).count(),
        ])
        return { days, posts, users }
      }),
    )
  }

  async #sampleAverageEventBytes(): Promise<number> {
    const sample = await this.db.nEvents.limit(EVENT_SIZE_SAMPLE).toArray()
    if (sample.length === 0) return 0
    const total = sample.reduce((sum, row) => sum + estimateJsonBytes(row), 0)
    return Math.round(total / sample.length)
  }

  /** Idle posts that still hold events (`prunedAt` rows are skipped). */
  scanIdlePosts(cutoff: number, limit?: number): Promise<IdleSubjectScan> {
    return scanIdleRows(this.db.posts, cutoff, (row) => row.postId, {
      skip: (row) => row.prunedAt !== undefined,
      ...(limit !== undefined ? { limit } : {}),
    })
  }

  /** Keep rows as skeletons after their events were pruned. */
  async markPostsPruned(
    postIds: readonly string[],
    prunedAt: number,
  ): Promise<PostRecord[]> {
    if (postIds.length === 0) return []
    return this.db.transaction('rw', this.db.posts, async () => {
      const rows = await this.db.posts.bulkGet([...postIds])
      const next = rows
        .filter((row): row is PostRecord => row !== undefined)
        .map((row) => ({ ...row, prunedAt }))
      await this.db.posts.bulkPut(next)
      return next
    })
  }

  async getEventsByKind(
    kind: number,
    limit?: number,
  ): Promise<EventRecord[]> {
    const collection = this.db.nEvents.where('kind').equals(kind)
    return limit === undefined
      ? collection.toArray()
      : collection.limit(limit).toArray()
  }

  async countEventsByKinds(kinds: number[]): Promise<number> {
    return this.db.nEvents.where('kind').anyOf(kinds).count()
  }

  async countEvents(): Promise<number> {
    return this.db.nEvents.count()
  }

  async countEventsByState(state: string): Promise<number> {
    return this.db.nEvents.where('state').equals(state).count()
  }

  async iterateEvents(
    visitor: (record: EventRecord) => void | Promise<void>,
  ): Promise<void> {
    await this.db.nEvents.each((record) => visitor(record))
  }

  async iterateEventsByState(
    state: string,
    visitor: (record: EventRecord) => void | Promise<void>,
  ): Promise<void> {
    await this.db.nEvents.where('state').equals(state).each((record) => visitor(record))
  }

  async iterateEventsByKinds(
    kinds: readonly number[],
    visitor: (record: EventRecord) => void | Promise<void>,
  ): Promise<void> {
    await this.db.nEvents
      .where('kind')
      .anyOf([...kinds])
      .each((record) => visitor(record))
  }

  async getEventsByPubkey(
    pubkey: string,
    limit?: number,
  ): Promise<EventRecord[]> {
    const collection = this.db.nEvents.where('pubkey').equals(pubkey)
    return limit === undefined
      ? collection.toArray()
      : collection.limit(limit).toArray()
  }

  async getEventsCreatedBetween(
    lower: number,
    upper: number,
    limit?: number,
  ): Promise<EventRecord[]> {
    const collection = this.db.nEvents
      .where('created_at')
      .between(lower, upper, true, true)
    return limit === undefined
      ? collection.toArray()
      : collection.limit(limit).toArray()
  }

  async deleteEvent(eventId: string): Promise<boolean> {
    return this.db.transaction(
      'rw',
      [
        this.db.nEvents,
        this.db.signers,
        this.db.relayObservations,
        this.db.outbox,
      ],
      async () => {
        const existing = await this.db.nEvents.get(eventId)
        if (existing === undefined) return false
        await deleteSignerForEvent(this.db, existing)
        await this.db.nEvents.delete(eventId)
        await this.db.outbox.delete(eventId)
        await this.db.relayObservations.where('eventId').equals(eventId).delete()
        return true
      },
    )
  }

  /** Bulk `deleteEvent` in one transaction. Returns ids that existed. */
  async deleteEvents(eventIds: readonly string[]): Promise<string[]> {
    if (eventIds.length === 0) return []
    return this.db.transaction(
      'rw',
      [
        this.db.nEvents,
        this.db.signers,
        this.db.relayObservations,
        this.db.outbox,
      ],
      async () => {
        const rows = (await this.db.nEvents.bulkGet([...eventIds])).filter(
          (row): row is EventRecord => row !== undefined,
        )
        const existing = rows.map((row) => row.id)
        if (existing.length === 0) return []
        for (const row of rows) await deleteSignerForEvent(this.db, row)
        await this.db.nEvents.bulkDelete(existing)
        await this.db.outbox.bulkDelete(existing)
        await this.db.relayObservations
          .where('eventId')
          .anyOf(existing)
          .delete()
        return existing
      },
    )
  }

  async getEventByAddressKey(
    addressKey: string,
  ): Promise<EventRecord | undefined> {
    return this.db.nEvents.where('addressKey').equals(addressKey).first()
  }

  async getEventIdByAddressKey(
    addressKey: string,
  ): Promise<string | undefined> {
    return (await this.getEventByAddressKey(addressKey))?.id
  }

  async getEventIdsByState(state: string): Promise<string[]> {
    const records = await this.db.nEvents.where('state').equals(state).toArray()
    return records.map(({ id }) => id)
  }

  /**
   * Rewrite legacy demo rows so their addressKey uses the `:demo` suffix.
   * Safe to run repeatedly; does not touch production slots.
   */
  async ensureDemoAddressKeysNamespaced(): Promise<number> {
    return this.db.transaction('rw', this.db.nEvents, async () => {
      const records = await this.db.nEvents
        .where('state')
        .equals(DEMO_EVENT_STATE)
        .toArray()
      let fixed = 0
      for (const record of records) {
        const expected = addressKeyForEvent(record, { state: DEMO_EVENT_STATE })
        if (record.addressKey === expected) continue
        await this.db.nEvents.put(
          persistableEventRecord({ ...record, addressKey: expected }),
        )
        fixed += 1
      }
      return fixed
    })
  }

  async getRelayObservation(
    relayUrl: string,
    eventId: string,
  ): Promise<RelayObservationRecord | undefined> {
    return this.db.relayObservations.get(relayObservationKey(relayUrl, eventId))
  }

  async getRelayObservations(
    relayUrl: string,
  ): Promise<RelayObservationRecord[]> {
    return this.db.relayObservations.where('relayUrl').equals(relayUrl).toArray()
  }

  async deleteRelayObservation(
    relayUrl: string,
    eventId: string,
  ): Promise<void> {
    await this.db.relayObservations.delete(
      relayObservationKey(relayUrl, eventId),
    )
  }

  async putSyncCursor(
    cursor: Omit<SyncCursorRecord, 'key'>,
  ): Promise<SyncCursorRecord> {
    const record = {
      ...cursor,
      retry: { ...cursor.retry },
      key: syncCursorKey(cursor.relayUrl, cursor.scopeHash),
    }
    await this.db.syncCursors.put(record)
    return record
  }

  async getSyncCursor(
    relayUrl: string,
    scopeHash: string,
  ): Promise<SyncCursorRecord | undefined> {
    return this.db.syncCursors.get(syncCursorKey(relayUrl, scopeHash))
  }

  async putSyncCursors(
    cursors: readonly Omit<SyncCursorRecord, 'key'>[],
  ): Promise<void> {
    await this.db.syncCursors.bulkPut(
      cursors.map((cursor) => ({
        ...cursor,
        retry: { ...cursor.retry },
        key: syncCursorKey(cursor.relayUrl, cursor.scopeHash),
      })),
    )
  }

  /** Same order as `scopeHashes`. */
  async getSyncCursors(
    relayUrl: string,
    scopeHashes: readonly string[],
  ): Promise<Array<SyncCursorRecord | undefined>> {
    return this.db.syncCursors.bulkGet(
      scopeHashes.map((scopeHash) => syncCursorKey(relayUrl, scopeHash)),
    )
  }

  async getSyncCursorsForRelay(
    relayUrl: string,
  ): Promise<SyncCursorRecord[]> {
    return this.db.syncCursors.where('relayUrl').equals(relayUrl).toArray()
  }

  async deleteSyncCursor(relayUrl: string, scopeHash: string): Promise<void> {
    await this.db.syncCursors.delete(syncCursorKey(relayUrl, scopeHash))
  }

  /**
   * Drop per-author sync cursors (`…:author:<hex>`) so a pruned author is
   * refetched in full if they come back into the frontier.
   */
  async deleteSyncCursorsForAuthors(
    authors: ReadonlySet<string>,
  ): Promise<number> {
    if (authors.size === 0) return 0
    return this.db.syncCursors
      .filter((cursor) => {
        const marker = cursor.scopeHash.lastIndexOf(':author:')
        if (marker < 0) return false
        return authors.has(cursor.scopeHash.slice(marker + 8).toLowerCase())
      })
      .delete()
  }

  /** Returns the other rows that lost this handle. */
  async putAvatar(avatar: AvatarRecord): Promise<AvatarRecord[]> {
    const handle = avatar.handle ? normalizeHandle(avatar.handle) : ''
    const record: AvatarRecord = { ...avatar, handle }
    const lost: AvatarRecord[] = []
    await this.db.transaction('rw', this.db.avatars, async () => {
      if (handle) {
        const owners = await this.db.avatars
          .where('handle')
          .equals(handle)
          .toArray()
        for (const owner of owners) {
          if (owner.twitterId === record.twitterId) continue
          lost.push({
            ...owner,
            handle: '',
            updatedAt: Math.max(owner.updatedAt, record.updatedAt),
          })
        }
        await this.db.avatars.bulkPut(lost)
      }
      await this.db.avatars.put(record)
    })
    return lost
  }

  /**
   * Read one row and write what `build` makes of it, in one transaction, so
   * two writers cannot overwrite each other. `undefined` writes nothing.
   * `onHandleLost` gets the rows whose handle this account has now.
   */
  async updateAvatar(
    twitterId: string,
    build: (existing: AvatarRecord | undefined) => AvatarRecord | undefined,
    onHandleLost?: (record: AvatarRecord) => void,
  ): Promise<AvatarRecord | undefined> {
    let lost: AvatarRecord[] = []
    const record = await this.db.transaction('rw', this.db.avatars, async () => {
      const next = build(await this.db.avatars.get(twitterId))
      if (next) lost = await this.putAvatar(next)
      return next
    })
    if (onHandleLost) lost.forEach(onHandleLost)
    return record
  }

  async getAvatar(twitterId: string): Promise<AvatarRecord | undefined> {
    return this.db.avatars.get(twitterId)
  }

  /** Keyed gets in one transaction. Does not scan the full store. */
  async getAvatars(
    twitterIds: readonly string[],
  ): Promise<Map<string, AvatarRecord>> {
    const unique = [...new Set(twitterIds.filter((id) => id.length > 0))]
    const result = new Map<string, AvatarRecord>()
    if (unique.length === 0) return result
    await this.db.transaction('r', this.db.avatars, async () => {
      const rows = await Promise.all(
        unique.map((id) => this.db.avatars.get(id)),
      )
      for (const row of rows) {
        if (row) result.set(row.twitterId, row)
      }
    })
    return result
  }

  /** Cockpit lists only. The graph load streams with `iterateAvatars`. */
  async getAllAvatars(): Promise<AvatarRecord[]> {
    return this.db.avatars.toArray()
  }

  async iterateAvatars(
    visitor: (record: AvatarRecord) => void | Promise<void>,
  ): Promise<void> {
    await this.db.avatars.each((record) => visitor(record))
  }

  async deleteAvatar(twitterId: string): Promise<void> {
    await this.db.avatars.delete(twitterId)
  }

  async getSigner(pubkey: string): Promise<SignerRecord | undefined> {
    return this.db.signers.get(pubkey.toLowerCase())
  }

  async iterateSigners(
    visitor: (record: SignerRecord) => void | Promise<void>,
  ): Promise<void> {
    await this.db.signers.each((record) => visitor(record))
  }

  async putPost(post: PostRecord): Promise<void> {
    const authorHandle = post.authorHandle
      ? normalizeHandle(post.authorHandle)
      : undefined
    const record: PostRecord = {
      ...post,
      ...(authorHandle ? { authorHandle } : {}),
    }
    await this.db.posts.put(record)
  }

  /**
   * Merge chrome into an existing row (or create). Touches `lastSeen` and
   * clears `prunedAt`: a sighting ends the pruned state so sync may refill it.
   * Does not apply the trust gate — callers must check evidence first.
   */
  async upsertPostChrome(
    input: {
      postId: string
      authorTwitterId?: string
      authorHandle?: string
      headline?: string
      role?: PostRecord['role']
      parentPostId?: string
      details?: PostRecord['details']
    },
    observedAt = Date.now(),
  ): Promise<PostRecord> {
    return this.db.transaction('rw', this.db.posts, async () => {
      const existing = await this.db.posts.get(input.postId)
      const authorHandle = input.authorHandle
        ? normalizeHandle(input.authorHandle)
        : undefined
      const createdAt = existing?.createdAt ?? observedAt
      const dataChanged =
        (input.authorTwitterId !== undefined &&
          input.authorTwitterId !== existing?.authorTwitterId) ||
        (authorHandle !== undefined && authorHandle !== existing?.authorHandle) ||
        (input.headline !== undefined && input.headline !== existing?.headline) ||
        (input.role !== undefined && input.role !== existing?.role) ||
        (input.parentPostId !== undefined &&
          input.parentPostId !== existing?.parentPostId) ||
        (input.details !== undefined &&
          JSON.stringify(input.details) !== JSON.stringify(existing?.details))
      const record: PostRecord = {
        postId: input.postId,
        ...(input.authorTwitterId || existing?.authorTwitterId
          ? {
              authorTwitterId:
                input.authorTwitterId ?? existing?.authorTwitterId,
            }
          : {}),
        ...(authorHandle || existing?.authorHandle
          ? { authorHandle: authorHandle ?? existing?.authorHandle }
          : {}),
        ...(input.headline || existing?.headline
          ? { headline: input.headline ?? existing?.headline }
          : {}),
        ...(input.role || existing?.role
          ? { role: input.role ?? existing?.role }
          : {}),
        ...(input.parentPostId || existing?.parentPostId
          ? { parentPostId: input.parentPostId ?? existing?.parentPostId }
          : {}),
        ...(input.details || existing?.details
          ? { details: input.details ?? existing?.details }
          : {}),
        createdAt,
        updatedAt: dataChanged
          ? Math.max(existing?.updatedAt ?? 0, observedAt)
          : (existing?.updatedAt ?? observedAt),
        lastSeen: Math.max(existing?.lastSeen ?? 0, observedAt),
        seenDays: nextSeenDays(existing?.lastSeen, existing?.seenDays, observedAt),
      }
      await this.db.posts.put(record)
      return record
    })
  }

  async getPost(postId: string): Promise<PostRecord | undefined> {
    return this.db.posts.get(postId)
  }

  /** Cockpit lists only. The graph load streams with `iteratePosts`. */
  async getAllPosts(): Promise<PostRecord[]> {
    return this.db.posts.toArray()
  }

  async iteratePosts(
    visitor: (record: PostRecord) => void | Promise<void>,
  ): Promise<void> {
    await this.db.posts.each((record) => visitor(record))
  }

  async getPostsByAuthor(twitterId: string): Promise<PostRecord[]> {
    return this.db.posts.where('authorTwitterId').equals(twitterId).toArray()
  }

  async deletePost(postId: string): Promise<void> {
    await this.db.posts.delete(postId)
  }

  /** Delete posts whose ids are not in `keepPostIds`. */
  async deletePostsNotIn(keepPostIds: ReadonlySet<string>): Promise<number> {
    return this.db.posts
      .filter((post) => !keepPostIds.has(post.postId))
      .delete()
  }

  async enqueueOutbox(
    eventId: string,
    relayUrls: readonly string[],
    now = Date.now(),
  ): Promise<OutboxRecord> {
    return this.db.transaction('rw', this.db.outbox, async () => {
      const existing = await this.db.outbox.get(eventId)
      const relays = { ...existing?.relays }
      for (const relayUrl of relayUrls) {
        relays[relayUrl] ??= pendingRelayState(now)
      }
      const record: OutboxRecord = {
        ...existing,
        eventId,
        relays,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }
      await this.db.outbox.put(record)
      return record
    })
  }

  /**
   * Remove a statement and its outbox row. When no relay has it yet, the
   * statement it replaced takes the slot back.
   */
  async deleteOutboxEvent(
    eventId: string,
  ): Promise<{ deleted: boolean; restored?: EventRecord }> {
    return this.db.transaction(
      'rw',
      [
        this.db.nEvents,
        this.db.signers,
        this.db.relayObservations,
        this.db.outbox,
      ],
      async () => {
        const restored = (await this.db.outbox.get(eventId))?.replaced
        if (!(await this.deleteEvent(eventId))) return { deleted: false }
        if (restored === undefined) return { deleted: true }
        await putEventWinner(this.db, restored)
        return { deleted: true, restored }
      },
    )
  }

  /**
   * Drop the statement in this slot when no relay was ever offered one. Then
   * there is nothing to take back, and a Delete need not be published.
   */
  async dropUnsentStatement(
    addressKey: string,
  ): Promise<EventRecord | undefined> {
    return this.db.transaction(
      'rw',
      [
        this.db.nEvents,
        this.db.signers,
        this.db.relayObservations,
        this.db.outbox,
      ],
      async () => {
        const winner = await this.getEventByAddressKey(addressKey)
        if (!winner) return undefined
        const row = await this.db.outbox.get(winner.id)
        if (!row || row.replaced || wasOffered(row)) return undefined
        return (await this.deleteEvent(winner.id)) ? winner : undefined
      },
    )
  }

  async storeEventAndEnqueue(
    event: SignedNostrEvent,
    relayUrls: readonly string[],
    options: number | StoreEventAndEnqueueOptions = Date.now(),
  ): Promise<void> {
    // Demo WoT events are local-only fixtures with ephemeral keys — never outbox.
    if (isDemoWotEvent(event)) {
      throw new Error('Demo WoT events must not be published to relays')
    }
    const normalizedOptions =
      typeof options === 'number' ? { now: options } : options
    const now = normalizedOptions.now ?? Date.now()
    const addressKey = addressKeyForEvent(event, {
      state: normalizedOptions.state,
    })
    await this.db.transaction(
      'rw',
      [this.db.nEvents, this.db.signers, this.db.outbox],
      async () => {
        const slotWinner = await this.db.nEvents
          .where('addressKey')
          .equals(addressKey)
          .first()
        let replaced: EventRecord | undefined
        let offered = false
        if (slotWinner !== undefined && slotWinner.id !== event.id) {
          if (!isNewerSignedEvent(event, slotWinner)) {
            throw new Error(
              'Cannot enqueue an event that loses its addressable slot',
            )
          }
          const previous = await this.db.outbox.get(slotWinner.id)
          replaced =
            previous === undefined || hasPublishedRelay(previous)
              ? slotWinner
              : previous.replaced
          offered = previous !== undefined && wasOffered(previous)
          await this.db.nEvents.delete(slotWinner.id)
          await this.db.outbox.delete(slotWinner.id)
        }

        const existingEvent = await this.db.nEvents.get(event.id)
        await putEventWinner(
          this.db,
          eventRecord(event, existingEvent?.firstSeenAt ?? now, {
            state: normalizedOptions.state,
            addressKey,
          }),
        )

        const existingOutbox = await this.db.outbox.get(event.id)
        const relays = { ...existingOutbox?.relays }
        for (const relayUrl of relayUrls) {
          relays[relayUrl] ??= pendingRelayState(now, normalizedOptions.holdMs)
        }
        await this.db.outbox.put({
          ...existingOutbox,
          eventId: event.id,
          relays,
          ...(replaced ? { replaced } : {}),
          ...(offered ? { offered } : {}),
          createdAt: existingOutbox?.createdAt ?? now,
          updatedAt: now,
        })
      },
    )
  }

  async getOutbox(eventId: string): Promise<OutboxRecord | undefined> {
    return this.db.outbox.get(eventId)
  }

  async listOutbox(): Promise<OutboxRecord[]> {
    return this.db.outbox.toArray()
  }

  /**
   * Make every undelivered relay due now. `activeRelayUrls` is the user's
   * current list: a relay on it gets a fresh start after it was given up, and
   * is added when no relay has the statement yet.
   * Returns undefined when the outbox row is missing.
   */
  async clearOutboxHold(
    eventId: string,
    now = Date.now(),
    activeRelayUrls: readonly string[] = [],
  ): Promise<OutboxRecord | undefined> {
    return this.db.transaction('rw', this.db.outbox, async () => {
      const existing = await this.db.outbox.get(eventId)
      if (!existing) return undefined
      const relays: Record<string, OutboxRelayState> = {}
      for (const [relayUrl, state] of Object.entries(existing.relays)) {
        if (isWaitingRelay(state)) {
          const cleared: OutboxRelayState = { ...state, nextAttemptAt: now }
          delete cleared.claimedAt
          relays[relayUrl] = cleared
        } else {
          relays[relayUrl] = { ...state }
        }
      }
      const delivered = hasPublishedRelay(existing)
      for (const relayUrl of activeRelayUrls) {
        const status = relays[relayUrl]?.status
        if (status === 'exhausted' || (status === undefined && !delivered)) {
          relays[relayUrl] = { status: 'pending', attempts: 0, nextAttemptAt: now }
        }
      }
      const updated: OutboxRecord = { ...existing, relays, updatedAt: now }
      await this.db.outbox.put(updated)
      return updated
    })
  }

  async getDueOutbox(now = Date.now()): Promise<OutboxRecord[]> {
    const records = await this.db.outbox.toArray()
    const isDueRelay = (
      relay: OutboxRelayState,
      createdAt: number,
    ): boolean => {
      if (!isWaitingRelay(relay)) return false
      if (isOutboxClaimActive(relay.claimedAt, now)) return false
      return (relay.nextAttemptAt ?? createdAt) <= now
    }
    const dueAt = (record: OutboxRecord): number => {
      const dueTimes = Object.values(record.relays)
        .filter((relay) => isDueRelay(relay, record.createdAt))
        .map((relay) => relay.nextAttemptAt ?? record.createdAt)
      return dueTimes.length === 0
        ? Number.POSITIVE_INFINITY
        : Math.min(...dueTimes)
    }
    return records
      .map((record) => ({ record, dueAt: dueAt(record) }))
      .filter(({ dueAt: candidate }) => Number.isFinite(candidate))
      .sort(
        (left, right) =>
          left.dueAt - right.dueAt ||
          left.record.createdAt - right.record.createdAt ||
          left.record.eventId.localeCompare(right.record.eventId),
      )
      .map(({ record }) => record)
  }

  /** When the next waiting relay is due after `now`; overdue work is skipped. */
  async nextOutboxAttemptAt(now = Date.now()): Promise<number | undefined> {
    let next: number | undefined
    await this.db.outbox.each((record) => {
      for (const relay of Object.values(record.relays)) {
        if (!isWaitingRelay(relay)) continue
        const at = relay.nextAttemptAt ?? record.createdAt
        if (at > now && (next === undefined || at < next)) next = at
      }
    })
    return next
  }

  /**
   * Atomically claim a due relay for publishing. Increments attempts and sets
   * `claimedAt`. Returns undefined when the row is missing, not due, terminal,
   * or already claimed by another flush.
   */
  async claimOutboxRelay(
    eventId: string,
    relayUrl: string,
    now = Date.now(),
  ): Promise<OutboxRelayState | undefined> {
    return this.db.transaction('rw', this.db.outbox, async () => {
      const record = await this.db.outbox.get(eventId)
      if (record === undefined) return undefined
      const previous = record.relays[relayUrl]
      if (
        previous === undefined ||
        previous.status === 'published' ||
        previous.status === 'exhausted'
      ) {
        return undefined
      }
      if (isOutboxClaimActive(previous.claimedAt, now)) return undefined
      const dueAt = previous.nextAttemptAt ?? record.createdAt
      const reclaimingStaleClaim =
        previous.claimedAt !== undefined &&
        !isOutboxClaimActive(previous.claimedAt, now)
      if (!reclaimingStaleClaim && dueAt > now) return undefined

      const next: OutboxRelayState = reclaimingStaleClaim
        ? {
            ...previous,
            claimedAt: now,
            lastAttemptAt: now,
          }
        : {
            status: previous.status === 'pending' ? 'pending' : 'failed',
            attempts: previous.attempts + 1,
            lastAttemptAt: now,
            claimedAt: now,
            ...(previous.nextAttemptAt === undefined
              ? {}
              : { nextAttemptAt: previous.nextAttemptAt }),
            ...(previous.lastError === undefined
              ? {}
              : { lastError: previous.lastError }),
          }
      const updated: OutboxRecord = {
        ...record,
        relays: { ...record.relays, [relayUrl]: next },
        updatedAt: now,
      }
      await this.db.outbox.put(updated)
      return next
    })
  }

  /**
   * Persist the outcome of a claim. Never recreates a deleted outbox row.
   * Rejects stale completes when `expectedAttempts` no longer matches.
   */
  async completeOutboxRelay(
    eventId: string,
    relayUrl: string,
    expectedAttempts: number,
    result: OutboxAttemptResult,
    completedAt = Date.now(),
  ): Promise<'applied' | 'missing' | 'stale'> {
    return this.db.transaction('rw', this.db.outbox, async () => {
      const record = await this.db.outbox.get(eventId)
      if (record === undefined) return 'missing'
      const previous = record.relays[relayUrl]
      if (previous === undefined || previous.attempts !== expectedAttempts) {
        return 'stale'
      }
      const next: OutboxRelayState = result.ok
        ? {
            status: 'published',
            attempts: expectedAttempts,
            lastAttemptAt: previous.lastAttemptAt ?? completedAt,
            publishedAt: result.publishedAt ?? completedAt,
          }
        : {
            status: result.exhausted ? 'exhausted' : 'failed',
            attempts: result.attempts ?? expectedAttempts,
            lastAttemptAt: previous.lastAttemptAt ?? completedAt,
            ...(result.exhausted
              ? {}
              : { nextAttemptAt: result.nextAttemptAt }),
            lastError: result.error ?? 'Relay publish failed',
          }
      const updated: OutboxRecord = {
        ...record,
        relays: { ...record.relays, [relayUrl]: next },
        updatedAt: completedAt,
      }
      if (result.ok) delete updated.replaced
      await this.db.outbox.put(updated)
      return 'applied'
    })
  }

  async recordOutboxAttempt(
    eventId: string,
    relayUrl: string,
    result: OutboxAttemptResult,
    attemptedAt = Date.now(),
  ): Promise<OutboxRecord> {
    return this.db.transaction('rw', this.db.outbox, async () => {
      const record = await this.db.outbox.get(eventId)
      if (record === undefined) {
        throw new Error(`Outbox event not found: ${eventId}`)
      }
      const previous = record.relays[relayUrl] ?? pendingRelayState(attemptedAt)
      const next: OutboxRelayState = result.ok
        ? {
            status: 'published',
            attempts: previous.attempts + 1,
            lastAttemptAt: attemptedAt,
            publishedAt: result.publishedAt ?? attemptedAt,
          }
        : {
            status: result.exhausted ? 'exhausted' : 'failed',
            attempts: previous.attempts + 1,
            lastAttemptAt: attemptedAt,
            ...(result.exhausted
              ? {}
              : { nextAttemptAt: result.nextAttemptAt }),
            lastError: result.error ?? 'Relay publish failed',
          }
      const updated: OutboxRecord = {
        ...record,
        relays: { ...record.relays, [relayUrl]: next },
        updatedAt: attemptedAt,
      }
      await this.db.outbox.put(updated)
      return updated
    })
  }

  async deleteOutbox(eventId: string): Promise<void> {
    await this.db.outbox.delete(eventId)
  }

  /**
   * Point statements that still wait at the user's current relay list: a
   * removed relay is dropped, a new one is added with what is left of the
   * hold. Delivered and given-up relays stay as they are.
   */
  async retargetOutbox(
    relayUrls: readonly string[],
    now = Date.now(),
    holdMs = OUTBOX_HOLD_MS,
  ): Promise<number> {
    const trimmed = (url: string): string => url.replace(/\/$/, '')
    const active = new Set(relayUrls.map(trimmed))
    return this.db.transaction('rw', this.db.outbox, async () => {
      let retargeted = 0
      for (const record of await this.db.outbox.toArray()) {
        const entries = Object.entries(record.relays)
        if (!entries.some(([, state]) => isWaitingRelay(state))) continue
        const kept = entries.filter(
          ([url, state]) => !isWaitingRelay(state) || active.has(trimmed(url)),
        )
        const known = new Set(kept.map(([url]) => trimmed(url)))
        const added = relayUrls.filter((url) => !known.has(trimmed(url)))
        if (kept.length === entries.length && added.length === 0) continue
        const nextAttemptAt = Math.max(now, record.createdAt + holdMs)
        await this.db.outbox.put({
          ...record,
          relays: Object.fromEntries([
            ...kept,
            ...added.map((url): [string, OutboxRelayState] => [
              url,
              { status: 'pending', attempts: 0, nextAttemptAt },
            ]),
          ]),
          updatedAt: now,
        })
        retargeted += 1
      }
      return retargeted
    })
  }

  async exportRawEvents(exportedAt = Date.now()): Promise<RawEventExport> {
    return {
      format: 'attentionx-raw-events',
      version: RAW_EXPORT_VERSION,
      exportedAt,
      events: await this.db.nEvents.toArray(),
    }
  }

  async importRawEvents(
    rawExport: RawEventExport,
  ): Promise<RawEventImportResult> {
    if (
      rawExport.format !== 'attentionx-raw-events' ||
      rawExport.version !== RAW_EXPORT_VERSION ||
      !Array.isArray(rawExport.events)
    ) {
      throw new Error('Unsupported or invalid Attention raw event export')
    }

    const accepted: EventRecord[] = []
    let rejected = 0
    for (const importedRecord of rawExport.events) {
      if (!(await isValidSupportedRawEvent(importedRecord))) {
        rejected += 1
        continue
      }
      accepted.push(importedRecord)
    }

    let imported = 0
    let duplicates = 0
    await this.db.transaction('rw', this.db.nEvents, this.db.outbox, async () => {
      for (const importedRecord of accepted) {
        const normalized = normalizeImportedEventRecord(importedRecord)
        const existing = await this.db.nEvents.get(normalized.id)
        if (existing !== undefined) {
          duplicates += 1
          if (normalized.firstSeenAt < existing.firstSeenAt) {
            await this.db.nEvents.put(
              persistableEventRecord({
                ...existing,
                firstSeenAt: normalized.firstSeenAt,
              }),
            )
          }
          continue
        }

        const slotWinner = await this.db.nEvents
          .where('addressKey')
          .equals(normalized.addressKey)
          .first()
        if (slotWinner !== undefined && slotWinner.id !== normalized.id) {
          if (!isNewerSignedEvent(normalized, slotWinner)) {
            rejected += 1
            continue
          }
          await this.db.nEvents.delete(slotWinner.id)
          await this.db.outbox.delete(slotWinner.id)
        }

        await this.db.nEvents.put(persistableEventRecord(normalized))
        imported += 1
      }
    })
    return { imported, duplicates, rejected }
  }

  async getRelayHealth(
    relayUrl: string,
  ): Promise<RelayHealthRecord | undefined> {
    return this.db.relayHealth.get(relayUrl)
  }

  async listRelayHealth(): Promise<RelayHealthRecord[]> {
    return this.db.relayHealth.toArray()
  }

  async listRelayErrorLog(limit = 100): Promise<RelayErrorLogRecord[]> {
    return this.db.relayErrorLog
      .orderBy('at')
      .reverse()
      .limit(Math.max(1, limit))
      .toArray()
  }

  async recordRelaySuccess(
    relayUrl: string,
    now = Date.now(),
  ): Promise<RelayHealthRecord> {
    const record: RelayHealthRecord = {
      relayUrl,
      status: 'up',
      lastCheckedAt: now,
      lastSuccessAt: now,
      consecutiveFailures: 0,
      updatedAt: now,
    }
    await this.db.relayHealth.put(record)
    return record
  }

  async recordRelayFailure(input: {
    relayUrl: string
    kind: RelayFailureKind
    message: string
    now?: number
  }): Promise<RelayHealthRecord> {
    const now = input.now ?? Date.now()
    const message = input.message.trim().slice(0, 500) || 'Relay failure'
    const existing = await this.db.relayHealth.get(input.relayUrl)
    const health: RelayHealthRecord = {
      relayUrl: input.relayUrl,
      status: 'down',
      lastError: message,
      lastCheckedAt: now,
      consecutiveFailures: (existing?.consecutiveFailures ?? 0) + 1,
      updatedAt: now,
      ...(existing?.lastSuccessAt
        ? { lastSuccessAt: existing.lastSuccessAt }
        : {}),
    }
    const logId = `${now}:${Math.random().toString(36).slice(2, 10)}`
    const log: RelayErrorLogRecord = {
      id: logId,
      relayUrl: input.relayUrl,
      at: now,
      kind: input.kind,
      message,
    }

    await this.db.transaction(
      'rw',
      this.db.relayHealth,
      this.db.relayErrorLog,
      async () => {
        await this.db.relayHealth.put(health)
        await this.db.relayErrorLog.put(log)
        const count = await this.db.relayErrorLog.count()
        if (count > MAX_RELAY_ERROR_LOG) {
          const overflow = count - MAX_RELAY_ERROR_LOG
          const oldest = await this.db.relayErrorLog
            .orderBy('at')
            .limit(overflow)
            .toArray()
          await this.db.relayErrorLog.bulkDelete(oldest.map((row) => row.id))
        }
      },
    )
    return health
  }

  async setRelayHealthStatus(input: {
    relayUrl: string
    status: RelayHealthStatus
    error?: string
    now?: number
  }): Promise<RelayHealthRecord> {
    if (input.status === 'up') {
      return this.recordRelaySuccess(input.relayUrl, input.now)
    }
    if (input.status === 'down') {
      return this.recordRelayFailure({
        relayUrl: input.relayUrl,
        kind: 'health',
        message: input.error ?? 'Relay unreachable',
        now: input.now,
      })
    }
    const now = input.now ?? Date.now()
    const existing = await this.db.relayHealth.get(input.relayUrl)
    const record: RelayHealthRecord = {
      relayUrl: input.relayUrl,
      status: 'unknown',
      lastCheckedAt: now,
      consecutiveFailures: existing?.consecutiveFailures ?? 0,
      updatedAt: now,
      ...(existing?.lastError ? { lastError: existing.lastError } : {}),
      ...(existing?.lastSuccessAt
        ? { lastSuccessAt: existing.lastSuccessAt }
        : {}),
    }
    await this.db.relayHealth.put(record)
    return record
  }
}
