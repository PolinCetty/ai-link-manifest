import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPart, planParts, buildPartLinks, partsStatus, countAcrossParts, partUseId, MAX_PARTS } from '../src/parts.ts';
import { decodeFragment } from '../src/codec.ts';

const rows = (n: number): string[][] => Array.from({ length: n }, (_, i) => [`Acme & Sons ${i + 1}`, 'Fort Worth', `(214) 555-${1000 + i}`]);

test('a marker is taken off the front and the rest is handed on unchanged', () => {
  assert.deepEqual(readPart('#part=2.3&d=a%7Cb&n=1'), { fragment: '#d=a%7Cb&n=1', part: { index: 2, total: 3 }, problem: null });
  assert.deepEqual(readPart('part=1.1&c=a;b&n=1'), { fragment: 'c=a;b&n=1', part: { index: 1, total: 1 }, problem: null });
});

test('a link with no marker is a single link', () => {
  assert.deepEqual(readPart('#d=a%7Cb&n=1'), { fragment: '#d=a%7Cb&n=1', part: null, problem: null });
  assert.deepEqual(readPart(''), { fragment: '', part: null, problem: null });
  // Only a leading marker counts: "part=" inside the data is data.
  assert.equal(readPart('#d=part=2.3%7Cb').part, null);
});

test('a marker that cannot be used is reported, and the link still reads as a single link', () => {
  for (const bad of ['0.3', '4.3', '2', '2.', '.3', '2.3.4', '02.3', '2.03', '2of3', '2/3', '-1.3', '1.100', 'x', '']) {
    const r = readPart(`#part=${bad}&d=a%7Cb&n=1`);
    assert.equal(r.problem, 'bad_part', bad);
    assert.equal(r.part, null, bad);
    assert.equal(r.fragment, '#d=a%7Cb&n=1', bad);
  }
  assert.equal(readPart(`#part=99.${MAX_PARTS}&d=a`).part?.index, 99);
});

test('readPart never throws', () => {
  for (const v of [undefined, null, 5, {}, '#part=', '#part', 'part=1.1', '#part=1.1&', '&part=1.2']) {
    assert.doesNotThrow(() => readPart(v as never));
  }
});

test('a link cut short still says which part it was', () => {
  const [, second] = buildPartLinks('https://example.com/add?k=shipper', rows(50), { maxRows: 25 });
  const cut = second.slice(0, second.length - 40);
  const r = readPart(cut.slice(cut.indexOf('#')));
  assert.deepEqual(r.part, { index: 2, total: 2 });
  const read = decodeFragment(r.fragment, { columns: 3, expectCount: true });
  assert.equal(read.complete, false);
});

test('planParts keeps order and sizes, and refuses a silly plan', () => {
  assert.deepEqual(planParts([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(planParts([], 20), [[]]);
  assert.throws(() => planParts([1], 0), RangeError);
  assert.throws(() => planParts(Array.from({ length: 100 }, () => 1), 1), RangeError);
});

test('built parts round-trip, in both formats, and a single part carries no marker', () => {
  for (const format of ['pct', 'compact'] as const) {
    const all = rows(53);
    const links = buildPartLinks('https://example.com/add?k=shipper', all, { maxRows: 20, format });
    assert.equal(links.length, 3);
    const back: string[][] = [];
    links.forEach((link, i) => {
      const r = readPart(link.slice(link.indexOf('#')));
      assert.deepEqual(r.part, { index: i + 1, total: 3 });
      const read = decodeFragment(r.fragment, { columns: 3, expectCount: true });
      assert.equal(read.complete, true, format);
      back.push(...read.rows);
    });
    assert.deepEqual(back, all, format);
  }
  const [only] = buildPartLinks('https://example.com/add', rows(3), { maxRows: 20 });
  assert.equal(only.includes('part='), false);
});

test('partsStatus says what is missing and notices a changed total', () => {
  assert.deepEqual(partsStatus([]), { complete: false, missing: [], totalsDisagree: false, total: null });
  assert.deepEqual(partsStatus([{ index: 2, total: 3 }]), { complete: false, missing: [1, 3], totalsDisagree: false, total: 3 });
  assert.equal(partsStatus([{ index: 1, total: 2 }, { index: 2, total: 2 }, { index: 2, total: 2 }]).complete, true);
  const mixed = partsStatus([{ index: 1, total: 2 }, { index: 2, total: 5 }]);
  assert.equal(mixed.totalsDisagree, true);
  assert.equal(mixed.complete, false);
});

test('a grant is spent once per part', () => {
  assert.equal(partUseId('abc', null), 'abc');
  assert.equal(partUseId('abc', { index: 2, total: 3 }), 'abc.2');
  assert.notEqual(partUseId('abc', { index: 1, total: 3 }), partUseId('abc', { index: 2, total: 3 }));
});

test('the count is judged across the set: a moved cut is fine, a lost row is not', () => {
  // Seen on 9 Dec 2026: twelve links, six cut a row or two early or late, every one saying 20, no row missing.
  const moved = [20, 20, 20, 21, 19, 20, 21, 22, 20, 20, 21, 16].map((rowsRead) => ({ rowsRead, declared: 20 }));
  const a = countAcrossParts(moved);
  assert.equal(a.agrees, true);
  assert.deepEqual(a.offParts, [3, 4, 6, 7, 10, 11]);
  assert.equal(a.rowsRead, 240);

  const lost = countAcrossParts([{ rowsRead: 20, declared: 20 }, { rowsRead: 17, declared: 20 }]);
  assert.equal(lost.agrees, false);
  assert.deepEqual(lost.offParts, [1]);

  const unmarked = countAcrossParts([{ rowsRead: 20, declared: 20 }, { rowsRead: 20, declared: null }]);
  assert.equal(unmarked.allDeclared, false);
  assert.equal(unmarked.agrees, false);
  assert.equal(countAcrossParts([]).agrees, false);
});
