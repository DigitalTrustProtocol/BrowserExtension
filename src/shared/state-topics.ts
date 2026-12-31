import {
  PROFILE_METADATA_UPDATED_MESSAGE,
  type ProfileMetadataUpdatedMessage,
  type SerializableTrustSubject,
  type XIdentityUpdatedMessage,
} from './contracts.ts'
import {
  APP_MODE_CHANGED_MESSAGE,
  isAppMode,
  type AppMode,
} from './app-mode.ts'
import {
  TRUST_GRAPH_UPDATED_MESSAGE,
  isRatingsOnlyGraphUpdate,
} from './trust-graph-updated.ts'
import {
  PANEL_SESSION_CHANGED_MESSAGE,
  panelSessionSnapshotFromUnknown,
  type PanelSessionSnapshot,
} from './panel-session.ts'
import {
  SELECTED_SUBJECT_CHANGED_MESSAGE,
  isSelectedSubject,
  type SelectedSubject,
} from './selected-subject.ts'
import {
  VIEWER_CHANGED_MESSAGE,
  parseViewerState,
  type ViewerState,
} from './session-actor.ts'
import { isPageFault, type PageFaultState } from './page-fault.ts'
import { WOT_MAX_DEGREE_CHANGED_MESSAGE } from './wot-max-degree.ts'
import { WOT_FOLLOW_TRUST_THRESHOLD_CHANGED_MESSAGE } from './wot-follow-trust-threshold.ts'

export const ACTIVITY_CHANGED_MESSAGE = 'ACTIVITY_CHANGED' as const
export const PAGE_FAULT_CHANGED_MESSAGE = 'PAGE_FAULT_CHANGED' as const

export interface StateTopicPayloads {
  trustGraph: { scope?: 'ratings'; subject?: SerializableTrustSubject }
  activity: {}
  viewer: ViewerState
  identity: Omit<XIdentityUpdatedMessage, 'type'>
  appMode: { mode: AppMode }
  wotMaxDegree: { degree: number }
  followTrustThreshold: { red: number; green: number }
  selectedSubject: SelectedSubject
  profileMetadata: Omit<ProfileMetadataUpdatedMessage, 'type'>
  panelSession: { snapshot: PanelSessionSnapshot }
  pageFault: PageFaultState
}

export const STATE_TOPICS = {
  trustGraph: {
    type: TRUST_GRAPH_UPDATED_MESSAGE,
    tabs: true,
  },
  activity: {
    type: ACTIVITY_CHANGED_MESSAGE,
    tabs: false,
  },
  viewer: {
    type: VIEWER_CHANGED_MESSAGE,
    tabs: false,
  },
  identity: {
    type: 'X_IDENTITY_UPDATED',
    tabs: true,
  },
  appMode: {
    type: APP_MODE_CHANGED_MESSAGE,
    tabs: true,
  },
  wotMaxDegree: {
    type: WOT_MAX_DEGREE_CHANGED_MESSAGE,
    tabs: true,
  },
  followTrustThreshold: {
    type: WOT_FOLLOW_TRUST_THRESHOLD_CHANGED_MESSAGE,
    tabs: true,
  },
  selectedSubject: {
    type: SELECTED_SUBJECT_CHANGED_MESSAGE,
    tabs: true,
  },
  profileMetadata: {
    type: PROFILE_METADATA_UPDATED_MESSAGE,
    tabs: false,
  },
  panelSession: {
    type: PANEL_SESSION_CHANGED_MESSAGE,
    tabs: false,
  },
  pageFault: {
    type: PAGE_FAULT_CHANGED_MESSAGE,
    tabs: false,
  },
} as const satisfies Record<
  keyof StateTopicPayloads,
  { type: string; tabs: boolean }
>

export type StateTopic = keyof typeof STATE_TOPICS

export type StateTopicMessage<T extends StateTopic> = {
  type: (typeof STATE_TOPICS)[T]['type']
} & StateTopicPayloads[T]

