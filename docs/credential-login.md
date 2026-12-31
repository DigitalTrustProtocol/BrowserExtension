# Credential login (email / password / PIN)

Attention can derive a Nostr identity from email + password + PIN. This is a
**comfort path**, not the strongest security model. Prefer a random BIP-39
phrase (Advanced) when possible.

## Derivation

1. Sanitize email: trim, lowercase.
2. Password ≥ 12 characters with at least one digit and one special character.
3. PIN: 4–8 digits.
4. `salt = SHA-256("attentionx-credential-v1:" + email)`
5. PBKDF2 password material: `password + ":" + pin` (both always required).
6. `entropy = PBKDF2-SHA256(…, iterations=210000, dkLen=32)`
7. BIP-39 24-word mnemonic from entropy → NIP-06 account (`type: generated`).
   The words have the length every phrase here has. They are only as hard to
   guess as the password and the PIN.
8. Login checksum: `SHA-256(SHA-256(entropy))`, stored as
   `{ checksum, iterations }` (never email/password/PIN).

**Create account** asks for the password and the PIN twice: a typing mistake would
make a key that nobody can make again. **Log in** asks once.

## X binding (One X = One Nostr)

After create/login, if a signed-in X `twitterId` is known, the account is bound
via `boundTwitterId` (see [architecture.md](architecture.md) § Operator binding).

## On another computer

Checksums are kept in `chrome.storage.local`, so another browser does not know
the login. There **Log in** answers that no account was found, and **Create
account** with the same email, password, and PIN makes the same key again. For
this reason the key counts as backed up; see
[recovery-file.md](recovery-file.md).

Nothing about the login is copied to Google. Logout clears the vault and the
checksums.

## Export

Credential accounts store a mnemonic, so Settings → Export seed / nsec /
ncryptsec work after login.
