import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IconNostrProfile, IconXLogo } from '@assets'
import Avatar from '@components/Avatar/Avatar'
import Button from '@components/Button/Button'
import { trustScoreSummaryFromQuery } from '../../popup/components/Home/subjectHeaderFormat'
import TrustPill from '@components/TrustPill/TrustPill'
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
  PROBLEMS_PER_PAGE,
  problemId,
  problemIdFromSearch,
  SECURITY_REPORT_URL,
  splitProblemText,
  type ProblemAccount,
  type ProblemEntry,
  type ProblemIssue,
  type ProblemOverview,
  type ProblemPerson,
  type ProblemQuery,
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

/** A longer list has the page buttons below it as well. */
const SHORT_LIST = 8
/** The first change of trust shows at once. Those that follow it wait so long. */
const TRUST_UPDATE_PAUSE_MS = 400
/** So long after the last key a search starts. */
const TYPING_DELAY_MS = 400

const NOBODY: readonly ProblemPerson[] = []

type Query = Omit<ProblemQuery, 'offset'>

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

/**
 * Whom the reader trusts or distrusts: the account if there is one, else the key. In
 * Demo always the key, as the trust there is about accounts, and most of it is invented.
 */
const subjectOf = ({ pubkey, account }: ProblemPerson, demo: boolean): TrustSubject =>
  account && !demo ? accountSite(account).subject : { type: 'p', value: pubkey }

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
  const subjects = new Map(people.map((person) => [person.pubkey, subjectOf(person, false)]))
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
  demo: boolean
  name: string
  picture?: string | undefined
  trust?: TrustQueryResult | undefined
}) {
  const { person, name } = props
  const { account, judged } = person
  const trust = props.demo
    ? {
        resolution: judged ?? ('none' as const),
        text: t(
          judged === 'trusted'
            ? 'content.card.trustedByYou'
            : judged
              ? 'content.card.distrustedByYou'
              : 'content.card.noConnection',
        ),
      }
    : props.trust && {
        resolution: props.trust.resolution,
        text: formatTrustScore(trustScoreSummaryFromQuery(props.trust), t, {
          empty: 'noConnection',
        }),
      }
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
          void openSidePanel({ subject: subjectOf(person, props.demo) }).catch(() => undefined)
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
        <TrustPill>{t('problems.you')}</TrustPill>
      ) : trust ? (
        <TrustPill resolution={trust.resolution}>{trust.text}</TrustPill>
      ) : null}
    </span>
  )
}

/** The value, when it has not changed for a moment. */
function useSettled<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}

/**
 * Reports about Attention, filtered by the reader's own trust network. The background
 * finds each page of the list, and reads from the relay only what that page needs.
 */
