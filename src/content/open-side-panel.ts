import type { XPostDetails } from '../shared/x-post-details'
import type { XPostRole } from '../shared/x-post-chrome'
import { seenPostChrome } from './seen-posts'
import {
  BACKGROUND_API_VERSION,
  type ExtensionResponse,
  type SerializableTrustSubject,
} from '../shared/contracts'

export interface PostPanelChrome {
  headline?: string
  authorTwitterId?: string
  authorHandle?: string
  role?: XPostRole
  details?: XPostDetails
}

/**
 * What is known of the post already, for the panel that opens on it. The words of a
 * protected account (`locked`) stay on the page, as in `noteDomPostChrome`.
 */
export function postPanelChrome(
  target: { id: string; twitterId?: string; handle?: string },
  pageHeadline?: string,
  locked = false,
): PostPanelChrome | undefined {
  const seen = seenPostChrome(target.id)
  const headline = seen?.restricted ? seen.headline : pageHeadline
  const chrome: PostPanelChrome = {
    ...(seen?.role ? { role: seen.role } : {}),
    ...(seen?.details && !locked ? { details: seen.details } : {}),
    ...(headline && !locked ? { headline } : {}),
    ...(target.twitterId ? { authorTwitterId: target.twitterId } : {}),
    ...(target.handle ? { authorHandle: target.handle } : {}),
  }
  return Object.keys(chrome).length > 0 ? chrome : undefined
}

/** Open the Chrome Side Panel Notes view bound to a subject. */
export async function openSidePanel(input: {
  subject: SerializableTrustSubject
  context?: string
  postChrome?: PostPanelChrome
}): Promise<void> {
  const response = (await chrome.runtime.sendMessage({
    type: 'OPEN_SIDE_PANEL',
    version: BACKGROUND_API_VERSION,
    subject: input.subject,
    ...(input.context !== undefined ? { context: input.context } : {}),
    ...(input.postChrome ? { postChrome: input.postChrome } : {}),
  })) as ExtensionResponse<{ opened: boolean; subject: SerializableTrustSubject }>
  if (!response?.ok) {
    throw new Error(response?.error ?? 'Could not open the Side Panel')
  }
}
