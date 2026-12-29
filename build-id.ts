import { execFileSync } from 'node:child_process'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

/** `c9c6167, 2026-12-29`. A plus sign means that the build has changes that are not committed. */
export function buildId(): string {
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: here, encoding: 'utf8' }).trim()
  const day = new Date().toISOString().slice(0, 10)
  try {
    const changed = git('status', '--porcelain') ? '+' : ''
    return `${git('rev-parse', '--short', 'HEAD')}${changed}, ${day}`
  } catch {
    return day
  }
}
