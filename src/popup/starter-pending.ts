import { getAppMode } from './app-mode'

const KEY = 'attentionxStarterPending'

/**
 * Set from the moment a new key exists until the user has answered whom to
 * start with. It survives a closed panel and a visit to Demo.
 */
export async function shouldAskStarters(): Promise<boolean> {
  if ((await chrome.storage.local.get(KEY))[KEY] !== true) return false
  // The panel snapshot can be older than a mode the wizard just set.
  return (await getAppMode()) === 'production'
}

export async function setStarterPending(pending: boolean): Promise<void> {
  await (pending
    ? chrome.storage.local.set({ [KEY]: true })
    : chrome.storage.local.remove(KEY))
}
