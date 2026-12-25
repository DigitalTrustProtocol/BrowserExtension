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

const KIND0_PUBKEY = /^[0-9a-f]{64}$/
const KIND0_BATCH_LIMIT = 50

/**
 * Kind 0 for up to 50 hex pubkeys. Missing rows come back as empty chrome.
 * `lookup` is for a key the user pasted: ask the relays for it even when
 * automatic loading of external profiles is off.
 */
export async function loadKind0ChromeBatch(
  pubkeys: readonly string[],
  options: { lookup?: boolean } = {},
): Promise<Record<string, Kind0Chrome>> {
  const unique = [
    ...new Set(
      pubkeys
        .map((pubkey) => pubkey.trim().toLowerCase())
        .filter((pubkey) => KIND0_PUBKEY.test(pubkey)),
    ),
  ].slice(0, KIND0_BATCH_LIMIT)
  if (unique.length === 0) return {}
  const metadata = await axRequest<
    Record<string, Record<string, unknown> | null>
  >({
    type: 'GET_KIND0_PROFILES',
    version: BACKGROUND_API_VERSION,
    pubkeys: unique,
    ...(options.lookup ? { lookup: true } : {}),
  })
  const chrome: Record<string, Kind0Chrome> = {}
  for (const pubkey of unique) {
    chrome[pubkey] = kind0ChromeFromMetadata(
      metadata[pubkey] ?? metadata[pubkey.toLowerCase()],
    )
  }
  return chrome
}

export async function loadKind0Chrome(
  pubkey: string,
  options: { lookup?: boolean } = {},
): Promise<Kind0Chrome> {
  const key = pubkey.trim().toLowerCase()
  const batch = await loadKind0ChromeBatch([pubkey], options)
  return batch[key] ?? {}
}
