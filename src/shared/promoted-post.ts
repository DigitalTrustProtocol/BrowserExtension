/**
 * An ad is a post like any other, but X shows no time on it, and that is where the link
 * to the post is. Its number comes from the answer that brought the ad. The text says
 * which ad of an account it is, so a rating never lands on another post.
 */
export interface PromotedPost {
  postId: string
  /** Start of the text, letters and digits only. Empty when the ad has no text. */
  textKey: string
}

export const MAX_PROMOTED_PER_OBSERVATION = 20
const TEXT_KEY_LENGTH = 60

/** Links are shortened and emoji are pictures on the page, so neither can be compared. */
export function postTextKey(text: string): string {
  return lettersAndDigits(text.replace(/https?:\/\/\S+/gi, ' ')).slice(0, TEXT_KEY_LENGTH)
}

export function lettersAndDigits(text: string): string {
  return text
    .replace(/&amp;|&lt;|&gt;/g, ' ')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
}

/** The one ad this is, or undefined when it is not certain. */
export function findPromotedPost(
  posts: readonly PromotedPost[],
  articleText: string,
): string | undefined {
  const text = lettersAndDigits(articleText)
  const matches = new Set(
    posts.filter(({ textKey }) => textKey && text.includes(textKey)).map(({ postId }) => postId),
  )
  if (matches.size === 1) return [...matches][0]
  // Without any text there is nothing to compare: only a single ad is certain.
  const all = new Set(posts.map(({ postId }) => postId))
  return matches.size === 0 && all.size === 1 && posts[0]!.textKey === '' ? posts[0]!.postId : undefined
}

export function mergePromotedPosts(
  ...lists: readonly (readonly PromotedPost[] | undefined)[]
): PromotedPost[] {
  const byId = new Map<string, PromotedPost>()
  for (const post of lists.flatMap((list) => list ?? [])) byId.set(post.postId, post)
  return [...byId.values()].slice(-MAX_PROMOTED_PER_OBSERVATION)
}

export function isPromotedPost(value: unknown): value is PromotedPost {
  if (typeof value !== 'object' || value === null) return false
  const { postId, textKey } = value as Record<string, unknown>
  return (
    typeof postId === 'string' &&
    /^\d{1,24}$/.test(postId) &&
    typeof textKey === 'string' &&
    textKey.length <= TEXT_KEY_LENGTH
  )
}
