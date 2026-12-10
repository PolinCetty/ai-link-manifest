// Manifest expiry and strict JSON: the two gaps decision 0001 left open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseStrictJson, verify, verifyText, signManifest, MAX_SIGNED_TEXT_CHARS, MAX_SIGNED_JSON_DEPTH, ISSUED_LEEWAY_SECONDS } from '../src/index.ts';
import { prospectsExample } from '../scripts/generate-vectors.ts';
import { test1PrivateKey, TEST1 } from './support/rfc8032.ts';

const VECTORS = new URL('../../test-vectors/', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, VECTORS), 'utf8');
const URL_OK = 'https://prospects.fyi/add?k=shipper#d=Acme%20Freight';
const KEYS = { keys: [{ kty: 'OKP', crv: 'Ed25519', x: TEST1.x }] };
const NOW = 1_800_000_000;
const signed = (extra: Record<string, unknown>) => signManifest({ ...prospectsExample(), ...extra }, test1PrivateKey());

test('a manifest inside its window verifies, and the times are covered by the signature', () => {
  const m = signed({ issued: NOW - 60, expires: NOW + 3600 });
  assert.equal(verify(URL_OK, m, KEYS, { now: NOW }).ok, true);
  const stretched = { ...m, expires: NOW + 999_999 };
  assert.equal(verify(URL_OK, stretched, KEYS, { now: NOW }).reason, 'bad_signature');
});

test('an expired manifest is refused, at the second it expires', () => {
  const m = signed({ issued: NOW - 7200, expires: NOW });
  assert.equal(verify(URL_OK, m, KEYS, { now: NOW - 1 }).ok, true);
  assert.equal(verify(URL_OK, m, KEYS, { now: NOW }).reason, 'manifest_not_valid_now');
  assert.equal(verify(URL_OK, m, KEYS, { now: NOW + 86_400 }).reason, 'manifest_not_valid_now');
});

test('a manifest issued in the future is refused past the leeway', () => {
  const m = signed({ issued: NOW + ISSUED_LEEWAY_SECONDS + 1, expires: NOW + 7200 });
  assert.equal(verify(URL_OK, m, KEYS, { now: NOW }).reason, 'manifest_not_valid_now');
  assert.equal(verify(URL_OK, m, KEYS, { now: NOW + 1 }).ok, true);
});

test('requireExpiry refuses a manifest with no expires; the default still accepts it', () => {
  const m = signed({});
  assert.equal(verify(URL_OK, m, KEYS, { now: NOW }).ok, true);
  assert.equal(verify(URL_OK, m, KEYS, { now: NOW, requireExpiry: true }).reason, 'manifest_not_valid_now');
  assert.equal(verify(URL_OK, signed({ expires: NOW + 1 }), KEYS, { now: NOW, requireExpiry: true }).ok, true);
});

test('unsigned times are never believed: the signature fails first', () => {
  const m = { ...signed({}), expires: NOW + 3600 };
  assert.equal(verify(URL_OK, m, KEYS, { now: NOW, requireExpiry: true }).reason, 'bad_signature');
});

test('the caller\'s "now" also governs key validity', () => {
  const keys = { keys: [{ kty: 'OKP', crv: 'Ed25519', x: TEST1.x, exp: NOW }] };
  assert.equal(verify(URL_OK, signed({}), keys, { now: NOW - 1 }).ok, true);
  assert.equal(verify(URL_OK, signed({}), keys, { now: NOW }).reason, 'key_not_valid_now');
});

test('parseStrictJson: plain JSON passes, and the value is what JSON.parse gives', () => {
  const text = '{"a":[1,{"b":"x,y{}[]\\"z"}],"c":{"a":1},"d":[{"a":1},{"a":2}]}';
  const r = parseStrictJson(text);
  assert.equal(r.ok, true);
  assert.deepEqual(r.ok && r.value, JSON.parse(text));
});

