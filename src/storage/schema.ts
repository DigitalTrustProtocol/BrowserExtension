import Dexie, { type Table } from 'dexie'
import type {
  AvatarRecord,
  EventRecord,
  OutboxRecord,
  PostRecord,
  RelayErrorLogRecord,
  RelayHealthRecord,
  RelayObservationRecord,
  SignerRecord,
  SyncCursorRecord,
} from './types'

export const ATTENTIONX_DB_NAME = 'attentionx'
export const ATTENTIONX_DB_VERSION = 3
export { DEMO_EVENT_STATE } from './demo-event-state'

/** Dexie version times 10 is the native IndexedDB version. A bump recreates the dev database. */
const NATIVE_IDB_VERSION = ATTENTIONX_DB_VERSION * 10

export interface OpenStorageOptions {
  name?: string
  blocked?: (currentVersion: number, blockedVersion: number | null) => void
}

export function formatEventAddress(
  kind: number,
  pubkey: string,
  dTag: string,
): string {
  return `${kind}:${pubkey}:${dTag}`
}

export class AttentionXDB extends Dexie {
  nEvents!: Table<EventRecord, string>
  avatars!: Table<AvatarRecord, string>
  signers!: Table<SignerRecord, string>
  posts!: Table<PostRecord, string>
  relayObservations!: Table<RelayObservationRecord, string>
  syncCursors!: Table<SyncCursorRecord, string>
  outbox!: Table<OutboxRecord, string>
  relayHealth!: Table<RelayHealthRecord, string>
  relayErrorLog!: Table<RelayErrorLogRecord, string>

  constructor(name = ATTENTIONX_DB_NAME) {
    super(name)
    this.version(ATTENTIONX_DB_VERSION).stores({
      nEvents: 'id, kind, pubkey, created_at, &addressKey, state',
      avatars: 'twitterId, handle, lastSeen',
      signers: 'pubkey',
      posts: 'postId, authorTwitterId, lastSeen',
      relayObservations: 'key, relayUrl, eventId',
      syncCursors: 'key, relayUrl, retry.nextRetryAt',
      outbox: 'eventId, updatedAt',
      relayHealth: 'relayUrl, status, updatedAt',
      relayErrorLog: 'id, at, relayUrl',
    })
  }
}

async function peekNativeVersion(name: string): Promise<number | undefined> {
  if (!(await Dexie.exists(name))) return undefined
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name)
    request.onsuccess = () => {
      const version = request.result.version
      request.result.close()
      resolve(version)
    }
    request.onerror = () => {
      reject(request.error ?? new Error(`Failed to open ${name}`))
    }
  })
}

async function deleteIncompatibleDatabase(name: string): Promise<void> {
  const version = await peekNativeVersion(name)
  if (version !== undefined && version !== NATIVE_IDB_VERSION) {
    await Dexie.delete(name)
  }
}

export async function openAttentionXDatabase(
  options: OpenStorageOptions = {},
): Promise<AttentionXDB> {
  const name = options.name ?? ATTENTIONX_DB_NAME
  await deleteIncompatibleDatabase(name)
  const db = new AttentionXDB(name)
  if (options.blocked) {
    db.on('blocked', () => {
      options.blocked?.(ATTENTIONX_DB_VERSION, null)
    })
  }
  try {
    await db.open()
    return db
  } catch (error) {
    db.close()
    // Only a wrong version is worth starting over. After a full disk or a read
    // error the data is still there, and the next try finds it.
    if ((error as Error | undefined)?.name !== 'VersionError') throw error
    await Dexie.delete(name)
    const fresh = new AttentionXDB(name)
    await fresh.open()
    return fresh
  }
}

export function deleteAttentionXDatabase(
  name = ATTENTIONX_DB_NAME,
): Promise<void> {
  return Dexie.delete(name)
}
