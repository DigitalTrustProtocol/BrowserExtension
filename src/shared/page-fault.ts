/**
 * What does not work on X any more, most likely because X has changed its page.
 *
 * - `accounts`: posts are there, but X's data does not tell who wrote them.
 * - `posts`: the page links to posts, but none of them is recognized.
 * - `marks`: posts are recognized, but there is no place for the pill or the star.
 *
 * @module shared/page-fault
 */

export const PAGE_FAULTS = ['accounts', 'posts', 'marks'] as const
export type PageFault = (typeof PAGE_FAULTS)[number]

export function isPageFault(value: unknown): value is PageFault {
  return PAGE_FAULTS.some((fault) => fault === value)
}

export interface PageFaultState {
  /** Only after two page loads in a row had one. */
  fault?: PageFault
}

/** Page loads in a row with a fault before the user is told. One can be a bad connection. */
export const PAGE_FAULT_LOADS = 2
export const PAGE_FAULT_KEY = 'xPageFault'

/** What is kept between page loads. `build` is the version that could not cope. */
export interface PageFaultRecord {
  fault: PageFault
  loads: number
  build: string
}

export function readPageFaultRecord(value: unknown, build: string): PageFaultRecord | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { fault, loads, build: of } = value as Partial<PageFaultRecord>
  // A new version may cope with the change. It starts from nothing.
  if (!isPageFault(fault) || typeof loads !== 'number' || of !== build) return undefined
  return { fault, loads, build }
}

/** The record after one more page load. The count stops where it is enough. */
export function nextPageFaultRecord(
  record: PageFaultRecord | undefined,
  result: PageFault | 'ok',
  build: string,
): PageFaultRecord | undefined {
  if (result === 'ok') return undefined
  return { fault: result, loads: Math.min(PAGE_FAULT_LOADS, (record?.loads ?? 0) + 1), build }
}

export function shownPageFault(record: PageFaultRecord | undefined): PageFaultState {
  return record && record.loads >= PAGE_FAULT_LOADS ? { fault: record.fault } : {}
}
