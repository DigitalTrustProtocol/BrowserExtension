import { describe, expect, it } from 'vitest'
import { extractXPostChromeFromTweet, mergeXPostChrome } from './x-post-chrome'
import {
  capXPostText,
  mergeXPostDetails,
  sanitizeXPostDetails,
  X_POST_TEXT_MAX,
  xPostDetailsFromTweet,
  xPostMediaPreviewUrl,
  xPostTime,
} from './x-post-details'

const PHOTO = 'https://pbs.twimg.com/media/GabcDEF123.jpg'

describe('xPostDetailsFromTweet', () => {
  it('has the text as people see it, the picture, and whom it answers', () => {
    const full_text = '@mira @jo Sheep &amp; sea: https://t.co/abc and more https://t.co/pic'
    const legacy = {
      full_text,
      display_text_range: [10, full_text.lastIndexOf(' ')],
      in_reply_to_screen_name: 'Mira',
      entities: { urls: [{ url: 'https://t.co/abc', display_url: 'coast.example/map' }] },
      extended_entities: { media: [{ type: 'photo', media_url_https: PHOTO }] },
    }
    expect(xPostDetailsFromTweet({ legacy }, full_text)).toEqual({
      text: 'Sheep & sea: coast.example/map and more',
      media: [{ kind: 'photo', url: PHOTO }],
      replyTo: 'mira',
    })
  })

  it('takes no picture that X hides, and nothing from elsewhere', () => {
    const media = [{ type: 'photo', media_url_https: PHOTO }]
    const hidden = { possibly_sensitive: true, extended_entities: { media } }
    expect(xPostDetailsFromTweet({ legacy: hidden }, 'Text')).toEqual({ text: 'Text' })
    for (const url of ['https://evil.example/media/a.jpg', 'http://pbs.twimg.com/media/a.jpg', 'javascript:1']) {
      expect(sanitizeXPostDetails({ media: [{ kind: 'photo', url }] })).toBeUndefined()
    }
  })
})

it('keeps lines and ends at a word', () => {
  expect(capXPostText('  One  two \n\n\n\n three ')).toBe('One two\n\nthree')
  const long = capXPostText('word '.repeat(400))
  expect(long.length).toBeLessThanOrEqual(X_POST_TEXT_MAX)
  expect(long).toMatch(/ word…$/)
})

it('asks for a small picture', () => {
  expect(xPostMediaPreviewUrl({ kind: 'photo', url: PHOTO })).toBe(`${PHOTO}?name=small`)
  expect(xPostMediaPreviewUrl({ kind: 'video', url: PHOTO })).toBe(PHOTO)
})

it('knows when a post was written from its number', () => {
  // The first landing of a post on X with a known time: 2022-10-27 at 04:49 UTC.
  expect(new Date(xPostTime('1585341984679469056')!).toISOString().slice(0, 10)).toBe('2022-10-26')
  expect(xPostTime('20')).toBeUndefined()
})

it('has no words of a protected account, wherever X says so', () => {
  for (const user of [{ legacy: { protected: true } }, { privacy: { protected: true } }]) {
    const tweet = {
      rest_id: '5',
      core: { user_results: { result: { rest_id: '7', ...user } } },
      legacy: { full_text: 'Only for my followers' },
    }
    const chrome = extractXPostChromeFromTweet(tweet)
    expect(chrome).toMatchObject({ postId: '5', authorTwitterId: '7', restricted: true })
    expect(JSON.stringify(chrome)).not.toContain('followers')
  }
})

it('has all of a long post, and takes the better part of two sources', () => {
  const tweet = {
    legacy: { full_text: 'The beginning…' },
    note_tweet: { note_tweet_results: { result: { text: 'The beginning and the end' } } },
  }
  expect(xPostDetailsFromTweet(tweet, 'The beginning…')).toEqual({ text: 'The beginning and the end' })
  const media = [{ kind: 'photo' as const, url: PHOTO }]
  expect(mergeXPostDetails({ media, replyTo: 'mira' }, { text: 'Words' })).toEqual({ media, replyTo: 'mira', text: 'Words' })
  expect(mergeXPostDetails({ text: 'Cut…' }, { text: 'Cut off by the page' })?.text).toBe('Cut off by the page')
})

it('believes what X says about a post, not a longer text on the page', () => {
  const answer = { postId: '5', role: 'quote' as const, details: { text: 'Short' } }
  const page = { postId: '5', details: { text: 'The much longer text of a quoted post' } }
  expect(mergeXPostChrome(answer, page).details).toEqual({ text: 'Short' })
  expect(mergeXPostChrome(page, answer).details).toEqual({ text: 'Short' })
  // An answer without any text needs the page.
  expect(mergeXPostChrome({ postId: '5', role: 'root' }, page).details).toEqual(page.details)
})
