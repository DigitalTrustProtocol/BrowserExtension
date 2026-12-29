import { t } from '../lib/i18n'
import {
  isGraphDeepLink,
  parseGraphPageUrl,
  type GraphPageMode,
} from '../shared/graph-deeplink'
import { isProblemsPage } from '../shared/problem-reports'

export type ApplicationTabKind = GraphPageMode | 'application' | 'problems'

export function applicationTabKindFromSearch(search: string): ApplicationTabKind {
  if (isProblemsPage(search)) return 'problems'
  const link = parseGraphPageUrl(search)
  if (!isGraphDeepLink(link)) return 'application'
  return link.mode
}

export function applicationTabTitle(kind: ApplicationTabKind): string {
  return `${t('onboarding.title')} — ${pageLabel(kind)}`
}

export function applyApplicationTabTitle(kind: ApplicationTabKind): void {
  document.title = applicationTabTitle(kind)
}

function pageLabel(kind: ApplicationTabKind): string {
  switch (kind) {
    case 'graph':
      return t('graph.mode.graph')
    case 'path':
      return t('graph.mode.path')
    case 'problems':
      return t('problems.title')
    case 'application':
      return t('settings.cockpit')
    default: {
      const _exhaustive: never = kind
      return _exhaustive
    }
  }
}
