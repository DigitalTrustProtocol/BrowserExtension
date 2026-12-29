import { version } from '../../package.json'

declare const __BUILD_ID__: string | undefined

/** Commit and day of the build, set by Vite. Tests and scripts have none. */
const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev'

/** Tells one build from another in a problem report: `0.1.0 (c9c6167, 2026-12-29)`. */
export const BUILD_LABEL = `${version} (${BUILD_ID})`
