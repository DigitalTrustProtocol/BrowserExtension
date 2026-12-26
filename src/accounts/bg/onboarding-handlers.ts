/**
 * Onboarding and NostrConnect session handlers.
 * @module lib/bg/onboarding-handlers
 */

import browser from '../../vault/browser.ts';
import * as vault from '../../vault/vault.ts';
import { assertValidAutoLockMs } from '../../vault/auto-lock-bounds.ts';
import * as accounts from '../accounts.ts';
import { npubEncode } from '../../vault/crypto/bech32.ts';
import { bytesToHex, hexToBytes, randomBytes, randomHex } from '../../vault/crypto/utils.ts';
import { getPublicKey } from '../../vault/crypto/secp256k1.ts';
import { ncryptsecEncode, ncryptsecDecode } from '../../vault/crypto/nip49.ts';
import { BunkerSigner, createNostrConnectURI } from 'nostr-tools/nip46';
import { config, DEFAULT_RELAYS, type HandlerFn, type LocalAccountEntry } from '../../lib/nostr/nip07/bg/state.ts';
import { syncActivePubkey } from '../../vault/bg/vault-handlers.ts';
import type { Account } from '../../vault/types.ts';
import {
    buildEasyBlobFromPrivkey,
    classifyEasyConflict,
    readEasyBlob,
    readEasyBlobsMap,
    remirrorEasyBlobForPubkey,
    restoreAccountFromEasyBlob,
    upsertEasyBlobForTwitterId,
    writeEasyBlob,
    listEasyRoamingPubkeyHints,
    type EasyAccountBlobV2,
    type EasyConflict,
} from '../../vault/easy-roaming.ts';
import {
    appendCredentialChecksum,
    distinctIterations,
    findChecksumMatch,
    readCredentialChecksums,
} from '../../vault/credential-checksums.ts';
import {
    CREDENTIAL_PBKDF2_ITERATIONS,
    deriveCredentialAccount,
    deriveCredentialEntropy,
    checksumFromEntropy,
    validateCredentialInputs,
} from '../../vault/crypto/credential-seed.ts';
import {
    accountIsBoundTo,
    boundTwitterIdsOf,
    canBindAccountToX,
    normalizeBoundTwitterId,
    toBoundAccountView,
    type BindingAccountShape,
} from '../x-binding.ts';
import { upsertXNostrBinding } from '../../vault/x-nostr-bindings-sync.ts';
import { notifyOperatorBindingChanged } from '../operator-binding-changed.ts';
import { getBrowserKeyRoaming } from '../../vault/browser-key-roaming.ts';
import { AttentionXRepository } from '../../storage/repository.ts'
import { keyTitleFromXIdentities } from '../key-title.ts'
import { nameForNewKey } from '../mint-key-name.ts'
import { markKeysSaved } from '../saved-keys.ts'
import { readRecoveryFile, type RecoveryFileProblem } from '../../vault/recovery-file.ts'
import {
    readLocalAccounts,
    toLocalAccountEntry,
    upsertLocalAccountEntry,
    writeLocalAccounts,
} from '../local-account-mirror.ts';
import {
    ACTIVE_X_ACCOUNT_SESSION_KEY,
    activeXAccountFromUnknown,
} from '../../shared/active-x-session.ts';

/** Thrown / returned when sync blob pubkey differs and replace was not confirmed. */
export const EASY_BACKUP_CONFLICT = 'EASY_BACKUP_CONFLICT';

async function readActiveXTwitterId(): Promise<string | null> {
    try {
        const stored = await browser.storage.session.get(ACTIVE_X_ACCOUNT_SESSION_KEY);
        const report = activeXAccountFromUnknown(stored[ACTIVE_X_ACCOUNT_SESSION_KEY]);
        return normalizeBoundTwitterId(report?.twitterId) ?? null;
    } catch {
        return null;
    }
}

async function nameForImportedNpub(pubkeyHex: string): Promise<string> {
    try {
        const repository = await AttentionXRepository.open()
        try {
            const fromX = keyTitleFromXIdentities(
                pubkeyHex,
                await repository.getAllAvatars(),
            )
            if (fromX) return fromX
        } finally {
            repository.close()
        }
    } catch {
        /* IndexedDB may be unavailable */
    }
    return nameForNewKey()
}

async function maybeBindAndRoam(
    acct: Account,
): Promise<{ boundTwitterId: string | null; bindError?: string }> {
    const twitterId = await readActiveXTwitterId();
    if (accountIsBoundTo(acct, twitterId ?? '')) {
        await upsertLocalAccountEntry(toLocalAccountEntry(acct), {
            activeAccountId: acct.id,
        });
        return { boundTwitterId: twitterId };
    }
    if (!twitterId) {
        return { boundTwitterId: normalizeBoundTwitterId(acct.boundTwitterId) };
    }
    if (vault.isLocked()) {
        return { boundTwitterId: normalizeBoundTwitterId(acct.boundTwitterId) };
    }

    const views = vault.listAccounts().map((a) => toBoundAccountView(a));
    const check = canBindAccountToX(views, acct.id, twitterId);
    if (!check.ok) {
        return {
            boundTwitterId: normalizeBoundTwitterId(acct.boundTwitterId),
            bindError: check.message,
        };
    }
    const now = Date.now();
    await vault.setAccountXBinding(acct.id, twitterId, now);
    const ids = boundTwitterIdsOf(acct);
    if (!ids.includes(twitterId)) ids.push(twitterId);
    acct.boundTwitterIds = ids;
    acct.boundTwitterId = twitterId;
    acct.boundUpdatedAt = now;
    await upsertLocalAccountEntry(toLocalAccountEntry(acct), {
        activeAccountId: acct.id,
    });

    if (await getBrowserKeyRoaming()) {
        if (acct.privkey) {
            await upsertEasyBlobForTwitterId(acct.privkey, {
                boundTwitterId: twitterId,
                accountName: acct.name,
                boundUpdatedAt: now,
                replace: true,
                mnemonic: acct.mnemonic,
            });
        }
        await upsertXNostrBinding({
            twitterId,
            pubkey: acct.pubkey,
            updatedAt: now,
        });
    }
    await notifyOperatorBindingChanged(twitterId);
    return { boundTwitterId: twitterId };
}

/**
 * The user already holds this key outside the browser: they pasted it, or wrote
 * down its words. A sub-account is not such a key; its words were never shown.
 */
async function markHeldElsewhere(acct: Account): Promise<void> {
    if (!acct.privkey) return;
    if (acct.type === 'nsec' || (acct.type === 'generated' && !acct.derivationIndex)) {
        await markKeysSaved([acct.pubkey]);
    }
}

async function persistLocalAccountEntry(fullAccount: Account, _prevActiveId: string | null | undefined): Promise<void> {
    await upsertLocalAccountEntry(toLocalAccountEntry(fullAccount), {
        activeAccountId: fullAccount.id,
    });
}

export type JustWorksProvisionResult =
    | {
        ok: true
        demoPending: boolean
        boundTwitterId: string | null
        accountId: string
    }
    | { ok: false; reason: string }

