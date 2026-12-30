import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_RELAYS } from '../shared/default-relays'
import { LOCAL_TEST_RELAY, removeLocalTestRelay } from './local-test-relay'
import { resetChromeStorage } from './test-chrome-mock'

const OLD_OWN_RELAY = 'ws://relay.trust.dance:7777'

describe('removeLocalTestRelay', () => {
  beforeEach(() => {
    resetChromeStorage()
  })

  it('puts the own relay in its place, and forgets it as an inactive relay', async () => {
    await chrome.storage.local.set({
      inactiveRelays: [LOCAL_TEST_RELAY, 'wss://other.example'],
    })
    expect(await removeLocalTestRelay([LOCAL_TEST_RELAY])).toEqual([...DEFAULT_RELAYS])
    expect(await chrome.storage.local.get('inactiveRelays')).toEqual({
      inactiveRelays: ['wss://other.example'],
    })
  })

  it('keeps the other relays and adds the own relay only once', async () => {
    expect(
      await removeLocalTestRelay([
        'wss://other.example',
        LOCAL_TEST_RELAY,
        ...DEFAULT_RELAYS,
      ]),
    ).toEqual(['wss://other.example', ...DEFAULT_RELAYS])
  })

  it('runs once: added again later, it stays', async () => {
    await removeLocalTestRelay([...DEFAULT_RELAYS])
    expect(await removeLocalTestRelay([LOCAL_TEST_RELAY])).toEqual([LOCAL_TEST_RELAY])
  })

  it('replaces the old address of the own relay, also after the first time', async () => {
    await removeLocalTestRelay([...DEFAULT_RELAYS])
    expect(
      await removeLocalTestRelay(['wss://other.example', OLD_OWN_RELAY]),
    ).toEqual(['wss://other.example', ...DEFAULT_RELAYS])
    expect(await removeLocalTestRelay([OLD_OWN_RELAY, ...DEFAULT_RELAYS])).toEqual([
      ...DEFAULT_RELAYS,
    ])
    expect(await removeLocalTestRelay([OLD_OWN_RELAY], 'live')).toEqual([OLD_OWN_RELAY])
  })

  it('does nothing in the build for users', async () => {
    expect(await removeLocalTestRelay([LOCAL_TEST_RELAY], 'live')).toEqual([
      LOCAL_TEST_RELAY,
    ])
  })
})
