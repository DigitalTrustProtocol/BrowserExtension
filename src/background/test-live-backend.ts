import 'fake-indexeddb/auto'
import './test-chrome-mock'
import './test-setup'
import { afterEach } from 'vitest'
import { generateSecretKey } from 'nostr-tools'
import { AttentionXRepository, deleteAttentionXDatabase } from '../storage'
import {
  AttentionXBackend,
  type BackgroundRelayTransport,
  type BackgroundSettingsStore,
} from './backend'
import { resetPanelSessionControllerForTests } from './panel-session-controller.ts'

let sequence = 0
const opened: AttentionXRepository[] = []
const names: string[] = []
afterEach(async () => {
  for (const repo of opened.splice(0)) repo.close()
  for (const name of names.splice(0)) await deleteAttentionXDatabase(name)
  await resetPanelSessionControllerForTests()
})

export function hex(bytes: Uint8Array): string {
  return [...bytes].map((v) => v.toString(16).padStart(2, '0')).join('')
}

export async function repository(label: string): Promise<AttentionXRepository> {
  const name = `live-${label}-${sequence++}`
  names.push(name)
  const repo = await AttentionXRepository.open({ name })
  opened.push(repo)
  return repo
}

export class MemorySettings implements BackgroundSettingsStore {
  value: unknown
  constructor(value: unknown) {
    this.value = value
  }
  async read() {
    return structuredClone(this.value)
  }
  async write(settings: unknown) {
    this.value = structuredClone(settings)
  }
}

export class FakeRelay {
  published: Array<{ id: string }> = []
  query: (request: any) => Promise<void> = async () => {}
  async queryEvents() {
    return []
  }
  subscribe = (request: any) => {
    queueMicrotask(() => request.onEose?.())
    return { close() {} }
  }
  releaseRelay() {}
  async publish(_url: string, event: { id: string }) {
    this.published.push(event)
  }
}

/** A backend in Live with an own key. The clock runs normally until `clock.now` is set. */
export async function live(
  label: string,
  extra: Record<string, unknown> = {},
  mayAskRelays?: () => Promise<boolean>,
) {
  const clock: { now?: number } = {}
  const storage = await repository(label)
  const relay = new FakeRelay()
  const secret = generateSecretKey()
  const settings = new MemorySettings({
    secretKeyHex: hex(secret),
    relays: ['wss://one.example'],
    syncIntervalMinutes: 0,
    publishDelaySeconds: 300,
    ...extra,
  })
  const backend = await AttentionXBackend.create({
    repository: storage,
    settingsStore: settings,
    relay: relay as unknown as BackgroundRelayTransport,
    now: () => clock.now ?? Date.now(),
    ...(mayAskRelays ? { mayAskRelays } : {}),
  })
  const call = <T = any>(type: string, rest: Record<string, unknown> = {}) =>
    backend.handleRequest({ type, version: 1, ...rest } as never) as Promise<T>
  return { storage, relay, settings, backend, call, secret, clock }
}
