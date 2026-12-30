/**
 * "Live or Demo?" after a first key. Until it is answered no relay is asked:
 * Demo promises that nothing is asked, and the app does not know yet.
 *
 * @module shared/mode-question
 */

import { DATA_CONSENT_KEY, isDataConsent } from './data-consent.ts'

/** True from the write that stores a first key until the user has answered. */
export const MODE_QUESTION_KEY = 'attentionxModeQuestion'

const VAULT_KEY = 'keyVault'

export async function isModeQuestionOpen(): Promise<boolean> {
  return (await chrome.storage.local.get(MODE_QUESTION_KEY))[MODE_QUESTION_KEY] === true
}

export async function closeModeQuestion(): Promise<void> {
  await chrome.storage.local.remove(MODE_QUESTION_KEY)
}

/** Whether relays may be asked at all. When storage does not answer, they may not. */
export async function mayAskRelays(): Promise<boolean> {
  try {
    const data = await chrome.storage.local.get([
      DATA_CONSENT_KEY,
      MODE_QUESTION_KEY,
      VAULT_KEY,
      'accounts',
    ])
    if (!isDataConsent(data[DATA_CONSENT_KEY])) return false
    if (data[MODE_QUESTION_KEY] === true) return false
    // A first key is in the vault a moment before the list that opens the question.
    const listed = Array.isArray(data.accounts) && data.accounts.length > 0
    return listed || !data[VAULT_KEY]
  } catch {
    return false
  }
}
