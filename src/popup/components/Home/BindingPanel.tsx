import { useCallback, useEffect, useState } from 'react'
import Button from '@components/Button/Button'
import Card from '@components/Card/Card'
import { SectionHint, SectionLabel } from '@components/SectionLabel/SectionLabel'
import { t } from '@lib/i18n.js'
import type { BindingQueryResult } from '../../../graph'
import { npubFromPubkey } from '../../../identity/x-identity-row'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
  type SerializableTrustSubject,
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
  /** Vault pubkey. Default bind target on the operator's own avatar. */
  operatorPubkey?: string
  operatorTwitterId?: string | null
  onClose: () => void
  onOpenSigner: (pubkey: string) => void
  onChanged: () => void
}) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [binding, setBinding] = useState<BindingQueryResult | null>(null)
  const [signerName, setSignerName] = useState<string | undefined>(undefined)
  const [pubkey, setPubkey] = useState('')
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
      const named = result.identityLink || result.resolvedSigner
      if (named) {
        const chrome = await loadKind0Chrome(named).catch(
          (): Kind0Chrome => ({}),
        )
        setSignerName(chrome.name)
      } else {
        setSignerName(undefined)
      }
      const parsed = parseCanonicalTwitterSubject(props.subject.value)
      const ownAvatar =
        parsed?.type === 'account' &&
        props.operatorTwitterId &&
        parsed.twitterId === props.operatorTwitterId
      const initial =
        result.yours?.pubkey ||
        (ownAvatar ? props.operatorPubkey : '') ||
        ''
      setPubkey(initial)
    } catch (err: unknown) {
      setBinding(null)
      setError(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setLoading(false)
    }
  }, [props.operatorPubkey, props.operatorTwitterId, props.subject])

  useEffect(() => {
    void load()
  }, [load])

  const twitterId = parseCanonicalTwitterSubject(props.subject.value)
  const accountId = twitterId?.type === 'account' ? twitterId.twitterId : ''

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

  const statusSigner = binding?.identityLink || binding?.resolvedSigner
  const contested =
    binding !== null &&
    binding.identityLink.length === 0 &&
    !binding.resolvedSigner &&
    (binding.tally?.length ?? 0) > 0
  const noOwner =
    binding !== null &&
    binding.identityLink.length === 0 &&
    !binding.resolvedSigner &&
    (binding.tally?.length ?? 0) === 0

  let status = t('panel.binding.noOwner')
  if (binding?.verified && statusSigner) status = t('panel.binding.verified')
  else if (statusSigner) status = t('panel.binding.winner')
  else if (contested) status = t('panel.binding.contested')
  else if (noOwner) status = t('panel.binding.noOwner')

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
        {binding && !loading ? (
          <>
            <p className={styles.role}>{status}</p>
            {statusSigner ? (
              <button
                type="button"
                className={styles.rowButton}
                onClick={() => props.onOpenSigner(statusSigner)}
              >
                <span>{signerName || npubOrHex(statusSigner)}</span>
                <span className={styles.muted}>{npubOrHex(statusSigner)}</span>
              </button>
            ) : null}
          </>
        ) : null}
      </Card>
      {binding ? (
        <Card>
          <SectionLabel>{t('panel.binding.yours')}</SectionLabel>
          {binding.yours ? (
            <SectionHint>{npubOrHex(binding.yours.pubkey)}</SectionHint>
          ) : (
            <SectionHint>{t('panel.binding.empty')}</SectionHint>
          )}
          <label className={styles.field}>
            <span className={styles.muted}>{t('panel.binding.pubkey')}</span>
            <input
              className={styles.input}
              value={pubkey}
              spellCheck={false}
              onChange={(event) => setPubkey(event.target.value)}
            />
          </label>
          <div className={styles.actions}>
            <Button
              small
              disabled={busy || pubkey.trim().length === 0}
              onClick={() => void publish(pubkey)}
            >
              {binding.yours
                ? t('panel.binding.replace')
                : t('panel.binding.publish')}
            </Button>
            {binding.yours ? (
              <Button
                small
                variant="secondary"
                disabled={busy}
                onClick={() => void publish('')}
              >
                {t('panel.binding.clear')}
              </Button>
            ) : null}
          </div>
        </Card>
      ) : null}
      {binding?.others && binding.others.length > 0 ? (
        <Card>
          <SectionLabel>{t('panel.binding.others')}</SectionLabel>
          <ul className={styles.rows}>
            {binding.others.map((row) => (
              <li key={`${row.author}:${row.pubkey}`}>
                <button
                  type="button"
                  className={styles.rowButton}
                  onClick={() => props.onOpenSigner(row.author)}
                >
                  <span>{npubOrHex(row.author)}</span>
                  <span className={styles.muted}>
                    {npubOrHex(row.pubkey)}
                    {row.selfBind ? ` · ${t('panel.binding.selfBind')}` : ''}
                    {` · ${t('panel.binding.count', { count: row.count })}`}
                  </span>
                </button>
                <Button
                  small
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void publish(row.pubkey)}
                >
                  {t('panel.binding.accept')}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  )
}
