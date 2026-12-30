import { useEffect } from 'react'
import { BACKGROUND_API_VERSION, type ExtensionRequest } from '../shared/contracts'

function tell(open: boolean): void {
  const request: ExtensionRequest = {
    type: 'SIDE_PANEL_STATE',
    version: BACKGROUND_API_VERSION,
    open,
  }
  void chrome.runtime.sendMessage(request).catch(() => undefined)
}

/** The post in the panel has a mark in the timeline, but only while the panel is open. */
export function usePanelOpenSignal(): void {
  useEffect(() => {
    const onClose = () => tell(false)
    tell(true)
    window.addEventListener('pagehide', onClose)
    return () => window.removeEventListener('pagehide', onClose)
  }, [])
}
