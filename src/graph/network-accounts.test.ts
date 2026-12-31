import { describe, expect, it } from 'vitest'
import { GraphManager } from '../background/graphManager'
import type { RuntimeContext } from '../background/runtimeContext'
import type { TrustNetworkLimits } from '../relay/trust-network'
import type { BindingFollow } from '../shared/wot-binding-follow'
import { bindingRecord, trustRecord } from './heap-test-harness'
import { Graph } from './trust/Graph'
import type { TrustValue } from './types'

const key = (letter: string) => letter.repeat(64)
const [me, bob, carol, dave, eve] = ['1', 'b', 'c', 'd', 'e'].map(key) as [
  string, string, string, string, string,
]
const account = (id: number) => `user:id:${id}`
const context = 'rate:information'

function setup(follow: BindingFollow = 'network') {
  const graph = new Graph()
  const manager = new GraphManager({ graph, bindingFollow: () => follow } as RuntimeContext)
  let count = 0
  const say = (
    author: string,
    subject: string,
    value: TrustValue = 1,
    createdAt = 1,
  ) =>
    graph.applyTrustEvent(
      trustRecord(
        `t${(count += 1)}`,
        author,
        { type: subject.startsWith('user:') ? 'i' : 'p', value: subject },
        value,
        { context, createdAt },
      ),
    )
  const bio = (id: number, pubkey: string) => graph.setIdentityLink(account(id), pubkey)
  const claim = (author: string, id: number, pubkey = author) =>
    graph.applyBinding(bindingRecord(author, account(id), pubkey))
  const network = (limits: Partial<TrustNetworkLimits> = {}, roots = [me]) =>
    manager.trustNetwork(
      roots,
      { maxDepth: 4, maxTotalAuthors: 100, maxEvents: 100, ...limits },
      10,
    )
  return { graph, manager, say, bio, claim, network }
}

describe('trusted X accounts in the network', () => {
  it('follows an account once its bio and its key confirm each other', () => {
    const { say, bio, claim, network } = setup()
    say(me, account(1))
    expect(network()).toMatchObject({ authors: [me], unconfirmed: [] })
    bio(1, bob)
    expect(network()).toMatchObject({ authors: [me], unconfirmed: [bob] })
    claim(bob, 1)
    say(bob, account(2))
    bio(2, carol)
    claim(carol, 2)
    expect(network()).toMatchObject({ levels: [[me], [bob], [carol]], unconfirmed: [] })
  })

  it('never follows a claim that only the key or a stranger makes', () => {
    const { say, claim, network } = setup()
    say(me, account(1))
    claim(eve, 1)
    claim(dave, 1, eve)
    expect(network()).toMatchObject({ authors: [me], unconfirmed: [] })
  })

  it.each([
    ['confirmed', false],
    ['own', false],
    ['network', true],
    ['bio', true],
  ] as const)('with follow %s, a key named by a trusted person counts: %s', (follow, counts) => {
    const { say, claim, network } = setup(follow)
    say(me, bob)
    say(me, account(1))
    claim(bob, 1, carol)
    // Bob is met one step out, and the account was trusted from there.
    expect(network().levels).toEqual([[me], counts ? [bob, carol] : [bob]])
  })

  it('follows a bio alone only when the user asks for that', () => {
    const { say, bio, network } = setup('bio')
    say(me, account(1))
    bio(1, bob)
    expect(network()).toMatchObject({ authors: [me, bob] })
  })

  it('gives up a key from the bio when somebody farther out names another one', () => {
    const { say, bio, claim, network } = setup('bio')
    say(me, account(1))
    bio(1, bob)
    say(bob, carol)
    claim(carol, 1, dave)
    // The score hears dave as soon as it hears carol, so both are at one distance.
    expect(network().levels).toEqual([[me], [bob], [carol, dave]])
  })

  it('names one after another, when each is known only through the last', () => {
    const { say, claim, network } = setup()
    say(me, bob)
    say(me, account(1))
    say(me, account(2))
    claim(bob, 1, carol)
    claim(carol, 2, dave)
    expect(network()).toMatchObject({ levels: [[me], [bob, carol, dave]], peopleFound: 3 })
  })

  it('leaves out whom the user distrusts, as an account or as a key', () => {
    const { say, bio, claim, network } = setup()
    say(me, bob)
    say(bob, carol)
    bio(1, carol)
    claim(carol, 1)
    expect(network().authors).toEqual([me, bob, carol])
    say(me, account(1), -1, 5)
    expect(network().authors).toEqual([me, bob])
    say(me, carol, 1, 6) // Said later about the same person
    expect(network().authors).toEqual([me, bob, carol])
  })

  it('leaves out a distrusted account that only the network can name', () => {
    const { say, claim, network } = setup()
    say(me, bob)
    say(bob, carol)
    say(carol, dave)
    say(me, account(1), -1)
    claim(bob, 1, carol)
    expect(network().authors).toEqual([me, bob])
  })

  it('does not follow an account whose key the same person distrusts', () => {
    const { say, bio, claim, network } = setup()
    say(me, bob)
    say(bob, carol, -1)
    say(bob, account(1), 1, 5)
    bio(1, carol)
    claim(carol, 1)
    expect(network()).toMatchObject({ authors: [me, bob], unconfirmed: [] })
  })

  it('keeps the size limits, but never leaves out someone trusted directly', () => {
    const { say, bio, claim, network } = setup()
    say(me, bob)
    say(me, account(1))
    bio(1, carol)
    claim(carol, 1)
    say(carol, dave)
    say(carol, account(2))
    bio(2, eve)
    claim(eve, 2)
    const limited = network({ maxTotalAuthors: 2 })
    expect(limited).toMatchObject({
      authors: [me, bob, carol],
      peopleFound: 4,
      reasons: ['maxTotalAuthors'],
    })
  })

  it('says through whom an account came in', () => {
    const { manager, say, bio, claim, network } = setup()
    say(me, bob)
    say(bob, account(1))
    bio(1, carol)
    claim(carol, 1)
    expect(manager.leadsTo(network(), carol, 10)).toBe(bob)
  })

  it('keeps for the cleaner whoever one of several own keys follows', () => {
    const { manager, say, bio, claim } = setup()
    say(me, account(1), -1)
    say(dave, account(1))
    bio(1, bob)
    claim(bob, 1)
    expect([...manager.reachableAuthors([me, dave], 4, 10)].sort()).toEqual(
      [me, dave, bob].sort(),
    )
  })
})
