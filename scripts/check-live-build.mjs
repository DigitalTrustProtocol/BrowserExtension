/**
 * Runs at the end of `npm run build:live`. Stops when something for development got into
 * the build for users. `LIVE_BUILD` in `src/shared/build.ts` is what keeps it out.
 */
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

const NOT_FOR_USERS = {
  'the key phrase of the Admin page': 'hamster diagram private',
  'the password of the Admin page': 'password12',
  'the Admin page': 'admin_applyKeyScenario',
  'the relay of the hidden remote login': 'relay.nsec.app',
  'the server on your own computer': 'localhost:32009',
  'the relay on your own computer': '127.0.0.1:7777',
}

const dir = path.resolve(process.argv[2] ?? 'dist-live')
const files = readdirSync(dir, { recursive: true })
  .map(String)
  .filter((file) => /\.(js|html|json|css)$/.test(file))
if (!files.some((file) => file.endsWith('background.js'))) {
  console.error(`No build in ${dir}.`)
  process.exit(1)
}
const found = files.flatMap((file) => {
  const text = readFileSync(path.join(dir, file), 'utf8')
  return Object.entries(NOT_FOR_USERS)
    .filter(([, words]) => text.includes(words))
    .map(([name, words]) => `${file}: ${name} ("${words}")`)
})
if (found.length > 0) {
  console.error(`Not for users, but in the build:\n${found.join('\n')}`)
  process.exit(1)
}
console.log(`Nothing for development in ${path.basename(dir)} (${files.length} files).`)
