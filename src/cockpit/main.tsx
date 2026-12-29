import React from 'react'
import ReactDOM from 'react-dom/client'
import { initI18n } from '@lib/i18n.js'
import { applyExtensionColorScheme } from '@shared/apply-extension-color-scheme.ts'
import '@shared/theme.css'
import '@shared/animations.css'
import {
  applicationTabKindFromSearch,
  applyApplicationTabTitle,
} from './application-tab-title'
import ApplicationApp from './ApplicationApp'
import ProblemsPage from './pages/ProblemsPage'
import { isProblemsPage } from '../shared/problem-reports'

void Promise.all([initI18n(), applyExtensionColorScheme()]).then(() => {
  applyApplicationTabTitle(applicationTabKindFromSearch(window.location.search))
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      {isProblemsPage(window.location.search) ? <ProblemsPage /> : <ApplicationApp />}
    </React.StrictMode>,
  )
})
