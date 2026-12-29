import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IconNostrProfile, IconXLogo } from '@assets'
import Avatar from '@components/Avatar/Avatar'
import Button from '@components/Button/Button'
import { trustScoreSummaryFromQuery } from '../../popup/components/Home/subjectHeaderFormat'
import TopoBg from '@components/TopoBg/TopoBg'
import type { TrustQueryResult, TrustSubject } from '../../graph'
import { t } from '../../lib/i18n'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
} from '../../shared/contracts'
import { truncateNpub } from '../../shared/format/text'
import {
  joinProblemText,
  PROBLEM_COMMENT_MAX,
  PROBLEM_TEXT_MAX,
  PROBLEM_TEXT_MIN,
  problemId,
  problemIdFromSearch,
  SECURITY_REPORT_URL,
  similarIssues,
  splitProblemText,
  type ProblemAccount,
  type ProblemEntry,
  type ProblemIssue,
  type ProblemOverview,
  type ProblemPerson,
  type ProblemReportInfo,
  type ProblemStatus,
  type ProblemThread,
} from '../../shared/problem-reports'
import { formatTrustScore } from '../../shared/trust-score-format'
import {
  closeGraphPage,
  GRAPH_DISPLAY_BATCH,
  loadProfileDisplays,
  openSidePanel,
  queryTrustBatch,
  type GraphProfileDisplay,
} from '../graph/graph-rpc'
import { isTrustGraphUpdatedMessage } from '../graph/graph-stale'
import page from '../CockpitApp.module.css'
import styles from './ProblemsPage.module.css'

export const PROBLEMS_PER_PAGE = 10
/** Names are asked for in the background, for the search. */
const MAX_NAMES = 1_000
/** A longer list has the page buttons below it as well. */
const SHORT_LIST = 8
const TRUST_UPDATE_DELAY_MS = 400
const FIND_DELAY_MS = 300

type From = 'network' | 'mine' | 'everyone'
type Show = 'open' | 'done' | 'all'

async function request<T>(message: ExtensionRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(message)) as ExtensionResponse<T>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error)
const day = (seconds: number) => new Date(seconds * 1_000).toLocaleDateString()
const dayAndTime = (seconds: number) =>
  new Date(seconds * 1_000).toLocaleString(undefined, {
    dateStyle: 'short',
    timeStyle: 'short',
  })
const isDone = (issue: ProblemIssue) => issue.status !== 'open'

function statusLabel(status: ProblemStatus): string {
  switch (status) {
    case 'open':
      return t('problems.statusOpen')
    case 'solved':
      return t('problems.statusSolved')
    case 'closed':
      return t('problems.statusClosed')
    default: {
      const unreachable: never = status
      return unreachable
    }
  }
}

type NameOf = (person: ProblemPerson) => string

function matches(
  issue: ProblemIssue,
  from: From,
  words: readonly string[],
  nameOf: NameOf,
): boolean {
  if (from === 'network' && !issue.trusted) return false
  if (from === 'mine' && !issue.mine) return false
  if (words.length === 0) return true
  const handle = issue.author.account?.handle
  const text = `${issue.text}\n${nameOf(issue.author)}\n${handle ? `@${handle}` : ''}`.toLowerCase()
  return words.every((word) => text.includes(word))
}

/** How a linked account of each site looks, and what the side panel calls it. */
function accountSite(account: ProblemAccount): { icon: React.ReactNode; subject: TrustSubject } {
  switch (account.site) {
    case 'x':
      return {
        icon: <IconXLogo size={11} />,
        subject: { type: 'i', value: `user:id:${account.id}` },
      }
    default: {
      const unreachable: never = account.site
      return unreachable
    }
  }
}

/** Whom the reader trusts or distrusts: the account if there is one, else the key. */
const subjectOf = ({ pubkey, account }: ProblemPerson): TrustSubject =>
  account ? accountSite(account).subject : { type: 'p', value: pubkey }

