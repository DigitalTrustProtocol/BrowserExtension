import type { XPostChromeInput } from '../shared/x-post-chrome'

/** What was seen of posts on this page, by post id. In memory only. */
export const pendingChrome = new Map<string, XPostChromeInput>()

/** What was seen of this post, for the panel that is about to show it. */
export function seenPostChrome(postId: string): XPostChromeInput | undefined {
  return pendingChrome.get(postId)
}

export function seenPostsOf(handle: string): XPostChromeInput[] {
  return [...pendingChrome.values()].filter((post) => post.authorHandle === handle)
}
