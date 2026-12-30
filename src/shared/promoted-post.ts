/**
 * An ad is a post like any other, but X shows no time on it, and that is where the link
 * to the post is. Its number comes from the answers of X. What the ad looks like says
 * which post of the account it is, so a rating never lands on another one.
 */
export interface PromotedPost {
  postId: string
  /** Start of the text up to the first link, letters and digits only. Can be empty. */
  textKey: string
  /** Names of its pictures, also of the preview of a video or a website. */
  media?: string[]
}

export const MAX_PROMOTED_PER_OBSERVATION = 20
const MAX_MEDIA = 8
const TEXT_KEY_LENGTH = 60
/** Fewer signs are in too many texts to tell posts apart. */
const TEXT_KEY_MIN = 4

/**
 * X hides the link of an ad when it shows the website as a picture, and it draws emoji as
 * pictures. So the comparison ends at the first link and has only letters and digits.
 */
export function postTextKey(text: string): string {
  return lettersAndDigits(text.split(/https?:\/\//i)[0]!).slice(0, TEXT_KEY_LENGTH)
}

export function lettersAndDigits(text: string): string {
  return text
    .replace(/&amp;|&lt;|&gt;/g, ' ')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
}

/** Names of the pictures in any text with addresses of X: an answer, or a part of the page. */
export function mediaNames(text: string): string[] {
  const names = [...text.matchAll(/pbs\.twimg\.com\/(?!profile_|emoji)([\w./-]+)/g)].map(
    ([, path]) => path!.split('/').at(-1)!.replace(/\.\w+$/, ''),
  )
  return [...new Set(names)].filter((name) => /^[\w-]{6,80}$/.test(name)).slice(0, MAX_MEDIA)
}

/**
 * The one post an ad is, or undefined when that is not certain. A picture says it best,
 * then the text. `onlyAds`: if X sent a single ad of the account, that is the one on the
 * page, whatever X did with its text, such as translating it.
 */
export function findPromotedPost(
  posts: readonly PromotedPost[],
  article: { text: string; media: readonly string[] },
  onlyAds: boolean,
): string | undefined {
  const text = lettersAndDigits(article.text)
  const byMedia = posts.filter(({ media }) => media?.some((name) => article.media.includes(name)))
  const hasText = ({ textKey }: PromotedPost) =>
    textKey.length >= TEXT_KEY_MIN && text.includes(textKey)
  const only = (found: readonly PromotedPost[]) => {
    const ids = new Set(found.map(({ postId }) => postId))
    return ids.size === 1 ? found[0]!.postId : undefined
  }
  if (byMedia.length > 0) return only(byMedia) ?? only(byMedia.filter(hasText))
  const byText = posts.filter(hasText)
  if (byText.length > 0) return only(byText)
  return onlyAds ? only(posts) : undefined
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
  const { postId, textKey, media } = value as Record<string, unknown>
  return (
    typeof postId === 'string' &&
    /^\d{1,24}$/.test(postId) &&
    typeof textKey === 'string' &&
    textKey.length <= TEXT_KEY_LENGTH &&
    (media === undefined ||
      (Array.isArray(media) &&
        media.length <= MAX_MEDIA &&
        media.every((name) => typeof name === 'string' && /^[\w-]{6,80}$/.test(name))))
  )
}
