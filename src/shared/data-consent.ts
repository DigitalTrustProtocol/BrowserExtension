/**
 * The user's yes to what Attention reads and sends. Until then the page scripts
 * read nothing on X, nothing is stored about X, and no relay is asked.
 *
 * @module shared/data-consent
 */

import { writePageNote } from './page-notes'

export const DATA_CONSENT_KEY = 'dataConsent'
/** Raise this when Attention reads or sends more than the start screen says. */
export const DATA_CONSENT_VERSION = 1

export function isDataConsent(value: unknown): boolean {
  const version = (value as { version?: unknown } | null | undefined)?.version
  return typeof version === 'number' && version >= DATA_CONSENT_VERSION
}

export async function hasDataConsent(): Promise<boolean> {
  try {
    const data = await chrome.storage.local.get(DATA_CONSENT_KEY)
    return isDataConsent(data[DATA_CONSENT_KEY])
  } catch {
    return false
  }
}

export async function giveDataConsent(now = Date.now()): Promise<void> {
  if (await hasDataConsent()) return
  await chrome.storage.local.set({
    [DATA_CONSENT_KEY]: { version: DATA_CONSENT_VERSION, at: now },
  })
}

/** Calls once, now or as soon as the user agrees. */
export function onDataConsent(run: () => void): void {
  const listen = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: string,
  ): void => {
    if (area === 'local' && isDataConsent(changes[DATA_CONSENT_KEY]?.newValue)) start()
  }
  let started = false
  const start = (): void => {
    if (started) return
    started = true
    chrome.storage.onChanged.removeListener(listen)
    run()
  }
  chrome.storage.onChanged.addListener(listen)
  void hasDataConsent().then((agreed) => {
    if (agreed) start()
  })
}

const CONSENT_DATASET_KEY = 'attentionxAgreed'

/** Tells the page script, which cannot read storage, that it may read. */
export function writeConsentDataset(doc: Document): void {
  writePageNote(doc, CONSENT_DATASET_KEY, 'true')
}

export function clearConsentDataset(doc: Document): void {
  writePageNote(doc, CONSENT_DATASET_KEY, undefined)
}

export function readConsentDataset(doc: Document): boolean {
  return doc.documentElement?.dataset[CONSENT_DATASET_KEY] === 'true'
}
