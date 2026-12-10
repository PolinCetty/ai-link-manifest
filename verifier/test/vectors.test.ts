/**
 * Runs every case in test-vectors/ through verify(), and checks the vectors
 * themselves: enough of them, every reason code covered, every fixture used,
 * and the generated files up to date with scripts/generate-vectors.ts.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { verify, verifyText } from '../src/verify.ts';
import { REASON_CODES } from '../src/reasons.ts';
import { buildVectorFiles, VECTORS_DIR } from '../scripts/generate-vectors.ts';
import { readRepoJson, readRepoText } from './support/files.ts';

interface VectorCase {
  id: string;
  description: string;
  manifest: string;
  keys: string;
  url: string;
  expect: Record<string, unknown>;
  /** "text": run verifyText on the two files as text, not verify on the parsed values. */
  read?: 'text';
}

const load = (file: string): VectorCase[] => (readRepoJson(`test-vectors/${file}`) as { cases: VectorCase[] }).cases;
const mustPass = load('must-pass.json');
const mustFail = load('must-fail.json');
const fixture = (path: string): unknown => readRepoJson(`test-vectors/${path}`);
const run = (c: VectorCase): unknown =>
  c.read === 'text'
    ? verifyText(c.url, readRepoText(`test-vectors/${c.manifest}`), readRepoText(`test-vectors/${c.keys}`))
    : verify(c.url, fixture(c.manifest), fixture(c.keys));

for (const c of mustPass) {
  test(`must pass: ${c.id}`, () => {
    assert.equal(c.expect.ok, true);
    assert.deepEqual(run(c), c.expect, c.description);
  });
}

for (const c of mustFail) {
  test(`must fail: ${c.id}`, () => {
    assert.equal(c.expect.ok, false);
    assert.deepEqual(run(c), c.expect, c.description);
  });
}

test('there are at least 25 vectors, with unique ids', () => {
  const ids = [...mustPass, ...mustFail].map((c) => c.id);
  assert.ok(ids.length >= 25, `only ${ids.length} vectors`);
  assert.equal(new Set(ids).size, ids.length);
});

test('the must-fail vectors cover every reason code', () => {
  const covered = new Set(mustFail.map((c) => c.expect.reason));
  assert.deepEqual(REASON_CODES.filter((code) => !covered.has(code)), []);
  assert.deepEqual([...covered].filter((code) => !REASON_CODES.includes(code as never)), []);
});

test('the duplicate-member files pass verify() once parsed, which is why they are text cases', () => {
  for (const c of mustFail.filter((v) => v.read === 'text')) {
    assert.equal(verify(c.url, fixture(c.manifest), fixture(c.keys)).ok, true, c.id);
  }
});

test('every manifest and key set is used by some vector', () => {
  const used = new Set([...mustPass, ...mustFail].flatMap((c) => [c.manifest, c.keys]));
  for (const folder of ['manifests', 'key-sets']) {
    for (const name of readdirSync(join(VECTORS_DIR, folder))) {
      assert.ok(used.has(`${folder}/${name}`), `${folder}/${name} is not used`);
    }
  }
});

test('the generated manifests and key sets match scripts/generate-vectors.ts', () => {
  for (const [path, text] of buildVectorFiles()) {
    assert.equal(readRepoText(`test-vectors/${path}`), text, `test-vectors/${path} is out of date: run "npm run vectors"`);
  }
});
