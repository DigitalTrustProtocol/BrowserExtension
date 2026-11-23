import { npubFromPubkey, pubkeyFromNpub } from '../identity/x-identity-row'

const HEX_PUBKEY = /^[0-9a-f]{64}$/

export function normalizeNpubOrHex(value: string): {
  npub?: string
  hex?: string
} {
  const trimmed = value.trim().toLowerCase()
  if (HEX_PUBKEY.test(trimmed)) {
    return { hex: trimmed, npub: npubFromPubkey(trimmed) }
  }
  if (trimmed.startsWith('npub1')) {
    return { npub: trimmed, hex: pubkeyFromNpub(trimmed) }
  }
  return {}
}
