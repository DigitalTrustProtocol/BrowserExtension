import { describe, expect, it } from 'vitest'
import { isPublicRelayUrl } from '../shared/url'
import { writeRelaysFromList } from '../lib/nostr/kind-10002'
import { MAX_AUTHOR_RELAYS, planAuthorRelays } from './author-relays'

const own = 'wss://own.example'

describe('planAuthorRelays', () => {
  it('leaves out authors who write to one of the user\'s own relays', () => {
    expect(
      planAuthorRelays(
        new Map([
          ['alice', [own, 'wss://a.example']],
          ['bob', ['wss://b.example']],
          ['carol', []],
        ]),
        [own],
      ),
    ).toEqual([{ relayUrl: 'wss://b.example', authors: ['bob'] }])
  })

  it('prefers relays that cover most authors and reads two per author', () => {
    expect(
      planAuthorRelays(
        new Map([
          ['alice', ['wss://x.example', 'wss://y.example', 'wss://z.example']],
          ['bob', ['wss://z.example']],
        ]),
        [own],
      ),
    ).toEqual([
      { relayUrl: 'wss://z.example', authors: ['alice', 'bob'] },
      { relayUrl: 'wss://x.example', authors: ['alice'] },
    ])
  })

  it('caps how many extra relays are contacted', () => {
    const lists = new Map(
      Array.from({ length: 30 }, (_, index) => [
        `author-${index}`,
        [`wss://r${index}.example`],
      ]),
    )
    expect(planAuthorRelays(lists, [own])).toHaveLength(MAX_AUTHOR_RELAYS)
  })
})

describe('relay lists from other people', () => {
  it('reads write relays and drops read-only and unsafe ones', () => {
    expect(
      writeRelaysFromList({
        tags: [
          ['r', 'wss://both.example/'],
          ['r', 'wss://write.example', 'write'],
          ['r', 'wss://read.example', 'read'],
          ['r', 'ws://plain.example'],
          ['r', 'wss://localhost:7777'],
          ['p', 'wss://other.example'],
        ],
      }),
    ).toEqual(['wss://both.example', 'wss://write.example'])
  })

  it.each([
    'wss://127.0.0.1',
    'wss://2130706433',
    'wss://192.168.1.4:8080',
    'wss://[::1]',
    'wss://router',
    'wss://nas.local',
    'wss://hidden.onion',
    'wss://user:pass@relay.example',
    'https://relay.example',
  ])('refuses %s', (url) => {
    expect(isPublicRelayUrl(url)).toBe(false)
  })
})
