/**
 * Vendored from DigitalTrustProtocol/Trust — minimal types for heap Graph.
 * Attention: ITrustEvent / IEdge are the stored `nEvents` row. The heap reads
 * its write-time columns (`p`, `i`, `c`, `s`, `v`, `score`, `delegated`,
 * `x`, `y`, `l`) and never the tags. Kind 32009's subject is `p`; kinds 32010
 * and 32014 use `i`. IBindingEvent is the kind 32011 row: an avatar bind,
 * not a trust edge.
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
}

/** Heap trust event — the `nEvents` row plus optional heap-only fields. */
export type ITrustEvent = EventRecord & HeapEventFields // ITrustEvent should be IDTPEvent

/**
 * Kind 32011 on the heap. Not a trust edge.
 * `i` is the avatar, `s` is the platform, and `p` is the bound key. An empty
 * `p` is an unbind tombstone.
 */
export interface IBindingEvent {
  id: string
  pubkey: string
  created_at: number
  kind: number
  addressKey: string
  /** Avatar (`i` tag). */
  i: string
  /** Platform (`s` tag). */
  s: string
  /** Bound pubkey (`p` tag). Empty when this event clears the slot. */
  p: string
  /** `'-1'` with an empty `p`: the author says this avatar has no pubkey. */
  v?: string
  /** Position in Graph.bindingsList while this record is on the heap. */
  index?: number
}


export type Identity = Record<string, string>
