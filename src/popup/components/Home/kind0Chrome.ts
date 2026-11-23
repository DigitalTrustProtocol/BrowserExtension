import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
} from '../../../shared/contracts'

export interface Kind0Chrome {
  name?: string
  picture?: string
  banner?: string
}

function stringField(
  row: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = row[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function kind0ChromeFromMetadata(
  row: Record<string, unknown> | null | undefined,
): Kind0Chrome {
  if (!row) return {}
  const name = stringField(row, 'display_name') ?? stringField(row, 'name')
  const picture = stringField(row, 'picture')
  const banner = stringField(row, 'banner')
  return {
    ...(name ? { name } : {}),
    ...(picture ? { picture } : {}),
    ...(banner ? { banner } : {}),
  }
}

async function axRequest<T>(request: ExtensionRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(
    request,
  )) as ExtensionResponse<T>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

export async function loadKind0Chrome(pubkey: string): Promise<Kind0Chrome> {
  const metadata = await axRequest<
    Record<string, Record<string, unknown> | null>
  >({
    type: 'GET_KIND0_PROFILES',
    version: BACKGROUND_API_VERSION,
    pubkeys: [pubkey],
  })
  const row = metadata[pubkey] ?? metadata[pubkey.toLowerCase()]
  return kind0ChromeFromMetadata(row)
}
