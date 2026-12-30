/**
 * Which of X's answers Attention looks into. X renames its requests and repacks its data
 * now and then, so what an answer holds decides, not what it is called: an account is an
 * object with a name and a number, wherever it stands.
 *
 * The address is used for one thing only: to stay out of what is private.
 *
 * @module shared/x-data-source
 */

const X_HOST = /^(?:[\w-]+\.)*(?:x|twitter)\.com$/i

/** Words in an address, in singular. `fetchDMInboxQuery` has `dm` and `inbox`. */
const PRIVATE_WORDS = new Set([
  'account',
  'block',
  'blocked',
  'bookmark',
  'chat',
  'dm',
  'draft',
  'grok',
  'inbox',
  'like',
  'login',
  'message',
  'money',
  'mute',
  'muted',
  'notification',
  'onboarding',
  'payment',
  'scheduled',
  'setting',
  'viewer',
  'xchat',
])

/** Messages, bookmarks, notifications, settings, and other lists only the user sees. */
export function isPrivateXPath(pathname: string): boolean {
  return pathname
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .some((word) => PRIVATE_WORDS.has(word.replace(/s$/, '')) || PRIVATE_WORDS.has(word))
}

/** Names X keeps for itself. Any other first part is somebody's handle, also `/grok`. */
const PRIVATE_PAGES = new Set(['account', 'messages', 'notifications', 'settings'])

export function isPrivateXPage(pathname: string): boolean {
  const [first = '', ...rest] = pathname.split('/').filter(Boolean)
  if (PRIVATE_PAGES.has(first.toLowerCase())) return true
  return first === 'i' && isPrivateXPath(rest.join('/'))
}

const MAX_LABEL_LENGTH = 80

/** Where an observation came from. For people who look for a fault; nothing depends on it. */
export function isXDataLabel(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_LABEL_LENGTH && /^[\w.-]+$/.test(value)
}

/** A label for data of X that may be looked into, else undefined. */
export function xDataLabel(address: string, base = 'https://x.com/'): string | undefined {
  let url: URL
  try {
    url = new URL(address, base)
  } catch {
    return undefined
  }
  if (!X_HOST.test(url.hostname) || isPrivateXPath(url.pathname)) return undefined
  const last = url.pathname.split('/').filter(Boolean).at(-1)?.slice(0, MAX_LABEL_LENGTH)
  return isXDataLabel(last) ? last : 'data'
}

/** A quick look at the text, before anything is unpacked. */
export function mayHoldAccounts(text: string): boolean {
  return text.includes('screen_name') || /"username\\?"/.test(text)
}

/** More pieces than a page has. It bounds the work on a script we do not understand. */
const MAX_PIECES = 200
const PIECE = /(["'])(?=[[{]{1,3}(?:\\?"))|[[{]\s*(?:[[{]\s*){0,2}(?=")/g

function isEscaped(text: string, index: number): boolean {
  let slashes = 0
  while (text[index - 1 - slashes] === '\\') slashes += 1
  return slashes % 2 === 1
}

function endOfString(text: string, from: number, quote: string): number {
  let end = text.indexOf(quote, from)
  while (end > 0 && isEscaped(text, end)) end = text.indexOf(quote, end + 1)
  return end
}

/** Index after the bracket that closes the one at `from`, or -1. */
function endOfValue(text: string, from: number): number {
  let depth = 0
  for (let index = from; index < text.length; index += 1) {
    const char = text[index]
    if (char === '"') {
      index = endOfString(text, index + 1, '"')
      if (index < 0) return -1
    } else if (char === '{' || char === '[') depth += 1
    else if (char === '}' || char === ']') {
      depth -= 1
      if (depth === 0) return index + 1
    }
  }
  return -1
}

/** JSON inside a string of a script. There `<` can be \x3C, and `'` can be \'. */
function parseInString(raw: string, quote: string): unknown {
  const text = raw
    .replace(/\\(?:x([\da-f]{2})|([^]))/gi, (escape, hex?: string, char?: string) =>
      hex ? `\\u00${hex}` : char === "'" ? "'" : escape,
    )
    .replace(/(^|[^\\])((?:\\\\)*)"/g, quote === "'" ? '$1$2\\"' : '$&')
  return JSON.parse(JSON.parse(`"${text}"`) as string)
}

/**
 * Every piece of JSON in a script that may hold an account, however it is packed: as the
 * whole text, assigned to something, or as a string in other code.
 */
export function jsonInScript(script: string): unknown[] {
  if (!mayHoldAccounts(script)) return []
  const found: unknown[] = []
  PIECE.lastIndex = 0
  for (let tries = 0; tries < MAX_PIECES; tries += 1) {
    const match = PIECE.exec(script)
    if (!match) break
    const quote = match[1]
    const start = quote ? match.index + 1 : match.index
    const end = quote ? endOfString(script, start, quote) : endOfValue(script, start)
    if (end < 0) {
      PIECE.lastIndex = match.index + 1
      continue
    }
    const piece = script.slice(start, end)
    if (mayHoldAccounts(piece)) {
      try {
        found.push(quote ? parseInString(piece, quote) : JSON.parse(piece))
      } catch {
        // Not JSON after all. There can still be some inside it.
        PIECE.lastIndex = match.index + 1
        continue
      }
    }
    PIECE.lastIndex = end
  }
  return found
}
