/**
 * The relays a new user starts with. Two builds, two lists.
 *
 * `npm run build` is for development. It knows only the project's own relay, by its
 * address on the home network, so tests never publish to anybody else.
 * `npm run build:live` is for users. It adds public relays, so statements spread and
 * stay available when one relay is down.
 *
 * `PRIVACY.md` and `docs/privacy.html` name the live relays. Keep them the same.
 */

const DEVELOPMENT_RELAYS = ['ws://relay.trust.dance:7777'] as const

export const LIVE_RELAYS = [
  'wss://relay.trust.dance',
  'wss://relay.primal.net',
  'wss://nos.lol',
  'wss://relay.nostr.net',
  'wss://nostr-01.yakihonne.com',
] as const

/** Any other build than live gets the development list. */
export function defaultRelaysFor(mode: string | undefined): readonly string[] {
  return mode === 'live' ? LIVE_RELAYS : DEVELOPMENT_RELAYS
}

// Scripts that run outside Vite have no `import.meta.env`.
export const DEFAULT_RELAYS: readonly string[] = defaultRelaysFor(
  import.meta.env?.MODE,
)
