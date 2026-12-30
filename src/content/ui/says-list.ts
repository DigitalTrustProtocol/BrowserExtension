/**
 * What people said about a post or a person: name, answer, and note. The same list
 * is in the cards that open on hover and in the windows where the user answers.
 *
 * Only people whose answer counts are listed. Strangers never are.
 */

import type { RatingQueryResult, TrustQueryResult } from '../../graph'
import { NOSTR_MARK_BACKGROUND, NOSTR_MARK_FOREGROUND, NOSTR_MARK_PATH, NOSTR_MARK_SIZE } from '../../shared/nostr-mark'
import { formatRatingStars } from '../../shared/rating-score'
import { ATTENTIONX_TRUST_CONTENT_UI_LIMIT } from '../../shared/trust-content'
import { trustPillColor } from '../../shared/trust-pill'
import { t } from '../i18n'
import { loadPeople, type Person } from '../people'
import { toneForRatingScore } from '../rating-summary'
import type { TrustTone } from '../types'
import { quickLabelText } from './rating-claims'

/** Rows in a card. The panel has them all. */
export const SAYS_SHOWN = 3
/** Small photos beside the number of people who are not listed. */
const REST_FACES = 3

export interface Says {
  /** Pubkey, lowercase. */
  author: string
  own: boolean
  /** The answer in words: `Misleading 1★`, `Distrust`. */
  answer: string
  tone: TrustTone
  /** One line of plain text. Empty without a note. */
  note: string
  createdAt: number
}

/**
 * A note is another person's text. Attention writes at most 144 characters, but another
 * app can write more, and a hundred line breaks: neither may fill the screen.
 */
export function noteLine(content: string | undefined): string {
  const chars = [...(content ?? '').replace(/\s+/gu, ' ').trim()]
  return chars.length > ATTENTIONX_TRUST_CONTENT_UI_LIMIT
    ? `${chars.slice(0, ATTENTIONX_TRUST_CONTENT_UI_LIMIT).join('')}…`
    : chars.join('')
}

/** One row for each person, the newest answer first. */
function onePerPerson(rows: Says[]): Says[] {
  const seen = new Set<string>()
  return [...rows]
    .sort((left, right) => right.createdAt - left.createdAt)
    .filter((row) => !seen.has(row.author) && Boolean(seen.add(row.author)))
}

export function saysOfRating(result: RatingQueryResult | undefined): Says[] {
  if (!result) return []
  const band = { red: result.followTrustRed, green: result.followTrustThreshold }
  const own = result.own?.author.toLowerCase()
  return onePerPerson(
    result.claims.map((claim) => {
      const author = claim.author.toLowerCase()
      const stars = t('content.rating.claimStars', { n: formatRatingStars(claim.score) })
      const word = claim.labels.map(quickLabelText).find((text) => text !== undefined)
      return {
        author,
        own: author === own,
        answer: word ? `${word} ${stars}` : stars,
        tone: toneForRatingScore(claim.score, band),
        note: noteLine(claim.content),
        createdAt: claim.createdAt,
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
      const { value } = statement
      return {
        author,
        own: author === own,
        answer: t(
          value === 1
            ? 'content.notes.trust'
            : value === -1
              ? 'content.notes.distrust'
              : 'content.notes.neutral',
        ),
        tone: value === 1 ? 'trust' : value === -1 ? 'misleading' : 'neutral',
        note: noteLine(statement.content),
        createdAt: statement.createdAt,
      } satisfies Says
    }),
    // "Trusted by you" stands above the list already.
  ).filter((row) => !row.own || row.note)
}

/** Those with a note, and only when nobody wrote one, those without. */
export function pickSays(rows: readonly Says[]): {
  shown: Says[]
  rest: Says[]
  /** Nobody in `rest` wrote anything, unlike those in `shown`. */
  restWithoutNote: boolean
} {
  const notes = rows.filter((row) => row.note)
  const shown = (notes.length > 0 ? notes : rows).slice(0, SAYS_SHOWN)
  const rest = [
    ...notes.filter((row) => !shown.includes(row)),
    ...rows.filter((row) => !row.note && !shown.includes(row)),
  ]
  return {
    shown,
    rest,
    restWithoutNote: notes.length > 0 && rest.every((row) => !row.note),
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
      flex: 1 1 auto;
      min-width: 0;
      min-height: 1.35em;
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ax-says-answer { flex: none; font-size: 12px; font-weight: 700; white-space: nowrap; }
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
  set(rows: readonly Says[]): void
  destroy(): void
}

export function createSaysList(options: {
  onSeeAll: () => void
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
      if (person) paintFace(element, person)
    }
    for (const element of host.querySelectorAll<HTMLElement>('[data-name]')) {
      const person = people.get(element.dataset.name!)
      if (person) element.textContent = person.name
    }
  }

  async function load(authors: readonly string[]): Promise<void> {
    const missing = [...new Set(authors)].filter((author) => !people.has(author))
    if (missing.length > 0) {
      for (const [author, person] of await loadPeople(missing, options.onHover === true)) people.set(author, person)
    }
    if (!destroyed) paintPeople()
  }

  function face(author: string): HTMLElement {
    const element = document.createElement('span')
    element.className = 'ax-face'
    element.dataset.face = author
    element.setAttribute('aria-hidden', 'true')
    return element
  }

  function rowFor(row: Says): HTMLElement {
    const element = document.createElement('div')
    element.className = 'ax-says-row'
    element.setAttribute('role', 'listitem')
    const top = document.createElement('div')
    top.className = 'ax-says-top'
    const name = document.createElement('span')
    name.className = 'ax-says-name'
    name.dir = 'auto'
    if (row.own) name.textContent = t('content.notes.you')
    else name.dataset.name = row.author
    const answer = document.createElement('span')
    answer.className = `ax-says-answer tone-${row.tone}`
    answer.textContent = row.answer
    top.append(name, answer)
    element.append(face(row.author), top)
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
    count.textContent = withoutNote
      ? t('content.notes.without', { count: rest.length })
      : `+${rest.length}`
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
    set(rows) {
      const { shown, rest, restWithoutNote } = pickSays(rows)
      const next = JSON.stringify([shown, rest.length, restWithoutNote, rest.slice(0, REST_FACES)])
      if (next === painted) return
      painted = next
      host.hidden = shown.length === 0
      const list = document.createElement('div')
      list.style.cssText = 'display:contents'
      list.setAttribute('role', 'list')
      list.append(...shown.map(rowFor))
      host.replaceChildren(list, ...(rest.length > 0 ? [moreFor(rest, restWithoutNote)] : []))
      paintPeople()
      void load([...shown, ...rest.slice(0, REST_FACES)].map((row) => row.author))
    },
    destroy() {
      destroyed = true
      host.remove()
    },
  }
}
