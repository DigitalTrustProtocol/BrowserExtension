import { useEffect, useId, useRef, useState } from 'react'
import OverlayPanel from '@components/OverlayPanel/OverlayPanel'
import { SectionHint } from '@components/SectionLabel/SectionLabel'
import { t } from '@lib/i18n.js'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
} from '../../../shared/contracts'
import type { NostrUserHit } from '../../../shared/nostr-user-search'
import {
  loadKind0Chrome,
  loadKind0ChromeBatch,
  type Kind0Chrome,
} from './kind0Chrome'
import { IdentityFace } from './PanelKind'
import {
  pubkeyFromSignerQuery,
  signerHeroLabel,
  signerSearchHits,
} from './signer-hero'
import styles from './NostrUserPicker.module.css'

const SEARCH_DELAY_MS = 150

async function searchStoredUsers(query: string): Promise<NostrUserHit[]> {
  const response = (await chrome.runtime.sendMessage({
    type: 'SEARCH_NOSTR_USERS',
    version: BACKGROUND_API_VERSION,
    query,
  } satisfies ExtensionRequest)) as ExtensionResponse<NostrUserHit[]>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

/** What the relays said about a pasted key. */
interface Lookup {
  pubkey: string
  state: 'searching' | 'found' | 'missing'
}

/**
 * Dialog that picks one Nostr user. It lists the people this panel already
 * knows, then every profile stored here. A pasted npub that is not stored is
 * looked up on the user's relays.
 */
export default function NostrUserPicker(props: {
  title: string
  /** Lowercase keys to offer first, strongest first. */
  suggested: readonly string[]
  /** Already on the panel, so not offered. */
  exclude: string
  onPick: (pubkey: string) => void
  onClose: () => void
}) {
  const inputId = useId()
  const hintId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [stored, setStored] = useState<NostrUserHit[]>([])
  const [searched, setSearched] = useState<string | null>(null)
  const [chrome, setChrome] = useState<Record<string, Kind0Chrome>>({})
  const [lookup, setLookup] = useState<Lookup | null>(null)
  const [attempt, setAttempt] = useState(0)

  // The native modal keeps focus inside, closes on Escape, and gives focus back.
  useEffect(() => {
    const element = dialog.current
    if (!element || element.open) return
    element.showModal()
    input.current?.focus()
  }, [])

  const suggestedKey = props.suggested.join('\0')
  useEffect(() => {
    if (!suggestedKey) return
    let cancelled = false
    void loadKind0ChromeBatch(suggestedKey.split('\0'))
      .then((batch) => {
        if (!cancelled) setChrome((current) => ({ ...current, ...batch }))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [suggestedKey])

  const text = query.trim()
  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(
      () => {
        void searchStoredUsers(text)
          .catch(() => [])
          .then((hits) => {
            if (cancelled) return
            setStored(hits)
            setSearched(text)
          })
      },
      text ? SEARCH_DELAY_MS : 0,
    )
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [text])

  const settled = searched === text
  const pasted = pubkeyFromSignerQuery(text)
  const known =
    pasted !== undefined &&
    (stored.some((hit) => hit.pubkey === pasted) || !!chrome[pasted]?.name)
  const unknown = settled && pasted && !known ? pasted : undefined
  useEffect(() => {
    if (!unknown) return
    let cancelled = false
    setLookup({ pubkey: unknown, state: 'searching' })
    void loadKind0Chrome(unknown, { lookup: true })
      .catch((): Kind0Chrome => ({}))
      .then((row) => {
        if (cancelled) return
        const found = !!(row.name || row.picture)
        setLookup({ pubkey: unknown, state: found ? 'found' : 'missing' })
        if (found) setChrome((current) => ({ ...current, [unknown]: row }))
      })
    return () => {
      cancelled = true
    }
  }, [unknown, attempt])

  const storedByKey = new Map(stored.map((hit) => [hit.pubkey, hit]))
  const rowFor = (pubkey: string): Kind0Chrome =>
    chrome[pubkey]?.name ? chrome[pubkey] : (storedByKey.get(pubkey) ?? {})
  const names: Record<string, string | undefined> = {}
  for (const pubkey of props.suggested) names[pubkey] = rowFor(pubkey).name
  const suggested = text
    ? signerSearchHits({ query: text, pubkeys: props.suggested, names })
    : props.suggested
  const keys = [
    ...new Set([
      ...(pasted ? [pasted] : []),
      ...suggested,
      ...(settled ? stored.map((hit) => hit.pubkey) : []),
    ]),
  ].filter((pubkey) => pubkey !== props.exclude)

  const close = (): void => dialog.current?.close()
  const pick = (pubkey: string): void => {
    props.onPick(pubkey)
    close()
  }
  const relay = lookup && lookup.pubkey === pasted ? lookup.state : undefined

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-label={props.title}
      onClose={props.onClose}
    >
      <OverlayPanel title={props.title} onClose={close}>
        <search className={styles.search}>
          <label className={styles.label} htmlFor={inputId}>
            {t('panel.binding.findSigner')}
          </label>
          <input
            ref={input}
            id={inputId}
            name="signerQuery"
            type="search"
            className={styles.input}
            value={query}
            maxLength={200}
            placeholder={t('panel.binding.findSignerPlaceholder')}
            aria-describedby={hintId}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              event.preventDefault()
              const only = keys.length === 1 ? keys[0] : undefined
              if (only) pick(only)
            }}
          />
          <p id={hintId} className={styles.hint}>
            {t('panel.binding.findSignerHint')}
          </p>
        </search>
        <div className={styles.status} role="status">
          {relay === 'searching' ? (
            <p className={styles.hint}>{t('panel.binding.searchingRelays')}</p>
          ) : relay === 'missing' && unknown ? (
            <>
              <p className={styles.hint}>{t('panel.binding.noProfile')}</p>
              <button
                type="button"
                className={styles.textButton}
                onClick={() => setAttempt((count) => count + 1)}
              >
                {t('panel.binding.searchAgain')}
              </button>
            </>
          ) : settled && text && keys.length === 0 ? (
            <SectionHint>{t('panel.binding.noSignerMatch')}</SectionHint>
          ) : null}
        </div>
        <ul className={styles.list}>
          {keys.map((pubkey) => {
            const row = rowFor(pubkey)
            const short = signerHeroLabel(pubkey, undefined)
            const name = signerHeroLabel(pubkey, row.name)
            return (
              <li key={pubkey}>
                <button
                  type="button"
                  className={styles.row}
                  onClick={() => pick(pubkey)}
                >
                  <IdentityFace network="nostr" src={row.picture} name={name} />
                  <span className={styles.copy}>
                    <span className={styles.name}>{name}</span>
                    {name !== short ? (
                      <span className={styles.id}>{short}</span>
                    ) : null}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </OverlayPanel>
    </dialog>
  )
}
