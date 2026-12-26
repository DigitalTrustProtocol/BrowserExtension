/**
 * secp256k1 — Thin wrapper over @noble/curves
 *
 * Public key derivation and the curve order via noble's audited implementation.
 *
 * @module lib/crypto/secp256k1
 */

import { secp256k1, schnorr } from '@noble/curves/secp256k1.js';

export const N: bigint = secp256k1.Point.Fn.ORDER;

export function getPublicKey(privkey: Uint8Array): Uint8Array {
  return schnorr.getPublicKey(privkey);
}

