import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  BACKGROUND_API_VERSION,
  type ExtensionResponse,
  type XIdentitiesState,
  type XIdentityListRow,
  type XIdentitySortDir,
  type XIdentitySortField,
} from '../../shared/contracts'
import { npubFromPubkey } from '../../identity/x-identity-row'
import { subscribeStateTopic } from '../../shared/state-topics'
import { buildXProfileIconUrl } from '../../shared/x-profile-display'
import XUserBadges from '@components/XUserBadges/XUserBadges'
import { IconNostrProfile } from '@assets'
import Avatar from '@components/Avatar/Avatar'
import Button from '@components/Button/Button'
import Card from '@components/Card/Card'
import { SectionLabel } from '@components/SectionLabel/SectionLabel'
import { downloadJson } from '../download-json'
import { openSidePanel } from '../graph/graph-rpc'
import styles from '../CockpitApp.module.css'

const PAGE_SIZE = 50

const SORT_COLUMNS: Array<{
  id: XIdentitySortField
  label: string
}> = [
  { id: 'username', label: 'Username' },
  { id: 'twitterId', label: 'X ID' },
  { id: 'identityLink', label: 'Bio link' },
  { id: 'npub', label: 'npub' },
  { id: 'lastSeen', label: 'Last seen' },
  { id: 'updatedAt', label: 'Updated' },
]

async function loadIdentities(options: {
  query: string
  offset: number
  sortBy: XIdentitySortField
  sortDir: XIdentitySortDir
}): Promise<XIdentitiesState> {
  const response = (await chrome.runtime.sendMessage({
    type: 'GET_X_IDENTITIES',
    version: BACKGROUND_API_VERSION,
    query: options.query,
    offset: options.offset,
    limit: PAGE_SIZE,
    sortBy: options.sortBy,
    sortDir: options.sortDir,
  })) as ExtensionResponse<XIdentitiesState>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

async function loadAllIdentities(options: {
  query: string
  sortBy: XIdentitySortField
  sortDir: XIdentitySortDir
}): Promise<XIdentityListRow[]> {
  const response = (await chrome.runtime.sendMessage({
    type: 'GET_X_IDENTITIES',
    version: BACKGROUND_API_VERSION,
    query: options.query,
    sortBy: options.sortBy,
    sortDir: options.sortDir,
    exportAll: true,
  })) as ExtensionResponse<XIdentitiesState>
  if (!response.ok) throw new Error(response.error)
  return response.data.identities
}

function primaryHandle(row: XIdentityListRow): string {
  return row.handle ? `@${row.handle}` : '—'
}

function primaryLabel(row: XIdentityListRow): string {
  const name = row.displayName?.trim()
  if (name) return name
  return primaryHandle(row)
}

function rowAvatarUrl(row: XIdentityListRow): string | undefined {
  return row.iconPath ? buildXProfileIconUrl(row.iconPath) : undefined
}

function primaryNpub(row: XIdentityListRow): string | undefined {
  return npubFromPubkey(row.identityLink)
}

function formatRowValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '—'
  if (Array.isArray(value)) return value.length ? value.join(', ') : '—'
  if (typeof value === 'number' && Number.isFinite(value) && value > 1e11) {
    return new Date(value).toLocaleString()
  }
  return String(value)
}

const RAW_ROW_FIELDS: Array<keyof XIdentityListRow> = [
  'twitterId',
  'handle',
  'displayName',
  'iconPath',
  'bannerPath',
  'identityLink',
  'identityLinkAt',
  'createdAt',
  'updatedAt',
  'lastSeen',
]

function defaultSortDir(field: XIdentitySortField): XIdentitySortDir {
  return field === 'updatedAt' || field === 'lastSeen' ? 'desc' : 'asc'
}

function sortMarker(
  field: XIdentitySortField,
  sortBy: XIdentitySortField,
  sortDir: XIdentitySortDir,
): string {
  if (field !== sortBy) return ''
  return sortDir === 'asc' ? ' ↑' : ' ↓'
}

