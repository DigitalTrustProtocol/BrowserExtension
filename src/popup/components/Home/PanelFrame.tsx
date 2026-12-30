import { useId, type ReactNode } from 'react'
import {
  IconChevronLeft,
  IconChevronRight,
  IconLayers,
  IconMerge,
} from '@assets'
import TrustPill from '@components/TrustPill/TrustPill'
import { t } from '@lib/i18n.js'
import type { TrustResolution } from '../../../graph'
import { PanelKindBadge, type PanelFace } from './PanelKind'
import styles from './PanelFrame.module.css'

export interface PanelHistory {
  canGoBack: boolean
  canGoForward: boolean
  onGoBack: () => void
  onGoForward: () => void
}

/** History buttons and the word Demo. The app controls float at the right of it. */
export function PanelBar(props: {
  history: PanelHistory | undefined
  demoMode: boolean
}) {
  const { history } = props
  return (
    <div className={styles.bar}>
      {history ? (
        <div
          className={styles.history}
          role="group"
          aria-label={t('panel.subjectHeader.history')}
        >
          <button
            type="button"
            className={styles.historyBtn}
            disabled={!history.canGoBack}
            aria-label={t('panel.subjectHeader.historyBack')}
            onClick={history.onGoBack}
          >
            <IconChevronLeft size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.historyBtn}
            disabled={!history.canGoForward}
            aria-label={t('panel.subjectHeader.historyForward')}
            onClick={history.onGoForward}
          >
            <IconChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      ) : null}
      {props.demoMode ? (
        <p className={styles.demo} role="status">
          {t('panel.demoMode')}
        </p>
      ) : null}
    </div>
  )
}

export interface PanelAnswer {
  resolution?: TrustResolution | undefined
  text: ReactNode
  /** Says more while the pointer or the focus is on the pill. */
  popup?: ReactNode
}

/**
 * The top of every panel, so that each thing has one place whatever the panel is about:
 * what it is (top left), the thing itself (a card over the full width), and the answer
 * (below the card at the left, with Path and Graph at the right).
 */
export default function PanelFrame(props: {
  /** Nothing for a subject that is none of the four. */
  kind: PanelFace | undefined
  label: string
  busy?: boolean
  bar: ReactNode
  /** At the right of the kind. */
  control?: ReactNode
  /** Look of the card. */
  cardClassName?: string | undefined
  answer: PanelAnswer | undefined
  onPath?: () => void
  onGraph?: () => void
  /** The card. */
  children: ReactNode
}) {
  const popupId = useId()
  const { answer } = props
  return (
    <header className={styles.root} aria-label={props.label} aria-busy={props.busy}>
      {props.bar}
      {props.kind || props.control ? (
        <div className={styles.what}>
          {props.kind ? <PanelKindBadge kind={props.kind} /> : null}
          {props.control ? <div className={styles.actions}>{props.control}</div> : null}
        </div>
      ) : null}
      <div className={`${styles.card} ${props.cardClassName ?? ''}`.trim()}>
        {props.children}
      </div>
      <div className={styles.foot}>
        {answer ? (
          <span
            className={`${styles.scoreWrap} ${answer.popup ? styles.hasPopup : ''}`.trim()}
            {...(answer.popup ? { tabIndex: 0, 'aria-describedby': popupId } : {})}
          >
            <TrustPill large resolution={answer.resolution}>
              {answer.text}
            </TrustPill>
            {answer.popup ? (
              <span id={popupId} className={styles.scoreBoard} role="tooltip">
                {answer.popup}
              </span>
            ) : null}
          </span>
        ) : null}
        {props.onPath && props.onGraph ? (
          <div className={styles.actions}>
            <button type="button" className={styles.action} onClick={props.onPath}>
              <IconMerge size={14} aria-hidden="true" />
              <span>{t('panel.path')}</span>
            </button>
            <button type="button" className={styles.action} onClick={props.onGraph}>
              <IconLayers size={14} aria-hidden="true" />
              <span>{t('panel.graph')}</span>
            </button>
          </div>
        ) : null}
      </div>
    </header>
  )
}
