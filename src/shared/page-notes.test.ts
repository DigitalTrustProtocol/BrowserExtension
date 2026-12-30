/** @vitest-environment happy-dom */
import { afterEach, describe, expect, it } from 'vitest'
import { clearConsentDataset, readConsentDataset, writeConsentDataset } from './data-consent'
import { readViewerDataset, writeViewerDataset } from './json-trust-filter-messages'
import { keepPageNotes } from './page-notes'
import { readTrustFiltersDataset, writeTrustFiltersDataset } from './trust-filters-dataset'

const observed = () => new Promise((resolve) => setTimeout(resolve, 20))

/** What X's app does with the outermost element while it starts. */
function rebuild(): void {
  const root = document.documentElement
  while (root.attributes.length > 0) root.removeAttribute(root.attributes[0]!.name)
  root.setAttribute('lang', 'en')
}

let stop: (() => void) | undefined
afterEach(() => {
  stop?.()
  clearConsentDataset(document)
  writeViewerDataset(document, undefined)
})

describe('keepPageNotes', () => {
  const filters = { trusted: false, mixed: false, distrusted: true, none: false }

  it('puts back every note that X took away', async () => {
    stop = keepPageNotes(document)
    writeConsentDataset(document)
    writeViewerDataset(document, '42')
    writeTrustFiltersDataset(document, filters)
    rebuild()
    expect(readConsentDataset(document)).toBe(false)
    await observed()
    expect(readConsentDataset(document)).toBe(true)
    expect(readViewerDataset(document)).toBe('42')
    expect(readTrustFiltersDataset(document)).toEqual(filters)
    expect(document.documentElement.lang).toBe('en')
  })

  it('leaves another value alone, or two copies of Attention would fight forever', async () => {
    stop = keepPageNotes(document)
    writeViewerDataset(document, '42')
    document.documentElement.dataset.attentionxViewer = '43'
    await observed()
    expect(readViewerDataset(document)).toBe('43')
  })

  it('does not bring back a yes that the user took back', async () => {
    stop = keepPageNotes(document)
    writeConsentDataset(document)
    clearConsentDataset(document)
    await observed()
    rebuild()
    await observed()
    expect(readConsentDataset(document)).toBe(false)
  })
})
