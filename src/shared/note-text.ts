/**
 * What a small card on X shows of a note: one line of plain text, or nothing.
 *
 * @module shared/note-text
 */

import { ATTENTIONX_TRUST_CONTENT_UI_LIMIT } from './trust-content'

/**
 * Attention writes at most 144 characters, but another app can write more, and a hundred
 * line breaks. A longer note is left out of the cards and stays readable in the panel.
 */
export function shortNote(content: string | undefined): string {
  if (!content) return ''
  // Cut first: somebody may have written a book, and this runs for every statement.
  if (content.length > ATTENTIONX_TRUST_CONTENT_UI_LIMIT * 20) return ''
  const text = content.replace(/\s+/gu, ' ').trim()
  return [...text].length > ATTENTIONX_TRUST_CONTENT_UI_LIMIT ? '' : text
}