async function createNeverLockVault(acct: Account, prevActive: string | null | undefined): Promise<void> {
    if (await vault.exists()) await vault.destroy();
    await vault.create('', { accounts: [acct], activeAccountId: acct.id });
    vault.setAutoLockTimeout(0);
    await browser.storage.local.set({ autoLockMs: 0 });
    await syncActivePubkey();
    await persistLocalAccountEntry(acct, prevActive);
}

/** The Sync backup that holds this key, or that its X user already uses. */
async function backupOfAccount(
    acct: BindingAccountShape & { pubkey: string },
): Promise<EasyAccountBlobV2 | null> {
    const map = await readEasyBlobsMap();
    const live = Object.values(map.byTwitterId).filter((entry) => !entry.deleted);
    const pubkey = acct.pubkey.toLowerCase();
    return (
        live.find((entry) => entry.pubkeyHint.toLowerCase() === pubkey) ??
        live.find((entry) => accountIsBoundTo(acct, entry.boundTwitterId)) ??
        null
    );
}

/** The signed-in X user's own backup wins over the older single backup. */
async function restoreRestorableEasyAccount(): Promise<Account | null> {
    const map = await readEasyBlobsMap();
    const live = Object.values(map.byTwitterId).filter(
        (entry) => !entry.deleted && entry.ncryptsec,
    );
    const twitterId = await readActiveXTwitterId();
    const match = twitterId
        ? live.find(
            (entry) => normalizeBoundTwitterId(entry.boundTwitterId) === twitterId,
        )
        : undefined;
    if (match) return restoreAccountFromEasyBlob(match);
    const v1 = await readEasyBlob();
    if (v1) return restoreAccountFromEasyBlob(v1);
    if (live.length === 0) return null;
    return restoreAccountFromEasyBlob(live[0]!);
}

/**
 * Director-kicked first-run / unbound-X provision. Never called from React.
 */
export async function runJustWorksProvision(): Promise<JustWorksProvisionResult> {
    if (vault.isLocked() && (await vault.exists()) && (await vault.hasUsableAccounts())) {
        return { ok: false, reason: 'locked' };
    }

    const prevActive = ((await browser.storage.local.get(['activeAccountId'])) as Record<string, string>).activeAccountId;
    const hasLocal = await vault.hasUsableAccounts();

    if (!hasLocal) {
        const restored = await restoreRestorableEasyAccount();
        if (!restored) return { ok: false, reason: 'no-local-key' };
        if (!restored.privkey) return { ok: false, reason: 'restore-missing-key' };
        if (await vault.exists()) await vault.destroy();
        await createNeverLockVault(restored, prevActive);
        const bind = await maybeBindAndRoam(restored);
        await persistLocalAccountEntry(restored, restored.id);
        return {
            ok: true,
            demoPending: false,
            boundTwitterId: bind.boundTwitterId ?? restored.boundTwitterId ?? null,
            accountId: restored.id,
        };
    }

    if (vault.isLocked()) return { ok: false, reason: 'locked' };

    const twitterId = await readActiveXTwitterId();
    const listed = vault.listAccounts();
    const unboundWritable = listed.find(
        (row) => !row.readOnly && boundTwitterIdsOf(row).length === 0,
    );
    if (unboundWritable) {
        const payload = vault.getDecryptedPayload();
        const full = payload.accounts.find((a) => a.id === unboundWritable.id);
        if (full) {
            await vault.setActiveAccount(full.id);
            await syncActivePubkey();
            const bind = await maybeBindAndRoam(full);
            await persistLocalAccountEntry(full, prevActive);
            return {
                ok: true,
                demoPending: false,
                boundTwitterId: bind.boundTwitterId,
                accountId: full.id,
            };
        }
    }

    if (twitterId) {
        const already = listed.find((row) => boundTwitterIdsOf(row).includes(twitterId));
        if (already) {
            const payload = vault.getDecryptedPayload();
            const full = payload.accounts.find((a) => a.id === already.id);
            if (full) await persistLocalAccountEntry(full, prevActive);
            return {
                ok: true,
                demoPending: false,
                boundTwitterId: twitterId,
                accountId: already.id,
            };
        }
    }

    try {
        const payload = vault.getDecryptedPayload();
        const seedAccount = payload.accounts.find((a) => a.type === 'generated' && a.mnemonic);
        if (seedAccount?.mnemonic) {
            const maxIndex = payload.accounts
                .filter((a) => a.type === 'generated' && a.mnemonic === seedAccount.mnemonic)
                .reduce((max, a) => Math.max(max, a.derivationIndex ?? 0), 0);
            const subAcct = await accounts.createFromMnemonicAtIndex(
                seedAccount.mnemonic,
                maxIndex + 1,
                await nameForNewKey(),
            );
            await vault.addAccount(subAcct);
            await vault.setActiveAccount(subAcct.id);
            await syncActivePubkey();
            await persistLocalAccountEntry(subAcct, prevActive);
            const bind = await maybeBindAndRoam(subAcct);
            await persistLocalAccountEntry(subAcct, subAcct.id);
            return {
                ok: true,
                demoPending: false,
                boundTwitterId: bind.boundTwitterId,
                accountId: subAcct.id,
            };
        }
    } catch {
        /* no seed — mint another generated account below */
    }

    const { account: extra } = await accounts.generateNewAccount(
        await nameForNewKey(),
    );
    if (!extra.privkey) return { ok: false, reason: 'generate-failed' };
    await vault.addAccount(extra);
    await vault.setActiveAccount(extra.id);
    await syncActivePubkey();
    await persistLocalAccountEntry(extra, prevActive);
    const bind = await maybeBindAndRoam(extra);
    await persistLocalAccountEntry(extra, extra.id);
    return {
        ok: true,
        demoPending: false,
        boundTwitterId: bind.boundTwitterId,
        accountId: extra.id,
    };
}

// ── NostrConnect sessions ──

interface NostrConnectSession {
    signerPromise: Promise<BunkerSigner>;
    signer: BunkerSigner | null;
    secretKey: Uint8Array;
    localPubkey: string;
    relays: string[];
    error: Error | null;
    abortController: AbortController;
}
const _nostrConnectSessions = new Map<string, NostrConnectSession>();

// ── NIP-46 nip46 dependency injection (for tests) ──
//
// BunkerSigner.fromURI opens real relay connections, so tests override these.
// Production code uses the real nostr-tools/nip46 implementations.
interface Nip46Deps {
    BunkerSigner: typeof BunkerSigner;
    createNostrConnectURI: typeof createNostrConnectURI;
}
let _nip46Deps: Nip46Deps = { BunkerSigner, createNostrConnectURI };
/** Test seam: override the nip46 implementations. Pass no args to reset. */
export function __setNip46Deps(deps?: Partial<Nip46Deps>): void {
    _nip46Deps = {
        BunkerSigner: deps?.BunkerSigner ?? BunkerSigner,
        createNostrConnectURI: deps?.createNostrConnectURI ?? createNostrConnectURI,
    };
}

/**
 * Test seam: drop the in-memory live-session Map and pending-onboarding memory
 * WITHOUT aborting/closing the signers, simulating an MV3 service-worker
 * suspension that loses RAM but keeps browser.storage.session. After this,
 * `ensureLiveSession` / `getPendingOnboardingAccount` must rebuild from storage.
 */
