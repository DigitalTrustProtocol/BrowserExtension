import { useEffect, useId, useRef, useState } from 'react'
import Avatar from '@components/Avatar/Avatar'
import { t } from '@lib/i18n.js'
import { getInitial } from '@shared/format/text.ts'
import type { BindingPair, BindingQueryResult } from '../../../graph'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
  type SerializableTrustSubject,
} from '../../../shared/contracts'
import { parseCanonicalTwitterSubject } from '../../../shared/x-identity'
import { loadKind0Chrome, loadKind0ChromeBatch, type Kind0Chrome } from './kind0Chrome'
import {
  currentHeroPubkey,
  externalSignerQuery,
  isKind32011Pair,
  searchableSignerPubkeys,
  signerHeroBindingState,
  signerHeroLabel,
  signerHeroOwnControl,
  signerPubkeysToLoad,
  signerSearchHits,
  type SignerHeroBindingState,
  type SignerHeroOwnControl,
} from './signer-hero'
import styles from './SubjectNotes.module.css'

async function axRequest<T>(request: ExtensionRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(
    request,
  )) as ExtensionResponse<T>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

function heroBindingStateLabel(state: SignerHeroBindingState): string {
  switch (state) {
    case 'current':
      return t('panel.binding.heroCurrent')
    case 'subbinding':
      return t('panel.binding.heroSubbinding')
    case 'none':
      return t('panel.binding.noBinding')
    default: {
      const _exhaustive: never = state
      return _exhaustive
    }
  }
}

function ownControlLabel(control: SignerHeroOwnControl): string {
  switch (control.action) {
    case 'cancel':
      return t('panel.binding.cancel')
    case 'cancelAll':
      return t('panel.binding.cancelAll')
    case 'hasBinding':
      return t('panel.binding.youHaveBinding')
    case 'noBinding':
      return t('panel.binding.youHaveNoBinding')
    default: {
      const _exhaustive: never = control
      return _exhaustive
    }
  }
}

function pairOptionLabel(row: BindingPair, name: string | undefined): string {
  const label = signerHeroLabel(row.pubkey, name)
  const count = t('panel.binding.count', { count: row.count })
  if (!row.active || !isKind32011Pair(row)) return `${label} · ${count}`
  return `${label} · ${t('panel.binding.active')} · ${count}`
}

/** Cancel needs a signer on the hero. The other actions stay. */
function visibleOwnControl(
  control: SignerHeroOwnControl | undefined,
  signer: string | undefined,
): SignerHeroOwnControl | undefined {
  if (!control) return undefined
  if (!signer && (control.action === 'cancel' || control.action === 'cancelAll')) {
    return undefined
  }
  return control
}

function namesFromChrome(
  chrome: Readonly<Record<string, Kind0Chrome>>,
): Record<string, string> {
  const names: Record<string, string> = {}
  for (const [pubkey, row] of Object.entries(chrome)) {
    const name = row.name?.trim()
    if (name) names[pubkey] = name
  }
  return names
}

