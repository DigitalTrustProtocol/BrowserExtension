/**
 * Short notes on the outermost element of X's page. The content script writes them and
 * the page script, which cannot read storage, reads them at once: whether the user
 * agreed, who is signed in, and what to hide.
 *
 * X's newer app draws that element itself while it starts, and then takes away every
 * attribute it does not know. Without the note of the user's yes the page script reads
 * nothing more, and no post gets a mark. So what was written is put back.
 *
 * @module shared/page-notes
 */

const written = new WeakMap<Document, Map<string, string>>()

/** `undefined` takes the note away. */
export function writePageNote(
  doc: Document,
  key: string,
  value: string | undefined,
): void {
  const { dataset } = doc.documentElement
  const notes = written.get(doc) ?? new Map<string, string>()
  written.set(doc, notes)
  if (value === undefined) {
    notes.delete(key)
    delete dataset[key]
    return
  }
  notes.set(key, value)
  if (dataset[key] !== value) dataset[key] = value
}

/** Puts back what the page took away, before the page can do anything else. */
export function keepPageNotes(doc: Document): () => void {
  let root: HTMLElement | undefined
  const check = (): void => {
    if (doc.documentElement !== root) {
      if (!doc.documentElement) return
      root = doc.documentElement
      observer.disconnect()
      observer.observe(doc, { childList: true })
      observer.observe(root, { attributes: true })
    }
    for (const [key, value] of written.get(doc) ?? []) {
      // Only what is missing. After an update two of us can be on the page for a moment,
      // and each would correct the other without end.
      if (root.dataset[key] === undefined) root.dataset[key] = value
    }
  }
  const observer = new MutationObserver(check)
  check()
  return () => observer.disconnect()
}
