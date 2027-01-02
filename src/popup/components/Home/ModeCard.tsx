import { useEffect, useId, useState, type ReactNode } from 'react'
import { APP_MODE_STORAGE_KEY, parseAppMode, type AppMode } from '../../../shared/contracts'
import { t } from '@lib/i18n.js'
import { IconDatabase, IconFlask, IconGlobe } from '@assets'
import styles from './ModeCard.module.css'

/** After this long the card says that it is still working. */
const SLOW_SWITCH_MS = 6_000

const LOOK = {
  production: {
    Icon: IconGlobe,
    name: 'panel.modeLive',
    about: 'wizard.modeLiveDesc',
    switching: 'panel.switchingLive',
  },
  demo: {
    Icon: IconFlask,
    name: 'panel.modeDemo',
    about: 'wizard.modeDemoDesc',
    switching: 'panel.switchingDemo',
  },
  server: {
    Icon: IconDatabase,
    name: 'panel.modeServer',
    about: 'panel.modeHintServer',
    switching: 'panel.switchingServer',
  },
} as const

/** The two parts of a switch. The worker stores the new mode between them. */
function stepsOf(from: AppMode, to: AppMode): string[] {
  if (to === 'server') return []
  if (to === 'demo') return ['panel.modeStepMakeDemo', 'panel.modeStepLoadDemo']
  return from === 'demo'
    ? ['panel.modeStepDeleteDemo', 'panel.modeStepLoadLive']
    : ['panel.modeStepLoadLive']
}

function SwitchSteps({ from, to }: { from: AppMode; to: AppMode }) {
  const [stored, setStored] = useState(false)
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const listener = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      const change = changes[APP_MODE_STORAGE_KEY]
      if (area === 'local' && change && parseAppMode(change.newValue) === to) {
        setStored(true)
      }
    }
    chrome.storage.onChanged.addListener(listener)
    const timer = setTimeout(() => setSlow(true), SLOW_SWITCH_MS)
    return () => {
      chrome.storage.onChanged.removeListener(listener)
      clearTimeout(timer)
    }
  }, [to])

  const steps = stepsOf(from, to)
  const current = stored ? steps.length - 1 : 0
  return (
    <>
      {steps.length > 0 ? (
        <ol className={styles.steps}>
          {steps.map((key, index) => (
            <li
              key={key}
              data-step={index < current ? 'done' : index === current ? 'now' : 'next'}
            >
              {t(key)}
            </li>
          ))}
        </ol>
      ) : null}
      {slow ? <p className={styles.note}>{t('panel.modeStillWorking')}</p> : null}
    </>
  )
}

/**
 * One mode: what it is, and whether the app is in it.
 * `on` has the filled top, `off` has the button, `going` tells what happens
 * while the app switches to it, `leaving` is the mode it comes from.
 */
export default function ModeCard({
  mode,
  state,
  from = mode,
  note,
  onSwitch,
  children,
}: {
  mode: AppMode
  state: 'on' | 'off' | 'going' | 'leaving'
  /** With `going`: the mode before. */
  from?: AppMode
  /** With `off`: what the switch does to the data. */
  note?: string
  /** With `off`. Without it there is no button. */
  onSwitch?: () => void
  /** With `on`: the numbers. */
  children?: ReactNode
}) {
  const id = useId()
  const { Icon, name, about, switching } = LOOK[mode]
  const going = state === 'going'
  return (
    <section
      className={styles.card}
      data-mode={mode}
      data-state={state}
      aria-labelledby={`${id}name`}
      aria-busy={going}
      {...(going ? { role: 'status' } : {})}
    >
      <div className={styles.top}>
        <span className={styles.icon} aria-hidden="true">
          {going ? <span className={styles.spinner} /> : <Icon size={20} />}
        </span>
        <h2 id={`${id}name`} className={styles.name}>
          {t(going ? switching : name)}
        </h2>
        {state === 'on' ? (
          <span className={styles.active}>{t('panel.modeActive')}</span>
        ) : null}
      </div>
      <div className={styles.body}>
        {going ? (
          <SwitchSteps from={from} to={mode} />
        ) : (
          <p id={`${id}about`} className={styles.about}>
            {t(about)}
          </p>
        )}
        {state === 'on' ? children : null}
        {state === 'off' && onSwitch ? (
          <>
            <button
              type="button"
              className={styles.switch}
              aria-describedby={`${id}about${note ? ` ${id}note` : ''}`}
              onClick={onSwitch}
            >
              {t('panel.modeSwitchTo', { mode: t(name) })}
            </button>
            {note ? (
              <p id={`${id}note`} className={styles.note}>
                {note}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  )
}
