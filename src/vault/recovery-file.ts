/**
 * The recovery file: one text file with every key the user can sign with, and
 * the recovery phrase each was made from. A password is optional.
 *
 * Reading also accepts the other key files this extension has saved
 * (`nostr-backup-*.ncryptsec`, `nostr-seed-*.txt`) and a plain `nsec1…`.
 *
 * @module vault/recovery-file
 */

import type { Account } from './types.ts'
import { bech32Decode, npubEncode, nsecEncode } from './crypto/bech32.ts'
import { validateMnemonic } from './crypto/bip39.ts'
import { lockText, unlockText } from './crypto/locked-text.ts'
import { ncryptsecDecode, ncryptsecEncode } from './crypto/nip49.ts'
import * as accounts from '../accounts/accounts.ts'
import { boundTwitterIdsOf, normalizeBoundTwitterId } from '../accounts/x-binding.ts'

export const RECOVERY_FILE_TYPE = 'attention-recovery'
export const RECOVERY_FILE_VERSION = 2

const NOTE =
  'This file holds your Attention keys. Keep it somewhere safe and do not share it: anyone who has it can use your keys. To get your keys back, open Attention and choose "I have a recovery file".'

export interface RecoveryFileKey {
  name: string
  npub: string
  /** X account ids this key is bound to. */
  xIds: string[]
  active?: true
  createdAt?: number
  nsec?: string
  /** NIP-49, used instead of `nsec` when a password was chosen. */
  ncryptsec?: string
  /** The recovery phrase the key is made from. Missing for a key that was brought in. */
  words?: string
  /** Used instead of `words` when a password was chosen. */
  encryptedWords?: string
  /** Which key of the phrase this is. Left out for the first one. */
  index?: number
}

interface RecoveryFile {
  type: typeof RECOVERY_FILE_TYPE
  version: number
  note: string
  savedAt: string
  keys: RecoveryFileKey[]
}

export type RecoveryFileProblem =
  | 'unreadable'
  | 'newer'
  | 'password'
  | 'wrongPassword'

export type RecoveryFileContent =
  | { ok: true; accounts: Account[]; activePubkey: string | null }
  | { ok: false; reason: RecoveryFileProblem }

export function hasRecoverableKey(
  account: Pick<Account, 'privkey' | 'readOnly' | 'type'>,
): boolean {
  return Boolean(account.privkey) && !account.readOnly && account.type !== 'nip46'
}

async function phraseFields(
  account: Account,
  password: string | undefined,
): Promise<Pick<RecoveryFileKey, 'words' | 'encryptedWords' | 'index'>> {
  // A phrase that opening would refuse is left out, so a saved file always opens.
  if (!account.mnemonic || !(await validateMnemonic(account.mnemonic))) return {}
  return {
    ...(password
      ? { encryptedWords: await lockText(account.mnemonic, password) }
      : { words: account.mnemonic }),
    ...(account.derivationIndex ? { index: account.derivationIndex } : {}),
  }
}

export async function buildRecoveryFile(input: {
  accounts: readonly Account[]
  activeAccountId: string | null
  password?: string
  now?: number
}): Promise<{ filename: string; text: string; pubkeys: string[] }> {
  const keys: RecoveryFileKey[] = []
  const pubkeys: string[] = []
  for (const account of input.accounts) {
    if (!hasRecoverableKey(account) || !account.privkey) continue
    keys.push({
      name: account.name,
      npub: npubEncode(account.pubkey),
      xIds: boundTwitterIdsOf(account),
      ...(account.id === input.activeAccountId ? { active: true as const } : {}),
      createdAt: account.createdAt,
      ...(input.password
        ? { ncryptsec: await ncryptsecEncode(account.privkey, input.password) }
        : { nsec: nsecEncode(account.privkey) }),
      ...(await phraseFields(account, input.password)),
    })
    pubkeys.push(account.pubkey.toLowerCase())
  }
  if (keys.length === 0) throw new Error('No key to save')
  const savedAt = new Date(input.now ?? Date.now()).toISOString()
  const file: RecoveryFile = {
    type: RECOVERY_FILE_TYPE,
    version: RECOVERY_FILE_VERSION,
    note: NOTE,
    savedAt,
    keys,
  }
  return {
    filename: `attention-recovery-${savedAt.slice(0, 10)}.json`,
    text: `${JSON.stringify(file, null, 2)}\n`,
    pubkeys,
  }
}

type FileEntry = {
  secret: { kind: 'nsec' | 'ncryptsec' | 'words'; value: string }
  /** The phrase of the key in `secret`, and which of its keys that is. */
  phrase?: { value: string; locked: boolean; index: number }
  name?: string
  xIds: string[]
  active: boolean
  createdAt?: number
}

