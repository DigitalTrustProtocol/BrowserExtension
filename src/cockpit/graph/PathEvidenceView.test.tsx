/** @vitest-environment happy-dom */
// Path is asked for one person and then for another. The first answer is slow.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('../../lib/i18n', () => ({ t: (key: string) => key }))
const answers: Record<string, () => void> = {}
const ROOT = 'a'.repeat(64)
vi.mock('./graph-rpc', () => ({
  GRAPH_DISPLAY_BATCH: 50,
  loadGraphSnapshot: async () => ({ rootPubkey: ROOT, rootIndex: 0 }),
  queryTrust: ({ subject }: { subject: { type: string; value: string } }) =>
    new Promise((resolve) => {
      answers[subject.value] = () =>
        resolve({
          subject, resolution: 'trusted', connected: true, degree: 1, trust: 1, distrust: 0, trustValue: 1,
          statements: [], paths: [], sourceEventIds: [], truncated: false,
          pathView: {
            nodes: [
              { id: 0, kind: 'pubkey', depth: 0, label: 'You', subject: { type: 'p', value: ROOT } },
              { id: subject.value, kind: 'twitter_id', depth: 1, label: subject.value, subject },
            ],
            edges: [{ id: 'e', from: 0, to: subject.value, value: 1, context: '', eventId: 'e', depth: 1 }],
          },
        })
    }),
  queryRating: async () => null,
  queryTrustBatch: async () => ({ results: {} }),
  loadSignerAvatars: async () => ({}),
  loadProfileDisplays: async () => ({}),
  loadViewerXDisplay: async () => undefined,
  loadXIdentityDisplays: async () => ({}),
  loadXPostDisplays: async () => ({}),
}))
vi.mock('./ForceGraphCanvas', () => ({
  default: ({ data }: { data: { nodes: { id: string | number }[] } }) => (
    <p>{data.nodes.map((node) => node.id).join(' ')}</p>
  ),
}))
import PathEvidenceView from './PathEvidenceView'
import { DEFAULT_GRAPH_VIEW_SETTINGS } from './types'

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(async () => act(async () => root.unmount()))

it('shows the path of the person asked for last', async () => {
  const snapshotChange = () => undefined
  const show = (id: string) => {
    const pathSubject = { type: 'i' as const, value: `user:id:${id}` }
    return act(async () =>
      root.render(
        <PathEvidenceView active settings={DEFAULT_GRAPH_VIEW_SETTINGS} pathSubject={pathSubject} darkTheme={false} onSnapshotChange={snapshotChange} />,
      ),
    )
  }
  await show('1')
  await show('2')
  await act(async () => answers['user:id:2']!())
  expect(host.textContent).toContain('user:id:2')
  await act(async () => answers['user:id:1']!())
  expect(host.textContent).toContain('user:id:2')
  expect(host.textContent).not.toContain('user:id:1')
})
