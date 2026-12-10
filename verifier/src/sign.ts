/**
 * Signing, for tooling and tests: the test-vector generator uses it, and the
 * signing tool (build order step 4) will. The verifier itself never signs.
 */
import { createPublicKey, sign as ed25519Sign, type KeyObject } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { canonicalize } from './jcs.ts';
import { jwkThumbprint } from './keys.ts';
import { JWS_ALG, signingPayload } from './signature.ts';
import { base64urlEncode, utf8Encode } from './encoding.ts';

export interface CompactJws {
  protectedB64: string;
  payloadB64: string;
  signatureB64: string;
}

/**
 * Sign a JWS (RFC 7515) with Ed25519. The header is serialized with JCS, so the
 * same header, payload and key always give the same JWS.
 */
export function signJws(header: Record<string, unknown>, payload: Uint8Array, privateKey: KeyObject): CompactJws {
  const protectedB64 = base64urlEncode(utf8Encode(canonicalize(header)));
  const payloadB64 = base64urlEncode(payload);
  const signature = ed25519Sign(null, Buffer.from(`${protectedB64}.${payloadB64}`, 'ascii'), privateKey);
  return { protectedB64, payloadB64, signatureB64: base64urlEncode(signature) };
}

/** The RFC 7638 thumbprint of an Ed25519 key's public half. */
export function keyThumbprint(key: KeyObject): string {
  const jwk = createPublicKey(key).export({ format: 'jwk' });
  if (jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' || typeof jwk.x !== 'string') {
    throw new TypeError('an Ed25519 key is required');
  }
  return jwkThumbprint({ kty: 'OKP', crv: 'Ed25519', x: jwk.x });
}

/**
 * Return a copy of the manifest with a "signature" member, replacing any old
 * one. It signs whatever JSON it is given; run checkManifest before publishing.
 */
export function signManifest<T extends Record<string, unknown>>(manifest: T, privateKey: KeyObject): T & { signature: string } {
  const jws = signJws({ alg: JWS_ALG, kid: keyThumbprint(privateKey) }, signingPayload(manifest), privateKey);
  const unsigned: Record<string, unknown> = { ...manifest };
  delete unsigned.signature;
  return { ...unsigned, signature: `${jws.protectedB64}..${jws.signatureB64}` } as T & { signature: string };
}
