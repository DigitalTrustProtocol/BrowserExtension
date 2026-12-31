# Recovery file

Keys live only in the browser that made them. Removing Attention, or losing the
computer, deletes them. The recovery file is the backup.

Nothing is copied to Google. See [Google copy](#google-copy-off).

## What the user sees

| Where | What |
|-------|------|
| Start screen and **Add account** | **I have a recovery file**: choose the file, and the keys are back |
| Last screen of setup | **Save recovery file**, or **Later** |
| Home panel | One line with a save button while a key exists only in this browser |
| Settings → Nostr Keys | Save again at any time, with a password if wanted. Each key says whether it is backed up |
| Settings → Bindings | Step 1 of the setup list |

A download can be cancelled or blocked, and the browser does not tell. So after
each save Attention asks **Did you save the file?** Only **Yes, I have it** marks
the keys as backed up. Without an answer the reminder stays.

A password is optional and off by default. Without one, anyone who has the file
can use the keys, and the screen says so. With one, a forgotten password means
the file is useless. For version 1 a lost key is the bigger risk.

## The file

`attention-recovery-<date>.json`, readable text:

```json
{
  "type": "attention-recovery",
  "version": 2,
  "note": "This file holds your Attention keys. …",
  "savedAt": "2026-12-26T12:00:00.000Z",
  "keys": [
    {
      "name": "Nostr Key 1",
      "npub": "npub1…",
      "xIds": ["123"],
      "active": true,
      "createdAt": 1790000000,
      "nsec": "nsec1…",
      "words": "hamster diagram private …"
    }
  ]
}
```

- It holds **every** key the user can sign with. Watch-only keys and remote
  signers have no secret and are left out.
- `words` is the recovery phrase the key is made from, 24 words. A quantum-safe
  key can be made from the same words later, so losing them costs more than the
  phrase itself. A key that was brought in as `nsec` or `ncryptsec` has none.
- `index` is the number of a sub-account. The words alone make the first key.
- With a password, `ncryptsec` (NIP-49) replaces `nsec`, and `encryptedWords`
  replaces `words`. NIP-49 has room for a key only, so the words are locked with
  the same method in a form of our own (`src/vault/crypto/locked-text.ts`).
- `xIds` are the X accounts the key is bound to.

## Opening a file

- Keys that are missing are added. Keys that are here keep their name, X
  accounts, and place. A watch-only entry is replaced by its key. A key that is
  here without its words gets them.
- An X account that is already bound to another key stays with that key.
- With no keys in the browser, a new vault without a password is made. The key
  of the signed-in X user becomes active, otherwise the one that was active.
- A key that already belongs to an X user is not bound to another one.
- A file with one unreadable key is refused as a whole, so a missing key is
  never silent. Words that make another key than the one beside them count as
  unreadable.
- Also accepted: a file with an `nsec1…`, an `ncryptsec1…`, or a recovery phrase
  of 24 words. These are the other files Attention has saved.

## Which keys count as backed up

`attentionxSavedKeys` in `chrome.storage.local` lists public keys. A new key is
not on it, so the reminder returns. A key is added when:

- a recovery file with it is opened, or saved and the user says so;
- the user pasted the key, or was shown its phrase while creating it;
- it was made from email, password, and PIN, which make the same key again;
- the user says so in Bindings.

## Code

| Part | File |
|------|------|
| Build and read the file | `src/vault/recovery-file.ts` |
| `onboarding_buildRecoveryFile`, for a new key that is not stored yet | `src/accounts/bg/onboarding-handlers.ts` |
| `vault_buildRecoveryFile` | `src/vault/bg/vault-handlers.ts` |
| `onboarding_openRecoveryFile` | `src/accounts/bg/onboarding-handlers.ts` |
| Backed-up list | `src/accounts/saved-keys.ts`, `src/accounts/unsaved-key.ts` |
| Save and open screens | `RecoveryFileSave.tsx`, `RecoveryFileStep.tsx` |

## Google copy (off)

Until 2026-12-26 a copy of each key was written to `chrome.storage.sync`. It is
switched off by `GOOGLE_KEY_COPY_ENABLED` in `src/vault/google-key-copy.ts`.
Nothing is written, restored, or merged. Older copies stay in Google until the
key is deleted or the user logs out.

It was fragile as a backup:

- Chrome clears `storage.sync` when the extension is uninstalled, also on the
  user's other computers. That is the moment the backup is needed.
- The copy can arrive after setup has made a new key. The new key then replaced
  the older copy.
- A failed write could stop setup halfway.

All three must be solved before it is turned on again. The original design is in
[easy-account-roaming.md](easy-account-roaming.md).