export function __simulateServiceWorkerRestart(): void {
    _nostrConnectSessions.clear();
    _pendingOnboardingAccount = null;
    _pendingOnboardingSetAt = 0;
    if (_pendingOnboardingTimer) { clearTimeout(_pendingOnboardingTimer); _pendingOnboardingTimer = null; }
}

// ── Persisted (serializable) NostrConnect session mirror ──
//
// The live BunkerSigner + relay subscription + AbortController held in
// `_nostrConnectSessions` are lost when the MV3 service worker suspends while
// the user is scanning the QR with their wallet app. To survive suspension we
// persist the RECONSTRUCTABLE inputs to browser.storage.session and rebuild the
// live signer on demand via `ensureLiveSession()`.
//
// S-6: `secretKeyHex` is never stored as plaintext. It is XOR-split across two
// session-storage halves (pad + masked) exactly like setPendingOnboardingAccount
// does for privkeys, so neither half alone reveals the ephemeral secret.

interface PersistedNcSession {
    sessionId: string;
    secretKeyHex: string;
    localPubkey: string;
    relays: string[];
    nostrconnectUri: string;
    status: 'waiting' | 'connected' | 'error';
    errorMessage?: string;
    signerPubkey?: string;
    createdAt: number;
}

const NC_TTL_MS = 5 * 60 * 1000;
const NC_SESSIONS_KEY = '_ncSessions';
const NC_SECRETS_KEY = '_ncSessionSecrets';

/** On-disk shape: persisted mirrors keyed by sessionId, with secretKeyHex redacted. */
type StoredNcSession = Omit<PersistedNcSession, 'secretKeyHex'>;
/** S-6 split halves keyed by sessionId. */
interface NcSecretSplit { pad: string; masked: string; }

async function loadNcSession(sessionId: string): Promise<PersistedNcSession | null> {
    const data = await browser.storage.session.get([NC_SESSIONS_KEY, NC_SECRETS_KEY]) as Record<string, unknown>;
    const sessions = (data[NC_SESSIONS_KEY] as Record<string, StoredNcSession>) || {};
    const stored = sessions[sessionId];
    if (!stored) return null;
    const secrets = (data[NC_SECRETS_KEY] as Record<string, NcSecretSplit>) || {};
    const split = secrets[sessionId];
    let secretKeyHex = '';
    if (split) {
        // S-6: reconstruct the ephemeral secret from the XOR-split halves
        const pad = hexToBytes(split.pad);
        const masked = hexToBytes(split.masked);
        const secretBytes = xorBytes(pad, masked);
        secretKeyHex = bytesToHex(secretBytes);
        secretBytes.fill(0);
        pad.fill(0);
        masked.fill(0);
    }
    return { ...stored, secretKeyHex };
}

async function saveNcSession(session: PersistedNcSession): Promise<void> {
    const data = await browser.storage.session.get([NC_SESSIONS_KEY, NC_SECRETS_KEY]) as Record<string, unknown>;
    const sessions = (data[NC_SESSIONS_KEY] as Record<string, StoredNcSession>) || {};
    const secrets = (data[NC_SECRETS_KEY] as Record<string, NcSecretSplit>) || {};

    const { secretKeyHex, ...redacted } = session;
    sessions[session.sessionId] = redacted;

    // S-6: split the ephemeral secret across two halves via XOR
    const secretBytes = hexToBytes(secretKeyHex);
    const pad = crypto.getRandomValues(new Uint8Array(secretBytes.length));
    const masked = xorBytes(secretBytes, pad);
    secretBytes.fill(0);
    secrets[session.sessionId] = { pad: bytesToHex(pad), masked: bytesToHex(masked) };
    pad.fill(0);
    masked.fill(0);

    await browser.storage.session.set({ [NC_SESSIONS_KEY]: sessions, [NC_SECRETS_KEY]: secrets });
}

async function deleteNcSession(sessionId: string): Promise<void> {
    const data = await browser.storage.session.get([NC_SESSIONS_KEY, NC_SECRETS_KEY]) as Record<string, unknown>;
    const sessions = (data[NC_SESSIONS_KEY] as Record<string, StoredNcSession>) || {};
    const secrets = (data[NC_SECRETS_KEY] as Record<string, NcSecretSplit>) || {};
    delete sessions[sessionId];
    delete secrets[sessionId];
    await browser.storage.session.set({ [NC_SESSIONS_KEY]: sessions, [NC_SECRETS_KEY]: secrets });
}

async function loadAllNcSessions(): Promise<StoredNcSession[]> {
    const data = await browser.storage.session.get([NC_SESSIONS_KEY]) as Record<string, unknown>;
    const sessions = (data[NC_SESSIONS_KEY] as Record<string, StoredNcSession>) || {};
    return Object.values(sessions);
}

/**
 * Update only the status fields of a persisted mirror (leaves the secret split
 * untouched). No-op if the mirror is gone (e.g. cancelled).
 */
async function updateNcSessionStatus(
    sessionId: string,
    patch: Partial<Pick<PersistedNcSession, 'status' | 'errorMessage' | 'signerPubkey'>>
): Promise<void> {
    const data = await browser.storage.session.get([NC_SESSIONS_KEY]) as Record<string, unknown>;
    const sessions = (data[NC_SESSIONS_KEY] as Record<string, StoredNcSession>) || {};
    const stored = sessions[sessionId];
    if (!stored) return;
    sessions[sessionId] = { ...stored, ...patch };
    await browser.storage.session.set({ [NC_SESSIONS_KEY]: sessions });
}

/**
 * Return the in-memory live session for a persisted mirror, rebuilding it (and
 * the live BunkerSigner) if the service worker was suspended and the Map was lost.
 */
function ensureLiveSession(persisted: PersistedNcSession): NostrConnectSession {
    const existing = _nostrConnectSessions.get(persisted.sessionId);
    if (existing) return existing;

    const secretKey = hexToBytes(persisted.secretKeyHex);
    const abortController = new AbortController();
    const session: NostrConnectSession = {
        signerPromise: null!,
        signer: null,
        secretKey,
        localPubkey: persisted.localPubkey,
        relays: persisted.relays,
        error: null,
        abortController,
    };

    session.signerPromise = _nip46Deps.BunkerSigner.fromURI(
        secretKey,
        persisted.nostrconnectUri,
        { onauth(url: string) {
            if (!url.startsWith('https://')) {
                console.warn('[NIP-46] rejected non-HTTPS auth_url:', url);
                return;
            }
            browser.tabs.create({ url });
        } },
        abortController.signal
    );
    session.signerPromise
        .then(signer => {
            session.signer = signer;
            updateNcSessionStatus(persisted.sessionId, {
                status: 'connected',
                signerPubkey: signer.bp.pubkey,
            }).catch(() => {});
        })
        .catch(err => {
            session.error = err;
            updateNcSessionStatus(persisted.sessionId, {
                status: 'error',
                errorMessage: err?.message || String(err),
            }).catch(() => {});
        });

    _nostrConnectSessions.set(persisted.sessionId, session);
    return session;
}

// ── Pending onboarding account ──

let _pendingOnboardingAccount: Account | null = null;
let _pendingOnboardingSetAt = 0;
let _pendingOnboardingTimer: ReturnType<typeof setTimeout> | null = null;
/** Long enough to write down 12 words, repeat them and choose a password. */
const ONBOARDING_TTL_MS = 30 * 60 * 1000;

