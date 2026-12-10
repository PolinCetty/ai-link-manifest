import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verify, findLink } from '../src/verify.ts';
import { signManifest } from '../src/sign.ts';
import { TEST1, test1PrivateKey } from './support/rfc8032.ts';
import { clone, readRepoJson } from './support/files.ts';

type Json = Record<string, any>;

const keys = { keys: [{ kty: 'OKP', crv: 'Ed25519', x: TEST1.x }] };
const prospects = readRepoJson('test-vectors/manifests/prospects-fyi.json') as Json;
const exampleCom = readRepoJson('test-vectors/manifests/example-com.json') as Json;
const unsigned = readRepoJson('test-vectors/manifests/prospects-fyi-unsigned.json') as Json;
const LINK = 'https://prospects.fyi/add?k=shipper#d=Acme%7Cacme.example';

/** Sign a changed copy of the example with the RFC 8032 TEST 1 key. */
function signedVariant(change: (m: Json) => void): Json {
  const m = clone(unsigned);
  change(m);
  return signManifest(m, test1PrivateKey());
}

test('the result has exactly the five fields, passing or failing', () => {
  const fields = ['effect', 'linkId', 'ok', 'payloadBytes', 'reason'];
  assert.deepEqual(Object.keys(verify(LINK, prospects, keys)).sort(), fields);
  assert.deepEqual(Object.keys(verify('http://prospects.fyi/add', prospects, keys)).sort(), fields);
});

test('a matching link', () => {
  assert.deepEqual(verify(LINK, prospects, keys), {
    ok: true,
    reason: null,
    linkId: 'save-list',
    effect: 'write-with-undo',
    payloadBytes: 17,
  });
});

test('a bare "#" is no fragment', () => {
  assert.equal(verify('https://prospects.fyi/add?k=shipper#', prospects, keys).payloadBytes, 0);
});

test('the manifest is checked before the link, in a fixed order', () => {
  const unsignedV2 = { ...clone(unsigned), version: '0.2' };
  assert.equal(verify('not a link', unsignedV2, keys).reason, 'unsupported_version');
  assert.equal(verify('not a link', unsigned, keys).reason, 'missing_signature');
  const unsignedAndBroken = { ...clone(unsigned), contact: 'call us' };
  assert.equal(verify(LINK, unsignedAndBroken, keys).reason, 'missing_signature');
  assert.equal(verify('not a link', prospects, keys).reason, 'bad_url');
  assert.equal(verify(LINK, { ...clone(prospects), version: 1 }, keys).reason, 'bad_manifest');
});

test('a link that is not a string is bad_url', () => {
  assert.equal(verify(42 as unknown as string, prospects, keys).reason, 'bad_url');
});

test('with two links, the path picks the entry', () => {
  assert.equal(verify('https://example.com/lists', exampleCom, keys).linkId, 'open-lists');
  assert.equal(verify('https://example.com/save?list=team#rows=Acme', exampleCom, keys).linkId, 'save-short-list');
});

test('a pattern is applied to the whole value', () => {
  const m = signedVariant((d) => (d.links[0].query.v = { pattern: 'dfw|tx' }));
  assert.equal(verify('https://prospects.fyi/add?v=dfw', m, keys).ok, true);
  assert.equal(verify('https://prospects.fyi/add?v=tx', m, keys).ok, true);
  assert.equal(verify('https://prospects.fyi/add?v=dfwx', m, keys).reason, 'query_value_not_allowed');
  assert.equal(verify('https://prospects.fyi/add?v=xtx', m, keys).reason, 'query_value_not_allowed');
});

test('a pattern can allow an empty value; an enum cannot', () => {
  const m = signedVariant((d) => (d.links[0].query.v = { pattern: '[a-z]{0,3}' }));
  assert.equal(verify('https://prospects.fyi/add?v=', m, keys).ok, true);
  assert.equal(verify('https://prospects.fyi/add?k=', m, keys).reason, 'query_value_not_allowed');
});

test('a query field named like an Object prototype member is not declared', () => {
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    assert.equal(verify(`https://prospects.fyi/add?${name}=x`, prospects, keys).reason, 'undeclared_query_field', name);
  }
});

test('the payload field in the query string is named as such, even after other fields', () => {
  assert.equal(verify('https://prospects.fyi/add?mode=people&d=Acme', prospects, keys).reason, 'payload_not_in_fragment');
});

test('a link with no payload declared and no fragment carries 0 bytes', () => {
  assert.deepEqual(verify('https://example.com/lists', exampleCom, keys), {
    ok: true,
    reason: null,
    linkId: 'open-lists',
    effect: 'none',
    payloadBytes: 0,
  });
});

test('a link with no query declared refuses any query field', () => {
  assert.equal(verify('https://example.com/lists?tab=all', exampleCom, keys).reason, 'undeclared_query_field');
});

