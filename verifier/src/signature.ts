/**
 * The manifest signature, as docs/decisions/0001-signature-envelope.md
 * proposes (PROPOSED, not yet in SPEC.md):
 *
 * - The manifest's top-level "signature" member holds a detached compact JWS
 *   (RFC 7515, appendix F): BASE64URL(header) + ".." + BASE64URL(signature).
 * - The protected header is exactly {"alg":"EdDSA","kid":<thumbprint>}, where
 *   kid is the RFC 7638 thumbprint of the signing key.
 * - The JWS payload is the UTF-8 of the RFC 8785 (JCS) canonical form of the
 *   manifest with the top-level "signature" member removed. It is detached:
 *   the signature covers it, but it is not repeated inside the JWS.
 */
import { verify as ed25519Verify } from 'node:crypto';
import { Buffer } from 'node:buffer';
import type { ReasonCode } from './reasons.ts';
import { canonicalize } from './jcs.ts';
import { readKeySet } from './keys.ts';
import { base64urlDecode, base64urlEncode, utf8Decode, utf8Encode } from './encoding.ts';
import { isPlainObject } from './util.ts';

export const JWS_ALG = 'EdDSA';

export type SignatureResult =
  | { ok: true; reason: null; kid: string }
  | { ok: false; reason: ReasonCode; kid: string | null };

export interface SignatureOptions {
  /** The time to check key "nbf" and "exp" against, in seconds since the epoch. Defaults to now. */
  now?: number;
}

interface DetachedJws {
  protectedB64: string;
  kid: string;
  signature: Uint8Array;
}

const THUMBPRINT = /^[A-Za-z0-9_-]{43}$/;

/**
 * Check a manifest's signature against a key set (a JWKS as served by the
 * site's key directory). It does not check the rest of the manifest; use
 * checkManifest for that, or verify() for everything at once.
 */
export function verifyManifestSignature(
  manifest: unknown,
  keys: unknown,
  options: SignatureOptions = {},
): SignatureResult {
  if (!isPlainObject(manifest)) return { ok: false, reason: 'bad_manifest', kid: null };
  if (!Object.hasOwn(manifest, 'signature')) return { ok: false, reason: 'missing_signature', kid: null };
  const jws = parseDetachedJws(manifest.signature);
  if (jws === null) return { ok: false, reason: 'bad_signature', kid: null };
  const fail = (reason: ReasonCode): SignatureResult => ({ ok: false, reason, kid: jws.kid });

  const keySet = readKeySet(keys);
  if (!keySet.ok) return fail('bad_key_set');
  const key = keySet.keys.find((k) => k.kid === jws.kid);
  if (key === undefined) return fail('unknown_key');
  const now = options.now ?? Date.now() / 1000;
  if ((key.nbf !== undefined && now < key.nbf) || (key.exp !== undefined && now >= key.exp)) {
    return fail('key_not_valid_now');
  }

  let payload: Uint8Array;
  try {
    payload = signingPayload(manifest);
  } catch {
    return fail('bad_manifest');
  }
  const input = Buffer.from(`${jws.protectedB64}.${base64urlEncode(payload)}`, 'ascii');
  return ed25519Verify(null, input, key.key, jws.signature) ? { ok: true, reason: null, kid: jws.kid } : fail('bad_signature');
}

/** The bytes the signature covers: JCS of the manifest without its "signature" member. */
export function signingPayload(manifest: Record<string, unknown>): Uint8Array {
  const unsigned: Record<string, unknown> = { ...manifest };
  delete unsigned.signature;
  return utf8Encode(canonicalize(unsigned));
}

function parseDetachedJws(value: unknown): DetachedJws | null {
  if (typeof value !== 'string') return null;
  const parts = value.split('.');
  if (parts.length !== 3) return null;
  const [protectedB64 = '', payloadB64 = '', signatureB64 = ''] = parts;
  // Detached: the payload part is empty, and the verifier rebuilds it.
  if (payloadB64 !== '' || protectedB64 === '') return null;

  const headerBytes = base64urlDecode(protectedB64);
  const headerText = headerBytes === null ? null : utf8Decode(headerBytes);
  if (headerText === null) return null;
  let header: unknown;
  try {
    header = JSON.parse(headerText);
  } catch {
    return null;
  }
  // Exactly alg and kid. Anything else, "crit" included, is refused.
  if (!isPlainObject(header)) return null;
  const names = Object.keys(header).sort();
  if (names.length !== 2 || names[0] !== 'alg' || names[1] !== 'kid') return null;
  if (header.alg !== JWS_ALG || typeof header.kid !== 'string' || !THUMBPRINT.test(header.kid)) return null;

  const signature = base64urlDecode(signatureB64);
  if (signature === null || signature.length !== 64) return null;
  return { protectedB64, kid: header.kid, signature };
}