test('parseStrictJson: a repeated name is refused at any depth, escaped or not', () => {
  for (const [text, member] of [
    ['{"a":1,"a":2}', 'a'],
    ['{"x":{"k":1,"j":2,"k":3}}', 'k'],
    ['[{"ok":1},{"n":1,"n":1}]', 'n'],
    ['{"a":1,"\\u0061":2}', 'a'],
    ['{"":1,"":2}', ''],
    ['{"a\\"b":1,"a\\"b":2}', 'a"b'],
    ['{ "origin" : "https://evil.example" ,\n "origin" : "https://prospects.fyi" }', 'origin'],
  ] as const) {
    assert.deepEqual(parseStrictJson(text), { ok: false, problem: 'duplicate_member', member }, text);
  }
});

test('parseStrictJson: the same name in sibling objects, or as a value, is fine', () => {
  for (const text of ['[{"a":1},{"a":1}]', '{"a":{"a":{"a":1}}}', '{"a":"a","b":"a"}', '{"a":["a","a"]}', '"a"', '[]', '{}']) {
    assert.equal(parseStrictJson(text).ok, true, text);
  }
});

test('parseStrictJson: not JSON, not a string, too deep and too large are all refused without throwing', () => {
  assert.deepEqual(parseStrictJson('{"a":1,}'), { ok: false, problem: 'not_json' });
  assert.deepEqual(parseStrictJson(undefined), { ok: false, problem: 'not_json' });
  assert.deepEqual(parseStrictJson({ a: 1 }), { ok: false, problem: 'not_json' });
  const nest = (n: number): string => '['.repeat(n) + ']'.repeat(n);
  assert.equal(parseStrictJson(nest(MAX_SIGNED_JSON_DEPTH)).ok, true);
  assert.deepEqual(parseStrictJson(nest(MAX_SIGNED_JSON_DEPTH + 1)), { ok: false, problem: 'too_large' });
  assert.deepEqual(parseStrictJson(nest(200_000)), { ok: false, problem: 'too_large' });
  assert.deepEqual(parseStrictJson(`"${'x'.repeat(MAX_SIGNED_TEXT_CHARS)}"`), { ok: false, problem: 'too_large' });
});

test('verifyText: the published manifest and key set verify as text', () => {
  const r = verifyText(URL_OK, read('manifests/prospects-fyi.json'), read('key-sets/rfc8032-test1.json'));
  assert.equal(r.ok, true);
});

test('verifyText: a second "origin" slipped in front of the signed one is refused, though verify() on the parsed value passes', () => {
  const text = read('manifests/prospects-fyi.json');
  const doctored = text.replace('"origin":', '"origin": "https://evil.example",\n  "origin":');
  assert.notEqual(doctored, text);
  // JSON.parse keeps the last one, so the parsed value is the signed manifest and it passes.
  assert.equal(verify(URL_OK, JSON.parse(doctored), JSON.parse(read('key-sets/rfc8032-test1.json'))).ok, true);
  // The text is what a first-wins reader would act on, so the text is what gets refused.
  assert.equal(verifyText(URL_OK, doctored, read('key-sets/rfc8032-test1.json')).reason, 'duplicate_json_member');
});

test('verifyText: a doubled name inside a link entry, and in the key set, is refused', () => {
  const text = read('manifests/prospects-fyi.json');
  const doctored = text.replace('"effect":', '"effect": "none",\n      "effect":');
  assert.equal(verifyText(URL_OK, doctored, read('key-sets/rfc8032-test1.json')).reason, 'duplicate_json_member');
  const keys = read('key-sets/rfc8032-test1.json').replace('"kty":', '"kty": "EC", "kty":');
  assert.equal(verifyText(URL_OK, text, keys).reason, 'duplicate_json_member');
});

test('verifyText: text that is not JSON maps to the manifest and key set codes', () => {
  assert.equal(verifyText(URL_OK, 'not json', '{}').reason, 'bad_manifest');
  assert.equal(verifyText(URL_OK, read('manifests/prospects-fyi.json'), 'not json').reason, 'bad_key_set');
});
