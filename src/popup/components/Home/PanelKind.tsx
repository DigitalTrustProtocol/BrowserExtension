import {
  IconKey,
  IconLink,
  IconNostrProfile,
  IconPost,
  IconUser,
} from '@assets'
import Avatar from '@components/Avatar/Avatar'
import { t } from '@lib/i18n.js'
import { getInitial } from '@shared/format/text.ts'
import styles from './PanelKind.module.css'

export type PanelFace = 'avatar' | 'signer' | 'binding' | 'post'

function kindIcon(kind: PanelFace) {
  switch (kind) {
    case 'avatar':
      // Not the logo of X: before this label it would read "X X user".
      return <IconUser size={14} aria-hidden="true" />
    case 'signer':
      return <IconKey size={14} aria-hidden="true" />
    case 'binding':
      return <IconLink size={14} aria-hidden="true" />
    case 'post':
      return <IconPost size={14} aria-hidden="true" />
    default: {
      const _exhaustive: never = kind
      return _exhaustive
    }
  }
}

/** Says what the panel is about. One label, color, and icon per kind. */
export function PanelKindBadge({ kind }: { kind: PanelFace }) {
  return (
    <span className={`${styles.badge} ${styles[kind]}`}>
      {kindIcon(kind)}
      {t(`panel.role.${kind}`)}
    </span>
  )
}

/** An X user is always round. A Nostr user is always square and purple. */
export function IdentityFace(props: {
  network: 'x' | 'nostr'
  src: string | undefined
  name: string
  large?: boolean
}) {
  const shape = props.network === 'x' ? styles.faceX : styles.faceNostr
  return (
    <span
      className={`${styles.face} ${shape}${props.large ? ` ${styles.faceLarge}` : ''}`}
    >
      <Avatar
        key={props.src ?? ''}
        src={props.src}
        fallback={
          props.network === 'nostr' ? (
            <IconNostrProfile />
          ) : (
            getInitial(props.name)
          )
        }
        imgClassName={styles.faceImg}
        fallbackClassName={styles.faceFallback}
      />
    </span>
  )
}