function popoverStyle(anchor: DOMRect): CSSProperties {
  const width = Math.min(420, window.innerWidth - 24)
  const maxHeight = Math.min(360, window.innerHeight - 24)
  let left = anchor.left
  let top = anchor.bottom + 8
  if (left + width > window.innerWidth - 12) {
    left = Math.max(12, window.innerWidth - width - 12)
  }
  if (top + Math.min(240, maxHeight) > window.innerHeight - 12) {
    top = Math.max(12, anchor.top - 8 - Math.min(240, maxHeight))
  }
  return {
    position: 'fixed',
    left,
    top,
    width,
    maxHeight,
  }
}

interface UsersPageProps {
  refreshToken: number
  onOpenUserEvents?: (row: XIdentityListRow) => void
}

export default function UsersPage({
  refreshToken,
  onOpenUserEvents,
}: UsersPageProps) {
  const [filterInput, setFilterInput] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const [sortBy, setSortBy] = useState<XIdentitySortField>('username')
  const [sortDir, setSortDir] = useState<XIdentitySortDir>('asc')
  const [data, setData] = useState<XIdentitiesState>()
  const [activeTwitterId, setActiveTwitterId] = useState<string>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(true)
  const [downloading, setDownloading] = useState(false)
  const [hoverRow, setHoverRow] = useState<XIdentityListRow>()
  const [hoverAnchor, setHoverAnchor] = useState<DOMRect>()
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  )

  /** A slow answer must not replace what was asked for later. */
  const newest = useRef(0)
  const refresh = useCallback(async () => {
    const turn = ++newest.current
    setBusy(true)
    setError(undefined)
    try {
      const activeResponse = (await chrome.runtime.sendMessage({
        type: 'GET_ACTIVE_X_ACCOUNT',
        version: BACKGROUND_API_VERSION,
      })) as ExtensionResponse<{ twitterId?: string } | undefined>
      if (activeResponse.ok) {
        setActiveTwitterId(activeResponse.data?.twitterId)
      }
      const next = await loadIdentities({
        query: appliedQuery,
        offset,
        sortBy,
        sortDir,
      })
      if (turn === newest.current) setData(next)
    } catch (err) {
      if (turn !== newest.current) return
      setError(err instanceof Error ? err.message : 'Failed to load users')
    } finally {
      if (turn === newest.current) setBusy(false)
    }
  }, [appliedQuery, offset, sortBy, sortDir])

  useEffect(() => {
    void refresh()
  }, [refresh, refreshToken])

  useEffect(() => {
    return subscribeStateTopic('identity', () => {
      void refresh()
    })
  }, [refresh])

  useEffect(() => {
    setHoverRow(undefined)
    setHoverAnchor(undefined)
  }, [appliedQuery, offset, sortBy, sortDir, refreshToken])

  useEffect(() => {
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current)
    }
  }, [])

  const showRawRecord = (
    row: XIdentityListRow,
    target: EventTarget | null,
  ) => {
    if (!(target instanceof HTMLElement)) return
    if (hideTimer.current) clearTimeout(hideTimer.current)
    setHoverRow(row)
    setHoverAnchor(target.getBoundingClientRect())
  }

  const hideRawRecord = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => {
      setHoverRow(undefined)
      setHoverAnchor(undefined)
    }, 120)
  }

  const keepRawRecord = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current)
  }
  const download = async () => {
    if (downloading) return
    setDownloading(true)
    setError(undefined)
    try {
      const identities = await loadAllIdentities({
        query: appliedQuery,
        sortBy,
        sortDir,
      })
      downloadJson('x-identities.json', identities)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download users')
    } finally {
      setDownloading(false)
    }
  }

  const applyFilter = () => {
    const next = filterInput.trim()
    setOffset(0)
    setAppliedQuery(next)
  }

  const toggleSort = (field: XIdentitySortField) => {
    setOffset(0)
    if (field === sortBy) {
      setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'))
      return
    }
    setSortBy(field)
    setSortDir(defaultSortDir(field))
  }

  const total = data?.total ?? 0
  const pageStart = total === 0 ? 0 : offset + 1
  const pageEnd = Math.min(offset + PAGE_SIZE, total)
  const canPrev = offset > 0
  const canNext = offset + PAGE_SIZE < total

  return (
    <>
      {error ? <p className={styles.error}>{error}</p> : null}

      <section className={styles.section}>
        <SectionLabel>Filter</SectionLabel>
        <Card className={styles.panel}>
          <div className={styles.filterRow}>
            <input
              type="search"
              className={styles.filterInput}
              placeholder="Filter by handle, twitter id, npub, pubkey…"
              value={filterInput}
              onChange={(event) => setFilterInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') applyFilter()
              }}
              aria-label="Filter users"
            />
            <Button small variant="secondary" onClick={applyFilter}>
              Filter
            </Button>
          </div>
        </Card>
      </section>

      <section className={styles.section}>
        <SectionLabel>X identities</SectionLabel>
        <div className={styles.summaryRow}>
          <div className={styles.statGrid}>
            <div className={styles.statCard}>
              <span className={styles.statValue}>{total}</span>
              <span className={styles.statLabel}>
                {appliedQuery ? 'Matching' : 'Stored'}
              </span>
            </div>
            <div className={styles.statCard}>
              <span className={styles.statValue}>
                {total === 0 ? '—' : `${pageStart}–${pageEnd}`}
              </span>
              <span className={styles.statLabel}>Showing</span>
            </div>
          </div>
          <div className={styles.summaryDownload}>
            <Button
              small
              variant="secondary"
              disabled={downloading}
              onClick={() => void download()}
            >
              {downloading ? 'Downloading…' : 'Download'}
            </Button>
          </div>
        </div>

        <Card className={styles.panel}>
          {!data && busy ? (
            <p className={styles.muted}>Loading users…</p>
          ) : null}

          {data && data.identities.length === 0 ? (
            <p className={styles.muted}>
              {appliedQuery
                ? 'No identities match this filter.'
                : 'No X identities stored yet.'}
            </p>
          ) : null}

          {data && data.identities.length > 0 ? (
            <div className={styles.userTable} role="table" aria-label="X identities">
              <div className={styles.userTableHead} role="row">
                {SORT_COLUMNS.map((column) => {
                  const active = column.id === sortBy
                  return (
                    <button
                      key={column.id}
                      type="button"
                      role="columnheader"
                      className={`${styles.userSortHeader} ${active ? styles.userSortHeaderActive : ''}`}
                      aria-sort={
                        active
                          ? sortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                      onClick={() => toggleSort(column.id)}
                    >
                      {column.label}
                      {sortMarker(column.id, sortBy, sortDir)}
                    </button>
                  )
                })}
              </div>
              {data.identities.map((row) => {
                const npub = primaryNpub(row)
                const isMe = Boolean(
                  activeTwitterId && row.twitterId === activeTwitterId,
                )
                const avatarUrl = rowAvatarUrl(row)
                return (
                  <div
                    key={row.twitterId}
                    className={`${styles.userTableRow}${isMe ? ` ${styles.userTableRowMe}` : ''}`}
                    role="row"
                  >
                    <div className={styles.userCell} role="cell">
                      <button
                        type="button"
                        className={styles.userIdentity}
                        onClick={() => onOpenUserEvents?.(row)}
                        onMouseEnter={(event) =>
                          showRawRecord(row, event.currentTarget)
                        }
                        onMouseLeave={hideRawRecord}
                        onFocus={(event) =>
                          showRawRecord(row, event.currentTarget)
                        }
                        onBlur={hideRawRecord}
                      >
                        {avatarUrl ? (
                          <img
                            className={styles.userAvatar}
                            src={avatarUrl}
                            alt=""
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <span className={styles.userAvatarFallback} aria-hidden>
                            {primaryLabel(row).charAt(0).toUpperCase()}
                          </span>
                        )}
                        <span className={styles.userIdentityText}>
                          <span className={styles.userDisplayName}>
                            {primaryLabel(row)}
                            <XUserBadges
                              size={14}
                              {...(row.verifiedType
                                ? { verifiedType: row.verifiedType }
                                : {})}
                              {...(row.affiliationBadgePath
                                ? {
                                    affiliationBadgePath: row.affiliationBadgePath,
                                  }
                                : {})}
                              {...(row.affiliationLabel
                                ? { affiliationLabel: row.affiliationLabel }
                                : {})}
                            />
                            {isMe ? (
                              <span className={styles.userMeBadge}>Me</span>
                            ) : null}
                          </span>
                          {row.displayName?.trim() && row.handle ? (
                            <span className={styles.userHandleSub}>
                              {primaryHandle(row)}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </div>
                    <div className={`${styles.userCell} ${styles.mono}`} role="cell">
                      {row.twitterId}
                    </div>
                    <div className={styles.userCell} role="cell">
                      <span
                        className={styles.proofBadge}
                        title={
                          row.identityLinkAt !== undefined
                            ? `identityLinkAt: ${new Date(row.identityLinkAt).toLocaleString()}`
                            : undefined
                        }
                      >
                        {row.identityLink ? 'bio' : '—'}
                      </span>
                    </div>
                    <div
                      className={`${styles.userCell} ${styles.mono}`}
                      role="cell"
                      title={npub}
                    >
                      {npub ?? (
                        <span className={styles.mutedInline}>—</span>
                      )}
                    </div>
                    <div className={`${styles.userCell} ${styles.mutedInline}`} role="cell">
                      {new Date(row.lastSeen).toLocaleString()}
                    </div>
                    <div className={`${styles.userCell} ${styles.mutedInline}`} role="cell">
                      {new Date(row.updatedAt).toLocaleString()}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : null}

          {data && total > 0 ? (
            <div className={styles.pager}>
              <p className={styles.muted}>
                Page {Math.floor(offset / PAGE_SIZE) + 1} of{' '}
                {Math.max(1, Math.ceil(total / PAGE_SIZE))}
              </p>
              <div className={styles.pagerActions}>
                <Button
                  small
                  variant="secondary"
                  disabled={!canPrev || busy}
                  onClick={() => setOffset((value) => Math.max(0, value - PAGE_SIZE))}
                >
                  Previous
                </Button>
                <Button
                  small
                  variant="secondary"
                  disabled={!canNext || busy}
                  onClick={() => setOffset((value) => value + PAGE_SIZE)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </Card>
      </section>

      {data?.signers && data.signers.length > 0 ? (
        <section className={styles.section}>
          <SectionLabel>Nostr users</SectionLabel>
          <Card className={styles.panel}>
            <div className={styles.userTable} role="table" aria-label="Nostr users">
              {data.signers.map((row) => {
                const npub = npubFromPubkey(row.pubkey)
                const name = row.name?.trim() || 'Nostr user'
                return (
                  <div key={row.pubkey} className={styles.userTableRow} role="row">
                    <div className={styles.userCell} role="cell">
                      <button
                        type="button"
                        className={`${styles.userIdentity} ${styles.userOpens}`}
                        title="Open the Nostr user panel"
                        onClick={() =>
                          void openSidePanel({
                            subject: { type: 'p', value: row.pubkey },
                          }).catch(() => undefined)
                        }
                      >
                        <span className={styles.nostrPhoto}>
                          <Avatar
                            key={row.picture ?? ''}
                            src={row.picture}
                            fallback={<IconNostrProfile />}
                          />
                        </span>
                        <span className={styles.userIdentityText}>
                          <span className={styles.userDisplayName}>{name}</span>
                          <span className={styles.userHandleSub}>Nostr user</span>
                        </span>
                      </button>
                    </div>
                    <div className={styles.userCell} role="cell">
                      —
                    </div>
                    <div className={styles.userCell} role="cell">
                      —
                    </div>
                    <div
                      className={`${styles.userCell} ${styles.mono}`}
                      role="cell"
                      title={npub ?? row.pubkey}
                    >
                      {npub ?? row.pubkey}
                    </div>
                  </div>
                )
              })}
            </div>
          </Card>
        </section>
      ) : null}

      {hoverRow && hoverAnchor ? (
        <Card
          className={styles.userHoverCard}
          style={popoverStyle(hoverAnchor)}
          onMouseEnter={keepRawRecord}
          onMouseLeave={hideRawRecord}
        >
          <p className={styles.userHoverTitle}>
            avatars · {primaryLabel(hoverRow)}
            {hoverRow.handle ? ` · ${primaryHandle(hoverRow)}` : ''}
          </p>
          <table className={styles.userHoverTable}>
            <tbody>
              {RAW_ROW_FIELDS.map((field) => (
                <tr key={field}>
                  <th scope="row">{field}</th>
                  <td className={styles.mono}>
                    {formatRowValue(hoverRow[field])}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : null}
    </>
  )
}
