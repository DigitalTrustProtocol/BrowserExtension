import { describe, expect, it } from 'vitest'
import { isPrivateXPage, isXDataLabel, jsonInScript, xDataLabel } from './x-data-source'

const api = 'https://x.com/i/api/graphql/h4sh/'
const user = { rest_id: '42', core: { screen_name: 'nasa' }, legacy: { description: 'a "b" \\ <c> it\'s' } }

describe('xDataLabel', () => {
  it('takes every answer of X, whatever it is called', () => {
    for (const name of ['HomeTimeline', 'HomeLatestTimelineQuery', 'SomethingNew', 'TweetDetail', 'whoToFollowListQuery']) {
      expect(xDataLabel(`${api}${name}?variables=1`)).toBe(name)
    }
    expect(xDataLabel('/i/api/2/search/adaptive.json')).toBe('adaptive.json')
    expect(isXDataLabel('page')).toBe(true)
    expect(isXDataLabel('no spaces')).toBe(false)
  })

  it('stays out of what is private, also under other names', () => {
    for (const name of [
      'BookmarkTimeline',
      'bookmarksQuery',
      'fetchDMInboxQuery',
      'DmAllSearchSlice',
      'NotificationsTimeline',
      'fetchNotificationBadgeCountsQuery',
      'AccountSettings',
      'viewerQuery',
      'Likes',
      'BlockedAccountsAll',
      'MutedAccounts',
      'sidebarPaymentsQuery',
      'grokAccountJwtQuery',
    ]) {
      expect([name, xDataLabel(api + name)]).toEqual([name, undefined])
    }
    expect(xDataLabel('https://x.com/i/api/1.1/dm/conversation/1-2.json')).toBeUndefined()
    for (const page of ['/messages/1-2', '/i/chat', '/i/bookmarks', '/notifications', '/settings/profile']) {
      expect([page, isPrivateXPage(page)]).toEqual([page, true])
    }
    for (const page of ['/', '/home', '/nasa', '/grok', '/nasa/status/1', '/search', '/i/lists/5']) {
      expect([page, isPrivateXPage(page)]).toEqual([page, false])
    }
  })

  it('looks at no other website', () => {
    expect(xDataLabel('https://example.com/graphql/a/HomeTimeline')).toBeUndefined()
    expect(xDataLabel('https://notx.com/a')).toBeUndefined()
    expect(xDataLabel('https://api.x.com/graphql/a/HomeTimeline')).toBe('HomeTimeline')
  })
})

describe('jsonInScript', () => {
  const list = [{ kind: 0, requestId: 1, name: 'x' }, { kind: 1, requestId: 1, result: { value: { data: user } } }]
  const text = JSON.stringify(list)

  it.each([
    ['the whole text', `\n ${text}\n`],
    ['assigned to something', `window.__ANY__=${text};document.currentScript.remove()`],
    ['a string, as X did it in 2026', `$R[7]($R[1],$R[45]={kind:1,value:${JSON.stringify(text).replaceAll('<', '\\x3C')}})`],
    ['in single quotes', `f(JSON.parse('${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'))`],
  ])('finds it as %s', (_name, script) => {
    expect(jsonInScript(script)).toEqual([list])
  })

  it('finds several, and leaves out what has no account', () => {
    const script = `a={"b":1};c={"data":${JSON.stringify(user)}};d=[{"e":2}];g(${JSON.stringify(JSON.stringify(user))})`
    expect(jsonInScript(script)).toEqual([{ data: user }, user])
  })

  it('gives up on what it cannot read', () => {
    expect(jsonInScript('{"screen_name":')).toEqual([])
    expect(jsonInScript('{"screen_name":"a",b}')).toEqual([])
    expect(jsonInScript('var screen_name = 1')).toEqual([])
    const started = Date.now()
    jsonInScript(`${'{"a":['.repeat(20_000)}"screen_name"`)
    expect(Date.now() - started).toBeLessThan(1_000)
  })
})
