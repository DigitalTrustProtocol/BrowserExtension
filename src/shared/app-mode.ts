/** Global app data mode: live relays, local demo, or one remote resolver. */
export type AppMode = 'production' | 'demo' | 'server'

export const DEFAULT_APP_MODE: AppMode = 'production'

/** Mirrored in chrome.storage.local for content / badge readers. */
export const APP_MODE_STORAGE_KEY = 'attentionxAppMode' as const

/** Broadcast when mode changes so UI and content flush caches. */
export const APP_MODE_CHANGED_MESSAGE = 'APP_MODE_CHANGED' as const

export function isAppMode(value: unknown): value is AppMode {
  return value === 'production' || value === 'demo' || value === 'server'
}

export function parseAppMode(value: unknown): AppMode {
  return isAppMode(value) ? value : DEFAULT_APP_MODE
}

/**
 * Built, but not offered yet. Set to true to show it everywhere again. Then also
 * put `SERVER_MODE_HOSTS` back in `public/manifest.json`, and the graph server in
 * `PRIVACY.md` and `docs/privacy.html`.
 */
export const SERVER_MODE_OFFERED: boolean = false

/** The site access that only Server mode needs. */
export const SERVER_MODE_HOSTS = {
  host_permissions: [
    'https://graph.trust.dance/*',
    'http://localhost/*',
    'http://127.0.0.1/*',
  ],
  optional_host_permissions: ['https://*/*'],
} as const

/** Whoever is in Server mode still sees it, to know where they are and to leave. */
export function showsServerMode(mode: AppMode | undefined): boolean {
  return SERVER_MODE_OFFERED || mode === 'server'
}

export function isServerMode(mode: AppMode): boolean {
  return mode === 'server'
}
