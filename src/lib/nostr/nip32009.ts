/**
 * Write-time `nEvents` columns. Filled once before insert; the heap load
 * reads these columns and does not parse tags again.
 */

import {
  cloneLabelHints,
  isCanonicalTrustLabel,
  parseHumanLabelTags,
  type TrustSubject,
} from './kind-32009'
import { AVATAR_TRUST_KIND } from './kind-32010'
import {
  BINDING_STATEMENT_KIND,
  NO_BINDING_VALUE,
  isNoBindingTags,
} from './kind-32011'
import {
  HEX_64,
  getTrustSubjectValidationError,
  isPlatformScope,
} from './addressable-tags'
import {
  RATING_STATEMENT_KIND,
  isCanonicalRatingLabel,
  parseRatingScoreValue,
} from './kind-32014'
import type {
  EventRecord,
  NEventColumns,
  SignedNostrEvent,
} from '../../storage/types'

export const KIND_TRUST = 32009

const UNIX_SECONDS = /^\d+$/

type KindColumns = Partial<Omit<NEventColumns, 'd'>>

function tagsNamed(tags: readonly string[][], name: string): string[][] {
  return tags.filter((tag) => tag[0] === name)
}

/** Value of the one tag with this name, or empty when missing or repeated. */
function singleTagValue(tags: readonly string[][], name: string): string {
  const found = tagsNamed(tags, name)
  if (found.length !== 1 || found[0]?.length !== 2) return ''
  return found[0][1] ?? ''
}

function parseUnixSeconds(tag: string[] | undefined): number | undefined {
  if (!tag || tag.length !== 2 || !UNIX_SECONDS.test(tag[1] ?? '')) {
    return undefined
  }
  const parsed = Number(tag[1])
  return Number.isSafeInteger(parsed) ? parsed : undefined
}

export function slotAddressableId(
  author: string,
  subject: { type: string; value: string },
  context: string,
): string {
  return [
    `${author.length}:${author}`,
    `${subject.type}:${subject.value.length}:${subject.value}`,
    `${context.length}:${context}`,
  ].join('|')
}

/** The one `d` tag value, or empty when missing or repeated. */
export function dTagValue(tags: readonly string[][]): string {
  const dTags = tagsNamed(tags, 'd')
  return dTags.length === 1 && typeof dTags[0]?.[1] === 'string'
    ? dTags[0][1]
    : ''
}

/** One `s` tag value, or empty when the tag is missing or repeated. */
function scopeColumn(tags: readonly string[][]): string {
  return singleTagValue(tags, 's').toLowerCase()
}

function windowColumns(tags: readonly string[][]): Pick<KindColumns, 'x' | 'y'> {
  const x = parseUnixSeconds(tagsNamed(tags, 'x')[0])
  const y = parseUnixSeconds(tagsNamed(tags, 'y')[0])
  return {
    ...(x === undefined ? {} : { x }),
    ...(y === undefined ? {} : { y }),
  }
}

function labelColumns(
  tags: readonly string[][],
  isCanonicalLabel: (label: string) => boolean,
): Pick<KindColumns, 'l' | 'labelHints'> {
  const { labels, labelHints } = parseHumanLabelTags(
    tagsNamed(tags, 'l'),
    [],
    isCanonicalLabel,
  )
  const hints = cloneLabelHints(labelHints)
  return {
    l: [...labels],
    ...(hints !== undefined ? { labelHints: hints } : {}),
  }
}

/** Context column. Undefined when the event repeats `c`. */
function contextColumn(tags: readonly string[][]): string | undefined {
  const contextTags = tagsNamed(tags, 'c')
  if (contextTags.length > 1) return undefined
  return contextTags[0]?.[1] ?? ''
}

/** Trust columns shared by kinds 32009 and 32010. */
function trustValueColumns(
  tags: readonly string[][],
): Pick<KindColumns, 'v' | 'delegated' | 'c'> | undefined {
  const valueTags = tagsNamed(tags, 'v')
  if (valueTags.length !== 1 || valueTags[0]?.length !== 2) return undefined
  const v = valueTags[0]![1] ?? ''
  if (v !== '1' && v !== '0' && v !== '-1' && v !== '') return undefined
  const c = contextColumn(tags)
  if (c === undefined) return undefined
  const delegateTags = tagsNamed(tags, 'delegate')
  const delegated =
    v === '1' && delegateTags.length === 1 && delegateTags[0]?.[1] === '1'
  return { v, delegated, c }
}