export default function ProblemsPage() {
  const [info, setInfo] = useState<ProblemReportInfo>()
  const [overview, setOverview] = useState<ProblemOverview>()
  const [from, setFrom] = useState<Query['from']>('network')
  const [show, setShow] = useState<Query['show']>('open')
  const [typed, setTyped] = useState('')
  const [pageIndex, setPageIndex] = useState(0)
  const [selected, setSelected] = useState<ProblemIssue>()
  const [writing, setWriting] = useState(false)
  // Here, so that a look at a similar report does not lose it.
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [trustVersion, setTrustVersion] = useState(0)

  const typedText = typed.trim()
  const settled = useSettled(typedText, TYPING_DELAY_MS)
  // An empty search needs no waiting.
  const search = typedText && settled
  const offset = pageIndex * PROBLEMS_PER_PAGE
  const newest = useRef(0)
  const load = useCallback(
    async (refresh = false) => {
      const turn = ++newest.current
      setLoading(true)
      try {
        const next = await request<ProblemOverview>({
          type: 'GET_PROBLEMS',
          version: BACKGROUND_API_VERSION,
          from,
          show,
          search,
          offset,
          ...(refresh ? { refresh } : {}),
        })
        // The user may have chosen something else in the meantime.
        if (turn !== newest.current) return
        setOverview(next)
        setError('')
      } catch (caught) {
        if (turn === newest.current) {
          setError(t('problems.listFailed', { reason: messageOf(caught) }))
        }
      } finally {
        if (turn === newest.current) setLoading(false)
      }
    },
    [from, show, search, offset],
  )
  const latestLoad = useRef(load)
  const opened = useRef(false)
  useEffect(() => {
    latestLoad.current = load
    void load(!opened.current)
    opened.current = true
  }, [load])

  useEffect(() => {
    void request<ProblemReportInfo>({
      type: 'GET_PROBLEM_REPORT_INFO',
      version: BACKGROUND_API_VERSION,
    })
      .then(setInfo)
      .catch((caught: unknown) => setError(messageOf(caught)))
  }, [writing])

  // The user trusts or distrusts somebody in the side panel: the list follows.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let again = false
    const follow = () => {
      again = false
      setTrustVersion((value) => value + 1)
      void latestLoad.current()
      timer = setTimeout(() => {
        timer = undefined
        if (again) follow()
      }, TRUST_UPDATE_PAUSE_MS)
    }
    const onMessage = (message: unknown) => {
      if (!isTrustGraphUpdatedMessage(message)) return
      if (timer === undefined) follow()
      else again = true
    }
    chrome.runtime.onMessage.addListener(onMessage)
    return () => {
      clearTimeout(timer)
      chrome.runtime.onMessage.removeListener(onMessage)
    }
  }, [])

  const rows = useMemo(() => overview?.issues ?? [], [overview])
  const wantedId = problemIdFromSearch(search)
  // An id finds its report whoever wrote it, however old it is, and opens it.
  const withId =
    wantedId && rows.length === 1 && rows[0]!.id.startsWith(wantedId) ? rows[0] : undefined
  const onlyId = withId?.id
  useEffect(() => {
    if (!withId) return
    setSelected(withId)
    setWriting(false)
    // Only when another report is found, not when the same one is read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onlyId])

  const openId = writing ? undefined : selected?.id
  const [thread, setThread] = useState<ProblemThread>()
  const shownId = useRef(openId)
  shownId.current = openId
  const newestThread = useRef(0)
  const loadThread = useCallback(async (id: string) => {
    if (id !== shownId.current) return
    const turn = ++newestThread.current
    const next = await request<ProblemThread>({
      type: 'GET_PROBLEM_THREAD',
      version: BACKGROUND_API_VERSION,
      issueId: id,
    })
    // The user may have opened another report in the meantime.
    if (turn === newestThread.current) setThread(next)
  }, [])
  useEffect(() => {
    if (!openId) return
    void loadThread(openId).catch((caught: unknown) => {
      if (openId === shownId.current) {
        setError(t('problems.listFailed', { reason: messageOf(caught) }))
      }
    })
  }, [openId, trustVersion, loadThread])
  const read = thread?.issue.id === openId ? thread : undefined
  const entries = read?.entries
  const open = openId ? (read?.issue ?? selected) : undefined

  const shownPeople = useMemo(
    () => [
      ...rows.map((issue) => issue.author),
      ...(open ? [open.author] : []),
      ...(entries ?? []).map((entry) => entry.by),
    ],
    [rows, open, entries],
  )
  const profiles = useProfiles(
    useMemo(() => [...new Set(shownPeople.map(({ pubkey }) => pubkey))], [shownPeople]),
  )
  const nameOf = ({ pubkey, name, account }: ProblemPerson) =>
    account?.name ??
    (account?.handle ? `@${account.handle}` : undefined) ??
    name ??
    profiles[pubkey]?.name ??
    truncateNpub(pubkey)
  const demo = overview?.demo === true
  const trust = useTrust(demo ? NOBODY : shownPeople, trustVersion)

  const more = overview?.more === true
  const back = overview?.back
  const searching = typedText !== search || loading

  const choose = <T,>(set: (value: T) => void) => (value: T) => {
    set(value)
    setPageIndex(0)
  }
  const setFromFirst = choose(setFrom)
  const openIssue = (issue: ProblemIssue) => {
    setSelected(issue)
    setWriting(false)
    setNotice('')
  }
  const person = (value: ProblemPerson) => (
    <Person
      person={value}
      mine={overview?.own.includes(value.pubkey) === true}
      demo={demo}
      name={nameOf(value)}
      picture={value.account ? value.account.picture : profiles[value.pubkey]?.picture}
      trust={trust[value.pubkey]}
    />
  )

  const range = { from: (offset + 1).toLocaleString(), to: (offset + rows.length).toLocaleString() }
  const pager =
    pageIndex > 0 || more || back !== undefined ? (
      <div className={styles.pager}>
        <Button
          small
          variant="secondary"
          disabled={pageIndex === 0 || loading}
          onClick={() => setPageIndex(pageIndex - 1)}
        >
          {t('problems.newer')}
        </Button>
        <span className={styles.muted}>
          {rows.length === 0
            ? null
            : overview?.total === undefined
              ? `${range.from}–${range.to}`
              : t('problems.range', { ...range, total: overview.total.toLocaleString() })}
        </span>
        {more || back === undefined ? (
          <Button
            small
            variant="secondary"
            disabled={!more || loading}
            onClick={() => setPageIndex(pageIndex + 1)}
          >
            {t('problems.older')}
          </Button>
        ) : (
          <Button small variant="secondary" disabled={loading} onClick={() => void load()}>
            {t('problems.loadOlder')}
          </Button>
        )}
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
            onClick={() => void load(true)}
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

      {demo ? <p className={styles.demo}>{t('problems.demoNotice')}</p> : null}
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
              value={typed}
              placeholder={t('problems.search')}
              aria-label={t('problems.search')}
              onChange={(event) => choose(setTyped)(event.target.value)}
            />
            <select
              className={styles.select}
              value={from}
              aria-label={t('problems.from')}
              onChange={(event) => setFromFirst(event.target.value as Query['from'])}
            >
              <option value="network">{t('problems.fromNetwork')}</option>
              <option value="mine">{t('problems.fromMine')}</option>
              <option value="undistrusted">{t('problems.fromUndistrusted')}</option>
              <option value="everyone">{t('problems.fromEveryone')}</option>
            </select>
            <select
              className={styles.select}
              value={show}
              aria-label={t('problems.show')}
              onChange={(event) => choose(setShow)(event.target.value as Query['show'])}
            >
              <option value="open">{t('problems.statusOpen')}</option>
              <option value="done">{t('problems.showDone')}</option>
              <option value="all">{t('problems.showAll')}</option>
            </select>
          </div>

          {overview && from === 'network' && overview.people === 0 ? (
            <p className={styles.muted}>{t('problems.noNetwork')}</p>
          ) : null}
          {overview && from === 'network' && !wantedId ? (
            <p className={styles.muted}>
              {t('problems.othersHidden')}{' '}
              <button
                type="button"
                className={styles.link}
                onClick={() => setFromFirst('undistrusted')}
              >
                {t('problems.showHidden')}
              </button>
            </p>
          ) : null}
          {pager}
          {(!overview && !error) || (searching && typedText) ? (
            <p className={styles.muted}>{t('common.loading')}</p>
          ) : overview && rows.length === 0 ? (
            <p className={styles.muted}>
              {t('problems.none')}{' '}
              {overview.otherStatus > 0 ? (
                <>
                  {t('problems.otherStatus', { count: overview.otherStatus })}{' '}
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
                    onClick={() => openIssue(issue)}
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

          {back !== undefined && !searching ? (
            <p className={styles.muted}>{t('problems.searchedBack', { date: day(back) })}</p>
          ) : null}
          {rows.length > SHORT_LIST ? pager : null}
        </section>

        <section className={styles.detailPane} data-open={writing || Boolean(open)}>
          {writing ? (
            <ReportForm
              info={info}
              text={draft}
              onText={setDraft}
              onOpen={openIssue}
              onCancel={() => {
                setWriting(false)
                setDraft('')
              }}
              onSent={() => {
                setWriting(false)
                setDraft('')
                setNotice(t('problems.sent'))
                void latestLoad.current(true)
              }}
            />
          ) : open ? (
            <IssueDetail
              key={open.id}
              issue={open}
              entries={entries}
              from={from}
              person={person}
              canMark={info?.canPublish === true}
              onSaid={async () => {
                await loadThread(open.id)
                await latestLoad.current()
              }}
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
  /** The comments follow the same choice as the list. */
  from: Query['from']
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
  const heard = (entry: ProblemEntry) => {
    if (everyone || entry.counts || props.from === 'everyone') return true
    return props.from === 'undistrusted' && !entry.distrusted
  }
  const shown = entries?.filter(heard) ?? []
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
          {t(
            props.from === 'undistrusted' ? 'problems.hiddenDistrusted' : 'problems.hidden',
            { count: others },
          )}{' '}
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
  text: string
  onText: (text: string) => void
  onOpen: (issue: ProblemIssue) => void
  onCancel: () => void
  onSent: () => void
}) {
  const { info, text } = props
  const [withDetails, setWithDetails] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const written = text.trim()
  // Known problems are read only for somebody who really writes one.
  const [similar, setSimilar] = useState<ProblemIssue[]>([])
  const settled = useSettled(written, TYPING_DELAY_MS)
  useEffect(() => {
    if (settled.length < PROBLEM_TEXT_MIN) return setSimilar([])
    let stopped = false
    void request<ProblemIssue[]>({
      type: 'GET_SIMILAR_PROBLEMS',
      version: BACKGROUND_API_VERSION,
      text: settled,
    })
      .then((found) => {
        if (!stopped) setSimilar(found)
      })
      .catch(() => undefined)
    return () => {
      stopped = true
    }
  }, [settled])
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
            props.onText(event.target.value)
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
                  onClick={() => props.onOpen(issue)}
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