export default function SignerHero(props: {
  subject: SerializableTrustSubject
  viewerPubkey?: string
  onOpenSigner: (pubkey: string) => void
  onOpenBinding: (signer: string) => void
  onChanged?: () => void
}) {
  const selectId = useId()
  const searchId = useId()
  const [binding, setBinding] = useState<BindingQueryResult | null>(null)
  const [ready, setReady] = useState(false)
  const [chromeByPubkey, setChromeByPubkey] = useState<Record<string, Kind0Chrome>>(
    {},
  )
  const [picked, setPicked] = useState<string | undefined>(undefined)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [publishError, setPublishError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const fetched = useRef(new Set<string>())
  const pickedRef = useRef(picked)
  const loadedKey = useRef<string | undefined>(undefined)
  const subjectKeyRef = useRef('')
  pickedRef.current = picked
  const subjectKey = `${props.subject.type}:${props.subject.value}`
  subjectKeyRef.current = subjectKey

  useEffect(() => {
    let cancelled = false
    const sameAvatar = loadedKey.current === subjectKey
    if (!sameAvatar) {
      setReady(false)
      setBinding(null)
      setChromeByPubkey({})
      setPicked(undefined)
      setQuery('')
      setPublishError(null)
      setBusy(false)
      fetched.current = new Set()
      pickedRef.current = undefined
    }
    void axRequest<BindingQueryResult>({
      type: 'QUERY_BINDING',
      version: BACKGROUND_API_VERSION,
      subject: props.subject,
    })
      .then((result) => {
        if (cancelled) return
        setBinding(result)
        const extra = sameAvatar ? pickedRef.current : undefined
        const listed = signerPubkeysToLoad(result)
        const toLoad =
          extra && !listed.includes(extra) ? [extra, ...listed] : listed
        return loadKind0ChromeBatch(toLoad).then((batch) => {
          if (cancelled) return
          for (const pubkey of Object.keys(batch)) fetched.current.add(pubkey)
          setChromeByPubkey((current) =>
            sameAvatar ? { ...current, ...batch } : batch,
          )
        })
      })
      .catch(() => {
        if (!cancelled && !sameAvatar) setBinding(null)
      })
      .finally(() => {
        if (cancelled) return
        loadedKey.current = subjectKey
        setReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [subjectKey, props.subject, props.viewerPubkey, reloadToken])

  useEffect(() => {
    if (!ready) return
    const pubkey = externalSignerQuery(
      query,
      new Set(searchableSignerPubkeys(binding)),
    )
    if (!pubkey || fetched.current.has(pubkey)) return
    let cancelled = false
    void loadKind0Chrome(pubkey)
      .then((row) => {
        if (cancelled) return
        fetched.current.add(pubkey)
        setChromeByPubkey((current) => ({ ...current, [pubkey]: row }))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [ready, query, binding])

  const pairs = (binding?.pairs ?? []).flatMap((row) => {
    const pubkey = row.pubkey.trim().toLowerCase()
    return pubkey ? [{ ...row, pubkey }] : []
  })
  const names = namesFromChrome(chromeByPubkey)
  const known = searchableSignerPubkeys(binding)
  const external = externalSignerQuery(query, new Set(known))
  const hits = signerSearchHits({ query, pubkeys: known, names, external })
  const signer = picked ?? currentHeroPubkey(binding)
  const pairSelected = Boolean(signer && pairs.some((row) => row.pubkey === signer))
  const title = signer ? signerHeroLabel(signer, names[signer]) : ''
  const picture = signer ? chromeByPubkey[signer]?.picture : undefined
  const bindingState = signerHeroBindingState(signer, pairs)
  const ownControl = visibleOwnControl(
    signerHeroOwnControl({
      signer,
      viewerPubkey: props.viewerPubkey,
      pairs,
      yoursPubkey: binding?.yours?.pubkey,
    }),
    signer,
  )
  const parsed = parseCanonicalTwitterSubject(props.subject.value)
  const accountId = parsed?.type === 'account' ? parsed.twitterId : ''
  const publishes =
    ownControl?.action === 'cancel' || ownControl?.action === 'cancelAll'

  const choose = (pubkey: string): void => {
    setPicked(pubkey.trim().toLowerCase())
    setQuery('')
  }

  const cancelBinding = (): void => {
    if (!accountId || busy) return
    const publishedFor = subjectKey
    setBusy(true)
    setPublishError(null)
    void axRequest({
      type: 'PUBLISH_AVATAR_BIND',
      version: BACKGROUND_API_VERSION,
      twitterId: accountId,
      pubkey: '',
    })
      .then(() => {
        if (subjectKeyRef.current !== publishedFor) return
        setPicked(undefined)
        setReloadToken((token) => token + 1)
        props.onChanged?.()
      })
      .catch((err: unknown) => {
        if (subjectKeyRef.current !== publishedFor) return
        setPublishError(err instanceof Error ? err.message : t('common.error'))
      })
      .finally(() => {
        setBusy(false)
      })
  }

  const onOwnControl = (): void => {
    if (!ownControl) return
    switch (ownControl.action) {
      case 'cancel':
      case 'cancelAll':
        cancelBinding()
        return
      case 'hasBinding':
        choose(ownControl.pubkey)
        return
      case 'noBinding':
        return
      default: {
        const _exhaustive: never = ownControl
        return _exhaustive
      }
    }
  }

  if (!ready) return null

  return (
    <div className={styles.heroAnchor}>
      {signer ? (
        <div className={styles.hero}>
          <button
            type="button"
            className={styles.heroSigner}
            aria-label={`${t('panel.binding.openSigner')}, ${title}`}
            onClick={() => props.onOpenSigner(signer)}
          >
            <span className={styles.heroPhoto}>
              <Avatar
                src={picture}
                fallback={getInitial(names[signer] || title)}
                imgClassName={styles.heroAvatar}
                fallbackClassName={styles.heroFallback}
              />
            </span>
            <span className={styles.heroName}>{title}</span>
          </button>
          <button
            type="button"
            className={styles.heroLink}
            onClick={() => props.onOpenBinding(signer)}
          >
            {t('panel.binding.hero')}
          </button>
        </div>
      ) : null}
      <div className={styles.heroActions} role="status">
        <button type="button" className={styles.heroAction}>
          {heroBindingStateLabel(bindingState)}
        </button>
        {ownControl ? (
          <button
            type="button"
            className={styles.heroAction}
            disabled={publishes && (busy || !accountId)}
            onClick={onOwnControl}
          >
            {ownControlLabel(ownControl)}
          </button>
        ) : null}
      </div>
      {publishError ? (
        <p className={styles.error} role="alert">
          {publishError}
        </p>
      ) : null}
      {pairs.length > 0 ? (
        <label className={styles.heroField} htmlFor={selectId}>
          {t('panel.binding.bindings')}
          <select
            id={selectId}
            name="bindingSigner"
            className={`${styles.input} ${styles.heroControl}`}
            value={pairSelected && signer ? signer : ''}
            onChange={(event) => {
              const next = event.target.value.trim().toLowerCase()
              if (next) choose(next)
            }}
          >
            {pairSelected ? null : (
              <option value="">{t('panel.binding.changeSigner')}</option>
            )}
            {pairs.map((row) => (
              <option key={row.pubkey} value={row.pubkey}>
                {pairOptionLabel(row, names[row.pubkey])}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <search className={styles.heroSearch}>
        <label className={styles.heroField} htmlFor={searchId}>
          {t('panel.binding.findSigner')}
          <input
            id={searchId}
            name="signerQuery"
            type="search"
            className={`${styles.input} ${styles.heroControl}`}
            value={query}
            placeholder={t('panel.binding.findSignerPlaceholder')}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              const only = hits.length === 1 ? hits[0] : undefined
              if (!only) return
              event.preventDefault()
              choose(only)
            }}
          />
        </label>
        {hits.length > 0 ? (
          <ul className={`${styles.rows} ${styles.heroHits}`}>
            {hits.map((pubkey) => (
              <li key={pubkey}>
                <button
                  type="button"
                  className={styles.rowButton}
                  onClick={() => choose(pubkey)}
                >
                  {signerHeroLabel(pubkey, names[pubkey])}
                </button>
              </li>
            ))}
          </ul>
        ) : query.trim() ? (
          <p className={styles.muted}>{t('panel.binding.noSignerMatch')}</p>
        ) : null}
      </search>
    </div>
  )
}