function entryFromKey(value: unknown): FileEntry | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const secret =
    typeof row.nsec === 'string'
      ? { kind: 'nsec' as const, value: row.nsec.trim() }
      : typeof row.ncryptsec === 'string'
        ? { kind: 'ncryptsec' as const, value: row.ncryptsec.trim() }
        : null
  if (!secret) return null
  const locked = row.encryptedWords !== undefined
  const words = locked ? row.encryptedWords : row.words
  const index = row.index ?? 0
  if (words !== undefined && typeof words !== 'string') return null
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) return null
  const xIds = Array.isArray(row.xIds)
    ? row.xIds.flatMap((id) => normalizeBoundTwitterId(String(id)) ?? [])
    : []
  return {
    secret,
    ...(words !== undefined ? { phrase: { value: words, locked, index } } : {}),
    xIds: [...new Set(xIds)],
    active: row.active === true,
    ...(typeof row.name === 'string' && row.name.trim()
      ? { name: row.name.trim() }
      : {}),
    ...(typeof row.createdAt === 'number' && Number.isFinite(row.createdAt)
      ? { createdAt: row.createdAt }
      : {}),
  }
}

function parseObject(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text)
    return value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

async function entriesFromText(
  text: string,
): Promise<FileEntry[] | 'newer' | null> {
  const clean = text.replace(/^\ufeff/, '').trim()
  const file = parseObject(clean)
  if (file) {
    if (file.type !== RECOVERY_FILE_TYPE || !Array.isArray(file.keys)) return null
    if (typeof file.version !== 'number') return null
    if (file.version > RECOVERY_FILE_VERSION) return 'newer'
    const entries = file.keys.map(entryFromKey)
    // One unreadable key must be reported, not silently left behind.
    return entries.some((entry) => entry === null)
      ? null
      : (entries as FileEntry[])
  }
  const plain = { xIds: [], active: true }
  const encoded = clean.match(/\b(ncryptsec1|nsec1)[02-9ac-hj-np-z]+\b/i)?.[0]
  if (encoded) {
    const value = encoded.toLowerCase()
    const kind = value.startsWith('ncryptsec1') ? 'ncryptsec' : 'nsec'
    return [{ ...plain, secret: { kind, value } }]
  }
  const words = clean.toLowerCase().replace(/\s+/g, ' ')
  if (words.length < 400 && (await validateMnemonic(words))) {
    return [{ ...plain, secret: { kind: 'words', value: words } }]
  }
  return null
}

/** The key with its phrase. Throws when the phrase makes another key. */
async function withPhrase(
  key: Account,
  phrase: NonNullable<FileEntry['phrase']>,
  password: string | undefined,
): Promise<Account> {
  const words = phrase.locked
    ? await unlockText(phrase.value, password ?? '')
    : phrase.value
  const made = await accounts.createFromMnemonicAtIndex(words, phrase.index)
  if (made.pubkey !== key.pubkey) throw new Error('The words make another key')
  return made
}

/** `secret` is the opened secret of the entry. */
async function accountFromEntry(
  entry: FileEntry,
  secret: string,
  password: string | undefined,
): Promise<Account> {
  let base =
    entry.secret.kind === 'words'
      ? await accounts.createFromMnemonic(secret, entry.name)
      : await accounts.importNsec(secret, entry.name)
  if (entry.phrase) base = await withPhrase(base, entry.phrase, password)
  const now = Date.now()
  return {
    ...base,
    name: entry.name ?? '',
    ...(entry.createdAt !== undefined ? { createdAt: entry.createdAt } : {}),
    boundTwitterIds: entry.xIds,
    boundTwitterId: entry.xIds[0] ?? null,
    boundUpdatedAt: entry.xIds.length > 0 ? now : null,
    ...(entry.xIds.length > 0
      ? {
          xBindingMeta: Object.fromEntries(
            entry.xIds.map((id) => [id, { boundUpdatedAt: now }]),
          ),
        }
      : {}),
  }
}

/** Read the keys in a file. Nothing is stored. */
export async function readRecoveryFile(
  text: string,
  password?: string,
): Promise<RecoveryFileContent> {
  const entries = await entriesFromText(text)
  if (entries === 'newer') return { ok: false, reason: 'newer' }
  if (!entries || entries.length === 0) return { ok: false, reason: 'unreadable' }
  const locked = entries.some(
    (entry) => entry.secret.kind === 'ncryptsec' || entry.phrase?.locked,
  )
  if (
    entries.some(
      (entry) =>
        entry.secret.kind === 'ncryptsec' && !bech32Decode(entry.secret.value),
    )
  ) {
    return { ok: false, reason: 'unreadable' }
  }
  if (locked && !password) return { ok: false, reason: 'password' }

  const byPubkey = new Map<string, Account>()
  const takenXIds = new Set<string>()
  let activePubkey: string | null = null
  for (const entry of entries) {
    let secret = entry.secret.value
    if (entry.secret.kind === 'ncryptsec') {
      try {
        secret = await ncryptsecDecode(secret, password ?? '')
      } catch {
        return { ok: false, reason: 'wrongPassword' }
      }
    }
    let account: Account
    try {
      account = await accountFromEntry(
        { ...entry, xIds: entry.xIds.filter((id) => !takenXIds.has(id)) },
        secret,
        password,
      )
    } catch {
      return { ok: false, reason: 'unreadable' }
    }
    const pubkey = account.pubkey.toLowerCase()
    if (byPubkey.has(pubkey)) continue
    byPubkey.set(pubkey, account)
    for (const id of account.boundTwitterIds ?? []) takenXIds.add(id)
    if (entry.active) activePubkey = pubkey
  }
  return { ok: true, accounts: [...byPubkey.values()], activePubkey }
}
