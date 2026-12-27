import { t } from '@lib/i18n.js'
import {
  BACKGROUND_API_VERSION,
  type AppMode,
  type ExtensionRequest,
  type ExtensionResponse,
} from '../shared/contracts'

async function request<T>(message: ExtensionRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(message)) as
    | ExtensionResponse<T>
    | undefined
  if (!response?.ok) throw new Error(response?.error ?? t('common.error'))
  return response.data
}

export async function getAppMode(): Promise<AppMode> {
  const { mode } = await request<{ mode: AppMode }>({
    type: 'GET_APP_MODE',
    version: BACKGROUND_API_VERSION,
  })
  return mode
}

export async function setAppMode(mode: AppMode): Promise<void> {
  await request({
    type: 'SET_APP_MODE',
    version: BACKGROUND_API_VERSION,
    mode,
  })
}
