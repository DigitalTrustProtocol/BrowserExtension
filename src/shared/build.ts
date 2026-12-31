/**
 * True in the build for users (`npm run build:live`). Vite fills it in while building, so
 * code that only runs when it is false is left out of that build.
 *
 * Scripts that run outside Vite have no `import.meta.env`.
 */
export const LIVE_BUILD: boolean = import.meta.env?.MODE === 'live'
