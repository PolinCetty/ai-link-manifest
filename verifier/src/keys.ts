/**
 * Key sets in the Web Bot Auth key directory format: a JWKS (RFC 7517
 * section 5) served at /.well-known/http-message-signatures-directory.
 *
 * Only Ed25519 keys are used: kty "OKP", crv "Ed25519", and x, the 32-byte
 * public key in base64url (RFC 8037). A key is named by its RFC 7638 JWK
 * thumbprint, which is how Web Bot Auth names keys too. A "kid" member in the
 * JWK is ignored; the thumbprint is always computed. Keys of other types, and
 * keys whose "use" is not "sig", are skipped, since a directory may hold them.
 * "nbf" and "exp", when present, are NumericDate seconds.
 */
import { createHash, createPublicKey, type KeyObject } from 'node:crypto';
import { canonicalize } from './jcs.ts';
import { base64urlDecode } from './encoding.ts';
import { isPlainObject } from './util.ts';

export interface Ed25519PublicJwk {
  kty: 'OKP';
  crv: 'Ed25519';
  x: string;
}

export interface UsableKey {
  /** RFC 7638 thumbprint of the key. */
  kid: string;
  key: KeyObject;
  nbf?: number;
  exp?: number;
}

export type KeySetResult = { ok: true; keys: UsableKey[] } | { ok: false; message: string };

/**
 * RFC 7638 JWK SHA-256 thumbprint of an Ed25519 public key, in base64url
 * without padding. The hashed members are crv, kty and x (RFC 8037 appendix
 * A.3), serialized in that order with no whitespace, which is also their JCS form.
 */
export function jwkThumbprint(jwk: Ed25519PublicJwk): string {
  const members = canonicalize({ crv: jwk.crv, kty: jwk.kty, x: jwk.x });
  return createHash('sha256').update(members, 'utf8').digest('base64url');
}

export function readKeySet(keySet: unknown): KeySetResult {
  if (!isPlainObject(keySet) || !Array.isArray(keySet.keys)) {
    return { ok: false, message: 'a key set must be an object whose "keys" member is an array' };
  }
  const keys: UsableKey[] = [];
  for (const [i, jwk] of keySet.keys.entries()) {
    if (!isPlainObject(jwk)) return { ok: false, message: `keys[${i}] is not an object` };
    if (jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519') continue;
    if (jwk.use !== undefined && jwk.use !== 'sig') continue;
    const raw = typeof jwk.x === 'string' ? base64urlDecode(jwk.x) : null;
    if (raw === null || raw.length !== 32) {
      return { ok: false, message: `keys[${i}].x is not 32 bytes of base64url` };
    }
    for (const member of ['nbf', 'exp'] as const) {
      const value = jwk[member];
      if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value))) {
        return { ok: false, message: `keys[${i}].${member} is not a NumericDate` };
      }
    }
    const x = jwk.x as string;
    let key: KeyObject;
    try {
      key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' });
    } catch {
      return { ok: false, message: `keys[${i}] is not a usable Ed25519 public key` };
    }
    const usable: UsableKey = { kid: jwkThumbprint({ kty: 'OKP', crv: 'Ed25519', x }), key };
    if (typeof jwk.nbf === 'number') usable.nbf = jwk.nbf;
    if (typeof jwk.exp === 'number') usable.exp = jwk.exp;
    keys.push(usable);
  }
  return { ok: true, keys };
}
