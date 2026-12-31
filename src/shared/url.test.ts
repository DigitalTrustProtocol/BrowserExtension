import { describe, expect, it } from 'vitest'
import { normalizeRelayUrl, relayPrivacy } from './url'

describe('relayPrivacy', () => {
  it('knows who else can read along', () => {
    expect(relayPrivacy('wss://nos.lol')).toBe('encrypted')
    expect(relayPrivacy('wss://192.168.1.20')).toBe('encrypted')
    for (const url of ['ws://localhost:7777', 'ws://127.0.0.1', 'ws://[::1]:7777']) {
      expect(relayPrivacy(url)).toBe('this-computer')
    }
    for (const url of ['ws://192.168.1.20:7777', 'ws://nas.local', 'ws://relay.example', 'ws://localhost.example']) {
      expect(relayPrivacy(url)).toBe('open')
    }
  })
})

describe('normalizeRelayUrl', () => {
  it('accepts ws on an IP and localhost', () => {
    expect(normalizeRelayUrl('ws://127.0.0.1:7777')).toBe('ws://127.0.0.1:7777')
    expect(normalizeRelayUrl('ws://localhost:7777')).toBe('ws://localhost:7777')
  })

  it('accepts wss and collapses a trailing slash', () => {
    expect(normalizeRelayUrl('wss://nos.lol')).toBe('wss://nos.lol')
    expect(normalizeRelayUrl('ws://127.0.0.1:7777/')).toBe('ws://127.0.0.1:7777')
    expect(normalizeRelayUrl('wss://nos.lol/')).toBe('wss://nos.lol')
  })

  it('rejects http and https', () => {
    expect(normalizeRelayUrl('http://127.0.0.1:7777')).toBeNull()
    expect(normalizeRelayUrl('https://nos.lol')).toBeNull()
  })
})
