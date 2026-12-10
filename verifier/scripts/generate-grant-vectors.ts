/**
 * Writes test-vectors/grants.json: one issued link and the ways it can arrive.
 *
 *   node scripts/generate-grant-vectors.ts          write it
 *   node scripts/generate-grant-vectors.ts --check  exit 1 if the file differs
 *
 * The key is the bytes 00 to 1f, a test key with no secret in it. HMAC is
 * deterministic, so each run writes the same bytes.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { importGrantKey, mintGrant, GRANT_PARAM } from '../src/grant.ts';

const FILE = fileURLToPath(new URL('../../test-vectors/grants.json', import.meta.url));
const KEY_HEX = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0')).join('');
const key = await importGrantKey(Uint8Array.from({ length: 32 }, (_, i) => i));

const ISSUED = 'https://example.com/add?k=shipper&p=general&x=x_units,x_vendor#d=';
const EXPIRES = 1_800_003_600; // one hour after NOW
const NOW = 1_800_000_000;
const minted = await mintGrant({ key, url: ISSUED, expires: EXPIRES });
const g = new URL(minted).searchParams.get(GRANT_PARAM)!;
const [expiry, tag] = g.split('.');
const rows = 'Northwind%20Fabrication%7CTulsa%2C%20OK%0AA%2FB%20Steel%7CDayton%2C%20TX';
const flip = (s: string) => s.slice(0, -1) + (s.endsWith('a') ? 'b' : 'a');

const cases = [
  { name: 'as issued, with rows written into the fragment', url: minted + rows, now: NOW, expect: { ok: true, reason: 'ok' } },
  { name: 'parameters reordered and a comma percent-encoded', url: `https://example.com/add?g=${g}&x=x_units%2Cx_vendor&p=general&k=shipper#d=${rows}`, now: NOW, expect: { ok: true, reason: 'ok' } },
  { name: 'tag written in capitals', url: `https://example.com/add?k=shipper&p=general&x=x_units,x_vendor&g=${expiry}.${tag.toUpperCase()}#d=${rows}`, now: NOW, expect: { ok: true, reason: 'ok' } },
  { name: 'no grant', url: `https://example.com/add?k=shipper&p=general&x=x_units,x_vendor#d=${rows}`, now: NOW, expect: { ok: false, reason: 'missing' } },
  { name: 'grant given twice', url: `${minted.replace('#d=', `&g=${g}#d=`)}${rows}`, now: NOW, expect: { ok: false, reason: 'repeated' } },
  { name: 'one character of the tag changed', url: `https://example.com/add?k=shipper&p=general&x=x_units,x_vendor&g=${expiry}.${flip(tag)}#d=${rows}`, now: NOW, expect: { ok: false, reason: 'mismatch' } },
  { name: 'tag one character short', url: `https://example.com/add?k=shipper&p=general&x=x_units,x_vendor&g=${expiry}.${tag.slice(0, -1)}#d=${rows}`, now: NOW, expect: { ok: false, reason: 'malformed' } },
  { name: 'tag with no expiry part', url: `https://example.com/add?k=shipper&p=general&x=x_units,x_vendor&g=${tag}#d=${rows}`, now: NOW, expect: { ok: false, reason: 'malformed' } },
  { name: 'expiry pushed later', url: `https://example.com/add?k=shipper&p=general&x=x_units,x_vendor&g=${(EXPIRES + 86_400).toString(36)}.${tag}#d=${rows}`, now: NOW, expect: { ok: false, reason: 'mismatch' } },
  { name: 'kind changed', url: minted.replace('k=shipper', 'k=carrier') + rows, now: NOW, expect: { ok: false, reason: 'mismatch' } },
  { name: 'an extra column dropped', url: minted.replace('x=x_units,x_vendor', 'x=x_units') + rows, now: NOW, expect: { ok: false, reason: 'mismatch' } },
  { name: 'a row target added', url: minted.replace('&g=', '&for=another-lead&g=') + rows, now: NOW, expect: { ok: false, reason: 'mismatch' } },
  { name: 'a parameter repeated', url: minted.replace('?k=shipper', '?k=shipper&k=shipper') + rows, now: NOW, expect: { ok: false, reason: 'mismatch' } },
  { name: 'same grant on another path', url: minted.replace('/add?', '/profile?') + rows, now: NOW, expect: { ok: false, reason: 'mismatch' } },
  { name: 'same grant on another origin', url: minted.replace('example.com', 'example.org') + rows, now: NOW, expect: { ok: false, reason: 'mismatch' } },
  { name: 'arrives after the expiry', url: minted + rows, now: EXPIRES, expect: { ok: false, reason: 'expired' } },
  { name: 'arrives a second time', url: minted + rows, now: NOW, used: [tag], expect: { ok: false, reason: 'used' } },
  { name: 'read with the wrong alphabet', url: minted + rows, now: NOW, alphabet: 'hex', expect: { ok: false, reason: 'malformed' } },
  { name: 'read with the wrong tag length', url: minted + rows, now: NOW, bits: 128, expect: { ok: false, reason: 'malformed' } },
];

const text = `${JSON.stringify({
  note: 'Issued-link grants (docs/decisions/0003). Key bytes are 00 to 1f: a test key, not a secret. HMAC-SHA-256, 80-bit tag, base32.',
  key_hex: KEY_HEX,
  issued: { url: ISSUED, expires: EXPIRES, minted },
  cases,
}, null, 2)}\n`;

if (process.argv.includes('--check')) {
  if (readFileSync(FILE, 'utf8') !== text) {
    console.error('test-vectors/grants.json is out of date: run node scripts/generate-grant-vectors.ts');
    process.exit(1);
  }
  console.log('test-vectors/grants.json is up to date');
} else {
  writeFileSync(FILE, text);
  console.log('test-vectors/grants.json written');
}
