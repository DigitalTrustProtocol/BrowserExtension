import { SVGProps } from 'react'
import {
  NOSTR_MARK_BACKGROUND,
  NOSTR_MARK_FOREGROUND,
  NOSTR_MARK_PATH,
  NOSTR_MARK_SIZE,
} from '../shared/nostr-mark'

/** Default photo for a Nostr user without a picture. Fills its frame. */
export default function IconNostrProfile(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="100%"
      height="100%"
      viewBox={`0 0 ${NOSTR_MARK_SIZE} ${NOSTR_MARK_SIZE}`}
      aria-hidden="true"
      {...props}
    >
      <rect
        width={NOSTR_MARK_SIZE}
        height={NOSTR_MARK_SIZE}
        fill={NOSTR_MARK_BACKGROUND}
      />
      <path d={NOSTR_MARK_PATH} fill={NOSTR_MARK_FOREGROUND} />
    </svg>
  )
}