function parseGraphSubject(
  value: unknown,
): SerializableTrustSubject | undefined {
  if (!isRecord(value)) return undefined
  const type = value.type
  if (
    (type === 'p' || type === 'e' || type === 'i') &&
    typeof value.value === 'string' &&
    value.value.length > 0
  ) {
    return { type, value: value.value }
  }
  return undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseTrustGraphMessage(
  value: unknown,
): StateTopicMessage<'trustGraph'> | undefined {
  if (!isRecord(value) || value.type !== STATE_TOPICS.trustGraph.type) {
    return undefined
  }
  const subject = parseGraphSubject(value.subject)
  return {
    type: STATE_TOPICS.trustGraph.type,
    ...(isRatingsOnlyGraphUpdate(value) ? { scope: 'ratings' as const } : {}),
    ...(subject ? { subject } : {}),
  }
}

function parseActivityMessage(
  value: unknown,
): StateTopicMessage<'activity'> | undefined {
  if (!isRecord(value) || value.type !== STATE_TOPICS.activity.type) {
    return undefined
  }
  return { type: STATE_TOPICS.activity.type }
}

function parseViewerMessage(
  value: unknown,
): StateTopicMessage<'viewer'> | undefined {
  if (!isRecord(value) || value.type !== STATE_TOPICS.viewer.type) {
    return undefined
  }
  const state = parseViewerState(value)
  return state
    ? { type: STATE_TOPICS.viewer.type, ...state }
    : undefined
}

function parseIdentityMessage(
  value: unknown,
): StateTopicMessage<'identity'> | undefined {
  if (!isRecord(value) || value.type !== STATE_TOPICS.identity.type) {
    return undefined
  }
  if (
    typeof value.twitterId !== 'string' ||
    typeof value.handle !== 'string' ||
    typeof value.identityLink !== 'string' ||
    typeof value.identityLinkChanged !== 'boolean'
  ) {
    return undefined
  }
  return {
    type: STATE_TOPICS.identity.type,
    twitterId: value.twitterId,
    handle: value.handle,
    identityLink: value.identityLink,
    identityLinkChanged: value.identityLinkChanged,
  }
}

function parseAppModeMessage(
  value: unknown,
): StateTopicMessage<'appMode'> | undefined {
  if (
    !isRecord(value) ||
    value.type !== STATE_TOPICS.appMode.type ||
    !isAppMode(value.mode)
  ) {
    return undefined
  }
  return { type: STATE_TOPICS.appMode.type, mode: value.mode }
}

function parseWotMaxDegreeMessage(
  value: unknown,
): StateTopicMessage<'wotMaxDegree'> | undefined {
  if (
    !isRecord(value) ||
    value.type !== STATE_TOPICS.wotMaxDegree.type ||
    typeof value.degree !== 'number' ||
    !Number.isFinite(value.degree)
  ) {
    return undefined
  }
  return { type: STATE_TOPICS.wotMaxDegree.type, degree: value.degree }
}

function parseFollowTrustThresholdMessage(
  value: unknown,
): StateTopicMessage<'followTrustThreshold'> | undefined {
  if (
    !isRecord(value) ||
    value.type !== STATE_TOPICS.followTrustThreshold.type ||
    typeof value.red !== 'number' ||
    !Number.isFinite(value.red) ||
    typeof value.green !== 'number' ||
    !Number.isFinite(value.green)
  ) {
    return undefined
  }
  return {
    type: STATE_TOPICS.followTrustThreshold.type,
    red: value.red,
    green: value.green,
  }
}

function parseSelectedSubjectMessage(
  value: unknown,
): StateTopicMessage<'selectedSubject'> | undefined {
  if (
    !isRecord(value) ||
    value.type !== STATE_TOPICS.selectedSubject.type ||
    !isSelectedSubject(value)
  ) {
    return undefined
  }
  return {
    type: STATE_TOPICS.selectedSubject.type,
    subject: value.subject,
    ...(value.context !== undefined ? { context: value.context } : {}),
  }
}

function parseProfileMetadataMessage(
  value: unknown,
): StateTopicMessage<'profileMetadata'> | undefined {
  if (
    !isRecord(value) ||
    value.type !== STATE_TOPICS.profileMetadata.type ||
    typeof value.pubkey !== 'string'
  ) {
    return undefined
  }
  return {
    type: STATE_TOPICS.profileMetadata.type,
    pubkey: value.pubkey,
  }
}

function parsePanelSessionMessage(
  value: unknown,
): StateTopicMessage<'panelSession'> | undefined {
  if (
    !isRecord(value) ||
    value.type !== STATE_TOPICS.panelSession.type
  ) {
    return undefined
  }
  const snapshot = panelSessionSnapshotFromUnknown(value.snapshot)
  return snapshot
    ? { type: STATE_TOPICS.panelSession.type, snapshot }
    : undefined
}

function parsePageFaultMessage(
  value: unknown,
): StateTopicMessage<'pageFault'> | undefined {
  if (!isRecord(value) || value.type !== STATE_TOPICS.pageFault.type) {
    return undefined
  }
  return {
    type: STATE_TOPICS.pageFault.type,
    ...(isPageFault(value.fault) ? { fault: value.fault } : {}),
  }
}

type AnyStateTopicMessage = {
  [T in StateTopic]: StateTopicMessage<T>
}[StateTopic]

export function parseStateTopicMessage<T extends StateTopic>(
  topic: T,
  value: unknown,
): StateTopicMessage<T> | undefined
export function parseStateTopicMessage(
  topic: StateTopic,
  value: unknown,
): AnyStateTopicMessage | undefined {
  switch (topic) {
    case 'trustGraph':
      return parseTrustGraphMessage(value)
    case 'activity':
      return parseActivityMessage(value)
    case 'viewer':
      return parseViewerMessage(value)
    case 'identity':
      return parseIdentityMessage(value)
    case 'appMode':
      return parseAppModeMessage(value)
    case 'wotMaxDegree':
      return parseWotMaxDegreeMessage(value)
    case 'followTrustThreshold':
      return parseFollowTrustThresholdMessage(value)
    case 'selectedSubject':
      return parseSelectedSubjectMessage(value)
    case 'profileMetadata':
      return parseProfileMetadataMessage(value)
    case 'panelSession':
      return parsePanelSessionMessage(value)
    case 'pageFault':
      return parsePageFaultMessage(value)
    default: {
      const _exhaustive: never = topic
      return _exhaustive
    }
  }
}

export function stateTopicMessage<T extends StateTopic>(
  topic: T,
  payload?: StateTopicPayloads[T],
): StateTopicMessage<T> {
  return {
    type: STATE_TOPICS[topic].type,
    ...(payload ?? {}),
  } as StateTopicMessage<T>
}

export type StateTopicHandler<T extends StateTopic> = (
  message: StateTopicMessage<T>,
) => void

export function subscribeStateTopic<T extends StateTopic>(
  topic: T,
  handler: StateTopicHandler<T>,
): () => void {
  const onMessage = (value: unknown): void => {
    const message = parseStateTopicMessage(topic, value)
    if (message) handler(message)
  }
  chrome.runtime.onMessage.addListener(onMessage)
  return () => chrome.runtime.onMessage.removeListener(onMessage)
}

export function isStateTopicMessage(
  value: unknown,
  topics: readonly StateTopic[],
): boolean {
  return topics.some(
    (topic) => parseStateTopicMessage(topic, value) !== undefined,
  )
}
