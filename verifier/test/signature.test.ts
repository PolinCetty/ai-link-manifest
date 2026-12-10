import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, sign } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { verifyManifestSignature, signingPayload } from '../src/signature.ts';
import { signJws, signManifest, keyThumbprint } from '../src/sign.ts';
import { jwkThumbprint } from '../src/keys.ts';
import { canonicalize } from '../src/jcs.ts';
import { TEST1, TEST2, test1PrivateKey } from './support/rfc8032.ts';
import { clone, readRepoJson } from './support/files.ts';

const key = test1PrivateKey();
const test1Keys = { keys: [{ kty: 'OKP', crv: 'Ed25519', x: TEST1.x }] };
const signedExample = readRepoJson('test-vectors/manifests/prospects-fyi.json') as Record<string, unknown>;
const b64 = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');

/** The example manifest with its signature replaced by one built from these parts. */
function withSignature(header: string, signature: string, payload = ''): Record<string, unknown> {
  return { ...clone(signedExample), signature: `${header}.${payload}.${signature}` };
}
const [goodHeader = '', , goodSignature = ''] = String(signedExample.signature).split('.');

/**
 * The example with a detached JWS whose header is this exact text, carrying a
 * real TEST 1 signature over it. Only the header rule can then refuse it.
 */
function withSignedHeader(headerText: string): Record<string, unknown> {
  const headerB64 = b64(headerText);
  const payloadB64 = Buffer.from(signingPayload(signedExample)).toString('base64url');
  const signature = sign(null, Buffer.from(`${headerB64}.${payloadB64}`, 'ascii'), key).toString('base64url');
  return withSignature(headerB64, signature);
}

test('withSignedHeader builds a signature that passes when the header is right', () => {
  assert.equal(verifyManifestSignature(withSignedHeader(`{"alg":"EdDSA","kid":"${TEST1.thumbprint}"}`), test1Keys).ok, true);
  assert.equal(verifyManifestSignature(withSignedHeader(`{"kid":"${TEST1.thumbprint}","alg":"EdDSA"}`), test1Keys).ok, true);
});

test('RFC 8032 section 7.1 TEST 1: public key and the signature over the empty message', () => {
  assert.equal(Buffer.from(createPublicKey(key).export({ format: 'jwk' }).x ?? '', 'base64url').toString('hex'), TEST1.publicKeyHex);
  assert.equal(sign(null, Buffer.alloc(0), key).toString('hex'), TEST1.emptyMessageSignatureHex);
  assert.equal(Buffer.from(TEST2.x, 'base64url').toString('hex'), TEST2.publicKeyHex);
});

test('RFC 8037 appendix A.3: JWK thumbprint of the TEST 1 key', () => {
  assert.equal(jwkThumbprint({ kty: 'OKP', crv: 'Ed25519', x: TEST1.x }), TEST1.thumbprint);
  assert.equal(keyThumbprint(key), TEST1.thumbprint);
});

test('RFC 8037 appendix A.4: JWS signing input and signature', () => {
  const jws = signJws({ alg: 'EdDSA' }, Buffer.from('Example of Ed25519 signing', 'utf8'), key);
  assert.equal(
    `${jws.protectedB64}.${jws.payloadB64}.${jws.signatureB64}`,
    'eyJhbGciOiJFZERTQSJ9.RXhhbXBsZSBvZiBFZDI1NTE5IHNpZ25pbmc.hgyY0il_MGCjP0JzlnLWG1PPOt7-09PGcvMg3AIbQR6dWbhijcNR4ki4iylGjg5BhVsPt9g7sVvpAr_MuM0KAg',
  );
});

test('the signed example manifest checks out against the TEST 1 key', () => {
  assert.deepEqual(verifyManifestSignature(signedExample, test1Keys), { ok: true, reason: null, kid: TEST1.thumbprint });
});

