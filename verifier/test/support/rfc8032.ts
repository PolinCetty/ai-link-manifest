/**
 * The Ed25519 test keys published in RFC 8032, section 7.1.
 *
 * These are PUBLIC test keys. The secret half of TEST 1 is printed in the RFC,
 * so anyone can sign anything with it, and a signature from it proves nothing.
 * They exist here only to make the test vectors reproducible. Never use them,
 * or anything they sign, outside tests, and never put a real key in this repo.
 */
import { createPrivateKey, type KeyObject } from 'node:crypto';
import { Buffer } from 'node:buffer';

/** RFC 8032 section 7.1, TEST 1. The test vectors are signed with this key. */
export const TEST1 = {
  secretKeyHex: '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60',
  publicKeyHex: 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a',
  /** The RFC's signature over the empty message. */
  emptyMessageSignatureHex:
    'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b',
  /** The public key as a JWK "x" (RFC 8037 appendix A.2 uses this same key). */
  x: '11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo',
  /** Its RFC 7638 thumbprint, as given in RFC 8037 appendix A.3. */
  thumbprint: 'kPrK_qmxVWaYVA9wwBF6Iuo3vVzz7TxHCTwXBygrS4k',
} as const;

/** RFC 8032 section 7.1, TEST 2. Only its public key is used: a key the vectors are not signed with. */
export const TEST2 = {
  publicKeyHex: '3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c',
  x: 'PUAXw-hDiVqStwqnTRt-vJyYLM8uxJaMwM1V8Sr0Zgw',
} as const;

/** PKCS #8 wrapping for a raw 32-byte Ed25519 secret key (RFC 8410). */
const PKCS8_ED25519_PREFIX = '302e020100300506032b657004220420';

export function privateKeyFromSecretHex(secretKeyHex: string): KeyObject {
  return createPrivateKey({
    key: Buffer.from(PKCS8_ED25519_PREFIX + secretKeyHex, 'hex'),
    format: 'der',
    type: 'pkcs8',
  });
}

export function test1PrivateKey(): KeyObject {
  return privateKeyFromSecretHex(TEST1.secretKeyHex);
}
