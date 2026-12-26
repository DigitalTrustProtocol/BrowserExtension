/**
 * Cryptographic Utility Functions
 *
 * Re-exports from @noble/hashes and provides helpers used throughout crypto modules.
 *
 * @module lib/crypto/utils
 */

import { bytesToHex as _bytesToHex, hexToBytes as _hexToBytes, concatBytes as _concatBytes } from '@noble/hashes/utils.js';
import { sha256 as _sha256 } from '@noble/hashes/sha2.js';

export const hexToBytes: (hex: string) => Uint8Array = _hexToBytes;
export const bytesToHex: (bytes: Uint8Array) => string = _bytesToHex;
export const concatBytes: (...arrays: Uint8Array[]) => Uint8Array = _concatBytes;

export function randomBytes(len: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(len));
}

export function randomHex(byteLength: number): string {
  return bytesToHex(randomBytes(byteLength));
}

export function sha256(data: Uint8Array): Uint8Array {
  return _sha256(data);
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// ── Base64 helpers ──

export function arrayToBase64(arr: Uint8Array): string {
  const chunks: string[] = [];
  const chunkSize = 8192;
  for (let i = 0; i < arr.length; i += chunkSize) {
    chunks.push(String.fromCharCode(...arr.subarray(i, i + chunkSize)));
  }
  return btoa(chunks.join(''));
}

export function base64ToArray(b64: string): Uint8Array {
  const binary = atob(b64);
  const arr = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) arr[i] = binary.charCodeAt(i);
  return arr;
}