test('signing is deterministic and reproduces the committed example', () => {
  const unsigned = clone(signedExample);
  delete unsigned.signature;
  assert.equal(signManifest(unsigned, key).signature, signedExample.signature);
  assert.equal(signManifest(signedExample, key).signature, signedExample.signature, 'an old signature is replaced, not signed over');
});

test('the header is exactly {"alg":"EdDSA","kid":<thumbprint>}', () => {
  assert.equal(Buffer.from(goodHeader, 'base64url').toString('utf8'), `{"alg":"EdDSA","kid":"${TEST1.thumbprint}"}`);
});

test('the payload is JCS of the manifest without its signature member', () => {
  const unsigned = clone(signedExample);
  delete unsigned.signature;
  assert.equal(Buffer.from(signingPayload(signedExample)).toString('utf8'), canonicalize(unsigned));
});

test('member order and whitespace do not matter', () => {
  const reordered = Object.fromEntries(Object.entries(clone(signedExample)).reverse());
  assert.equal(verifyManifestSignature(reordered, test1Keys).ok, true);
  const reparsed: unknown = JSON.parse(JSON.stringify(signedExample, null, 4));
  assert.equal(verifyManifestSignature(reparsed, test1Keys).ok, true);
});

test('any change to the signed content breaks the signature', () => {
  const changes: Array<(m: Record<string, unknown>) => void> = [
    (m) => {
      m.contact = 'someone-else@prospects.fyi';
    },
    (m) => {
      m.extra = true;
    },
    (m) => {
      delete m.prompts;
    },
    (m) => {
      (m.links as Array<Record<string, unknown>>)[0]!.effect = 'none';
    },
  ];
  for (const change of changes) {
    const m = clone(signedExample);
    change(m);
    assert.equal(verifyManifestSignature(m, test1Keys).reason, 'bad_signature');
  }
});

test('missing_signature when there is no signature member', () => {
  const m = clone(signedExample);
  delete m.signature;
  assert.deepEqual(verifyManifestSignature(m, test1Keys), { ok: false, reason: 'missing_signature', kid: null });
});

test('bad_manifest when the manifest is not an object or cannot be canonicalized', () => {
  assert.equal(verifyManifestSignature([], test1Keys).reason, 'bad_manifest');
  assert.equal(verifyManifestSignature(null, test1Keys).reason, 'bad_manifest');
  const loneSurrogate = { ...clone(signedExample), note: JSON.parse('"\\ud800"') as string };
  assert.equal(verifyManifestSignature(loneSurrogate, test1Keys).reason, 'bad_manifest');
});

test('bad_signature for every rule of the JWS form', () => {
  const cases: Array<[string, unknown]> = [
    ['not a string', { ...clone(signedExample), signature: 42 }],
    ['two parts', { ...clone(signedExample), signature: `${goodHeader}.${goodSignature}` }],
    ['four parts', { ...clone(signedExample), signature: `${goodHeader}...${goodSignature}` }],
    ['attached payload', withSignature(goodHeader, goodSignature, Buffer.from(signingPayload(signedExample)).toString('base64url'))],
    ['empty header', withSignature('', goodSignature)],
    ['header outside base64url', withSignature(`${goodHeader}+`, goodSignature)],
    ['header with padding', withSignature(`${goodHeader}=`, goodSignature)],
    ['signature 63 bytes', withSignature(goodHeader, Buffer.from(goodSignature, 'base64url').subarray(1).toString('base64url'))],
    ['signature not canonical base64url', withSignature(goodHeader, `${goodSignature.slice(0, -1)}B`)],
    ['signature from another manifest', withSignature(goodHeader, signManifest({ other: true }, key).signature.split('.')[2] ?? '')],
  ];
  for (const [name, manifest] of cases) {
    assert.equal(verifyManifestSignature(manifest, test1Keys).reason, 'bad_signature', name);
  }
});