/**
 * XOR two equal-length Uint8Arrays and return the result.
 */
function xorBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
    const out = new Uint8Array(a.length);
    for (let i = 0; i < a.length; i++) out[i] = a[i] ^ b[i];
    return out;
}

async function setPendingOnboardingAccount(acct: Account | null): Promise<void> {
    _pendingOnboardingAccount = acct;
    _pendingOnboardingSetAt = acct ? Date.now() : 0;
    if (_pendingOnboardingTimer) { clearTimeout(_pendingOnboardingTimer); _pendingOnboardingTimer = null; }
    if (acct) {
        // Persist createdAt alongside the redacted account: the in-memory
        // setTimeout is lost on service-worker restart, so the TTL must also
        // be enforceable on read (see getPendingOnboardingAccount).
        const createdAt = _pendingOnboardingSetAt;
        // S-6: Split the privkey across two session storage keys via XOR so
        // neither key alone reveals the secret.
        if (acct.privkey) {
            const privkeyBytes = hexToBytes(acct.privkey);
            const pad = crypto.getRandomValues(new Uint8Array(privkeyBytes.length));
            const masked = xorBytes(privkeyBytes, pad);
            // Zero the intermediate plaintext copy
            privkeyBytes.fill(0);

            const redacted = { ...acct, privkey: null };
            await browser.storage.session.set({
                _pendingOnboardingAccount: redacted,
                _pendingOnboardingCreatedAt: createdAt,
                _pendingOnboardingPad: bytesToHex(pad),
                _pendingOnboardingMasked: bytesToHex(masked),
            });
            pad.fill(0);
            masked.fill(0);
        } else {
            await browser.storage.session.set({
                _pendingOnboardingAccount: acct,
                _pendingOnboardingCreatedAt: createdAt,
            });
            await browser.storage.session.remove(['_pendingOnboardingPad', '_pendingOnboardingMasked']);
        }
        _pendingOnboardingTimer = setTimeout(() => setPendingOnboardingAccount(null), ONBOARDING_TTL_MS);
    } else {
        await browser.storage.session.remove([
            '_pendingOnboardingAccount',
            '_pendingOnboardingCreatedAt',
            '_pendingOnboardingPad',
            '_pendingOnboardingMasked',
        ]);
    }
}

async function getPendingOnboardingAccount(): Promise<Account | null> {
    if (_pendingOnboardingAccount) {
        // Enforce the TTL even if the in-memory timer was throttled or lost.
        if (Date.now() - _pendingOnboardingSetAt >= ONBOARDING_TTL_MS) {
            await setPendingOnboardingAccount(null);
            return null;
        }
        return _pendingOnboardingAccount;
    }
    const data = await browser.storage.session.get([
        '_pendingOnboardingAccount',
        '_pendingOnboardingCreatedAt',
        '_pendingOnboardingPad',
        '_pendingOnboardingMasked',
    ]) as Record<string, unknown>;
    const stored = data._pendingOnboardingAccount as Account | null;
    if (!stored) return null;

    // The in-memory setTimeout dies with the service worker — enforce the TTL
    // on read. Missing createdAt (pre-upgrade data) is treated as expired.
    const createdAt = data._pendingOnboardingCreatedAt as number | undefined;
    if (!createdAt || Date.now() - createdAt >= ONBOARDING_TTL_MS) {
        await setPendingOnboardingAccount(null);
        return null;
    }

    // S-6: Reconstruct privkey from the XOR-split halves
    const padHex = data._pendingOnboardingPad as string | undefined;
    const maskedHex = data._pendingOnboardingMasked as string | undefined;
    if (padHex && maskedHex) {
        const pad = hexToBytes(padHex);
        const masked = hexToBytes(maskedHex);
        const privkeyBytes = xorBytes(pad, masked);
        stored.privkey = bytesToHex(privkeyBytes);
        privkeyBytes.fill(0);
        pad.fill(0);
        masked.fill(0);
    }
    return stored;
}

export async function checkDuplicateAccount(pubkey: string): Promise<{ upgradeFromReadOnly: string | null }> {
    const localAccts = ((await browser.storage.local.get(['accounts'])) as Record<string, Array<{ pubkey: string; id: string }>>).accounts || [];
    const existing = localAccts.find(a => a.pubkey === pubkey);
    if (existing && await vault.exists() && !vault.isLocked()) {
        const hasEncryptedKey = vault.listAccounts().some(a => a.pubkey === pubkey && !a.readOnly);
        if (hasEncryptedKey) {
            throw new Error('This account is already added with full signing access.');
        }
        return { upgradeFromReadOnly: existing.id };
    }
    return { upgradeFromReadOnly: null };
}

export type OpenRecoveryFileResult =
    | {
        ok: true
        restored: number
        alreadyHere: number
        /** The key to show when done. Never holds a secret. */
        account: { id: string; name: string; type: Account['type']; pubkey: string } | null
    }
    | { ok: false; reason: RecoveryFileProblem | 'vaultLocked' }

/** Add the keys in a recovery file. Keys that are already here stay as they are. */
export async function openRecoveryFile(
    text: string,
    password?: string,
): Promise<OpenRecoveryFileResult> {
    const hadKeys = await vault.hasUsableAccounts();
    if (hadKeys && vault.isLocked()) return { ok: false, reason: 'vaultLocked' };
    const file = await readRecoveryFile(text, password);
    if (!file.ok) return file;

    const previousIds = new Set(
        hadKeys
            ? vault.listAccounts().filter((a) => !a.readOnly).map((a) => a.pubkey.toLowerCase())
            : [],
    );
    const added = file.accounts.filter(
        (acct) => !previousIds.has(acct.pubkey.toLowerCase()),
    );
    // A watch-only entry of the same key gives way to the key itself.
    const { accounts: local, activeAccountId } = await readLocalAccounts();
    const replaced = new Set(
        local
            .filter((entry) => added.some((acct) => acct.pubkey.toLowerCase() === entry.pubkey.toLowerCase()))
            .map((entry) => entry.id),
    );
    let shown: Account | undefined = added[0];
    if (added.length > 0) {
        const kept = hadKeys ? vault.listAccounts().filter((a) => !replaced.has(a.id)) : [];
        const views = kept.map((a) => toBoundAccountView(a));
        for (const acct of added) {
            acct.name = await nameForNewKey(acct.name);
            const wanted = boundTwitterIdsOf(acct);
            const view = toBoundAccountView({ ...acct, boundTwitterIds: [], boundTwitterId: null });
            views.push(view);
            const ids: string[] = [];
            for (const id of wanted) {
                if (!canBindAccountToX(views, acct.id, id).ok) continue;
                ids.push(id);
                view.boundTwitterIds = [...ids];
                view.boundTwitterId = ids[0];
            }
            acct.boundTwitterIds = ids;
            acct.boundTwitterId = ids[0] ?? null;
            acct.xBindingMeta = Object.fromEntries(
                Object.entries(acct.xBindingMeta ?? {}).filter(([id]) => ids.includes(id)),
            );
        }

        const twitterId = await readActiveXTwitterId();
        const forThisX = twitterId ? added.find((acct) => accountIsBoundTo(acct, twitterId)) : undefined;
        const next =
            forThisX ??
            (hadKeys
                ? added.find((acct) =>
                    local.some((entry) =>
                        entry.id === activeAccountId &&
                        entry.pubkey.toLowerCase() === acct.pubkey.toLowerCase()))
                : (added.find((acct) => acct.pubkey.toLowerCase() === file.activePubkey) ?? added[0]));
        shown = next ?? shown;
        if (hadKeys) {
            for (const id of replaced) {
                if (vault.getAccountById(id)) await vault.removeAccount(id);
            }
            for (const acct of added) await vault.addAccount(acct);
            if (next) await vault.setActiveAccount(next.id);
        } else {
            if (await vault.exists()) await vault.destroy();
            await vault.create('', { accounts: added, activeAccountId: next!.id });
            vault.setAutoLockTimeout(0);
            await browser.storage.local.set({ autoLockMs: 0 });
        }
        await writeLocalAccounts({
            accounts: [
                ...local.filter((entry) => !replaced.has(entry.id)),
                ...added.map((acct) => toLocalAccountEntry(acct)),
            ],
            activeAccountId: next?.id ?? activeAccountId ?? vault.getActiveAccountId(),
            markPersisted: true,
        });
        await syncActivePubkey();
        // A key that belongs to no X user yet follows the signed-in one.
        if (next && boundTwitterIdsOf(next).length === 0) await maybeBindAndRoam(next);
    }
    await markKeysSaved(file.accounts.map((acct) => acct.pubkey));
    // Only the signed-in X user: a refresh also activates that user's key.
    const signedInX = await readActiveXTwitterId();
    if (signedInX && added.some((acct) => accountIsBoundTo(acct, signedInX))) {
        await notifyOperatorBindingChanged(signedInX);
    }
    return {
        ok: true,
        restored: added.length,
        alreadyHere: file.accounts.length - added.length,
        account: shown
            ? { id: shown.id, name: shown.name, type: shown.type, pubkey: shown.pubkey }
            : null,
    };
}

