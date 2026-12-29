import type { ReactNode } from 'react'
import type { TrustResolution } from '../../graph'
import styles from './TrustPill.module.css'

/**
 * What the user or their network says about somebody, in a few words. The same pill as
 * next to a name on X (`trustPillStyle` in `src/shared/trust-pill.ts`).
 */
export default function TrustPill(props: {
  /** Nothing for a pill that is not a verdict, such as "You". */
  resolution?: TrustResolution | undefined
  large?: boolean
  children: ReactNode
}) {
  return (
    <span
      className={`${styles.pill} ${props.large ? styles.large : ''}`.trim()}
      data-trust={props.resolution}
    >
      {props.children}
    </span>
  )
}