function fillKind32009Columns(event: SignedNostrEvent): KindColumns | undefined {
  const pTags = tagsNamed(event.tags, 'p')
  if (pTags.length !== 1 || (pTags[0]?.length ?? 0) < 2) return undefined
  const p = (pTags[0]?.[1] ?? '').toLowerCase()
  if (!HEX_64.test(p)) return undefined
  const trust = trustValueColumns(event.tags)
  if (!trust) return undefined
  return {
    p,
    ...trust,
    ...windowColumns(event.tags),
    ...labelColumns(event.tags, isCanonicalTrustLabel),
  }
}

/** Avatar `i` subject plus its single platform `s`. */
function avatarSubjectColumns(
  event: SignedNostrEvent,
): Pick<KindColumns, 'i' | 's'> | undefined {
  const iTags = tagsNamed(event.tags, 'i')
  if (iTags.length !== 1 || (iTags[0]?.length ?? 0) < 2) return undefined
  const i = iTags[0]![1] ?? ''
  if (getTrustSubjectValidationError({ type: 'i', value: i })) return undefined
  const s = scopeColumn(event.tags)
  if (!isPlatformScope(s)) return undefined
  return { i, s }
}

function fillKind32010Columns(event: SignedNostrEvent): KindColumns | undefined {
  const subject = avatarSubjectColumns(event)
  if (!subject) return undefined
  const trust = trustValueColumns(event.tags)
  if (!trust) return undefined
  return {
    ...subject,
    ...trust,
    ...windowColumns(event.tags),
    ...labelColumns(event.tags, isCanonicalTrustLabel),
  }
}

function fillKind32011Columns(event: SignedNostrEvent): KindColumns | undefined {
  const subject = avatarSubjectColumns(event)
  if (!subject) return undefined
  const pTags = tagsNamed(event.tags, 'p')
  if (pTags.length !== 1 || pTags[0]?.length !== 2) return undefined
  const p = (pTags[0]?.[1] ?? '').toLowerCase()
  if (p !== '' && !HEX_64.test(p)) return undefined
  return {
    ...subject,
    p,
    ...(isNoBindingTags(event.tags) ? { v: NO_BINDING_VALUE } : {}),
  }
}

function fillKind32014Columns(event: SignedNostrEvent): KindColumns | undefined {
  const subjectTags = event.tags.filter((tag) =>
    tag[0] === 'p' || tag[0] === 'e' || tag[0] === 'i',
  )
  if (subjectTags.length !== 1 || subjectTags[0]?.[0] !== 'i') return undefined
  const subject: TrustSubject = { type: 'i', value: subjectTags[0][1] ?? '' }
  if (getTrustSubjectValidationError(subject)) return undefined

  const scoreTags = tagsNamed(event.tags, 'score')
  if (scoreTags.length !== 1 || scoreTags[0]?.length !== 2) return undefined
  const score = scoreTags[0][1] ?? ''
  if (score !== '' && parseRatingScoreValue(score) === undefined) return undefined
  const c = contextColumn(event.tags)
  if (c === undefined) return undefined

  return {
    i: subject.value.toLowerCase(),
    s: scopeColumn(event.tags),
    k: singleTagValue(event.tags, 'k'),
    c,
    score,
    ...windowColumns(event.tags),
    ...labelColumns(event.tags, isCanonicalRatingLabel),
  }
}

function fillKindColumns(event: SignedNostrEvent): KindColumns | undefined {
  switch (event.kind) {
    case KIND_TRUST:
      return fillKind32009Columns(event)
    case AVATAR_TRUST_KIND:
      return fillKind32010Columns(event)
    case BINDING_STATEMENT_KIND:
      return fillKind32011Columns(event)
    case RATING_STATEMENT_KIND:
      return fillKind32014Columns(event)
    default:
      return undefined
  }
}

/** Column values for a row whose kind has no subject, value, or labels. */
export function emptyNEventColumns(): NEventColumns {
  return {
    d: '',
    p: '',
    i: '',
    k: '',
    s: '',
    c: '',
    v: '',
    score: '',
    delegated: false,
    l: [],
  }
}

/**
 * Every `nEvents` column for this event. Kinds without a column (0, 10011)
 * and rows that do not reduce keep the empty defaults, which the heap skips.
 */
export function fillEventRecordColumns(event: SignedNostrEvent): NEventColumns {
  return {
    ...emptyNEventColumns(),
    d: dTagValue(event.tags),
    ...fillKindColumns(event),
  }
}

/** Protocol subject of a stored trust or rating row. */
export function eventRecordSubject(
  record: Pick<EventRecord, 'kind' | 'p' | 'i'>,
): TrustSubject | undefined {
  if (record.kind === KIND_TRUST) {
    return record.p ? { type: 'p', value: record.p } : undefined
  }
  return record.i ? { type: 'i', value: record.i } : undefined
}