// ── Handler Map ──

export const handlers = new Map<string, HandlerFn>([
    ['onboarding_validateNsec', async (params) => {
        const acct = await accounts.importNsec(
            params.input as string,
            await nameForNewKey(),
        );
        const { privkey, mnemonic, ...safeAcct } = acct;
        const dup = await checkDuplicateAccount(acct.pubkey);
        await setPendingOnboardingAccount(acct);
        return {
            account: safeAcct,
            pubkey: acct.pubkey,
            npub: npubEncode(acct.pubkey),
            upgradeFromReadOnly: dup.upgradeFromReadOnly
        };
    }],

    ['onboarding_validateNcryptsec', async (params) => {
        const privkeyHex = await ncryptsecDecode(params.ncryptsec as string, params.password as string);
        const acct = await accounts.importNsec(
            privkeyHex,
            await nameForNewKey(
                typeof params.name === 'string' ? params.name : undefined,
            ),
        );
        const { privkey: _pk, mnemonic: _mn, ...safeAcct } = acct;
        const dup = await checkDuplicateAccount(acct.pubkey);
        await setPendingOnboardingAccount(acct);
        return {
            account: safeAcct,
            pubkey: acct.pubkey,
            npub: npubEncode(acct.pubkey),
            upgradeFromReadOnly: dup.upgradeFromReadOnly
        };
    }],

    ['onboarding_validateMnemonic', async (params) => {
        const mnemonic = (params.mnemonic as string).trim().toLowerCase().replace(/\s+/g, ' ');
        let hasSeed = false;
        if (await vault.exists() && !vault.isLocked()) {
            try {
                const payload = vault.getDecryptedPayload();
                hasSeed = payload.accounts.some(a => a.type === 'generated' && a.mnemonic);
            } catch { /* ignore */ }
        }
        const minted = await nameForNewKey()
        const acct = hasSeed
            ? await accounts.importFromMnemonicDerived(mnemonic, minted)
            : await accounts.createFromMnemonic(mnemonic, minted);
        const { privkey, mnemonic: _mn, ...safeAcct } = acct;
        const dup = await checkDuplicateAccount(acct.pubkey);
        await setPendingOnboardingAccount(acct);
        return {
            account: safeAcct,
            pubkey: acct.pubkey,
            npub: npubEncode(acct.pubkey),
            upgradeFromReadOnly: dup.upgradeFromReadOnly,
            importedAsMain: !hasSeed,
        };
    }],

    ['onboarding_validateNpub', async (params) => {
        const acct = accounts.importNpub(params.input as string);
        acct.name = await nameForImportedNpub(acct.pubkey);
        return { account: acct, pubkey: acct.pubkey };
    }],

    ['onboarding_connectNip46', async (params) => {
        const acct = accounts.connectNip46(
            params.bunkerUrl as string,
            await nameForNewKey(),
        );
        await setPendingOnboardingAccount(acct);
        const { nip46Config: _n46, privkey: _pk, mnemonic: _mn, ...safeNip46 } = acct;
        return { account: safeNip46 };
    }],

    ['onboarding_initNostrConnect', async () => {
        // Resume a still-valid waiting session instead of orphaning it. The popup
        // re-inits on mount (e.g. after the SW suspended during a QR scan); if a
        // 'waiting' mirror is still alive, rebuild its live signer and hand back
        // the SAME uri/sessionId so the QR the user is scanning stays valid.
        const stored = await loadAllNcSessions();
        const now = Date.now();
        const resumable = stored.find(s => s.status === 'waiting' && (now - s.createdAt) < NC_TTL_MS);
        if (resumable) {
            const persisted = await loadNcSession(resumable.sessionId);
            if (persisted) {
                ensureLiveSession(persisted);
                return { nostrconnectUri: persisted.nostrconnectUri, sessionId: persisted.sessionId };
            }
        }

        // Clean up existing sessions (live + persisted mirrors)
        for (const [oldId, oldSession] of _nostrConnectSessions) {
            oldSession.abortController.abort();
            if (oldSession.signer) oldSession.signer.close().catch(() => {});
            oldSession.secretKey.fill(0);
            _nostrConnectSessions.delete(oldId);
        }
        for (const s of stored) {
            await deleteNcSession(s.sessionId);
        }

        const NIP46_RELAYS = ['wss://relay.nsec.app', ...DEFAULT_RELAYS];
        const connectSecret = randomHex(16);
        const ncSecretKey = randomBytes(32);
        const ncLocalPubkey = bytesToHex(getPublicKey(ncSecretKey));

        const nostrconnectUri = _nip46Deps.createNostrConnectURI({
            clientPubkey: ncLocalPubkey,
            relays: NIP46_RELAYS,
            secret: connectSecret,
            name: 'Attention',
            url: 'https://github.com/Attention',
            image: ''
        });

        const sessionId = randomHex(8);

        // Persist the reconstructable inputs BEFORE building the live signer so
        // a suspension mid-build can still be resumed.
        await saveNcSession({
            sessionId,
            secretKeyHex: bytesToHex(ncSecretKey),
            localPubkey: ncLocalPubkey,
            relays: NIP46_RELAYS,
            nostrconnectUri,
            status: 'waiting',
            createdAt: Date.now(),
        });

        const abortController = new AbortController();
        const session: NostrConnectSession = {
            signerPromise: null!,
            signer: null,
            secretKey: ncSecretKey,
            localPubkey: ncLocalPubkey,
            relays: NIP46_RELAYS,
            error: null,
            abortController,
        };

        session.signerPromise = _nip46Deps.BunkerSigner.fromURI(
            ncSecretKey,
            nostrconnectUri,
            { onauth(url: string) {
                if (!url.startsWith('https://')) {
                    console.warn('[NIP-46] rejected non-HTTPS auth_url:', url);
                    return;
                }
                browser.tabs.create({ url });
            } },
            abortController.signal
        );
        session.signerPromise
            .then(signer => {
                session.signer = signer;
                updateNcSessionStatus(sessionId, {
                    status: 'connected',
                    signerPubkey: signer.bp.pubkey,
                }).catch(() => {});
            })
            .catch(err => {
                session.error = err;
                updateNcSessionStatus(sessionId, {
                    status: 'error',
                    errorMessage: err?.message || String(err),
                }).catch(() => {});
            });

        _nostrConnectSessions.set(sessionId, session);
        return { nostrconnectUri, sessionId };
    }],

    ['onboarding_pollNostrConnect', async (params) => {
        const sessionId = params.sessionId as string;
        const persisted = await loadNcSession(sessionId);
        if (!persisted) return { expired: true };

        if (Date.now() - persisted.createdAt >= NC_TTL_MS) {
            await deleteNcSession(sessionId);
            return { expired: true };
        }

        // A previous poll (or the .catch wiring) already recorded a fatal error.
        if (persisted.status === 'error') {
            await deleteNcSession(sessionId);
            return { error: persisted.errorMessage || 'Connection failed' };
        }

        // Rebuild the live signer if the SW suspended and dropped the Map.
        const session = ensureLiveSession(persisted);

        if (session.signer) {
            const signerPk = session.signer.bp.pubkey;
            const primaryRelay = session.relays[0];
            const localPrivkeyHex = bytesToHex(session.secretKey);
            const acct = accounts.connectNostrConnect(
                signerPk, primaryRelay,
                localPrivkeyHex, session.localPubkey,
                await nameForNewKey(),
            );
            _nostrConnectSessions.delete(sessionId);
            await deleteNcSession(sessionId);
            await setPendingOnboardingAccount(acct);
            const { nip46Config: _n46, privkey: _pk, mnemonic: _mn, ...safeNc } = acct;
            return { connected: true, account: safeNc };
        }
        if (session.error) {
            _nostrConnectSessions.delete(sessionId);
            await deleteNcSession(sessionId);
            return { error: session.error.message || 'Connection failed' };
        }
        return { connected: false };
    }],

    ['onboarding_cancelNostrConnect', async (params) => {
        const sessionId = params.sessionId as string;
        const session2 = _nostrConnectSessions.get(sessionId);
        if (session2) {
            session2.abortController.abort();
            if (session2.signer) session2.signer.close().catch(() => {});
            session2.secretKey.fill(0);
            _nostrConnectSessions.delete(sessionId);
        }
        await deleteNcSession(sessionId);
        return { ok: true };
    }],

    ['onboarding_generateAccount', async () => {
        const { account: acct, mnemonic } = await accounts.generateNewAccount(
            await nameForNewKey(),
        );
        const { privkey, ...safeAcct } = acct;
        await setPendingOnboardingAccount(acct);
        return { account: safeAcct, mnemonic };
    }],

    ['onboarding_checkExistingSeed', async () => {
        if (vault.isLocked()) return { hasSeed: false };
        try {
            const payload = vault.getDecryptedPayload();
            const generated = payload.accounts.find(a => a.type === 'generated' && a.mnemonic);
            return { hasSeed: !!generated };
        } catch {
            return { hasSeed: false };
        }
    }],

    ['onboarding_generateSubAccount', async (params) => {
        if (vault.isLocked()) throw new Error('Vault is locked');
        const payload = vault.getDecryptedPayload();
        const seedAccount = payload.accounts.find(a => a.type === 'generated' && a.mnemonic);
        if (!seedAccount || !seedAccount.mnemonic) {
            throw new Error('No existing seed account found');
        }
        const maxIndex = payload.accounts
            .filter(a => a.type === 'generated' && a.mnemonic === seedAccount.mnemonic)
            .reduce((max, a) => Math.max(max, a.derivationIndex ?? 0), 0);
        const nextIndex = maxIndex + 1;
        const subAcct = await accounts.createFromMnemonicAtIndex(
            seedAccount.mnemonic,
            nextIndex,
            await nameForNewKey(
                typeof params.name === 'string' ? params.name : undefined,
            ),
        );
        const { privkey: _pk, ...safeSubAcct } = subAcct;
        await setPendingOnboardingAccount(subAcct);
        return { account: safeSubAcct, derivationIndex: nextIndex };
    }],

    ['onboarding_exportNcryptsec', async (params) => {
        const pendingAcctEnc = await getPendingOnboardingAccount();
        if (!pendingAcctEnc?.privkey) throw new Error('No pending account');
        return await ncryptsecEncode(pendingAcctEnc.privkey, params.password as string);
    }],

    ['onboarding_saveReadOnly', async (params) => {
        const acctId = (params.account as Record<string, string>).id;
        const pubkey = (params.account as Record<string, string>).pubkey;
        const acctType = (params.account as Record<string, string>).type || 'npub';
        if (pubkey) {
            config.myPubkey = pubkey;
            await browser.storage.sync.set({ myPubkey: pubkey });
        }
        const localAccts = await browser.storage.local.get(['accounts']) as Record<string, LocalAccountEntry[]>;
        const accts = localAccts.accounts || [];
        if (!accts.some(a => a.id === acctId)) {
            accts.push({
                id: acctId,
                name: (params.account as Record<string, string>).name || 'Account',
                pubkey,
                type: acctType,
                readOnly: acctType !== 'nip46'
            });
        }
        await upsertLocalAccountEntry(
            accts.find(a => a.id === acctId) ?? {
                id: acctId,
                name: (params.account as Record<string, string>).name || 'Account',
                pubkey,
                type: acctType,
                readOnly: acctType !== 'nip46',
            },
            { activeAccountId: acctId },
        );
        return { ok: true };
    }],

    ['onboarding_createVault', async (params) => {
        const prevActiveCreate = ((await browser.storage.local.get(['activeAccountId'])) as Record<string, string>).activeAccountId;
        const pendingAcct = await getPendingOnboardingAccount();
        const fullAccount = pendingAcct && pendingAcct.id === (params.account as Record<string, string>).id
            ? pendingAcct
            : params.account as Account;
        if (!fullAccount.privkey && fullAccount.type !== 'npub' && fullAccount.type !== 'nip46') {
            throw new Error('Cannot create vault: private key was lost. Please re-import your nsec.');
        }
        // Creating replaces the whole vault. Never do that over existing keys.
        if (await vault.hasUsableAccounts()) {
            throw new Error('Local vault already exists');
        }
        await setPendingOnboardingAccount(null);

        const payload = {
            accounts: [fullAccount],
            activeAccountId: fullAccount.id
        };
        await vault.create(params.password as string, payload);
        if (params.autoLockMinutes !== undefined) {
            const autoLockMs = (params.autoLockMinutes as number) * 60 * 1000;
            assertValidAutoLockMs(autoLockMs);
            vault.setAutoLockTimeout(autoLockMs);
            await browser.storage.local.set({ autoLockMs });
        }
        await syncActivePubkey();
        if (params.upgradeFromReadOnly) {
            const { accounts } = await readLocalAccounts();
            const filtered = accounts.filter(a => a.id !== params.upgradeFromReadOnly);
            await writeLocalAccounts({
                accounts: filtered,
                activeAccountId: fullAccount.id,
            });
        }
        await persistLocalAccountEntry(fullAccount, prevActiveCreate);
        await markHeldElsewhere(fullAccount);
        const bind = await maybeBindAndRoam(fullAccount);
        await persistLocalAccountEntry(fullAccount, fullAccount.id);
        return {
            ok: true,
            boundTwitterId: bind.boundTwitterId,
            ...(bind.bindError ? { bindError: bind.bindError } : {}),
        };
    }],

    ['onboarding_addToVault', async (params) => {
        if (vault.isLocked()) throw new Error('Vault is locked');
        const prevActiveAdd = ((await browser.storage.local.get(['activeAccountId'])) as Record<string, string>).activeAccountId;

        const pendingAcctAdd = await getPendingOnboardingAccount();
        const fullAccountAdd = pendingAcctAdd && pendingAcctAdd.id === (params.account as Record<string, string>).id
            ? pendingAcctAdd
            : params.account as Account;
        if (!fullAccountAdd.privkey && fullAccountAdd.type !== 'npub' && fullAccountAdd.type !== 'nip46') {
            throw new Error('Cannot add account: private key was lost. Please re-import.');
        }
        await setPendingOnboardingAccount(null);

        await vault.addAccount(fullAccountAdd);
        await vault.setActiveAccount(fullAccountAdd.id);
        await syncActivePubkey();
        if (params.upgradeFromReadOnly) {
            const { accounts } = await readLocalAccounts();
            const filtered = accounts.filter(a => a.id !== params.upgradeFromReadOnly);
            await writeLocalAccounts({
                accounts: filtered,
                activeAccountId: fullAccountAdd.id,
            });
        }
        await persistLocalAccountEntry(fullAccountAdd, prevActiveAdd);
        await markHeldElsewhere(fullAccountAdd);
        const bind = await maybeBindAndRoam(fullAccountAdd);
        await persistLocalAccountEntry(fullAccountAdd, fullAccountAdd.id);
        return {
            ok: true,
            boundTwitterId: bind.boundTwitterId,
            ...(bind.bindError ? { bindError: bind.bindError } : {}),
        };
    }],

    ['onboarding_easyProbe', async (params) => {
        const hasLocalVault = await vault.hasUsableAccounts();
        const asked =
            typeof params?.accountId === 'string' && hasLocalVault && !vault.isLocked()
                ? vault.getAccountById(params.accountId)
                : null;
        const syncBlob = (asked ? await backupOfAccount(asked) : null) ?? (await readEasyBlob());
        let localPubkey: string | null = null;
        if (asked) {
            localPubkey = asked.pubkey;
        } else if (hasLocalVault && !vault.isLocked()) {
            localPubkey = vault.getActivePubkey();
        } else if (hasLocalVault) {
            const local = await browser.storage.local.get(['accounts', 'activeAccountId']) as Record<string, unknown>;
            const list = (local.accounts as LocalAccountEntry[]) || [];
            const active = list.find(a => a.id === local.activeAccountId);
            localPubkey = active?.pubkey ?? null;
        }
        const conflict: EasyConflict = classifyEasyConflict(localPubkey, syncBlob);
        return {
            hasLocalVault,
            syncBlob: syncBlob
                ? {
                    version: syncBlob.version,
                    updatedAt: syncBlob.updatedAt,
                    pubkeyHint: syncBlob.pubkeyHint,
                    accountName: syncBlob.accountName,
                    easyRoaming: syncBlob.easyRoaming,
                    // never return ncryptsec to UI
                }
                : null,
            conflict,
        };
    }],

    ['onboarding_easyRoamingHints', async () => ({
        roamingEnabled: await getBrowserKeyRoaming(),
        pubkeys: await listEasyRoamingPubkeyHints(),
    })],

    ['onboarding_easyCreate', async () => {
        if (await vault.hasUsableAccounts()) {
            throw new Error('Local vault already exists');
        }
        // Clear any empty leftover shell before create.
        if (await vault.exists()) await vault.destroy();
        const prevActive = ((await browser.storage.local.get(['activeAccountId'])) as Record<string, string>).activeAccountId;
        const { account: acct } = await accounts.generateNewAccount(
            await nameForNewKey(),
        );
        if (!acct.privkey) throw new Error('Failed to generate account');

        await vault.create('', { accounts: [acct], activeAccountId: acct.id });
        vault.setAutoLockTimeout(0);
        await browser.storage.local.set({ autoLockMs: 0 });

        if (await getBrowserKeyRoaming()) {
            const blob = await buildEasyBlobFromPrivkey(acct.privkey, { accountName: acct.name });
            await writeEasyBlob(blob);
        }
        await syncActivePubkey();
        await persistLocalAccountEntry(acct, prevActive);

        const bind = await maybeBindAndRoam(acct);
        await persistLocalAccountEntry(acct, acct.id);
        const { privkey: _pk, mnemonic: _m, ...safeAcct } = acct;
        return {
            account: safeAcct,
            boundTwitterId: bind.boundTwitterId,
            ...(bind.bindError ? { bindError: bind.bindError } : {}),
        };
    }],

    ['onboarding_easyRestore', async () => {
        if (await vault.hasUsableAccounts()) {
            throw new Error('Local vault already exists');
        }
        if (await vault.exists()) await vault.destroy();
        const blob = await readEasyBlob();
        if (!blob) throw new Error('No browser account backup found');

        const prevActive = ((await browser.storage.local.get(['activeAccountId'])) as Record<string, string>).activeAccountId;
        const fullAccount = await restoreAccountFromEasyBlob(blob);
        if (!fullAccount.privkey) throw new Error('Restore failed: missing private key');

        await vault.create('', { accounts: [fullAccount], activeAccountId: fullAccount.id });
        vault.setAutoLockTimeout(0);
        await browser.storage.local.set({ autoLockMs: 0 });
        await syncActivePubkey();
        await persistLocalAccountEntry(fullAccount, prevActive);

        // Blob may already carry boundTwitterId; only auto-bind when unbound.
        const bind = await maybeBindAndRoam(fullAccount);
        await persistLocalAccountEntry(fullAccount, fullAccount.id);
        const { privkey: _pk, mnemonic: _m, ...safeAcct } = fullAccount;
        return {
            account: safeAcct,
            boundTwitterId: bind.boundTwitterId ?? fullAccount.boundTwitterId ?? null,
            ...(bind.bindError ? { bindError: bind.bindError } : {}),
        };
    }],

    ['onboarding_easyBackupActive', async (params) => {
        if (!(await vault.exists())) throw new Error('No vault found');
        if (vault.isLocked()) throw new Error('Vault is locked');

        const accountId = typeof params?.accountId === 'string'
            ? params.accountId
            : vault.getActiveAccountId();
        if (!accountId) throw new Error('No active account');
        const privkeyBytes = vault.getPrivkey(accountId);
        if (!privkeyBytes) throw new Error('Account has no private key');

        const active = vault.getAccountById(accountId);
        let privkeyHex: string;
        try {
            privkeyHex = bytesToHex(privkeyBytes);
            const replace = !!(params?.replace);
            const result = await remirrorEasyBlobForPubkey(privkeyHex, {
                accountName: active?.name,
                replace,
                boundTwitterId: active?.boundTwitterId ?? undefined,
            });
            if (!result.wrote && result.conflict === 'different') {
                const err = new Error(EASY_BACKUP_CONFLICT);
                (err as Error & { code?: string }).code = EASY_BACKUP_CONFLICT;
                throw err;
            }
            return { ok: true, conflict: result.conflict };
        } finally {
            privkeyBytes.fill(0);
        }
    }],

    ['onboarding_credentialProbe', async () => {
        const entries = await readCredentialChecksums();
        return {
            hasChecksums: entries.length > 0,
            count: entries.length,
            roamingEnabled: await getBrowserKeyRoaming(),
        };
    }],

    ['onboarding_credentialLogin', async (params) => {
        const validated = validateCredentialInputs({
            email: String(params.email ?? ''),
            password: String(params.password ?? ''),
            pin: String(params.pin ?? ''),
        });
        if (!validated.ok) {
            return { ok: false, reason: validated.reason };
        }

        const entries = await readCredentialChecksums();
        if (entries.length === 0) {
            return { ok: false, reason: 'not_found' };
        }

        let matched: {
            account: Account
            mnemonic: string
            checksum: string
            iterations: number
        } | null = null;

        for (const iterations of distinctIterations(entries)) {
            const entropy = await deriveCredentialEntropy(
                validated.email,
                validated.password,
                validated.pin,
                iterations,
            );
            try {
                const checksum = checksumFromEntropy(entropy);
                if (!findChecksumMatch(entries, checksum, iterations)) continue;
                const derived = await deriveCredentialAccount({
                    email: validated.email,
                    password: validated.password,
                    pin: validated.pin,
                    iterations,
                });
                matched = derived;
                derived.entropy.fill(0);
                break;
            } finally {
                entropy.fill(0);
            }
        }

        if (!matched) {
            return { ok: false, reason: 'not_found' };
        }

        const acct = matched.account;
        if (await vault.hasUsableAccounts()) {
            // Add or switch to this identity if not already present
            const existing = vault.listAccounts().find(
                (a) => a.pubkey.toLowerCase() === acct.pubkey.toLowerCase(),
            );
            if (existing) {
                await vault.setActiveAccount(existing.id);
                await browser.storage.local.set({ activeAccountId: existing.id });
                await syncActivePubkey();
                const { privkey: _p, mnemonic: _m, ...safe } = acct;
                return { ok: true, account: { ...safe, id: existing.id }, autoLogin: true };
            }
            if (vault.isLocked()) throw new Error('Vault is locked');
            await vault.addAccount(acct);
            await vault.setActiveAccount(acct.id);
        } else {
            if (await vault.exists()) await vault.destroy();
            const prevActive = ((await browser.storage.local.get(['activeAccountId'])) as Record<string, string>).activeAccountId;
            await vault.create('', { accounts: [acct], activeAccountId: acct.id });
            vault.setAutoLockTimeout(0);
            await browser.storage.local.set({ autoLockMs: 0 });
            await persistLocalAccountEntry(acct, prevActive);
        }

        // Email, password and PIN make the same key again on any computer.
        await markKeysSaved([acct.pubkey]);
        await syncActivePubkey();
        const bind = await maybeBindAndRoam(acct);
        await persistLocalAccountEntry(acct, acct.id);

        const { privkey: _pk, mnemonic: _mn, ...safeAcct } = acct;
        return {
            ok: true,
            account: safeAcct,
            boundTwitterId: bind.boundTwitterId,
            bindError: bind.bindError,
        };
    }],

    ['onboarding_credentialCreate', async (params) => {
        const validated = validateCredentialInputs({
            email: String(params.email ?? ''),
            password: String(params.password ?? ''),
            pin: String(params.pin ?? ''),
        });
        if (!validated.ok) {
            return { ok: false, reason: validated.reason };
        }

        const derived = await deriveCredentialAccount({
            email: validated.email,
            password: validated.password,
            pin: validated.pin,
            iterations: CREDENTIAL_PBKDF2_ITERATIONS,
        });
        derived.entropy.fill(0);

        const entries = await readCredentialChecksums();
        const already = findChecksumMatch(
            entries,
            derived.checksum,
            derived.iterations,
        );

        const acct = derived.account;

        if (already) {
            // Auto-login path
            if (await vault.hasUsableAccounts()) {
                const existing = vault.listAccounts().find(
                    (a) => a.pubkey.toLowerCase() === acct.pubkey.toLowerCase(),
                );
                if (existing) {
                    await vault.setActiveAccount(existing.id);
                    await browser.storage.local.set({ activeAccountId: existing.id });
                    await syncActivePubkey();
                    const { privkey: _p, mnemonic: _m, ...safe } = acct;
                    return { ok: true, account: { ...safe, id: existing.id }, autoLogin: true };
                }
            }
        }

        if (await vault.hasUsableAccounts()) {
            if (vault.isLocked()) throw new Error('Vault is locked');
            const dup = vault.listAccounts().find(
                (a) => a.pubkey.toLowerCase() === acct.pubkey.toLowerCase(),
            );
            if (dup) {
                await vault.setActiveAccount(dup.id);
                await syncActivePubkey();
                const { privkey: _p, mnemonic: _m, ...safe } = acct;
                return { ok: true, account: { ...safe, id: dup.id }, autoLogin: true };
            }
            await vault.addAccount(acct);
            await vault.setActiveAccount(acct.id);
        } else {
            if (await vault.exists()) await vault.destroy();
            const prevActive = ((await browser.storage.local.get(['activeAccountId'])) as Record<string, string>).activeAccountId;
            await vault.create('', { accounts: [acct], activeAccountId: acct.id });
            vault.setAutoLockTimeout(0);
            await browser.storage.local.set({ autoLockMs: 0 });
            await persistLocalAccountEntry(acct, prevActive);
        }

        if (!already) {
            await appendCredentialChecksum({
                checksum: derived.checksum,
                iterations: derived.iterations,
            });
        }

        // Email, password and PIN make the same key again on any computer.
        await markKeysSaved([acct.pubkey]);
        await syncActivePubkey();
        const bind = await maybeBindAndRoam(acct);
        await persistLocalAccountEntry(acct, acct.id);

        const { privkey: _pk, mnemonic: _mn, ...safeAcct } = acct;
        return {
            ok: true,
            account: safeAcct,
            autoLogin: already,
            boundTwitterId: bind.boundTwitterId,
            bindError: bind.bindError,
        };
    }],

    ['onboarding_justWorksProvision', async () => runJustWorksProvision()],

    ['onboarding_openRecoveryFile', async (params) =>
        openRecoveryFile(
            typeof params.text === 'string' ? params.text : '',
            typeof params.password === 'string' ? params.password : undefined,
        )],
]);
