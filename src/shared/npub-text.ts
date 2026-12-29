const NPUB_PATTERN = /^npub1[023456789ac-hj-np-z]{10,100}$/
const NPUB_IN_TEXT_PATTERN = /npub1[023456789ac-hj-np-z]{10,100}/gi

/**
 * Collect distinct npub1… tokens from post text (lowercased).
 * Caps at a few matches so multi-npub spam is cheap to detect.
 */
export function collectNpubsInText(postText: string): string[] {
  const found = new Set<string>()
  NPUB_IN_TEXT_PATTERN.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = NPUB_IN_TEXT_PATTERN.exec(postText)) !== null) {
    const npub = match[0].toLowerCase()
    if (NPUB_PATTERN.test(npub)) found.add(npub)
    if (found.size > 4) break
  }
  return [...found]
}
