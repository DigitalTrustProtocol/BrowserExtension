import { DEFAULT_RELAYS } from '../shared/default-relays'
import { normalizeRelayList } from '../shared/relay-list'

/** Development used this local relay before the project had its own. */
export const LOCAL_TEST_RELAY = 'ws://127.0.0.1:7777'
/** The project's relay as development reached it before it was on the internet. */
const OLD_OWN_RELAY = /^ws:\/\/[a-z-]+\.trust\.dance:7777$/
const DONE_KEY = 'localTestRelayRemoved'

/**
 * Development browsers still have the old local relay in their saved list. Put the
 * project's relay in its place, once: somebody who adds the address again later, for
 * `npm run relay`, keeps it. Never runs in the build for users.
 * The own relay's old address is replaced every time: only the encrypted one is used now.
 */
export async function removeLocalTestRelay(
  saved: readonly string[],
  mode: string | undefined = import.meta.env?.MODE,
): Promise<string[]> {
  if (mode === 'live') return [...saved]
  const relays = saved.some((url) => OLD_OWN_RELAY.test(url))
    ? normalizeRelayList(
        saved.flatMap((url) => (OLD_OWN_RELAY.test(url) ? DEFAULT_RELAYS : [url])),
      )
    : saved
  const stored = (await chrome.storage.local.get([DONE_KEY, 'inactiveRelays'])) as {
    [DONE_KEY]?: unknown
    inactiveRelays?: unknown
  }
  if (stored[DONE_KEY] === true) return [...relays]
  await chrome.storage.local.set({
    [DONE_KEY]: true,
    ...(Array.isArray(stored.inactiveRelays)
      ? {
          inactiveRelays: stored.inactiveRelays.filter(
            (url) => url !== LOCAL_TEST_RELAY,
          ),
        }
      : {}),
  })
  return normalizeRelayList(
    relays.flatMap((url) => (url === LOCAL_TEST_RELAY ? DEFAULT_RELAYS : [url])),
  )
}
