import { TRUST_STATEMENT_KIND } from './kind-32009'
import { AVATAR_TRUST_KIND } from './kind-32010'
import { BINDING_STATEMENT_KIND } from './kind-32011'
import { RATING_STATEMENT_KIND } from './kind-32014'

/** Kinds that make up the trust graph. */
export const STATEMENT_KINDS: readonly number[] = [
  TRUST_STATEMENT_KIND,
  AVATAR_TRUST_KIND,
  BINDING_STATEMENT_KIND,
  RATING_STATEMENT_KIND,
]
