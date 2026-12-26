/**
 * Bech32 / Bech32m Encoding and Decoding for Nostr
 *
 * Uses @scure/base for bech32 codec, keeps Nostr-specific TLV logic.
 *
 * @see https://github.com/nostr-protocol/nips/blob/master/19.md — NIP-19
 *
 * @module lib/crypto/bech32
 */

import { bech32 as _bech32 } from '@scure/base';
import { hexToBytes, bytesToHex } from './utils.ts';

/**
 * Convert between bit groups
 */
export function convertBits(data: number[], from: number, to: number, pad: boolean): number[] | null {
  let acc = 0;
  let bits = 0;
  const result: number[] = [];
  const maxv = (1 << to) - 1;

  for (const v of data) {
    if (v < 0 || v >> from !== 0) return null;
    acc = (acc << from) | v;
    bits += from;
    while (bits >= to) {
      bits -= to;
      result.push((acc >> bits) & maxv);
    }
  }

  if (pad) {
    if (bits > 0) {
      result.push((acc << (to - bits)) & maxv);
    }
  } else {
    if (bits >= from) return null;
    if ((acc << (to - bits)) & maxv) return null;
  }

  return result;
}

/**
 * Encode data as bech32
 */
export function bech32Encode(hrp: string, data5bit: number[]): string {
  const words = new Uint8Array(data5bit);
  return _bech32.encode(hrp, words, 5000);
}

/**
 * Decode a bech32 string (tries bech32, no bech32m needed for Nostr NIP-19)
 */
export function bech32Decode(str: string): { hrp: string; data: number[] } | null {
  try {
    const decoded = _bech32.decode(str as `${string}1${string}`, 5000);
    return { hrp: decoded.prefix, data: Array.from(decoded.words) };
  } catch {
    return null;
  }
}

// ── Nostr-specific helpers ──

export function npubEncode(pubkey: string | Uint8Array): string {
  const bytes = typeof pubkey === 'string' ? hexToBytes(pubkey) : pubkey;
  if (bytes.length !== 32) throw new Error('Invalid pubkey length');
  const data = convertBits(Array.from(bytes), 8, 5, true);
  return bech32Encode('npub', data!);
}

export function npubDecode(npub: string): string {
  const decoded = bech32Decode(npub);
  if (!decoded || decoded.hrp !== 'npub') throw new Error('Invalid npub');
  const bytes = convertBits(decoded.data, 5, 8, false);
  if (!bytes || bytes.length !== 32) throw new Error('Invalid npub data');
  return bytesToHex(new Uint8Array(bytes));
}

export function nsecEncode(privkey: string | Uint8Array): string {
  const bytes = typeof privkey === 'string' ? hexToBytes(privkey) : privkey;
  if (bytes.length !== 32) throw new Error('Invalid privkey length');
  const data = convertBits(Array.from(bytes), 8, 5, true);
  return bech32Encode('nsec', data!);
}

export function nsecDecode(nsec: string): string {
  const decoded = bech32Decode(nsec);
  if (!decoded || decoded.hrp !== 'nsec') throw new Error('Invalid nsec');
  const bytes = convertBits(decoded.data, 5, 8, false);
  if (!bytes || bytes.length !== 32) throw new Error('Invalid nsec data');
  return bytesToHex(new Uint8Array(bytes));
}