/** The names and pictures the relays have for these people. */
function useProfiles(pubkeys: readonly string[]): Record<string, GraphProfileDisplay> {
  const [profiles, setProfiles] = useState<Record<string, GraphProfileDisplay>>({})
  const asked = useRef(new Set<string>())
  const key = pubkeys.join()
  useEffect(() => {
    let stopped = false
    const missing = key
      .split(',')
      .filter((pubkey) => pubkey && !asked.current.has(pubkey))
      .slice(0, MAX_NAMES)
    void (async () => {
      for (let at = 0; at < missing.length && !stopped; at += GRAPH_DISPLAY_BATCH) {
        const part = missing.slice(at, at + GRAPH_DISPLAY_BATCH)
        for (const pubkey of part) asked.current.add(pubkey)
        const found = await loadProfileDisplays(part).catch(() => ({}))
        setProfiles((known) => ({ ...known, ...found }))
      }
    })()
    return () => {
      stopped = true
    }
  }, [key])
  return profiles
}

/** What the reader's network says about these people. Asked again after a change. */
function useTrust(
  people: readonly ProblemPerson[],
  version: number,
): Record<string, TrustQueryResult> {
  const [trust, setTrust] = useState<Record<string, TrustQueryResult>>({})
  const subjects = new Map(people.map((person) => [person.pubkey, subjectOf(person)]))
  const key = JSON.stringify([...subjects].sort(([left], [right]) => (left < right ? -1 : 1)))
  useEffect(() => {
    const wanted = JSON.parse(key) as [string, TrustSubject][]
    if (wanted.length === 0) return
    let stopped = false
    void queryTrustBatch(wanted.map(([pubkey, subject]) => ({ key: pubkey, subject })))
      .then(({ results }) => {
        if (!stopped) setTrust((known) => ({ ...known, ...results }))
      })
      .catch(() => undefined)
    return () => {
      stopped = true
    }
  }, [key, version])
  return trust
}

/** Name, picture, and trust. The name opens the person in the side panel. */
function Person(props: {
  person: ProblemPerson
  mine: boolean
  name: string
  picture?: string | undefined
  trust?: TrustQueryResult | undefined
}) {
  const { person, name, trust } = props
  const { account } = person
  const look = `${styles.avatar} ${account ? styles.accountAvatar : ''}`
  return (
    <span className={styles.person}>
      <Avatar
        key={props.picture ?? ''}
        src={props.picture}
        fallback={account ? name.slice(0, 1).toUpperCase() : <IconNostrProfile />}
        imgClassName={look}
        fallbackClassName={look}
      />
      <button
        type="button"
        className={styles.name}
        title={t('problems.openPerson', { name })}
        onClick={() =>
          void openSidePanel({ subject: subjectOf(person) }).catch(() => undefined)
        }
      >
        {name}
      </button>
      {account ? (
        <span className={styles.handle}>
          {accountSite(account).icon}
          {account.handle && `@${account.handle}` !== name ? `@${account.handle}` : null}
        </span>
      ) : null}
      {props.mine ? (
        <span className={styles.trust}>{t('problems.you')}</span>
      ) : trust ? (
        <span className={styles.trust} data-trust={trust.resolution}>
          {formatTrustScore(trustScoreSummaryFromQuery(trust), t, {
            empty: 'noConnection',
          })}
        </span>
      ) : null}
    </span>
  )
}

