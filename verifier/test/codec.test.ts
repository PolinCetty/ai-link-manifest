/** Runs every encoding vector, plus the writer rules the vectors cannot express. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLink,
  decodeFragment,
  encodePayloadText,
  encodeRows,
  extractLinks,
  rowsToText,
  WRITER_MUST_ENCODE,
} from '../src/codec.ts';
import { readRepoText } from './support/files.ts';

interface DecodeCase {
  name: string;
  fragment: string;
  columns?: number;
  repair?: boolean;
  expectCount?: boolean;
  expect: {
    ok: boolean;
    rows: string[][];
    status?: string[];
    repairs: string[];
    problems: string[];
    complete?: boolean | null;
  };
}
interface ExtractCase {
  name: string;
  answer: string;
  origin: string;
  expect: { url: string; notes: string[] }[];
}
interface RoundtripCase {
  name: string;
  rows: string[][];
  expectRows: string[][];
  expectEncodeProblems: string[];
}

const vectors = JSON.parse(readRepoText('test-vectors/encoding.json')) as {
  decode: DecodeCase[];
  extract: ExtractCase[];
  roundtrip: RoundtripCase[];
};

for (const c of vectors.decode) {
  test(`decode: ${c.name}`, () => {
    const opts: Parameters<typeof decodeFragment>[1] = {};
    if (c.columns !== undefined) opts.columns = c.columns;
    if (c.repair !== undefined) opts.repair = c.repair;
    if (c.expectCount !== undefined) opts.expectCount = c.expectCount;
    const r = decodeFragment(c.fragment, opts);
    assert.equal(r.ok, c.expect.ok);
    assert.deepEqual(r.rows, c.expect.rows);
    if (c.expect.status) assert.deepEqual(r.status, c.expect.status);
    assert.deepEqual(r.repairs.map((x) => x.code), c.expect.repairs);
    assert.deepEqual([...new Set(r.problems.map((x) => x.code))], c.expect.problems);
    if (c.expect.complete !== undefined) assert.equal(r.complete, c.expect.complete);
  });
}

for (const c of vectors.extract) {
  test(`extract: ${c.name}`, () => {
    const found = extractLinks(c.answer, c.origin).map((l) => ({ url: l.url, notes: l.notes }));
    assert.deepEqual(found, c.expect);
  });
}

for (const c of vectors.roundtrip) {
  test(`roundtrip: ${c.name}`, () => {
    assert.deepEqual(rowsToText(c.rows).problems.map((p) => p.code), c.expectEncodeProblems);
    const link = buildLink('https://example.com/add?k=a', c.rows);
    const [found] = extractLinks(`[Save](${link})`, 'https://example.com');
    assert.equal(found?.url, link);
    const r = decodeFragment(new URL(link).hash, { columns: c.rows[0]?.length, expectCount: true });
    assert.deepEqual(r.repairs, []);
    assert.equal(r.complete, true);
    // A trailing empty cell survives as a cell, so compare row by row.
    assert.deepEqual(r.rows, c.expectRows);
  });
}

test('the canonical writer encodes every character a writer must encode', () => {
  for (const [char, escape] of Object.entries(WRITER_MUST_ENCODE)) {
    assert.equal(encodePayloadText(char), escape, JSON.stringify(char));
  }
});

test('a link built by the canonical writer has no character that ends a markdown link or chat URL', () => {
  const link = buildLink('https://example.com/add', [['a b', '(c)', 'd\te', '<f>', '[g]', '"h"', '`i`']]);
  assert.doesNotMatch(link, /[\s()<>[\]"`]/);
});

test('the canonical link ends in a digit, so autolinkers do not trim it', () => {
  assert.match(buildLink('https://example.com/add', [['Acme Inc.']]), /\d$/);
  assert.match(buildLink('https://example.com/add', [['Acme Inc.']], { countParam: null }), /\.$/);
});

test('encodeRows is stable on plain text: most of the link stays readable', () => {
  assert.equal(encodeRows([['Acme', 'Dallas, TX'], ['Beta', 'a@b.example']]), 'Acme%7CDallas,%20TX%0ABeta%7Ca@b.example');
});

test('the reader accepts lower-case hex and over-encoding', () => {
  const r = decodeFragment('#d=%41cme%7cDallas%2c%20TX', { columns: 2 });
  assert.deepEqual(r.rows, [['Acme', 'Dallas, TX']]);
  assert.deepEqual(r.repairs, []);
});

test('a count that is not last is data, not an end marker', () => {
  const r = decodeFragment('#d=Smith&n=2%20Sons%7CTulsa', { columns: 2 });
  assert.deepEqual(r.rows, [['Smith&n=2 Sons', 'Tulsa']]);
  assert.equal(r.declaredCount, null);
  assert.deepEqual(r.repairs.map((x) => x.code), ['raw_ampersand']);
});

test('compact: round trip through every character class, read from "#c="', async () => {
  const { encodeCompactRows } = await import('../src/codec.ts');
  const rows = [['Acme & Sons (Texas)', '50% off', 'A+ credit', '#1 carrier'], ['Café Norte', "O'Brien; Inc!", 'snake_case', 'x/y:z']];
  const value = encodeCompactRows(rows);
  assert.doesNotMatch(value, /[\s()<>[\]"`|]/);
  const r = decodeFragment(`#c=${value}&n=2`, { columns: 4, expectCount: true });
  assert.deepEqual(r.rows, rows);
  assert.equal(r.complete, true);
  assert.deepEqual(r.repairs, []);
});

test('compact: a model that writes %20 instead of "_" still reads', () => {
  const r = decodeFragment('#c=Acme%20Freight;Dallas!Beta_Co;Austin&n=2', { columns: 2 });
  assert.deepEqual(r.rows, [['Acme Freight', 'Dallas'], ['Beta Co', 'Austin']]);
});

test('extractLinks stays fast on a long run of trailing markup that is not at the end', () => {
  const answer = `See https://prospects.fyi/add#d=Acme${'*'.repeat(5000)}a and done`;
  const t0 = performance.now();
  extractLinks(answer, 'https://prospects.fyi');
  assert.ok(performance.now() - t0 < 200, 'took too long');
  const found = extractLinks('Saved: https://prospects.fyi/add#d=Acme**.', 'https://prospects.fyi');
  assert.equal(found[0].url, 'https://prospects.fyi/add#d=Acme');
});
