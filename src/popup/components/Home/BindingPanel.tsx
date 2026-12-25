import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { IconLink } from '@assets'
import Button from '@components/Button/Button'
import { SectionHint } from '@components/SectionLabel/SectionLabel'
import { t } from '@lib/i18n.js'
import type { BindingQueryResult } from '../../../graph'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
  type SerializableTrustSubject,
} from '../../../shared/contracts'
import { useUser } from '../../../shared/hooks/useUser'
import { parseCanonicalTwitterSubject } from '../../../shared/x-identity'
import {
  connectionFor,
  connectionNote,
  type ConnectionState,
} from './connection-state'
import {
  loadKind0Chrome,
  loadKind0ChromeBatch,
  type Kind0Chrome,
} from './kind0Chrome'
import { IdentityFace, PanelKindBadge } from './PanelKind'
import {
  externalSignerQuery,
  searchableSignerPubkeys,
  signerHeroLabel,
  signerHeroOwnControl,
  signerPubkeysToLoad,
  signerSearchHits,
} from './signer-hero'
import {
  loadXAuthorDisplays,
  xIdentityToAuthorDisplay,
  type StatementAuthorDisplay,
} from './StatementScan'
import { SubjectHistory } from './SubjectHeader'
import styles from './BindingPanel.module.css'

async function axRequest<T>(request: ExtensionRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(
    request,
  )) as ExtensionResponse<T>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

function explain(state: ConnectionState): string {
  switch (state) {
    case 'verified':
      return t('panel.binding.explainVerified')
    case 'people':
      return t('panel.binding.explainPeople')
    case 'bio':
      return t('panel.binding.explainBio')
    case 'other':
      return t('panel.binding.explainOther')
    case 'none':
      return t('panel.binding.explainNone')
    case 'empty':
      return t('panel.binding.explainEmpty')
    default: {
      const _exhaustive: never = state
      return _exhaustive
    }
  }
}

/**
 * One X user, one Nostr user, and who says they belong together.
 * Not a profile: it has no banner, trust score, or trust button.
 */
