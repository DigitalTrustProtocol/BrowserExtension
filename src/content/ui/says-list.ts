/**
 * What people said about a post or a person: name, answer, and note. The same list
 * is in the cards that open on hover and in the windows where the user answers.
 *
 * Notes come from the nearest people who wrote one (`others.ts`), whether the user
 * answered or not. When nobody did, those behind the score are listed without one.
 * Only people whose answer counts are listed. Strangers never are.
 *
 * The name and the photo open that person in the panel, to look, or to change the trust
 * when the user disagrees. The card or window stays, and shows what that changes.
 */

import type { OtherAnswer, OthersResult, RatingQueryResult, TrustQueryResult } from '../../graph'
import { NOSTR_MARK_BACKGROUND, NOSTR_MARK_FOREGROUND, NOSTR_MARK_PATH, NOSTR_MARK_SIZE } from '../../shared/nostr-mark'
import { shortNote } from '../../shared/note-text'
import { formatRatingStars } from '../../shared/rating-score'
import { trustPillColor } from '../../shared/trust-pill'
import { t } from '../i18n'
import { openSidePanel } from '../open-side-panel'
import { NOTES_SHOWN } from '../others'
import { loadPeople, type Person } from '../people'
import { toneForRatingScore } from '../rating-summary'
import type { TrustTone } from '../types'
import { pinPopover } from './popover'
import { quickLabelText } from './rating-claims'

/** Small photos beside the number of people who are not listed. */
const REST_FACES = 3

export interface Says {
  /** Pubkey, lowercase. */
  author: string
  own: boolean
  /** The answer in words: `Misleading 1★`, `Distrust`. */
  answer: string
  tone: TrustTone
  /** One line of plain text. Empty without a note, or with one too long for a card. */
  note: string
  /** There is a note, which only the panel shows. */
  tooLong?: boolean
  createdAt: number
  /** How near this person is. Somebody the user trusts directly is 1. */
  distance?: number
}

/** One row for each person, the newest answer first. */
function onePerPerson(rows: Says[]): Says[] {
  const seen = new Set<string>()
  return [...rows]
    .sort((left, right) => right.createdAt - left.createdAt)
    .filter((row) => !seen.has(row.author) && Boolean(seen.add(row.author)))
}

function ratingAnswer(
  result: RatingQueryResult,
  claim: { score: number; labels: readonly string[] },
): Pick<Says, 'answer' | 'tone'> {
  const stars = t('content.rating.claimStars', { n: formatRatingStars(claim.score) })
  const word = claim.labels.map(quickLabelText).find((text) => text !== undefined)
  return {
    answer: word ? `${word} ${stars}` : stars,
    tone: toneForRatingScore(claim.score, {
      red: result.followTrustRed,
      green: result.followTrustThreshold,
    }),
  }
}

function noteOf(content: string | undefined): Pick<Says, 'note' | 'tooLong'> {
  const note = shortNote(content)
  return { note, ...(!note && content?.trim() ? { tooLong: true } : {}) }
}

function trustAnswer(value: number): Pick<Says, 'answer' | 'tone'> {
  if (value === 1) return { answer: t('content.notes.trust'), tone: 'trust' }
  if (value === -1) return { answer: t('content.notes.distrust'), tone: 'misleading' }
  return { answer: t('content.notes.neutral'), tone: 'neutral' }
}

export function saysOfRating(result: RatingQueryResult | undefined): Says[] {
  if (!result) return []
  const own = result.own?.author.toLowerCase()
  return onePerPerson(
    result.claims.map((claim) => {
      const author = claim.author.toLowerCase()
      return {
        author,
        own: author === own,
        ...ratingAnswer(result, claim),
        ...noteOf(claim.content),
        createdAt: claim.createdAt,
        distance: claim.distance,
      }
    }),
  )
}

export function saysOfTrust(result: TrustQueryResult | undefined): Says[] {
  if (!result) return []
  const own = result.direct?.author.toLowerCase()
  return onePerPerson(
    result.statements.map((statement) => {
      const author = statement.author.toLowerCase()
      return {
        author,
        own: author === own,
        ...trustAnswer(statement.value),
        ...noteOf(statement.content),
        createdAt: statement.createdAt,
        distance: statement.distance,
      } satisfies Says
    }),
    // "Trusted by you" stands above the list already.
  ).filter((row) => !row.own || row.note)
}

/** Their notes, in the order they came: nearest first. */
export function saysOfOthers(
  others: OthersResult | undefined,
  result: RatingQueryResult | TrustQueryResult | undefined,
): Says[] {
  if (!others || !result) return []
  const answerOf = ({ score, value, labels }: OtherAnswer) =>
    'claims' in result ? ratingAnswer(result, { score: score ?? 0, labels }) : trustAnswer(value ?? 0)
  return others.others.map((other) => ({
    author: other.author.toLowerCase(),
    own: false,
    ...answerOf(other),
    ...noteOf(other.content),
    createdAt: other.createdAt,
    distance: other.distance,
  }))
}