test('bad_signature for every header rule, each with a real signature over that header', () => {
  const kid = TEST1.thumbprint;
  const cases: Array<[string, string]> = [
    ['header not JSON', 'alg=EdDSA'],
    ['header is an array', '["EdDSA"]'],
    ['header without kid', '{"alg":"EdDSA"}'],
    ['header with typ', `{"alg":"EdDSA","kid":"${kid}","typ":"JOSE"}`],
    ['header with crit', `{"alg":"EdDSA","kid":"${kid}","crit":["exp"]}`],
    ['alg ES256', `{"alg":"ES256","kid":"${kid}"}`],
    ['alg Ed25519 (the RFC 9864 name, not accepted by this proposal)', `{"alg":"Ed25519","kid":"${kid}"}`],
    ['alg none', `{"alg":"none","kid":"${kid}"}`],
    ['kid not a thumbprint', '{"alg":"EdDSA","kid":"key-1"}'],
    ['kid not a string', '{"alg":"EdDSA","kid":7}'],
  ];
  for (const [name, headerText] of cases) {
    assert.equal(verifyManifestSignature(withSignedHeader(headerText), test1Keys).reason, 'bad_signature', name);
  }
});

test('bad_key_set for a key set that is not a JWKS of well-formed keys', () => {
  const ed = (extra: Record<string, unknown>) => ({ keys: [{ kty: 'OKP', crv: 'Ed25519', x: TEST1.x, ...extra }] });
  const cases: Array<[string, unknown]> = [
    ['null', null],
    ['an array of keys', [{ kty: 'OKP', crv: 'Ed25519', x: TEST1.x }]],
    ['keys not an array', { keys: { kty: 'OKP' } }],
    ['no keys member', {}],
    ['an entry that is not an object', { keys: ['key'] }],
    ['x of 31 bytes', ed({ x: Buffer.alloc(31, 1).toString('base64url') })],
    ['x not a string', ed({ x: 7 })],
    ['x with padding', ed({ x: `${TEST1.x}=` })],
    ['nbf as a string', ed({ nbf: '2026-01-01' })],
    ['exp not finite', ed({ exp: Number.POSITIVE_INFINITY })],
  ];
  for (const [name, keys] of cases) {
    assert.equal(verifyManifestSignature(signedExample, keys).reason, 'bad_key_set', name);
  }
});

test('unknown_key when no usable Ed25519 key has the kid', () => {
  assert.equal(verifyManifestSignature(signedExample, { keys: [] }).reason, 'unknown_key');
  assert.equal(verifyManifestSignature(signedExample, { keys: [{ kty: 'OKP', crv: 'Ed25519', x: TEST2.x }] }).reason, 'unknown_key');
  // A key whose use is not "sig" is skipped.
  assert.equal(
    verifyManifestSignature(signedExample, { keys: [{ kty: 'OKP', crv: 'Ed25519', x: TEST1.x, use: 'enc' }] }).reason,
    'unknown_key',
  );
  // Other key types are skipped, even when malformed.
  assert.equal(verifyManifestSignature(signedExample, { keys: [{ kty: 'RSA', n: 'x' }] }).reason, 'unknown_key');
});

test('a kid member in the JWK is ignored; the thumbprint is computed', () => {
  const keys = { keys: [{ kty: 'OKP', crv: 'Ed25519', x: TEST1.x, kid: 'something-else' }] };
  assert.equal(verifyManifestSignature(signedExample, keys).ok, true);
});

test('nbf and exp bound the time a key is good', () => {
  const keys = { keys: [{ kty: 'OKP', crv: 'Ed25519', x: TEST1.x, nbf: 1000, exp: 2000 }] };
  const at = (now: number) => verifyManifestSignature(signedExample, keys, { now }).reason;
  assert.equal(at(999.5), 'key_not_valid_now');
  assert.equal(at(1000), null);
  assert.equal(at(1999.9), null);
  assert.equal(at(2000), 'key_not_valid_now');
});
