import { useCallback, useEffect, useState } from 'react'
import { IconUser, IconUsers } from '@assets'
import Avatar from '@components/Avatar/Avatar'
import Button from '@components/Button/Button'
import Card from '@components/Card/Card'
import { SectionHint, SectionLabel } from '@components/SectionLabel/SectionLabel'
import { t } from '@lib/i18n.js'
import { getInitial } from '@shared/format/text.ts'
import type { BindingPair, BindingQueryResult } from '../../../graph'
import { npubFromPubkey } from '../../../identity/x-identity-row'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
  type SerializableTrustSubject,
} from '../../../shared/contracts'
import { parseCanonicalTwitterSubject } from '../../../shared/x-identity'
import { kind0ChromeFromMetadata, type Kind0Chrome } from './kind0Chrome'
import { authorTitle } from './StatementScan'
import scan from './StatementScan.module.css'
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

function chromeFor(
  map: Record<string, Kind0Chrome>,
  pubkey: string,
): Kind0Chrome | undefined {
  return map[pubkey] ?? map[pubkey.toLowerCase()]
}

function BindingPairRow(props: {
  pair: BindingPair
  chrome: Kind0Chrome | undefined
  onSelect: (pubkey: string) => void
}) {
  const name = props.chrome?.name?.trim()
  const title = authorTitle(props.pair.pubkey, name)
  return (
    <li className={scan.item}>
      <div className={scan.userBlock}>
        <button
          type="button"
          className={scan.userButton}
          onClick={() => props.onSelect(props.pair.pubkey)}
        >
          <div className={scan.row}>
            <div className={scan.photo}>
              <Avatar
                src={props.chrome?.picture}
                fallback={getInitial(title)}
                imgClassName={scan.avatar}
                fallbackClassName={scan.avatarFallback}
              />
            </div>
            <div className={scan.body}>
              <div className={scan.itemTop}>
                <span
                  className={name ? scan.author : scan.authorFallback}
                  title={name ? title : props.pair.pubkey}
                >
                  <span className={scan.authorTitle}>{title}</span>
                </span>
                {props.pair.active ? (
                  <span className={scan.ownBadge}>{t('panel.binding.active')}</span>
                ) : null}
              </div>
              <span className={scan.polarity}>
                {t('panel.binding.count', { count: props.pair.count })}
              </span>
            </div>
          </div>
        </button>
      </div>
    </li>
  )
}

export default function BindingPanel(props: {
  subject: SerializableTrustSubject
  signer: string
  operatorPubkey?: string
  operatorTwitterId?: string | null
  onOpenSigner: (pubkey: string) => void
  onSelectSigner: (pubkey: string) => void
  onChanged: () => void
}) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [binding, setBinding] = useState<BindingQueryResult | null>(null)
  const [kind0, setKind0] = useState<Record<string, Kind0Chrome>>({})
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
    } catch (err: unknown) {
      setBinding(null)
      setError(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setLoading(false)
    }
  }, [props.subject])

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

  const nameFor = (pubkey: string): string =>
    chromeFor(kind0, pubkey)?.name || npubOrHex(pubkey)

  useEffect(() => {
    const keys = [
      ...(binding?.networkSigners ?? []),
      ...(binding?.pairs ?? []).flatMap((row) => [row.pubkey, ...row.authors]),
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
        const next: Record<string, Kind0Chrome> = {}
        for (const pubkey of unique) {
          const row = kind0ChromeFromMetadata(
            metadata[pubkey] ?? metadata[pubkey.toLowerCase()],
          )
          if (row.name || row.picture) next[pubkey] = row
        }
        setKind0(next)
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
      <Card>
        {loading ? <SectionHint>{t('panel.notesLoading')}</SectionHint> : null}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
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
      <div
        className={scan.directionRow}
        role="group"
        aria-label={t('panel.binding.bindings')}
      >
        <Button
          small
          variant="secondary"
          className={
            tab === 'yours'
              ? `${scan.directionBtn} ${scan.directionPressed}`
              : scan.directionBtn
          }
          aria-pressed={tab === 'yours'}
          onClick={() => setTab('yours')}
        >
          <IconUser size={16} aria-hidden="true" />
          {t('panel.binding.yours')}
        </Button>
        <Button
          small
          variant="secondary"
          className={
            tab === 'others'
              ? `${scan.directionBtn} ${scan.directionPressed}`
              : scan.directionBtn
          }
          aria-pressed={tab === 'others'}
          onClick={() => setTab('others')}
        >
          <IconUsers size={16} aria-hidden="true" />
          {t('panel.binding.others')}
        </Button>
      </div>
      <Card>
        {(tab === 'yours' ? yoursRows : otherRows).length === 0 ? (
          <SectionHint>{t('panel.binding.empty')}</SectionHint>
        ) : (
          <ul className={scan.list}>
            {(tab === 'yours' ? yoursRows : otherRows).map((row) => (
              <BindingPairRow
                key={row.pubkey}
                pair={row}
                chrome={chromeFor(kind0, row.pubkey)}
                onSelect={props.onSelectSigner}
              />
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