/** Reports about Attention, filtered by the reader's own trust network. */
export default function ProblemsPage() {
  const [info, setInfo] = useState<ProblemReportInfo>()
  const [overview, setOverview] = useState<ProblemOverview>()
  const [from, setFrom] = useState<From>('network')
  const [show, setShow] = useState<Show>('open')
  const [search, setSearch] = useState('')
  const [pageIndex, setPageIndex] = useState(0)
  const [selected, setSelected] = useState<string>()
  const [writing, setWriting] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [trustVersion, setTrustVersion] = useState(0)

  const load = useCallback(
    async (input: { refresh?: boolean; older?: boolean; find?: string } = {}) => {
      setLoading(true)
      try {
        const [nextInfo, next] = await Promise.all([
          request<ProblemReportInfo>({
            type: 'GET_PROBLEM_REPORT_INFO',
            version: BACKGROUND_API_VERSION,
          }),
          request<ProblemOverview>({
            type: 'GET_PROBLEMS',
            version: BACKGROUND_API_VERSION,
            ...input,
          }),
        ])
        setInfo(nextInfo)
        setOverview(next)
        setError('')
      } catch (caught) {
        setError(t('problems.listFailed', { reason: messageOf(caught) }))
      } finally {
        setLoading(false)
      }
    },
    [],
  )

  useEffect(() => {
    void load({ refresh: true })
  }, [load])

  // The user trusts or distrusts somebody in the side panel: the list follows.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const onMessage = (message: unknown) => {
      if (!isTrustGraphUpdatedMessage(message)) return
      clearTimeout(timer)
      timer = setTimeout(() => {
        setTrustVersion((value) => value + 1)
        void load()
      }, TRUST_UPDATE_DELAY_MS)
    }
    chrome.runtime.onMessage.addListener(onMessage)
    return () => {
      clearTimeout(timer)
      chrome.runtime.onMessage.removeListener(onMessage)
    }
  }, [load])

  const words = useMemo(
    () => search.toLowerCase().split(/\s+/).filter(Boolean),
    [search],
  )
  const issues = useMemo(() => overview?.issues ?? [], [overview])
  const wantedId = problemIdFromSearch(search)
  const withId = useMemo(
    () => (wantedId ? issues.filter((issue) => issue.id.startsWith(wantedId)) : []),
    [issues, wantedId],
  )
  // An id finds its report whoever wrote it, however old it is, and opens it.
  const onlyId = withId.length === 1 ? withId[0]!.id : undefined
  useEffect(() => {
    if (!onlyId) return
    setSelected(onlyId)
    setWriting(false)
  }, [onlyId])
  const mustFind = Boolean(overview && wantedId && withId.length === 0)
  useEffect(() => {
    if (!mustFind || !wantedId) return
    const timer = setTimeout(() => void load({ find: wantedId }), FIND_DELAY_MS)
    return () => clearTimeout(timer)
  }, [mustFind, wantedId, load])

  const openId = writing ? undefined : selected
  const [thread, setThread] = useState<{ id: string } & ProblemThread>()
  const loadThread = useCallback(async (id: string) => {
    const next = await request<ProblemThread>({
      type: 'GET_PROBLEM_THREAD',
      version: BACKGROUND_API_VERSION,
      issueId: id,
    })
    setThread({ id, ...next })
  }, [])
  useEffect(() => {
    if (!openId || !overview) return
    void loadThread(openId).catch((caught: unknown) =>
      setError(t('problems.listFailed', { reason: messageOf(caught) })),
    )
  }, [openId, overview, loadThread])
  const entries = thread?.id === openId ? thread?.entries : undefined

  const people = useMemo(
    () => [
      ...new Set([
        ...(entries ?? []).map((entry) => entry.by.pubkey),
        ...issues.map((issue) => issue.author.pubkey),
      ]),
    ],
    [issues, entries],
  )
  const profiles = useProfiles(people)
  const nameOf = useCallback<NameOf>(
    ({ pubkey, name, account }) =>
      account?.name ??
      (account?.handle ? `@${account.handle}` : undefined) ??
      name ??
      profiles[pubkey]?.name ??
      truncateNpub(pubkey),
    [profiles],
  )

  const inState = useMemo(
    () =>
      issues.filter((issue) => show === 'all' || isDone(issue) === (show === 'done')),
    [issues, show],
  )
  const found = useMemo(
    () =>
      wantedId
        ? withId
        : inState.filter((issue) => matches(issue, from, words, nameOf)),
    [wantedId, withId, inState, from, words, nameOf],
  )
  const hidden = useMemo(
    () =>
      from === 'network' && !wantedId
        ? inState.filter(
            (issue) => !issue.trusted && matches(issue, 'everyone', words, nameOf),
          ).length
        : 0,
    [wantedId, inState, from, words, nameOf],
  )
  /** Reports that match all but the chosen status. */
  const otherStatus = useMemo(
    () =>
      found.length > 0 || wantedId
        ? 0
        : issues.filter((issue) => matches(issue, from, words, nameOf)).length,
    [found, wantedId, issues, from, words, nameOf],
  )
  const more = overview?.more === true
  /** Older reports can only add to what strangers wrote. */
  const andMore = (count: number) => `${count.toLocaleString()}${more ? '+' : ''}`
  const pages = Math.max(1, Math.ceil(found.length / PROBLEMS_PER_PAGE))
  const current = Math.min(pageIndex, pages - 1)
  const first = current * PROBLEMS_PER_PAGE
  const rows = found.slice(first, first + PROBLEMS_PER_PAGE)
  const atEnd = current === pages - 1
  const canLoad = from === 'everyone' && more && !wantedId
  const open = issues.find((issue) => issue.id === openId)
  const trust = useTrust(
    [
      ...rows.map((issue) => issue.author),
      ...(open ? [open.author] : []),
      ...(open ? (entries ?? []) : []).map((entry) => entry.by),
    ],
    trustVersion,
  )

  const choose = <T,>(set: (value: T) => void) => (value: T) => {
    set(value)
    setPageIndex(0)
  }
  const setFromFirst = choose(setFrom)
  const openIssue = (id: string) => {
    setSelected(id)
    setWriting(false)
    setNotice('')
  }
  const person = (value: ProblemPerson) => (
    <Person
      person={value}
      mine={overview?.own.includes(value.pubkey) === true}
      name={nameOf(value)}
      picture={value.account ? value.account.picture : profiles[value.pubkey]?.picture}
      trust={trust[value.pubkey]}
    />
  )

  const pager =
    found.length > PROBLEMS_PER_PAGE || canLoad ? (
        <div className={styles.pager}>
          <Button
            small
            variant="secondary"
            disabled={current === 0}
            onClick={() => setPageIndex(current - 1)}
          >
            {t('problems.newer')}
          </Button>
          <span className={styles.muted}>
            {t('problems.range', {
              from: (found.length === 0 ? 0 : first + 1).toLocaleString(),
              to: (first + rows.length).toLocaleString(),
              total: canLoad ? andMore(found.length) : found.length.toLocaleString(),
            })}
          </span>
          <Button
            small
            variant="secondary"
            disabled={atEnd && (!canLoad || loading)}
            onClick={() => {
              if (!atEnd) return setPageIndex(current + 1)
              void load({ older: true }).then(() => setPageIndex(current + 1))
            }}
          >
            {atEnd && canLoad ? t('problems.loadOlder') : t('problems.older')}
          </Button>
        </div>
      ) : null

  return (
    <TopoBg className={page.page}>
      <header className={page.header}>
        <div>
          <p className={page.eyebrow}>Attention</p>
          <h1>{t('problems.title')}</h1>
          <p className={`${page.subtitle} ${styles.subtitle}`}>{t('problems.intro')}</p>
        </div>
        <div className={page.headerActions}>
          <Button
            small
            variant="secondary"
            disabled={loading}
            onClick={() => void load({ refresh: true })}
          >
            {t('application.refresh')}
          </Button>
          <button
            type="button"
            className={page.closeBtn}
            onClick={() => {
              void closeGraphPage().catch(() => window.close())
            }}
          >
            {t('common.close')}
          </button>
        </div>
      </header>

      {error ? (
        <p className={page.error} role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      ) : null}

      <div className={styles.columns}>
        <section className={styles.listPane} aria-label={t('problems.known')}>
          <button
            type="button"
            className={styles.report}
            aria-pressed={writing}
            onClick={() => {
              setWriting(true)
              setNotice('')
            }}
          >
            {t('problems.new')}
          </button>
          <div className={styles.filters}>
            <input
              type="search"
              className={`${page.filterInput} ${styles.search}`}
              value={search}
              placeholder={t('problems.search')}
              aria-label={t('problems.search')}
              onChange={(event) => choose(setSearch)(event.target.value)}
            />
            <select
              className={styles.select}
              value={from}
              aria-label={t('problems.from')}
              onChange={(event) => setFromFirst(event.target.value as From)}
            >
              <option value="network">{t('problems.fromNetwork')}</option>
              <option value="mine">{t('problems.fromMine')}</option>
              <option value="everyone">{t('problems.fromEveryone')}</option>
            </select>
            <select
              className={styles.select}
              value={show}
              aria-label={t('problems.show')}
              onChange={(event) => choose(setShow)(event.target.value as Show)}
            >
              <option value="open">{t('problems.statusOpen')}</option>
              <option value="done">{t('problems.showDone')}</option>
              <option value="all">{t('problems.showAll')}</option>
            </select>
          </div>

          {overview && from === 'network' && overview.people === 0 ? (
            <p className={styles.muted}>{t('problems.noNetwork')}</p>
          ) : null}
          {hidden > 0 ? (
            <p className={styles.muted}>
              {t('problems.hidden', { count: andMore(hidden) })}{' '}
              <button
                type="button"
                className={styles.link}
                onClick={() => setFromFirst('everyone')}
              >
                {t('problems.showHidden')}
              </button>
            </p>
          ) : null}
          {pager}
          {(!overview && !error) || (mustFind && loading) ? (
            <p className={styles.muted}>{t('common.loading')}</p>
          ) : overview && found.length === 0 ? (
            <p className={styles.muted}>
              {t('problems.none')}{' '}
              {otherStatus > 0 ? (
                <>
                  {t('problems.otherStatus', { count: otherStatus })}{' '}
                  <button
                    type="button"
                    className={styles.link}
                    onClick={() => choose(setShow)('all')}
                  >
                    {t('problems.showHidden')}
                  </button>
                </>
              ) : null}
            </p>
          ) : (
            <ul className={styles.list}>
              {rows.map((issue) => (
                <li
                  key={issue.id}
                  className={styles.row}
                  data-selected={open?.id === issue.id}
                >
                  <button
                    type="button"
                    className={styles.subject}
                    aria-current={open?.id === issue.id}
                    onClick={() => openIssue(issue.id)}
                  >
                    {issue.subject}
                  </button>
                  <span className={styles.rowFoot}>
                    {person(issue.author)}
                    <span className={styles.meta}>
                      <span className={styles.status} data-status={issue.status}>
                        {statusLabel(issue.status)}
                      </span>
                      <span>{day(issue.createdAt)}</span>
                      <span className={styles.id}>{problemId(issue.id)}</span>
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}

          {rows.length > SHORT_LIST ? pager : null}
        </section>

        <section className={styles.detailPane} data-open={writing || Boolean(open)}>
          {writing ? (
            <ReportForm
              info={info}
              issues={issues}
              onOpen={openIssue}
              onCancel={() => setWriting(false)}
              onSent={() => {
                setWriting(false)
                setNotice(t('problems.sent'))
                void load()
              }}
            />
          ) : open ? (
            <IssueDetail
              key={open.id}
              issue={open}
              entries={entries}
              person={person}
              canMark={info?.canPublish === true}
              onSaid={load}
            />
          ) : (
            <p className={styles.muted}>{t('problems.choose')}</p>
          )}
        </section>
      </div>
    </TopoBg>
  )
}

type RenderPerson = (person: ProblemPerson) => React.ReactNode

function TechnicalDetails({ text }: { text: string }) {
  return (
    <details className={styles.technical}>
      <summary>{t('problems.technical')}</summary>
      <pre className={styles.details}>{text}</pre>
    </details>
  )
}

function Entry({ entry, person }: { entry: ProblemEntry; person: RenderPerson }) {
  return (
    <li className={styles.entry} data-status={entry.status}>
      <span className={styles.rowFoot}>
        {person(entry.by)}
        <span className={styles.meta}>
          {entry.status ? (
            <span className={styles.status} data-status={entry.status}>
              {statusLabel(entry.status)}
            </span>
          ) : null}
          <span>{dayAndTime(entry.at)}</span>
        </span>
      </span>
      {entry.text ? <p className={styles.text}>{entry.text}</p> : null}
    </li>
  )
}

function IssueDetail(props: {
  issue: ProblemIssue
  entries: readonly ProblemEntry[] | undefined
  person: RenderPerson
  canMark: boolean
  onSaid: () => Promise<void>
}) {
  const { issue, entries } = props
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [everyone, setEveryone] = useState(false)
  const { written, details } = splitProblemText(issue.text)
  const shown = entries?.filter((entry) => everyone || entry.counts) ?? []
  const others = (entries?.length ?? 0) - shown.length

  /** A comment, or a change of status with what is written as its comment. */
  const say = async (status?: ProblemStatus) => {
    setBusy(true)
    setError('')
    try {
      await request(
        status
          ? {
              type: 'SET_PROBLEM_STATUS',
              version: BACKGROUND_API_VERSION,
              issueId: issue.id,
              status,
              comment,
            }
          : {
              type: 'COMMENT_ON_PROBLEM',
              version: BACKGROUND_API_VERSION,
              issueId: issue.id,
              text: comment,
            },
      )
      setComment('')
      await props.onSaid()
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className={styles.card}>
      <h2>{issue.subject}</h2>
      {props.person(issue.author)}
      <p className={styles.meta}>
        <span className={styles.status} data-status={issue.status}>
          {statusLabel(issue.status)}
        </span>
        <span>{day(issue.createdAt)}</span>
        <IssueId id={issue.id} />
      </p>
      {written.trim() === issue.subject ? null : <p className={styles.text}>{written}</p>}
      {details ? <TechnicalDetails text={details} /> : null}

      <h3>{t('problems.comments')}</h3>
      {!entries ? (
        <p className={styles.muted}>{t('common.loading')}</p>
      ) : shown.length === 0 ? (
        <p className={styles.muted}>{t('problems.noComments')}</p>
      ) : (
        <ul className={styles.list}>
          {shown.map((entry) => (
            <Entry key={entry.id} entry={entry} person={props.person} />
          ))}
        </ul>
      )}
      {others > 0 ? (
        <p className={styles.muted}>
          {t('problems.hidden', { count: others })}{' '}
          <button type="button" className={styles.link} onClick={() => setEveryone(true)}>
            {t('problems.showHidden')}
          </button>
        </p>
      ) : null}

      {props.canMark ? (
        <div className={styles.block}>
          <textarea
            className={styles.textarea}
            rows={3}
            maxLength={PROBLEM_COMMENT_MAX}
            value={comment}
            placeholder={t('problems.commentHint')}
            aria-label={t('problems.commentHint')}
            onChange={(event) => setComment(event.target.value)}
          />
          <div className={styles.actions}>
            <Button small disabled={busy || !comment.trim()} onClick={() => void say()}>
              {t('problems.comment')}
            </Button>
            {isDone(issue) ? (
              <Button
                small
                variant="secondary"
                disabled={busy}
                onClick={() => void say('open')}
              >
                {t('problems.reopen')}
              </Button>
            ) : (
              <>
                <Button
                  small
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void say('solved')}
                >
                  {t('problems.markSolved')}
                </Button>
                <Button
                  small
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void say('closed')}
                >
                  {t('problems.close')}
                </Button>
              </>
            )}
          </div>
          <p className={styles.muted}>{t('problems.markHint')}</p>
        </div>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </article>
  )
}

/** The id to keep, and to put in the search later. */
function IssueId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <span className={styles.idWithCopy}>
      <span className={styles.id}>{problemId(id)}</span>
      <button
        type="button"
        className={styles.link}
        onClick={() => {
          void navigator.clipboard
            .writeText(problemId(id))
            .then(() => setCopied(true))
            .catch(() => undefined)
        }}
      >
        {copied ? t('problems.copied') : t('problems.copyId')}
      </button>
    </span>
  )
}

function ReportForm(props: {
  info: ProblemReportInfo | undefined
  issues: readonly ProblemIssue[]
  onOpen: (id: string) => void
  onCancel: () => void
  onSent: () => void
}) {
  const { info } = props
  const [text, setText] = useState('')
  const [withDetails, setWithDetails] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const written = text.trim()
  const similar = useMemo(() => similarIssues(text, props.issues), [text, props.issues])
  const attached = !info
    ? ''
    : withDetails
      ? info.details
      : `Attention ${info.build}`
  const ready = !busy && Boolean(info) && written.length >= PROBLEM_TEXT_MIN

  const act = async (work: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className={styles.card}>
      <h2>{t('problems.new')}</h2>
      <p className={styles.hint}>{t('problems.knownHint')}</p>
      <label className={styles.field}>
        <span>{t('problems.textHint')}</span>
        <textarea
          className={styles.textarea}
          rows={9}
          maxLength={PROBLEM_TEXT_MAX}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setCopied(false)
          }}
        />
      </label>
      {similar.length > 0 ? (
        <div className={styles.similar}>
          <p className={styles.hint}>{t('problems.similar')}</p>
          <ul className={styles.list}>
            {similar.map((issue) => (
              <li key={issue.id} className={styles.row}>
                <button
                  type="button"
                  className={styles.subject}
                  onClick={() => props.onOpen(issue.id)}
                >
                  {issue.subject}
                </button>
                <span className={styles.meta}>
                  <span className={styles.status} data-status={issue.status}>
                    {statusLabel(issue.status)}
                  </span>
                  <span>{day(issue.createdAt)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div>
        <label className={styles.choice}>
          <input
            type="checkbox"
            checked={withDetails}
            onChange={(event) => setWithDetails(event.target.checked)}
          />
          <span>{t('problems.withDetails')}</span>
        </label>
        <TechnicalDetails text={attached} />
      </div>
      <p className={styles.warning}>{t('problems.publicHint')}</p>
      <p className={styles.muted}>
        {t('problems.security')}{' '}
        <a href={SECURITY_REPORT_URL} target="_blank" rel="noreferrer">
          {t('problems.securityLink')}
        </a>
      </p>
      {info && !info.canPublish ? (
        <p className={styles.warning}>{t('problems.needsKey')}</p>
      ) : null}
      <div className={styles.actions}>
        <Button
          small
          disabled={!ready || !info?.canPublish}
          onClick={() =>
            void act(async () => {
              await request({
                type: 'SEND_PROBLEM_REPORT',
                version: BACKGROUND_API_VERSION,
                text: written,
                details: withDetails,
              })
              props.onSent()
            })
          }
        >
          {t('problems.send')}
        </Button>
        {info && !info.canPublish ? (
          <Button
            small
            variant="secondary"
            disabled={!ready}
            onClick={() =>
              void act(async () => {
                await navigator.clipboard.writeText(joinProblemText(written, attached))
                setCopied(true)
              })
            }
          >
            {copied ? t('problems.copied') : t('problems.copy')}
          </Button>
        ) : null}
        <Button small variant="secondary" onClick={props.onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </article>
  )
}
