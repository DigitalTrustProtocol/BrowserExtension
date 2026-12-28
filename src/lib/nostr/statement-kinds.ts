import { TRUST_STATEMENT_KIND } from './kind-37909'
import { AVATAR_TRUST_KIND } from './kind-37910'
import { BINDING_STATEMENT_KIND } from './kind-37911'
import { RATING_STATEMENT_KIND } from './kind-37914'

/** Kinds that make up the trust graph. */
export const STATEMENT_KINDS: readonly number[] = [
  TRUST_STATEMENT_KIND,
  AVATAR_TRUST_KIND,
  BINDING_STATEMENT_KIND,
  RATING_STATEMENT_KIND,
]