test('verify does not change the manifest or the key set', () => {
  const m = clone(prospects);
  const k = clone(keys);
  verify(LINK, m, k);
  assert.deepEqual(m, prospects);
  assert.deepEqual(k, keys);
});

test('findLink returns the declared entry, with its redirects flag', () => {
  const result = verify(LINK, prospects, keys);
  assert.ok(result.ok);
  const link = findLink(prospects, result.linkId);
  assert.ok(link);
  assert.equal(link.redirects, false);
  assert.equal(link.purpose, "Save companies the assistant found to the user's account");
  assert.deepEqual(link.payload?.data, ['business-contact']);
  assert.equal(findLink(prospects, 'missing'), null);
  assert.equal(findLink(null, 'save-list'), null);
});

// ---------------------------------------------------------------------------
// The text before the query must be the origin and the path, and nothing more
// ---------------------------------------------------------------------------

/** A small manifest whose paths end in a slash: where a link could once go on with dot segments. */
const slashes = signManifest(
  {
    version: '0.1',
    origin: 'https://fuzz.example',
    keys: 'https://fuzz.example/.well-known/http-message-signatures-directory',
    links: [
      { id: 'home', purpose: 'Open the home page', template: 'https://fuzz.example/', effect: 'none', redirects: false },
      {
        id: 'folder',
        purpose: 'Open the folder on one of its tabs',
        template: 'https://fuzz.example/dir/{?tab}',
        query: { tab: { enum: ['all', 'mine'] } },
        effect: 'none',
        redirects: false,
      },
      { id: 'page', purpose: 'Open one page', template: 'https://fuzz.example/dir/page', effect: 'none', redirects: false },
    ],
    contact: 'https://fuzz.example/security',
  },
  test1PrivateKey(),
);

test('a link that goes on with dot segments after a declared path is non_canonical_url', () => {
  // The parser takes dot segments out, so each of these is requested as "/dir/" or "/", a
  // declared path. Each one passed while the check was "the link begins with origin and path".
  for (const url of [
    'https://fuzz.example/dir/x/..',
    'https://fuzz.example/.',
    'https://fuzz.example/dir/%2e%2e/dir/',
    'https://fuzz.example/dir/.',
    'https://fuzz.example/dir/./',
    'https://fuzz.example/dir/x/../',
    'https://fuzz.example/dir/%2E',
    'https://fuzz.example/dir/x/.%2e/',
    'https://fuzz.example/dir/x/%2E%2e',
    'https://fuzz.example/..',
    'https://fuzz.example/x/..',
    'https://fuzz.example/dir/x/y/../..',
    'https://fuzz.example/dir/x/..?tab=all',
    'https://fuzz.example/dir/x/../?tab=all',
    'https://fuzz.example/dir/x/..#d=Acme',
    'https://fuzz.example/dir/./page',
    'https://fuzz.example/dir/page/.',
    'https://fuzz.example/dir/page/x/..',
  ]) {
    assert.deepEqual(
      verify(url, slashes, keys),
      { ok: false, reason: 'non_canonical_url', linkId: null, effect: null, payloadBytes: null },
      url,
    );
  }
});

test('the ordinary forms of a path that ends in a slash still pass', () => {
  const passes: Array<[string, string]> = [
    ['https://fuzz.example/', 'home'],
    ['https://fuzz.example/?', 'home'],
    ['https://fuzz.example/#', 'home'],
    ['https://fuzz.example/dir/', 'folder'],
    ['https://fuzz.example/dir/?', 'folder'],
    ['https://fuzz.example/dir/?tab=all', 'folder'],
    ['https://fuzz.example/dir/?tab=mine#', 'folder'],
    ['https://fuzz.example/dir/page', 'page'],
  ];
  for (const [url, linkId] of passes) {
    assert.deepEqual(verify(url, slashes, keys), { ok: true, reason: null, linkId, effect: 'none', payloadBytes: 0 }, url);
  }
});

test('a name that only holds dots is a path like any other, and is judged as one', () => {
  // Not dot segments, so the parser leaves them alone and the link is simply not declared.
  for (const url of ['https://fuzz.example/dir/...', 'https://fuzz.example/dir/..x', 'https://fuzz.example/dir/.page', 'https://fuzz.example/dir//']) {
    assert.equal(verify(url, slashes, keys).reason, 'no_template_match', url);
  }
  // A "?" or "#" ends the path, so what follows one is never compared with it.
  assert.equal(verify('https://fuzz.example/dir/?tab=..', slashes, keys).reason, 'query_value_not_allowed');
  assert.equal(verify('https://fuzz.example/dir/#/x/..', slashes, keys).reason, 'undeclared_fragment_field');
  assert.equal(verify('https://fuzz.example/dir/#?/../x', slashes, keys).reason, 'undeclared_fragment_field');
});
