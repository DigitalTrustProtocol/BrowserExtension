import { useEffect, useState } from 'react'
import { t } from '@lib/i18n.js'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
} from '../../../shared/contracts'
import type { NetworkSizeState } from '../../../shared/network-size'
import { subscribeStateTopic } from '../../../shared/state-topics'
import { firstStepOf, NETWORK_WAIT_MS, type FirstStep } from './first-step'
import styles from './FirstStepCard.module.css'

const REFRESH_DELAY_MS = 300

async function ask<T>(request: ExtensionRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(request)) as ExtensionResponse<T>
  if (!response?.ok) throw new Error(response?.error)
  return response.data
}

/** What somebody new in Live has to do next. Nothing, once their network answers. */
export function useFirstStep(pubkey: string | undefined): FirstStep | undefined {
  const [step, setStep] = useState<FirstStep>()
  useEffect(() => {
    if (!pubkey) return setStep(undefined)
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const later = (ms: number) => {
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(load, ms)
    }
    const load = () => {
      timer = undefined
      void Promise.all([
        ask<{ statements?: Array<{ value: number; createdAt: number }> }>({
          type: 'QUERY_OUTGOING_TRUST',
          version: BACKGROUND_API_VERSION,
          subject: { type: 'p', value: pubkey },
        }),
        ask<NetworkSizeState>({ type: 'GET_NETWORK_SIZE', version: BACKGROUND_API_VERSION }),
      ])
        .then(([own, size]) => {
          if (cancelled || !own.statements) return
          const trusted = own.statements.filter((row) => Number(row.value) === 1)
          const newestAt = Math.max(0, ...trusted.map((row) => row.createdAt)) * 1_000
          const next = firstStepOf({ trusted: trusted.length, newestAt, people: size.people }, Date.now())
          setStep(next)
          // Nobody has answered yet. Look again when it is time to say so.
          if (!next && size.people === 0) later(Math.max(1_000, newestAt + NETWORK_WAIT_MS - Date.now()))
        })
        .catch(() => undefined)
    }
    load()
    const stop = subscribeStateTopic('trustGraph', () => later(REFRESH_DELAY_MS))
    return () => {
      cancelled = true
      if (timer !== undefined) clearTimeout(timer)
      stop()
    }
  }, [pubkey])
  return step
}

/** The button of Attention beside a name on X, before anybody has answered. */
function AttentionButton() {
  return (
    <svg className={styles.mark} viewBox="0 0 128 128" width="16" height="16" role="img" aria-label="Attention">
      <rect width="128" height="128" rx="28" fill="currentColor" />
      <circle cx="64" cy="64" r="24" fill="none" stroke="#ffffff" strokeWidth="8" />
      <circle cx="64" cy="64" r="11" fill="#ffffff" />
    </svg>
  )
}

export function FirstStepCard({ step }: { step: FirstStep }) {
  const [before, after = ''] = t(`firstStep.${step}Text`).split('{icon}')
  return (
    <section className={styles.card} role="status">
      <h2 className={styles.title}>{t(`firstStep.${step}Title`)}</h2>
      <p className={styles.text}>
        {before}
        {after ? <AttentionButton /> : null}
        {after}
      </p>
    </section>
  )
}
