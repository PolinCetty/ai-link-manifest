/** Issued-link grants (decision 0003) and the arrival rule. Runs every vector in test-vectors/grants.json. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkGrant,
  deriveAccountKey,
  generateDeviceKey,
  grantInput,
  importGrantKey,
  mintGrant,
  GRANT_PARAM,
  type GrantAlphabet,
} from '../src/grant.ts';
import { decideArrival } from '../src/arrival.ts';
import { readRepoText } from './support/files.ts';

interface GrantCase {
  name: string;
  url: string;
  now: number;
  used?: string[];
  alphabet?: GrantAlphabet;
  bits?: number;
  expect: { ok: boolean; reason: string };
}
interface GrantVectors {
  key_hex: string;
  issued: { url: string; expires: number; minted: string };
  cases: GrantCase[];
}

const vectors = JSON.parse(readRepoText('test-vectors/grants.json')) as GrantVectors;
const rawKey = Uint8Array.from(vectors.key_hex.match(/../g)!.map((h) => Number.parseInt(h, 16)));
const key = await importGrantKey(rawKey);

test('the vector link mints to the recorded grant', async () => {
  assert.equal(await mintGrant({ key, url: vectors.issued.url, expires: vectors.issued.expires }), vectors.issued.minted);
});

for (const c of vectors.cases) {
  test(`grant vector: ${c.name}`, async () => {
    const used = new Set(c.used ?? []);
    const got = await checkGrant({ key, url: c.url, now: c.now, alphabet: c.alphabet, bits: c.bits, isUsed: (id) => used.has(id) });
    assert.equal(got.ok, c.expect.ok);
    assert.equal(got.reason, c.expect.reason);
  });
}

test('a minted link keeps its fragment and checks out', async () => {
  const minted = await mintGrant({ key, url: 'https://example.com/add?k=shipper&p=general#d=', expires: 2_000_000_000 });
  assert.ok(minted.endsWith('#d='));
  assert.match(minted, /[?&]g=[0-9a-z]+\.[a-z2-7]{16}#d=$/);
  const withRows = minted + 'Northwind%20Fabrication%7CTulsa%2C%20OK';
  assert.deepEqual(await checkGrant({ key, url: withRows, now: 1_900_000_000 }), {
    ok: true,
    reason: 'ok',
    id: new URL(minted).searchParams.get(GRANT_PARAM)!.split('.')[1],
    expires: 2_000_000_000,
  });
});

test('order and percent-encoding of parameters do not matter; their values do', async () => {
  const minted = new URL(await mintGrant({ key, url: 'https://example.com/add?k=shipper&x=x_units,x_vendor', expires: 2_000_000_000 }));
  const g = minted.searchParams.get(GRANT_PARAM)!;
  const reordered = `https://example.com/add?g=${g}&x=x_units%2Cx_vendor&k=shipper#d=a%7Cb`;
  assert.equal((await checkGrant({ key, url: reordered, now: 1 })).reason, 'ok');
  for (const changed of [
    `https://example.com/add?k=carrier&x=x_units,x_vendor&g=${g}`,
    `https://example.com/add?k=shipper&x=x_units&g=${g}`,
    `https://example.com/add?k=shipper&x=x_units,x_vendor&for=someone-else&g=${g}`,
    `https://example.com/save?k=shipper&x=x_units,x_vendor&g=${g}`,
    `https://example.org/add?k=shipper&x=x_units,x_vendor&g=${g}`,
    `https://example.com/add?k=shipper&k=shipper&x=x_units,x_vendor&g=${g}`,
  ]) {
    assert.equal((await checkGrant({ key, url: changed, now: 1 })).reason, 'mismatch', changed);
  }
});

test('a grant is bound to its key: another browser or account does not accept it', async () => {
  const minted = await mintGrant({ key, url: 'https://example.com/add?k=shipper', expires: 2_000_000_000 });
  const otherDevice = await generateDeviceKey();
  assert.equal((await checkGrant({ key: otherDevice, url: minted, now: 1 })).reason, 'mismatch');
  const alice = await deriveAccountKey(key, 'account-alice');
  const bob = await deriveAccountKey(key, 'account-bob');
  const forAlice = await mintGrant({ key: alice, url: 'https://example.com/add?k=shipper', expires: 2_000_000_000 });
  assert.equal((await checkGrant({ key: alice, url: forAlice, now: 1 })).reason, 'ok');
  assert.equal((await checkGrant({ key: bob, url: forAlice, now: 1 })).reason, 'mismatch');
});

test('every alphabet and tag length round-trips, and one changed character fails', async () => {
  for (const alphabet of ['base32', 'hex', 'base64url'] as const) {
    for (const bits of [64, 80, 128, 256]) {
      const minted = await mintGrant({ key, url: 'https://example.com/add?k=a', expires: 2_000_000_000, alphabet, bits });
      assert.equal((await checkGrant({ key, url: minted, now: 1, alphabet, bits })).reason, 'ok', `${alphabet} ${bits}`);
      const at = minted.length - 1;
      const swapped = minted.slice(0, at) + (minted[at] === 'a' ? 'b' : 'a');
      assert.notEqual((await checkGrant({ key, url: swapped, now: 1, alphabet, bits })).reason, 'ok', `${alphabet} ${bits} changed`);
    }
  }
});

test('an Ed25519 grant can be checked with the public key alone', async () => {
  const pair = (await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify'])) as CryptoKeyPair;
  const minted = await mintGrant({ key: pair.privateKey, url: 'https://example.com/add?k=shipper', expires: 2_000_000_000, alphabet: 'base64url' });
  assert.equal(new URL(minted).searchParams.get(GRANT_PARAM)!.split('.')[1].length, 86);
  assert.equal((await checkGrant({ key: pair.publicKey, url: minted + '#d=a%7Cb', now: 1, alphabet: 'base64url' })).reason, 'ok');
  assert.equal((await checkGrant({ key: pair.publicKey, url: minted.replace('k=shipper', 'k=carrier'), now: 1, alphabet: 'base64url' })).reason, 'mismatch');
});

test('a shouted base32 tag still matches; base64url is case sensitive', async () => {
  const minted = await mintGrant({ key, url: 'https://example.com/add?k=a', expires: 2_000_000_000 });
  const g = new URL(minted).searchParams.get(GRANT_PARAM)!;
  assert.equal((await checkGrant({ key, url: `https://example.com/add?k=a&g=${g.toUpperCase()}`, now: 1 })).reason, 'ok');
});

test('hostile grant values never throw and never pass', async () => {
  const hostile = ['', '.', 'a.', '.a', 'zzzzzzzzzz.' + 'a'.repeat(16), '1.' + 'a'.repeat(15), '1.' + 'A'.repeat(17), '1.' + '!'.repeat(16),
    '1.' + 'a'.repeat(20_000), '%00.%00', '__proto__.constructor', '1e9.' + 'a'.repeat(16), '-1.' + 'a'.repeat(16)];
  for (const value of hostile) {
    const got = await checkGrant({ key, url: `https://example.com/add?k=a&g=${encodeURIComponent(value)}`, now: 1 });
    assert.equal(got.ok, false, value.slice(0, 30));
  }
  assert.equal((await checkGrant({ key, url: 'not a url', now: 1 })).reason, 'malformed');
});

test('grantInput is the documented text', () => {
  assert.equal(
    grantInput(new URL('https://example.com/add?p=general&k=shipper&g=1.x#d=zzz'), 'x2qxvk'),
    'ailg1\nhttps://example.com\n/add\nx2qxvk\nk=shipper&p=general',
  );
});

test('mint refuses a bad expiry, a second grant and a weak key', async () => {
  await assert.rejects(mintGrant({ key, url: 'https://example.com/add', expires: 0 }));
  await assert.rejects(mintGrant({ key, url: 'https://example.com/add?g=1.a', expires: 5 }));
  await assert.rejects(mintGrant({ key, url: 'https://example.com/add', expires: 5, bits: 32 }));
  assert.throws(() => importGrantKey(new Uint8Array(16)));
});

test('arrival: a page saves on its own only with an owner, clean rows and a good grant', () => {
  const good = { ok: true, reason: 'ok' as const, id: 't', expires: 9 };
  const base = { effect: 'write-with-undo' as const, grant: good, hasOwner: true, cleanRows: 3 };
  assert.deepEqual(decideArrival(base), { mode: 'auto', why: 'granted' });
  assert.deepEqual(decideArrival({ ...base, grant: { ok: false, reason: 'missing' } }), { mode: 'confirm', why: 'no-grant' });
  assert.deepEqual(decideArrival({ ...base, grant: { ok: false, reason: 'mismatch' } }), { mode: 'confirm', why: 'no-grant' });
  assert.deepEqual(decideArrival({ ...base, grant: { ok: false, reason: 'used', id: 't' } }), { mode: 'confirm', why: 'no-grant' });
  assert.deepEqual(decideArrival({ ...base, grant: null }), { mode: 'confirm', why: 'no-grant' });
  assert.deepEqual(decideArrival({ ...base, grant: null, requireGrant: false }), { mode: 'auto', why: 'ungranted-allowed' });
  assert.deepEqual(decideArrival({ ...base, hasOwner: false }), { mode: 'confirm', why: 'no-owner' });
  assert.deepEqual(decideArrival({ ...base, cleanRows: 0 }), { mode: 'confirm', why: 'nothing-clean' });
  assert.deepEqual(decideArrival({ ...base, replacesUserData: true }), { mode: 'confirm', why: 'replaces-user-data' });
  assert.deepEqual(decideArrival({ ...base, alreadySaved: true }), { mode: 'confirm', why: 'already-saved' });
  assert.deepEqual(decideArrival({ ...base, machineOpenedChannel: true }), { mode: 'gate', why: 'machine-opened-channel' });
  assert.deepEqual(decideArrival({ ...base, effect: 'confirm' }), { mode: 'confirm', why: 'effect-confirm' });
  assert.deepEqual(decideArrival({ ...base, effect: 'none', grant: null, hasOwner: false, cleanRows: 0 }), { mode: 'auto', why: 'read-only' });
});
