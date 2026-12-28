/**
 * The domain rules of the scope `x.com`. The protocol accepts any text as an id
 * and leaves the reading to the scope. On X an id is decimal digits.
 */

import { isXIdentitySubject } from '../../shared/x-identity'
import {
  getTrustSubjectValidationError,
  type StatementSubject,
} from './addressable-tags'

/** A subject Attention may ask about or publish on. `user:id` and `post:id` are X ids here. */
export function getXSubjectValidationError(
  subject: StatementSubject,
): string | undefined {
  const error = getTrustSubjectValidationError(subject)
  if (error || subject.type !== 'i') return error
  return /^(?:user|post):id:/.test(subject.value) && !isXIdentitySubject(subject.value)
    ? 'X subject must end in decimal digits'
    : undefined
}
