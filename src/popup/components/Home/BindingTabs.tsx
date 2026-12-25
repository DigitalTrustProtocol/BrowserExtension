import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { IconChevronRight } from '@assets'
import { SectionHint } from '@components/SectionLabel/SectionLabel'
import { t } from '@lib/i18n.js'
import type { BindingPair } from '../../../graph'
import type { Kind0Chrome } from './kind0Chrome'
import { IdentityFace } from './PanelKind'
import { signerHeroLabel } from './signer-hero'
import {
  loadXAuthorDisplays,
  type StatementAuthorDisplay,
} from './StatementScan'
import styles from './BindingTabs.module.css'

type TabId = 'confirmed' | 'others'

/** Who each author is. A key is asked for once, when its row is shown. */
function usePeople(
  keys: readonly string[],
): Record<string, StatementAuthorDisplay> {
  const [people, setPeople] = useState<Record<string, StatementAuthorDisplay>>(
    {},
  )
  const requested = useRef(new Set<string>())
  const wanted = keys.join('\0')
  useEffect(() => {
    const next = wanted
      .split('\0')
      .filter((key) => key && !requested.current.has(key))
    if (next.length === 0) return
    for (const key of next) requested.current.add(key)
    void loadXAuthorDisplays(next)
      .then((loaded) => setPeople((current) => ({ ...current, ...loaded })))
      .catch(() => undefined)
  }, [wanted])
  return people
}

/**
 * Who confirmed the pair on the panel, and the other Nostr users somebody
 * named for the same X user, each with the people who named them.
 */
export default function BindingTabs(props: {
  /** Nostr user on the panel. Empty puts the other bindings first. */
  signer: string
  /** People who confirmed the pair on the panel. */
  authors: readonly string[]
  others: readonly BindingPair[]
  viewerPubkey?: string
  kind0: Readonly<Record<string, Kind0Chrome>>
  onOpenAvatar: (avatar: string) => void
  onOpenSigner: (pubkey: string) => void
  onShowPair: (pubkey: string) => void
}) {
  const id = useId()
  const [picked, setPicked] = useState<TabId | null>(null)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const tab =
    picked ??
    (!props.signer && props.others.length > 0 ? 'others' : 'confirmed')
  const tabs: ReadonlyArray<{ id: TabId; label: string; count: number }> = [
    {
      id: 'confirmed',
      label: t('panel.binding.saidBy'),
      count: props.authors.length,
    },
    {
      id: 'others',
      label: t('panel.binding.others'),
      count: props.others.length,
    },
  ]
  const people = usePeople([
    ...(tab === 'confirmed' ? props.authors : []),
    ...props.others
      .filter((row) => open.has(row.pubkey))
      .flatMap((row) => row.authors),
  ])

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const next: TabId = tab === 'confirmed' ? 'others' : 'confirmed'
    setPicked(next)
    document.getElementById(`${id}-${next}`)?.focus()
  }

  const personRows = (authors: readonly string[], signer: string) => (
    <ul className={styles.list}>
      {authors.map((author) => {
        const person = people[author] ?? people[author.toLowerCase()]
        const twitterId = person?.twitterId
        const name = person?.name ?? signerHeroLabel(author, undefined)
        const key = author.toLowerCase()
        const note =
          key === props.viewerPubkey?.toLowerCase()
            ? t('panel.binding.yours')
            : key === signer.toLowerCase()
              ? t('panel.binding.itself')
              : ''
        return (
          <li key={author}>
            <button
              type="button"
              className={styles.row}
              onClick={() =>
                twitterId
                  ? props.onOpenAvatar(`user:id:${twitterId}`)
                  : props.onOpenSigner(author)
              }
            >
              <IdentityFace
                network={twitterId ? 'x' : 'nostr'}
                src={person?.picture}
                name={name}
              />
              <span className={styles.name}>{name}</span>
              {note ? <span className={styles.note}>{note}</span> : null}
            </button>
          </li>
        )
      })}
    </ul>
  )

  const otherRow = (row: BindingPair) => {
    const key = row.pubkey.toLowerCase()
    const name = signerHeroLabel(row.pubkey, props.kind0[key]?.name)
    const expanded = open.has(row.pubkey)
    const bodyId = `${id}-body-${key}`
    const note = row.active
      ? t('panel.binding.active')
      : row.authors.length > 0
        ? t('panel.binding.count', { count: row.authors.length })
        : t('panel.binding.fromBio')
    return (
      <li key={row.pubkey} className={styles.other}>
        <button
          type="button"
          className={styles.row}
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() =>
            setOpen((current) => {
              const next = new Set(current)
              if (!next.delete(row.pubkey)) next.add(row.pubkey)
              return next
            })
          }
        >
          <IdentityFace
            network="nostr"
            src={props.kind0[key]?.picture}
            name={name}
          />
          <span className={styles.name}>{name}</span>
          <span className={styles.note}>{note}</span>
          <span
            className={expanded ? styles.chevronOpen : styles.chevron}
            aria-hidden="true"
          >
            <IconChevronRight size={16} />
          </span>
        </button>
        <div id={bodyId} className={styles.body} hidden={!expanded}>
          {expanded ? (
            <>
              {row.authors.length > 0 ? (
                personRows(row.authors, row.pubkey)
              ) : (
                <SectionHint>{t('panel.binding.bioOnly')}</SectionHint>
              )}
              <button
                type="button"
                className={styles.textButton}
                onClick={() => props.onShowPair(row.pubkey)}
              >
                {t('panel.binding.showPair')}
              </button>
            </>
          ) : null}
        </div>
      </li>
    )
  }

  return (
    <section>
      <div
        role="tablist"
        className={styles.tabs}
        aria-label={t('panel.binding.tabs')}
        onKeyDown={onTabKey}
      >
        {tabs.map((row) => (
          <button
            key={row.id}
            id={`${id}-${row.id}`}
            type="button"
            role="tab"
            className={styles.tab}
            aria-selected={tab === row.id}
            aria-controls={`${id}-panel`}
            tabIndex={tab === row.id ? 0 : -1}
            onClick={() => setPicked(row.id)}
          >
            {row.label}
            <span className={styles.count}>{row.count}</span>
          </button>
        ))}
      </div>
      <div
        id={`${id}-panel`}
        role="tabpanel"
        className={styles.panel}
        aria-labelledby={`${id}-${tab}`}
      >
        {tab === 'confirmed' ? (
          props.authors.length > 0 ? (
            personRows(props.authors, props.signer)
          ) : (
            <SectionHint>{t('panel.binding.noConfirmations')}</SectionHint>
          )
        ) : props.others.length > 0 ? (
          <ul className={styles.list}>{props.others.map(otherRow)}</ul>
        ) : (
          <SectionHint>{t('panel.binding.noOthers')}</SectionHint>
        )}
      </div>
    </section>
  )
}
