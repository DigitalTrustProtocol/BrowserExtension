import { describe, expect, it } from 'vitest'
import { relayListTags, writeRelaysFromList } from './kind-10002'

describe('relayListTags', () => {
  it('says what each relay is for', () => {
    expect(
      relayListTags(['wss://a.example', 'wss://b.example', 'wss://c.example', 'wss://d.example'], {
        'wss://b.example': { read: true, write: false },
        'wss://c.example': { read: false, write: true },
        'wss://d.example': { read: false, write: false },
      }),
    ).toEqual([
      ['r', 'wss://a.example'],
      ['r', 'wss://b.example', 'read'],
      ['r', 'wss://c.example', 'write'],
    ])
  })

  it('tells nobody about a relay at home, or one without encryption', () => {
    const home = [
      'ws://192.168.1.20:7777',
      'ws://localhost:7777',
      'wss://192.168.1.20',
      'wss://nas.local',
      'wss://me:secret@relay.example',
      'ws://relay.example',
    ]
    expect(relayListTags([...home, 'wss://relay.example'], {})).toEqual([['r', 'wss://relay.example']])
    expect(relayListTags(home, {})).toEqual([])
  })

  it('gives a list that others can use in full', () => {
    const tags = relayListTags(['wss://a.example', 'ws://10.0.0.2'], {})
    expect(writeRelaysFromList({ tags })).toEqual(['wss://a.example'])
  })
})
