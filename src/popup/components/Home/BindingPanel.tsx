import { useCallback, useEffect, useRef, useState } from 'react'
import { IconLink, IconMinusCircle, IconShieldCheck } from '@assets'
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
import BindingTabs from './BindingTabs'
import {
  connectionAnswer,
  connectionFor,
  pairAuthors,
  pairEvidence,
  type Connection,
} from './connection-state'
import { loadKind0ChromeBatch, type Kind0Chrome } from './kind0Chrome'
import NostrUserPicker from './NostrUserPicker'
import PanelFrame, { PanelBar } from './PanelFrame'
import { IdentityFace } from './PanelKind'
import {
  currentHeroPubkey,
  searchableSignerPubkeys,
  signerHeroLabel,
  signerHeroOwnControl,
} from './signer-hero'
import { xIdentityToAuthorDisplay } from './StatementScan'
import styles from './BindingPanel.module.css'

async function axRequest<T>(request: ExtensionRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(
    request,
  )) as ExtensionResponse<T>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

function explain(connection: Connection): string {
  const { state } = connection
  switch (state) {
    case 'verified':
      return t('panel.binding.explainVerified')
    case 'people':
      if (!connection.own) return t('panel.binding.explainPeople')
      return connection.count > 1
        ? t('panel.binding.explainOwnAndPeople')
        : t('panel.binding.explainOwn')
    case 'bio':
      return t('panel.binding.explainBio')
    case 'other':
      return t('panel.binding.explainOther')
    case 'removed':
      return t('panel.binding.explainRemoved')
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

function EvidenceLine(props: { ok: boolean; yes: string; no: string }) {
  return (
    <li className={props.ok ? styles.evidenceYes : styles.evidenceNo}>
      {props.ok ? (
        <IconShieldCheck size={16} aria-hidden="true" />
      ) : (
        <IconMinusCircle size={16} aria-hidden="true" />
      )}
      {props.ok ? props.yes : props.no}
    </li>
  )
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
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [binding, setBinding] = useState<BindingQueryResult | null>(null)
  const [kind0, setKind0] = useState<Record<string, Kind0Chrome>>({})
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const loadGen = useRef(0)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const subjectValue = props.subject.value
  const parsed = parseCanonicalTwitterSubject(subjectValue)
  const accountId = parsed?.type === 'account' ? parsed.twitterId : ''
  const { user } = useUser(accountId || undefined)

  const load = useCallback(async (): Promise<BindingQueryResult | null> => {
    const gen = ++loadGen.current
    try {
      const result = await axRequest<BindingQueryResult>({
        type: 'QUERY_BINDING',
        version: BACKGROUND_API_VERSION,
        subject: { type: 'i', value: subjectValue },
      })
      if (loadGen.current !== gen) return null
      setBinding(result)
      return result
    } catch (err: unknown) {
      if (loadGen.current !== gen) return null
      setBinding(null)
      setError(err instanceof Error ? err.message : t('common.error'))
      return null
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
  const pairs = binding?.pairs ?? []
  const pair = pairs.find((row) => row.pubkey.toLowerCase() === signer)
  const authors = pairAuthors(binding, signer)
  const others = pairs
    .filter((row) => row.pubkey.toLowerCase() !== signer)
    .map((row) => ({ ...row, authors: pairAuthors(binding, row.pubkey) }))

  const kind0Keys = [
    ...new Set([
      ...(signer ? [signer] : []),
      ...pairs.map((row) => row.pubkey.toLowerCase()),
    ]),
  ].join('\0')
  const requested = useRef(new Set<string>())
  useEffect(() => {
    const keys = kind0Keys
      .split('\0')
      .filter((key) => key && !requested.current.has(key))
    if (keys.length === 0) return
    for (const key of keys) requested.current.add(key)
    void loadKind0ChromeBatch(keys)
      .then((batch) => setKind0((current) => ({ ...current, ...batch })))
      .catch(() => undefined)
  }, [kind0Keys])

  const names: Record<string, string | undefined> = {}
  for (const [pubkey, row] of Object.entries(kind0)) names[pubkey] = row.name
  const nostrName = (pubkey: string): string =>
    signerHeroLabel(pubkey, names[pubkey.toLowerCase()])

  const xUser = user ? xIdentityToAuthorDisplay(user) : undefined
  const xName = xUser?.name ?? accountId
  const connection = connectionFor(binding, signer)
  const own = signerHeroOwnControl({
    signer,
    viewerPubkey: props.viewerPubkey,
    pairs,
    yoursPubkey: binding?.yours?.pubkey,
  })
  const ownThis =
    pair?.own === true || binding?.yours?.pubkey.toLowerCase() === signer
  const active = pairs.find((row) => row.active)?.pubkey
  const evidence = pairEvidence(binding, signer)
  const overruled = binding?.overruled === true
  // A pair both sides confirmed decides instead of an older statement of mine.
  const beaten = binding?.verified === true && !overruled
  const yours = binding?.yours?.pubkey.toLowerCase()
  const outdated =
    beaten && yours && yours !== binding.identityLink.toLowerCase()
      ? yours
      : undefined

  /** `follow` moves the panel to the pair that is in use afterwards. */
  const publish = async (
    statement: { pubkey: string; none?: boolean },
    follow = false,
  ): Promise<void> => {
    if (!accountId) return
    setBusy(true)
    setError(null)
    try {
      await axRequest({
        type: 'PUBLISH_AVATAR_BIND',
        version: BACKGROUND_API_VERSION,
        twitterId: accountId,
        ...statement,
      })
      props.onChanged()
      // The user went to somebody else in the meantime.
      if (!mounted.current) return
      const next = await load()
      if (follow && next && mounted.current) props.onSelectSigner(currentHeroPubkey(next) ?? '')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setBusy(false)
    }
  }
  const remove = (): void => void publish({ pubkey: '', none: true }, true)

  /** My own statement, when it changes what is used or is no longer used. */
  const ownNotice = ((): {
    text: string
    action?: { label: string; run: () => void }
  } | null => {
    if (binding?.none?.active) {
      return {
        text: t('panel.binding.explainRemoved'),
        action: {
          label: t('panel.binding.undoRemove'),
          run: () => void publish({ pubkey: '' }, true),
        },
      }
    }
    if (binding?.none) {
      return {
        text: t('panel.binding.removeOutdated'),
        action: { label: t('panel.binding.removeAgain'), run: remove },
      }
    }
    if (overruled && yours) {
      return {
        text: t('panel.binding.choiceOverrules', { name: nostrName(yours) }),
      }
    }
    if (outdated) {
      return {
        text: t('panel.binding.choiceOutdated', { name: nostrName(outdated) }),
        action: {
          label: t('panel.binding.useMyChoice'),
          run: () => void publish({ pubkey: outdated }, true),
        },
      }
    }
    return null
  })()
  const verdict =
    connection.state === 'other' && beaten
      ? t('panel.binding.explainOtherVerified')
      : explain(connection)
  const pickLabel = signer
    ? t('panel.binding.pickSigner')
    : t('panel.binding.chooseSigner')
  const confirmLabel = beaten && !evidence.bio
    ? t('panel.binding.bindInstead')
    : t('panel.binding.bind')

  return (
    <article className={styles.root} aria-label={t('panel.role.binding')}>
      <PanelFrame
        kind="binding"
        label={t('panel.role.bindingHint')}
        busy={loading}
        bar={
          <PanelBar
            history={{
              canGoBack: true,
              canGoForward: props.canGoForward,
              onGoBack: props.onGoBack,
              onGoForward: props.onGoForward,
            }}
            demoMode={props.demoMode}
          />
        }
        cardClassName={styles.card}
        answer={
          loading ? undefined : connectionAnswer(connection, t)
        }
      >
        <h2 className={styles.question}>{t('panel.role.bindingHint')}</h2>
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
                {t(
                  connection.state === 'removed'
                    ? 'panel.connected.noNostrChosen'
                    : 'panel.connected.noNostr',
                )}
              </span>
            </div>
          )}
        </div>
      </PanelFrame>

      {loading ? (
        <SectionHint>{t('panel.notesLoading')}</SectionHint>
      ) : connection.state === 'verified' ? (
        <div className={styles.verified} role="status">
          <IconShieldCheck size={28} aria-hidden="true" />
          <div className={styles.verdict}>
            <p className={styles.verifiedTitle}>
              {t('panel.binding.bothSides')}
            </p>
            <p className={styles.explain}>{verdict}</p>
          </div>
        </div>
      ) : (
        <div className={styles.verdict} role="status">
          {connection.state !== 'removed' ? (
            <p className={styles.explain}>{verdict}</p>
          ) : null}
          {connection.state === 'other' && active ? (
            <button
              type="button"
              className={styles.textButton}
              onClick={() => props.onSelectSigner(active)}
            >
              {t('panel.binding.openCurrent')}
            </button>
          ) : null}
        </div>
      )}
      {signer && !loading && connection.state !== 'verified' ? (
        <ul className={styles.evidence}>
          <EvidenceLine
            ok={evidence.bio}
            yes={t('panel.binding.evidenceBio')}
            no={t('panel.binding.evidenceNoBio')}
          />
          <EvidenceLine
            ok={evidence.claim}
            yes={t('panel.binding.evidenceClaim')}
            no={t('panel.binding.evidenceNoClaim')}
          />
        </ul>
      ) : null}
      {ownNotice && !loading ? (
        <div className={styles.notice}>
          <p className={styles.explain}>{ownNotice.text}</p>
          {ownNotice.action ? (
            <button
              type="button"
              className={styles.textButton}
              disabled={busy || !accountId}
              onClick={ownNotice.action.run}
            >
              {ownNotice.action.label}
            </button>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      {!loading ? (
        <div className={styles.actions}>
          {signer ? (
            <Button
              small
              type="button"
              variant={
                ownThis || connection.state === 'verified'
                  ? 'secondary'
                  : undefined
              }
              disabled={busy || !accountId}
              onClick={() => void publish({ pubkey: ownThis ? '' : signer })}
            >
              {ownThis
                ? t(
                    own?.action === 'cancelAll'
                      ? 'panel.binding.cancelAll'
                      : 'panel.binding.cancel',
                  )
                : confirmLabel}
            </Button>
          ) : null}
          <Button
            small
            type="button"
            variant={signer ? 'secondary' : undefined}
            aria-haspopup="dialog"
            disabled={busy}
            onClick={() => setPicking(true)}
          >
            {pickLabel}
          </Button>
          {!binding?.none && (binding?.identityLink || pairs.length > 0) ? (
            <button
              type="button"
              className={`${styles.textButton} ${styles.remove}`}
              title={t('panel.binding.removeHint')}
              disabled={busy || !accountId}
              onClick={remove}
            >
              {t('panel.binding.remove')}
            </button>
          ) : null}
        </div>
      ) : null}

      {!loading ? (
        <BindingTabs
          key={`${subjectValue} ${signer}`}
          signer={signer}
          authors={authors}
          others={others}
          viewerPubkey={props.viewerPubkey}
          kind0={kind0}
          onOpenAvatar={props.onOpenAvatar}
          onOpenSigner={props.onOpenSigner}
          onShowPair={props.onSelectSigner}
        />
      ) : null}

      {picking ? (
        <NostrUserPicker
          title={pickLabel}
          suggested={searchableSignerPubkeys(binding)}
          exclude={signer}
          onPick={props.onSelectSigner}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </article>
  )
}
