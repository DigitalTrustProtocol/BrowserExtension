import { useCallback, useEffect, useState } from 'react'
import Button from '@components/Button/Button'
import Card from '@components/Card/Card'
import { SectionHint, SectionLabel } from '@components/SectionLabel/SectionLabel'
import { t } from '@lib/i18n.js'
import type { BindingPair, BindingQueryResult } from '../../../graph'
import { npubFromPubkey } from '../../../identity/x-identity-row'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
  type SerializableTrustSubject,
  type XIdentityDisplay,
} from '../../../shared/contracts'
import { parseCanonicalTwitterSubject } from '../../../shared/x-identity'
import { loadKind0Chrome, type Kind0Chrome } from './kind0Chrome'
import styles from './SubjectNotes.module.css'

async function axRequest<T>(request: ExtensionRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(
    request,
  )) as ExtensionResponse<T>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

function npubOrHex(pubkey: string): string {
  return npubFromPubkey(pubkey) ?? pubkey
}

export default function BindingPanel(props: {
  subject: SerializableTrustSubject
  signer: string
  operatorPubkey?: string
  operatorTwitterId?: string | null
  onClose: () => void
  onOpenSigner: (pubkey: string) => void
  onOpenAvatar: (avatar: string) => void
  onSelectSigner: (pubkey: string) => void
  onChanged: () => void
}) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [binding, setBinding] = useState<BindingQueryResult | null>(null)
  const [signerChrome, setSignerChrome] = useState<Kind0Chrome>({})
  const [avatar, setAvatar] = useState<XIdentityDisplay | undefined>(undefined)
  const [names, setNames] = useState<Record<string, string>>({})
  const [tab, setTab] = useState<'yours' | 'others'>('others')
  const [picker, setPicker] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await axRequest<BindingQueryResult>({
        type: 'QUERY_BINDING',
        version: BACKGROUND_API_VERSION,
        subject: props.subject,
      })
      setBinding(result)
      const chrome = await loadKind0Chrome(props.signer).catch(
        (): Kind0Chrome => ({}),
      )
      setSignerChrome(chrome)
      const parsed = parseCanonicalTwitterSubject(props.subject.value)
      if (parsed?.type === 'account') {
        const displays = await axRequest<Record<string, XIdentityDisplay>>({
          type: 'GET_X_IDENTITY_DISPLAYS',
          version: BACKGROUND_API_VERSION,
          twitterIds: [parsed.twitterId],
        }).catch((): Record<string, XIdentityDisplay> => ({}))
        setAvatar(displays[parsed.twitterId])
      }
    } catch (err: unknown) {
      setBinding(null)
      setError(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setLoading(false)
    }
  }, [props.signer, props.subject])

  useEffect(() => {
    void load()
  }, [load])

  const pairs = binding?.pairs ?? []
  const pair = pairs.find(
    (row) => row.pubkey.toLowerCase() === props.signer.toLowerCase(),
  )
  const active = pairs.find((row) => row.active)
  const yours = binding?.yours
  const ownThis =
    pair?.own === true ||
    yours?.pubkey.toLowerCase() === props.signer.toLowerCase()
  const parsed = parseCanonicalTwitterSubject(props.subject.value)
  const accountId = parsed?.type === 'account' ? parsed.twitterId : ''
  const avatarName =
    avatar?.displayName?.trim() ||
    (avatar?.handle ? `@${avatar.handle.replace(/^@+/u, '')}` : accountId)
  const signerName = signerChrome.name || npubOrHex(props.signer)

  const publish = async (next: string): Promise<void> => {
    if (!accountId) return
    setBusy(true)
    setError(null)
    try {
      await axRequest({
        type: 'PUBLISH_AVATAR_BIND',
        version: BACKGROUND_API_VERSION,
        twitterId: accountId,
        pubkey: next.trim().toLowerCase(),
      })
      props.onChanged()
      await load()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setBusy(false)
    }
  }

  const nameFor = (pubkey: string): string => names[pubkey] || npubOrHex(pubkey)

  useEffect(() => {
    const keys = [
      ...(binding?.networkSigners ?? []),
      ...pairs.flatMap((row) => [row.pubkey, ...row.authors]),
    ]
    const unique = [...new Set(keys.map((key) => key.toLowerCase()))]
    if (unique.length === 0) return
    let cancelled = false
    void axRequest<Record<string, Record<string, unknown> | null>>({
      type: 'GET_KIND0_PROFILES',
      version: BACKGROUND_API_VERSION,
      pubkeys: unique.slice(0, 50),
    })
      .then((metadata) => {
        if (cancelled) return
        const next: Record<string, string> = {}
        for (const pubkey of unique) {
          const row = metadata[pubkey] ?? metadata[pubkey.toLowerCase()]
          const name =
            row && typeof row.display_name === 'string'
              ? row.display_name
              : row && typeof row.name === 'string'
                ? row.name
                : ''
          if (name.trim()) next[pubkey] = name.trim()
        }
        setNames(next)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [binding])

  const yoursRows = pairs.filter((row) => row.own)
  const otherRows = pairs.filter((row) => !row.own)

  return (
    <div className={styles.list}>
      <Button small variant="secondary" onClick={props.onClose}>
        {t('panel.subjectHeader.historyBack')}
      </Button>
      <Card>
        <SectionLabel>{t('panel.binding.title')}</SectionLabel>
        {loading ? <SectionHint>{t('panel.notesLoading')}</SectionHint> : null}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <button
          type="button"
          className={styles.rowButton}
          onClick={() => props.onOpenAvatar(props.subject.value)}
        >
          <span>{avatarName}</span>
        </button>
        <button
          type="button"
          className={styles.rowButton}
          onClick={() => props.onOpenSigner(props.signer)}
        >
          <span>{signerName}</span>
          <span className={styles.muted}>
            {pair?.active
              ? t('panel.binding.active')
              : t('panel.binding.count', { count: pair?.count ?? 0 })}
          </span>
        </button>
        {pair?.authors.map((author) => (
          <button
            key={author}
            type="button"
            className={styles.rowButton}
            onClick={() => props.onOpenSigner(author)}
          >
            <span>{nameFor(author)}</span>
          </button>
        ))}
        <div className={styles.actions}>
          <Button
            small
            disabled={busy || !accountId}
            onClick={() => void publish(ownThis ? '' : props.signer)}
          >
            {ownThis ? t('panel.binding.cancel') : t('panel.binding.bind')}
          </Button>
          <Button
            small
            variant="secondary"
            disabled={busy}
            onClick={() => setPicker(true)}
          >
            {t('panel.binding.pickSigner')}
          </Button>
        </div>
        {active && active.pubkey.toLowerCase() !== props.signer.toLowerCase() ? (
          <button
            type="button"
            className={styles.rowButton}
            onClick={() => props.onSelectSigner(active.pubkey)}
          >
            {t('panel.binding.openCurrent')}
          </button>
        ) : null}
      </Card>
      <div className={styles.actions}>
        <Button
          small
          variant={tab === 'yours' ? 'primary' : 'secondary'}
          onClick={() => setTab('yours')}
        >
          {t('panel.binding.yours')}
        </Button>
        <Button
          small
          variant={tab === 'others' ? 'primary' : 'secondary'}
          onClick={() => setTab('others')}
        >
          {t('panel.binding.others')}
        </Button>
      </div>
      <Card>
        {(tab === 'yours' ? yoursRows : otherRows).length === 0 ? (
          <SectionHint>{t('panel.binding.empty')}</SectionHint>
        ) : (
          <ul className={styles.rows}>
            {(tab === 'yours' ? yoursRows : otherRows).map((row: BindingPair) => (
              <li key={row.pubkey}>
                <button
                  type="button"
                  className={styles.rowButton}
                  onClick={() => props.onSelectSigner(row.pubkey)}
                >
                  <span>{nameFor(row.pubkey)}</span>
                  <span className={styles.muted}>
                    {t('panel.binding.count', { count: row.count })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {picker ? (
        <Card>
          <SectionLabel>{t('panel.binding.pickSigner')}</SectionLabel>
          <ul className={styles.rows}>
            {(binding?.networkSigners ?? []).map((pubkey) => (
              <li key={pubkey}>
                <button
                  type="button"
                  className={styles.rowButton}
                  onClick={() => {
                    setPicker(false)
                    props.onSelectSigner(pubkey)
                  }}
                >
                  {nameFor(pubkey)}
                </button>
              </li>
            ))}
          </ul>
          <Button small variant="secondary" onClick={() => setPicker(false)}>
            {t('panel.binding.cancel')}
          </Button>
        </Card>
      ) : null}
    </div>
  )
}