/**
 * Your own answer when it is among the rows, then the notes of others, and only when
 * nobody wrote one, those without. `nearest` are the notes that were asked for. Until
 * they are there, the rows have to do.
 */
export function pickSays(
  rows: readonly Says[],
  nearest: readonly Says[] = [],
): {
  shown: Says[]
  rest: Says[]
  /** Nobody in `rest` wrote anything, unlike those in `shown`. */
  restWithoutNote: boolean
} {
  const others = rows.filter((row) => !row.own)
  const withNote = others.filter((row) => row.note)
  const notes = nearest.length > 0 ? nearest : withNote
  const listed = (notes.length > 0 ? notes : others).slice(0, NOTES_SHOWN)
  const authors = new Set(listed.map((row) => row.author))
  const left = others.filter((row) => !authors.has(row.author))
  const rest = [...left.filter((row) => row.note), ...left.filter((row) => !row.note)]
  return {
    shown: [...rows.filter((row) => row.own), ...listed],
    rest,
    restWithoutNote: notes.length > 0 && rest.every((row) => !row.note && !row.tooLong),
  }
}

export function saysListCss(): string {
  return `
    .ax-says { display: flex; flex-direction: column; gap: 9px; font-size: 13px; line-height: 1.35; text-align: start; }
    .ax-says[hidden] { display: none; }
    .ax-says-row { display: grid; grid-template-columns: 26px minmax(0, 1fr); column-gap: 8px; align-items: center; }
    .ax-says-row .ax-face { grid-row: 1 / span 2; align-self: start; }
    .ax-says-row:not(:has(.ax-says-note)) .ax-face { grid-row: 1; }
    .ax-face {
      width: 26px;
      height: 26px;
      flex: none;
      border-radius: 999px;
      overflow: hidden;
      display: grid;
      place-items: center;
      background: color-mix(in srgb, currentColor 16%, transparent);
      font-size: 12px;
      font-weight: 700;
      line-height: 1;
    }
    .ax-face.nostr { border-radius: 24%; background: ${NOSTR_MARK_BACKGROUND}; }
    .ax-face img, .ax-face svg { display: block; width: 100%; height: 100%; object-fit: cover; }
    .ax-says-top { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
    .ax-says-name {
      flex: 0 1 auto;
      min-width: 0;
      min-height: 1.35em;
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    :where(.ax-says-row) button {
      margin: 0;
      padding: 0;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: start;
      cursor: pointer;
    }
    .ax-says-name:hover,
    .ax-says-row:has(.ax-face:hover) .ax-says-name { text-decoration: underline; }
    .ax-says-name:focus-visible { outline: 2px solid #1d9bf0; outline-offset: 1px; border-radius: 3px; }
    .ax-says-degree { flex: none; margin-inline-start: -3px; font-size: 12px; opacity: .6; }
    .ax-says-answer { flex: none; margin-inline-start: auto; font-size: 12px; font-weight: 700; white-space: nowrap; }
    ${(['trust', 'question', 'misleading'] as const)
      .map((tone) => `.ax-says-answer.tone-${tone} { color: ${trustPillColor(tone)}; }`)
      .join('\n')}
    .ax-says-note { grid-column: 2; margin: 0; overflow: hidden; overflow-wrap: anywhere; }
    .ax-says-more { display: flex; align-items: center; gap: 7px; font-size: 12px; }
    .ax-says-more .ax-face { width: 18px; height: 18px; font-size: 9px; }
    .ax-says-more .ax-face + .ax-face { margin-inline-start: -12px; }
    .ax-says-count { opacity: .7; }
    .ax-says-all {
      margin: 0;
      margin-inline-start: auto;
      padding: 2px 0;
      border: 0;
      background: transparent;
      color: light-dark(#006fd6, #1d9bf0);
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
    .ax-says-all:hover { text-decoration: underline; }
  `
}

const NOSTR_MARK = `<svg viewBox="0 0 ${NOSTR_MARK_SIZE} ${NOSTR_MARK_SIZE}" aria-hidden="true"><path fill="${NOSTR_MARK_FOREGROUND}" d="${NOSTR_MARK_PATH}"/></svg>`

function paintFace(face: HTMLElement, person: Person): void {
  face.classList.toggle('nostr', !person.isX)
  if (!person.isX) {
    face.innerHTML = NOSTR_MARK
    return
  }
  const initial = [...person.name.replace(/^@/u, '')][0]?.toUpperCase() ?? ''
  if (!person.photo) {
    face.textContent = initial
    return
  }
  const photo = document.createElement('img')
  photo.alt = ''
  photo.draggable = false
  photo.referrerPolicy = 'no-referrer'
  photo.addEventListener('error', () => {
    face.textContent = initial
  })
  photo.src = person.photo
  face.replaceChildren(photo)
}

export interface SaysList {
  host: HTMLElement
  /** `more`: there are notes beyond these, so the way to the panel is shown. */
  set(rows: readonly Says[], nearest?: readonly Says[], more?: boolean): void
  destroy(): void
}

