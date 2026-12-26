/**
 * Whether keys are copied to the user's Google account (`chrome.storage.sync`).
 *
 * Off since 2026-12-26. The recovery file (`recovery-file.ts`) is the backup.
 * While this is false nothing is written to, restored from, or merged with
 * Chrome Sync. Copies made earlier stay where they are until the user deletes
 * the key or logs out.
 *
 * Before turning it on again:
 * - Chrome clears `storage.sync` when the extension is uninstalled, on every
 *   computer. It cannot be presented as a backup that survives that.
 * - The copy can arrive after a new key was made. That new key must not
 *   replace it (`replace: true` in `maybeBindAndRoam` and `bindAccountToX`).
 * - A failed write must not stop `onboarding_easyCreate` halfway.
 */
export const GOOGLE_KEY_COPY_ENABLED: boolean = false
