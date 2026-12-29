import { t } from '@lib/i18n.js'
import TrustPill from '@components/TrustPill/TrustPill'
import {
  trustScoreBoardView,
  type TrustScoreSummary,
} from '../../../shared/trust-score-format'
import { IconWarning } from '@assets'
import styles from './TrustScoreBoard.module.css'

function toneClassForResolution(
  resolution: TrustScoreSummary['resolution'],
): string {
  switch (resolution) {
    case 'trusted':
      return styles.toneTrust
    case 'mixed':
      return styles.toneQuestion
    case 'distrusted':
      return styles.toneMisleading
    case 'none':
      return ''
    default: {
      const _exhaustive: never = resolution
      return _exhaustive
    }
  }
}

export default function TrustScoreBoard(props: { summary: TrustScoreSummary }) {
  const view = trustScoreBoardView(props.summary, t)
  return (
    <div className={styles.root}>
      <p className={styles.verdict}>
        <TrustPill resolution={props.summary.resolution}>{view.verdict}</TrustPill>
        {view.warning ? (
          <IconWarning
            className={styles.warnSign}
            size={14}
            aria-hidden="true"
          />
        ) : null}
      </p>
      {view.warning ? <p className={styles.warning}>{view.warning}</p> : null}
      {view.heading ? <p className={styles.heading}>{view.heading}</p> : null}
      {view.percentLabel ? (
        <p
          className={`${styles.percent} ${toneClassForResolution(view.percentResolution)}`.trim()}
        >
          {view.percentLabel}
        </p>
      ) : null}
      {view.showBars ? (
        <div className={styles.rows}>
          <div className={`${styles.row} ${styles.trust}`}>
            <span className={styles.label}>{view.trust.label}</span>
            <span className={styles.count}>{view.trust.count}</span>
            <span className={styles.track} aria-hidden="true">
              <span
                className={styles.fill}
                style={{ width: `${view.trust.widthPct}%` }}
              />
            </span>
          </div>
          <div className={`${styles.row} ${styles.distrust}`}>
            <span className={styles.label}>{view.distrust.label}</span>
            <span className={styles.count}>{view.distrust.count}</span>
            <span className={styles.track} aria-hidden="true">
              <span
                className={styles.fill}
                style={{ width: `${view.distrust.widthPct}%` }}
              />
            </span>
          </div>
        </div>
      ) : null}
      {view.total ? <p className={styles.total}>{view.total}</p> : null}
      {view.footnote ? (
        <p className={styles.footnote}>{view.footnote}</p>
      ) : null}
    </div>
  )
}
