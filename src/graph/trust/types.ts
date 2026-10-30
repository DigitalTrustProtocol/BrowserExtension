/**
 * Vendored from DigitalTrustProtocol/Trust — minimal types for heap Graph.
 * Attention: ITrustEvent / IEdge are the stored EventRecord after write-time
 * normalize. One protocol subject per event. IBindingEvent is the kind 32011
 * row: an avatar bind, not a trust edge.
 */

import type { EventRecord } from '../../storage/types'

export type SubjectType = 'p' | 'e' | 'i'

export type GraphTrustValue = 1 | 0 | -1

export interface ExtractedSubject {
  tag: SubjectType
  value: string
}

/**
 * Runtime fields stamped after Dexie load. Never persist — events are written
 * from relay ingest / local publish, not from putting heap objects.
 */
export type HeapEventFields = {
  /** Position in Graph.edgesList while this record is on the heap. */
  index?: number
  scope?: string
}

/** Heap trust event — EventRecord plus optional heap-only fields. */
export type ITrustEvent = EventRecord & HeapEventFields // ITrustEvent should be IDTPEvent

/**
 * Kind 32011 on the heap. Not a trust edge.
 * `subject` is the avatar (`i`), `scope` is the platform, and `boundPubkey`
 * is the bound key. An omitted `boundPubkey` is an unbind tombstone.
 */
export interface IBindingEvent {
  id: string
  pubkey: string
  created_at: number
  kind: number
  addressKey: string
  subject?: string  // i tag
  subjectType?: SubjectType  // = "i"
  scope?: string
  /** Bound pubkey. Absent when this event clears the slot. */
  boundPubkey?: string // p tag
  /** Position in Graph.bindingsList while this record is on the heap. */
  index?: number
}


export type Identity = Record<string, string>