export default function BindingPanel(props: {
  subject: SerializableTrustSubject
  /** Nostr user beside the X user. Empty until one is picked. */
  signer: string
  viewerPubkey?: string
  demoMode: boolean
  canGoForward: boolean
  onGoBack: () => void
  onGoForward: () => void
  onOpenAvatar: (avatar: string) => void
  onOpenSigner: (pubkey: string) => void
  onSelectSigner: (pubkey: string) => void
  onChanged: () => void
}) {
  const searchId = useId()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [binding, setBinding] = useState<BindingQueryResult | null>(null)
  const [kind0, setKind0] = useState<Record<string, Kind0Chrome>>({})
  const [people, setPeople] = useState<Record<string, StatementAuthorDisplay>>(
    {},
  )
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const loadGen = useRef(0)
  const subjectValue = props.subject.value
  const parsed = parseCanonicalTwitterSubject(subjectValue)
  const accountId = parsed?.type === 'account' ? parsed.twitterId : ''
  const { user } = useUser(accountId || undefined)

  const load = useCallback(async () => {
    const gen = ++loadGen.current
    try {
      const result = await axRequest<BindingQueryResult>({
        type: 'QUERY_BINDING',
        version: BACKGROUND_API_VERSION,
        subject: { type: 'i', value: subjectValue },
      })
      if (loadGen.current !== gen) return
      setBinding(result)
    } catch (err: unknown) {
      if (loadGen.current !== gen) return
      setBinding(null)
      setError(err instanceof Error ? err.message : t('common.error'))
    } finally {
      if (loadGen.current === gen) setLoading(false)
    }
  }, [subjectValue])

  useEffect(() => {
    void load()
    return () => {
      loadGen.current += 1
    }
  }, [load, props.viewerPubkey])

  const signer = props.signer.trim().toLowerCase()
  const known = searchableSignerPubkeys(binding)
  const external = externalSignerQuery(query, new Set(known))
  const pairs = binding?.pairs ?? []
  const pair = pairs.find((row) => row.pubkey.toLowerCase() === signer)
  const authors = pair?.authors ?? []
  const others = pairs.filter((row) => row.pubkey.toLowerCase() !== signer)

  // The picked and the pasted key can sit outside this avatar's own list.
  const kind0Keys = [
    ...new Set([
      ...(signer ? [signer] : []),
      ...(external ? [external] : []),
      ...signerPubkeysToLoad(binding),
    ]),
  ].join('\0')
  const requested = useRef(new Set<string>())
  useEffect(() => {
    const keys = kind0Keys
      .split('\0')
      .filter((key) => key && !requested.current.has(key))
    if (keys.length === 0) return
    for (const key of keys) requested.current.add(key)
    const only = keys.length === 1 ? keys[0] : undefined
    void (only
      ? loadKind0Chrome(only).then((row) => ({ [only]: row }))
      : loadKind0ChromeBatch(keys)
    )
      .then((batch) => setKind0((current) => ({ ...current, ...batch })))
      .catch(() => undefined)
  }, [kind0Keys])

  const authorKeys = authors.join('\0')
  useEffect(() => {
    if (!authorKeys) return
    let cancelled = false
    void loadXAuthorDisplays(authorKeys.split('\0'))
      .then((next) => {
        if (!cancelled) setPeople(next)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [authorKeys])

  const names: Record<string, string | undefined> = {}
  for (const [pubkey, row] of Object.entries(kind0)) names[pubkey] = row.name
  const nostrName = (pubkey: string): string =>
    signerHeroLabel(pubkey, names[pubkey.toLowerCase()])

  const xUser = user ? xIdentityToAuthorDisplay(user) : undefined
  const xName = xUser?.name ?? accountId
  const connection = connectionFor(binding, signer)
  const status = connectionNote(connection, t)
  const own = signerHeroOwnControl({
    signer,
    viewerPubkey: props.viewerPubkey,
    pairs,
    yoursPubkey: binding?.yours?.pubkey,
  })
  const ownThis =
    pair?.own === true || binding?.yours?.pubkey.toLowerCase() === signer
  const active = pairs.find((row) => row.active)?.pubkey
  const hits = (
    query.trim()
      ? signerSearchHits({ query, pubkeys: known, names, external })
      : known
  ).filter((pubkey) => pubkey !== signer)

  const publish = async (next: string): Promise<void> => {
    if (!accountId) return
    setBusy(true)
    setError(null)
    try {
      await axRequest({
        type: 'PUBLISH_AVATAR_BIND',
        version: BACKGROUND_API_VERSION,
        twitterId: accountId,
        pubkey: next,
      })
      props.onChanged()
      await load()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setBusy(false)
    }
  }

  const pick = (pubkey: string): void => {
    setQuery('')
    props.onSelectSigner(pubkey)
  }

  const search = (
    <search className={styles.search}>
      <label className={styles.searchLabel} htmlFor={searchId}>
        {t('panel.binding.findSigner')}
      </label>
      <input
        id={searchId}
        name="signerQuery"
        type="search"
        className={styles.input}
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
          pick(only)
        }}
      />
      {hits.length > 0 ? (
        <ul className={`${styles.list} ${styles.hits}`}>
          {hits.map((pubkey) => (
            <li key={pubkey}>
              <button
                type="button"
                className={styles.row}
                onClick={() => pick(pubkey)}
              >
                <IdentityFace
                  network="nostr"
                  src={kind0[pubkey]?.picture}
                  name={nostrName(pubkey)}
                />
                <span className={styles.name}>{nostrName(pubkey)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : query.trim() ? (
        <SectionHint>{t('panel.binding.noSignerMatch')}</SectionHint>
      ) : null}
    </search>
  )

  return (
    <article className={styles.root} aria-label={t('panel.role.binding')}>
      <div className={styles.bar}>
        <SubjectHistory
          canGoBack
          canGoForward={props.canGoForward}
          onGoBack={props.onGoBack}
          onGoForward={props.onGoForward}
        />
        {props.demoMode ? (
          <p className={styles.demo} role="status">
            {t('panel.demoMode')}
          </p>
        ) : null}
      </div>
      <header className={styles.header}>
        <PanelKindBadge kind="binding" />
        <h2 className={styles.question}>{t('panel.role.bindingHint')}</h2>
      </header>

      <div className={styles.pair}>
        <button
          type="button"
          className={`${styles.side} ${styles.sideX}`}
          aria-label={`${t('panel.binding.openAvatar')}, ${xName}`}
          onClick={() => props.onOpenAvatar(subjectValue)}
        >
          <span className={styles.sideKind}>{t('panel.role.avatar')}</span>
          <IdentityFace network="x" src={xUser?.picture} name={xName} large />
          <span className={styles.sideName}>{xName}</span>
          {xUser?.handle ? (
            <span className={styles.sideId}>@{xUser.handle}</span>
          ) : null}
        </button>
        <span
          className={
            connection.state === 'verified' || connection.state === 'people'
              ? `${styles.link} ${styles.linkOn}`
              : styles.link
          }
          aria-hidden="true"
        >
          <IconLink size={20} />
        </span>
        {signer ? (
          <button
            type="button"
            className={`${styles.side} ${styles.sideNostr}`}
            aria-label={`${t('panel.binding.openSigner')}, ${nostrName(signer)}`}
            onClick={() => props.onOpenSigner(signer)}
          >
            <span className={styles.sideKind}>{t('panel.role.signer')}</span>
            <IdentityFace
              network="nostr"
              src={kind0[signer]?.picture}
              name={nostrName(signer)}
              large
            />
            <span className={styles.sideName}>{nostrName(signer)}</span>
            {names[signer] ? (
              <span className={styles.sideId}>
                {signerHeroLabel(signer, undefined)}
              </span>
            ) : null}
          </button>
        ) : (
          <div className={`${styles.side} ${styles.sideNostr} ${styles.sideEmpty}`}>
            <span className={styles.sideKind}>{t('panel.role.signer')}</span>
            <span className={styles.sideName}>
              {t('panel.connected.noNostr')}
            </span>
          </div>
        )}
      </div>

      {loading ? (
        <SectionHint>{t('panel.notesLoading')}</SectionHint>
      ) : (
        <div className={styles.verdict} role="status">
          {status ? <p className={styles.status}>{status}</p> : null}
          <p className={styles.explain}>{explain(connection.state)}</p>
          {connection.state === 'other' && active ? (
            <button
              type="button"
              className={styles.textButton}
              onClick={() => pick(active)}
            >
              {t('panel.binding.openCurrent')}
            </button>
          ) : null}
        </div>
      )}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      {signer && !loading ? (
        <div className={styles.actions}>
          <Button
            small
            variant={ownThis ? 'secondary' : undefined}
            disabled={busy || !accountId}
            onClick={() => void publish(ownThis ? '' : signer)}
          >
            {ownThis
              ? t(
                  own?.action === 'cancelAll'
                    ? 'panel.binding.cancelAll'
                    : 'panel.binding.cancel',
                )
              : t('panel.binding.bind')}
          </Button>
          {own?.action === 'hasBinding' ? (
            <button
              type="button"
              className={styles.textButton}
              onClick={() => pick(own.pubkey)}
            >
              {t('panel.binding.youHaveBinding')}
            </button>
          ) : null}
        </div>
      ) : null}

      {authors.length > 0 ? (
        <section>
          <h3 className={styles.heading}>{t('panel.binding.saidBy')}</h3>
          <ul className={styles.list}>
            {authors.map((author) => {
              const person = people[author] ?? people[author.toLowerCase()]
              const twitterId = person?.twitterId
              const name = person?.name ?? signerHeroLabel(author, undefined)
              const isViewer =
                author.toLowerCase() === props.viewerPubkey?.toLowerCase()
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
                    {isViewer ? (
                      <span className={styles.note}>
                        {t('panel.binding.yours')}
                      </span>
                    ) : null}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      {others.length > 0 ? (
        <section>
          <h3 className={styles.heading}>
            {t('panel.binding.otherCandidates')}
          </h3>
          <ul className={styles.list}>
            {others.map((row) => (
              <li key={row.pubkey}>
                <button
                  type="button"
                  className={styles.row}
                  onClick={() => pick(row.pubkey)}
                >
                  <IdentityFace
                    network="nostr"
                    src={kind0[row.pubkey.toLowerCase()]?.picture}
                    name={nostrName(row.pubkey)}
                  />
                  <span className={styles.name}>{nostrName(row.pubkey)}</span>
                  <span className={styles.note}>
                    {row.active
                      ? t('panel.binding.active')
                      : t('panel.binding.count', { count: row.count })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {signer ? (
        <details className={styles.more}>
          <summary>{t('panel.binding.pickSigner')}</summary>
          {search}
        </details>
      ) : (
        search
      )}
    </article>
  )
}
