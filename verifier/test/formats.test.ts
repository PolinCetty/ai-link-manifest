import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePipeRows } from '../src/formats.ts';

test('rows split at line feeds, fields at pipes', () => {
  assert.deepEqual(parsePipeRows('Acme|acme.example|Dallas\nBeta|beta.example'), {
    ok: true,
    rows: [
      ['Acme', 'acme.example', 'Dallas'],
      ['Beta', 'beta.example'],
    ],
  });
});

test('CRLF breaks rows; blank lines and a trailing break are skipped', () => {
  assert.deepEqual(parsePipeRows('Acme\r\nBeta\n\nGamma\n'), { ok: true, rows: [['Acme'], ['Beta'], ['Gamma']] });
});

test('empty fields, a bare name and an empty payload are all valid', () => {
  assert.deepEqual(parsePipeRows('Acme||Dallas|'), { ok: true, rows: [['Acme', '', 'Dallas', '']] });
  assert.deepEqual(parsePipeRows('|'), { ok: true, rows: [['', '']] });
  assert.deepEqual(parsePipeRows('Acme'), { ok: true, rows: [['Acme']] });
  assert.deepEqual(parsePipeRows(''), { ok: true, rows: [] });
});

test('control characters other than the line breaks are refused', () => {
  for (const text of ['Acme\tFreight', 'Acme\u0000', 'Acme\rBeta', 'Acme\u007f', 'Acme\u0085', 'Acme\u001b[31m']) {
    assert.equal(parsePipeRows(text).ok, false, JSON.stringify(text));
  }
});

test('non-control Unicode is content, including the line separator', () => {
  assert.equal(parsePipeRows('Café\u2028Nord|€').ok, true);
});