export function createSaysList(options: {
  onSeeAll: () => void
  /** The panel for a person could not be opened. */
  onError?: (message: string) => void
  /** The list is in a card that opens on hover, not after a click. */
  onHover?: boolean
}): SaysList {
  const host = document.createElement('div')
  host.className = 'ax-says'
  host.hidden = true
  const people = new Map<string, Person>()
  let painted = ''
  let destroyed = false

  /** The height is right from the start. Names and photos come into their places. */
  function paintPeople(): void {
    for (const element of host.querySelectorAll<HTMLElement>('[data-face]')) {
      const person = people.get(element.dataset.face!)
      if (!person) continue
      paintFace(element, person)
    }
    for (const element of host.querySelectorAll<HTMLElement>('[data-name]')) {
      const person = people.get(element.dataset.name!)
      if (!person) continue
      if (!element.dataset.own) element.textContent = person.name
    }
  }

  /**
   * Until the name is there it is only a key, which the panel can open as well. Chrome
   * opens the panel only straight from a click, so nothing may be waited for here.
   */
  function openPerson(event: Event, author: string): void {
    event.preventDefault()
    event.stopPropagation()
    pinPopover()
    openSidePanel({
      subject: people.get(author)?.subject ?? { type: 'p', value: author },
    }).catch((error: unknown) => {
      options.onError?.(error instanceof Error ? error.message : t('content.rating.openPanelError'))
    })
  }

  async function load(authors: readonly string[]): Promise<void> {
    const missing = [...new Set(authors)].filter((author) => !people.has(author))
    if (missing.length > 0) {
      for (const [author, person] of await loadPeople(missing, options.onHover === true)) people.set(author, person)
    }
    if (!destroyed) paintPeople()
  }

  function face(author: string, opens = false): HTMLElement {
    const element = document.createElement(opens ? 'button' : 'span')
    element.className = 'ax-face'
    element.dataset.face = author
    // The name beside it does the same, so the keyboard and a screen reader need only that.
    element.setAttribute('aria-hidden', 'true')
    if (element instanceof HTMLButtonElement) {
      element.type = 'button'
      element.tabIndex = -1
      element.title = t('content.card.openPanel')
      element.addEventListener('click', (event) => openPerson(event, author))
    }
    return element
  }

  function rowFor(row: Says): HTMLElement {
    const element = document.createElement('div')
    element.className = 'ax-says-row'
    element.setAttribute('role', 'listitem')
    const top = document.createElement('div')
    top.className = 'ax-says-top'
    const name = document.createElement('button')
    name.type = 'button'
    name.className = 'ax-says-name'
    name.title = t('content.card.openPanel')
    name.addEventListener('click', (event) => openPerson(event, row.author))
    name.dir = 'auto'
    name.dataset.name = row.author
    if (row.own) {
      name.dataset.own = 'true'
      name.textContent = t('content.notes.you')
    }
    const answer = document.createElement('span')
    answer.className = `ax-says-answer tone-${row.tone}`
    answer.textContent = row.answer
    top.append(name)
    if (!row.own && row.distance) {
      const degree = document.createElement('span')
      degree.className = 'ax-says-degree'
      degree.textContent = `${row.distance}°`
      degree.title =
        row.distance === 1
          ? t('content.notes.near')
          : t('content.notes.far', { degree: row.distance })
      top.append(degree)
    }
    top.append(answer)
    element.append(face(row.author, true), top)
    if (row.note) {
      const note = document.createElement('p')
      note.className = 'ax-says-note'
      note.dir = 'auto'
      note.textContent = row.note
      element.append(note)
    }
    return element
  }

  function moreFor(rest: readonly Says[], withoutNote: boolean): HTMLElement {
    const element = document.createElement('div')
    element.className = 'ax-says-more'
    const count = document.createElement('span')
    count.className = 'ax-says-count'
    if (rest.length > 0) {
      count.textContent = withoutNote
        ? t('content.notes.without', { count: rest.length })
        : `+${rest.length}`
    }
    const all = document.createElement('button')
    all.type = 'button'
    all.className = 'ax-says-all'
    all.textContent = t('content.notes.seeAll')
    all.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      options.onSeeAll()
    })
    element.append(...rest.slice(0, REST_FACES).map((row) => face(row.author)), count, all)
    return element
  }

  return {
    host,
    set(rows, nearest = [], more = false) {
      const { shown, rest, restWithoutNote } = pickSays(rows, nearest)
      const next = JSON.stringify([shown, rest.length, restWithoutNote, more, rest.slice(0, REST_FACES)])
      if (next === painted) return
      painted = next
      host.hidden = shown.length === 0
      const list = document.createElement('div')
      list.style.cssText = 'display:contents'
      list.setAttribute('role', 'list')
      list.append(...shown.map(rowFor))
      host.replaceChildren(list, ...(rest.length > 0 || more ? [moreFor(rest, restWithoutNote)] : []))
      paintPeople()
      void load([...shown, ...rest.slice(0, REST_FACES)].map((row) => row.author))
    },
    destroy() {
      destroyed = true
      host.remove()
    },
  }
}
