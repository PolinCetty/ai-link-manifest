import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkManifest, compilePattern } from '../src/manifest.ts';
import type { ReasonCode } from '../src/reasons.ts';
import { clone, readRepoJson } from './support/files.ts';

type Json = Record<string, any>;

const prospects = readRepoJson('test-vectors/manifests/prospects-fyi-unsigned.json') as Json;
const exampleCom = readRepoJson('test-vectors/manifests/example-com.json') as Json;

test('the example manifests pass, signed or not', () => {
  assert.deepEqual(checkManifest(prospects), { ok: true, reason: null, errors: [] });
  assert.deepEqual(checkManifest(readRepoJson('test-vectors/manifests/prospects-fyi.json')), { ok: true, reason: null, errors: [] });
  assert.deepEqual(checkManifest(exampleCom), { ok: true, reason: null, errors: [] });
});

test('optional parts may be left out', () => {
  const m = clone(prospects);
  delete m.prompts;
  delete m.links[0].query;
  m.links[0].template = 'https://prospects.fyi/add';
  delete m.links[0].payload;
  m.contact = 'https://prospects.fyi/security';
  assert.equal(checkManifest(m).ok, true);
});

/** [name, change, JSON Pointer of the one problem, its reason]. */
const RULES: Array<[string, (m: Json) => void, string, ReasonCode?]> = [
  ['version missing', (m) => delete m.version, '/version'],
  ['version as a number', (m) => (m.version = 0.1), '/version'],
  ['version 0.2', (m) => (m.version = '0.2'), '/version', 'unsupported_version'],
  ['unknown top-level member', (m) => (m.extra = true), '/extra'],
  ['origin missing', (m) => delete m.origin, '/origin'],
  ['origin with a trailing slash', (m) => (m.origin = 'https://prospects.fyi/'), '/origin'],
  ['origin over http', (m) => (m.origin = 'http://prospects.fyi'), '/origin'],
  ['origin in upper case', (m) => (m.origin = 'https://Prospects.fyi'), '/origin'],
  ['origin with the default port', (m) => (m.origin = 'https://prospects.fyi:443'), '/origin'],
  ['keys missing', (m) => delete m.keys, '/keys'],
  ['keys not a string', (m) => (m.keys = 7), '/keys'],
  ['keys at another path', (m) => (m.keys = 'https://prospects.fyi/keys.json'), '/keys'],
  ['keys on another origin', (m) => (m.keys = 'https://keys.example/.well-known/http-message-signatures-directory'), '/keys'],
  ['links missing', (m) => { delete m.links; delete m.prompts; }, '/links'],
  ['links empty', (m) => { m.links = []; delete m.prompts; }, '/links'],
  ['links not an array', (m) => { m.links = {}; delete m.prompts; }, '/links'],
  ['a link that is not an object', (m) => { m.links = ['save']; delete m.prompts; }, '/links/0'],
  ['unknown link member', (m) => (m.links[0].extra = 1), '/links/0/extra'],
  ['id in upper case', (m) => { m.links[0].id = 'Save-List'; delete m.prompts; }, '/links/0/id'],
  ['id with a leading hyphen', (m) => { m.links[0].id = '-save'; delete m.prompts; }, '/links/0/id'],
  ['id of 65 characters', (m) => { m.links[0].id = 'a'.repeat(65); delete m.prompts; }, '/links/0/id'],
  ['duplicate id', (m) => m.links.push({ ...clone(m.links[0]), template: 'https://prospects.fyi/other{?k,v,mode}' }), '/links/1/id'],
  ['duplicate path', (m) => m.links.push({ ...clone(m.links[0]), id: 'save-list-again' }), '/links/1/template'],
  ['purpose empty', (m) => (m.links[0].purpose = ''), '/links/0/purpose'],
  ['purpose of 201 characters', (m) => (m.links[0].purpose = 'x'.repeat(201)), '/links/0/purpose'],
  ['purpose with a line break', (m) => (m.links[0].purpose = 'Save\nthis'), '/links/0/purpose'],
  ['purpose with a bidi override', (m) => (m.links[0].purpose = 'Save \u202etcatnoc\u202c'), '/links/0/purpose'],
  ['purpose with a zero-width space', (m) => (m.links[0].purpose = 'Save\u200bthis'), '/links/0/purpose'],
  ['template not a string', (m) => (m.links[0].template = 42), '/links/0/template'],
  ['template outside the subset', (m) => (m.links[0].template = 'https://prospects.fyi/add{&k,v,mode}'), '/links/0/template', 'unsupported_template'],
  ['template on another origin', (m) => (m.links[0].template = 'https://example.com/add{?k,v,mode}'), '/links/0/template'],
  ['query not an object', (m) => (m.links[0].query = []), '/links/0/query'],
  ['query field name with a hyphen', (m) => (m.links[0].query['utm-source'] = { enum: ['x'] }), '/links/0/query/utm-source'],
  ['template variable without a rule', (m) => delete m.links[0].query.mode, '/links/0/query'],
  ['rule without a template variable', (m) => (m.links[0].query.extra = { enum: ['x'] }), '/links/0/query/extra'],
  ['rule with both enum and pattern', (m) => (m.links[0].query.k = { enum: ['shipper'], pattern: '^s' }), '/links/0/query/k'],
  ['rule with neither', (m) => (m.links[0].query.k = {}), '/links/0/query/k'],
  ['rule with another member', (m) => (m.links[0].query.k = { values: ['shipper'] }), '/links/0/query/k'],
  ['enum empty', (m) => (m.links[0].query.k = { enum: [] }), '/links/0/query/k/enum'],
  ['enum with a repeat', (m) => (m.links[0].query.k = { enum: ['a', 'a'] }), '/links/0/query/k/enum'],
  ['enum with a number', (m) => (m.links[0].query.k = { enum: [1] }), '/links/0/query/k/enum'],
  ['enum with an empty string', (m) => (m.links[0].query.k = { enum: [''] }), '/links/0/query/k/enum'],
  ['pattern empty', (m) => (m.links[0].query.v = { pattern: '' }), '/links/0/query/v/pattern'],
  ['pattern that does not compile', (m) => (m.links[0].query.v = { pattern: '(' }), '/links/0/query/v/pattern'],
  ['pattern that tries to close the anchoring group', (m) => (m.links[0].query.v = { pattern: 'a)|(?:b' }), '/links/0/query/v/pattern'],
  ['pattern invalid under the u flag', (m) => (m.links[0].query.v = { pattern: '\\-' }), '/links/0/query/v/pattern'],
  ['payload not an object', (m) => (m.links[0].payload = 'd'), '/links/0/payload'],
  ['unknown payload member', (m) => (m.links[0].payload.extra = 1), '/links/0/payload/extra'],
  ['payload in the query', (m) => (m.links[0].payload.in = 'query'), '/links/0/payload/in'],
  ['payload param with a hyphen', (m) => (m.links[0].payload.param = 'd-1'), '/links/0/payload/param'],
  ['payload param that is also a query field', (m) => (m.links[0].payload.param = 'k'), '/links/0/payload/param'],
  ['unknown format', (m) => (m.links[0].payload.format = 'csv'), '/links/0/payload/format'],
  ['max_bytes zero', (m) => (m.links[0].payload.max_bytes = 0), '/links/0/payload/max_bytes'],
  ['max_bytes fractional', (m) => (m.links[0].payload.max_bytes = 1.5), '/links/0/payload/max_bytes'],
  ['max_bytes as a string', (m) => (m.links[0].payload.max_bytes = '60000'), '/links/0/payload/max_bytes'],
  ['data empty', (m) => (m.links[0].payload.data = []), '/links/0/payload/data'],
  ['data in upper case', (m) => (m.links[0].payload.data = ['Business-Contact']), '/links/0/payload/data'],
  ['data with a repeat', (m) => (m.links[0].payload.data = ['business-contact', 'business-contact']), '/links/0/payload/data'],
  ['effect unknown', (m) => (m.links[0].effect = 'delete'), '/links/0/effect'],
  ['effect missing', (m) => delete m.links[0].effect, '/links/0/effect'],
  ['redirects true', (m) => (m.links[0].redirects = true), '/links/0/redirects'],
  ['redirects missing', (m) => delete m.links[0].redirects, '/links/0/redirects'],
  ['redirects as a string', (m) => (m.links[0].redirects = 'false'), '/links/0/redirects'],
  ['prompts not an array', (m) => (m.prompts = {}), '/prompts'],
  ['a prompt that is not an object', (m) => (m.prompts = ['find']), '/prompts/0'],
  ['unknown prompt member', (m) => (m.prompts[0].extra = 1), '/prompts/0/extra'],
  ['prompt id with a space', (m) => (m.prompts[0].id = 'find it'), '/prompts/0/id'],
  ['duplicate prompt id', (m) => m.prompts.push(clone(m.prompts[0])), '/prompts/1/id'],
  ['prompt url over http', (m) => (m.prompts[0].url = 'http://prospects.fyi/prompts/find.txt'), '/prompts/0/url'],
  ['sha256 in upper case', (m) => (m.prompts[0].sha256 = m.prompts[0].sha256.toUpperCase()), '/prompts/0/sha256'],
  ['sha256 too short', (m) => (m.prompts[0].sha256 = 'abc123'), '/prompts/0/sha256'],
  ['returns empty', (m) => (m.prompts[0].returns = []), '/prompts/0/returns'],
  ['returns an unknown link', (m) => (m.prompts[0].returns = ['save-everything']), '/prompts/0/returns/0'],
  ['returns with a repeat', (m) => (m.prompts[0].returns = ['save-list', 'save-list']), '/prompts/0/returns'],
  ['memory true', (m) => (m.prompts[0].memory = true), '/prompts/0/memory'],
  ['memory missing', (m) => delete m.prompts[0].memory, '/prompts/0/memory'],
  ['contact missing', (m) => delete m.contact, '/contact'],
  ['contact neither email nor https', (m) => (m.contact = 'call us'), '/contact'],
  ['contact over http', (m) => (m.contact = 'http://prospects.fyi/security'), '/contact'],
  ['signature not a string', (m) => (m.signature = 5), '/signature'],
  ['signature with an attached payload', (m) => (m.signature = 'aGVhZGVy.cGF5bG9hZA.c2ln'), '/signature'],
];

for (const [name, change, path, reason = 'bad_manifest'] of RULES) {
  test(`checkManifest: ${name}`, () => {
    const m = clone(prospects);
    change(m);
    const result = checkManifest(m);
    assert.equal(result.ok, false);
    assert.equal(result.reason, reason);
    assert.deepEqual(
      result.errors.map((e) => [e.path, e.reason]),
      [[path, reason]],
      JSON.stringify(result.errors),
    );
  });
}

test('a manifest that is not an object', () => {
  for (const value of [null, [], 'manifest', 1]) {
    assert.deepEqual(checkManifest(value).errors.map((e) => e.path), ['']);
  }
});

test('every problem is listed, and the first one decides the reason', () => {
  const m = clone(prospects);
  m.links[0].template = 'https://prospects.fyi/add{&k,v,mode}';
  m.contact = 'call us';
  const result = checkManifest(m);
  assert.equal(result.reason, 'unsupported_template');
  assert.deepEqual(result.errors.map((e) => e.path), ['/links/0/template', '/contact']);
});

test('a pattern must match the whole value', () => {
  const pattern = compilePattern('a|b');
  assert.ok(pattern);
  assert.ok(pattern.test('a'));
  assert.ok(pattern.test('b'));
  assert.equal(pattern.test('ab'), false);
  assert.equal(pattern.test('xa'), false);
  const anchored = compilePattern('^[a-z0-9-]{1,24}$');
  assert.ok(anchored);
  assert.equal(anchored.test('dfw\n'), false);
  assert.equal(compilePattern('a)|(?:b'), null);
});

// Until decision 0004 this test said the first four were refused: a screen kept them from RegExp, which
// backtracks on them. The matcher in pattern.ts does not backtrack, so they are ordinary patterns now.
// test/pattern.test.ts times them. A backreference is still refused.
test('compilePattern takes the nested shapes a backtracking engine is slow on, and refuses a backreference', () => {
  for (const p of ['(a|a)*b', '(a+)+b', '(?:x*)*', '([a-z]+){1,}']) assert.notEqual(compilePattern(p), null, p);
  assert.equal(compilePattern('(a)\\1'), null);
  for (const p of ['[a-z0-9-]{1,24}', 'a|b', '(?:general|freight)', '[0-9]{4}-[0-9]{2}']) assert.notEqual(compilePattern(p), null, p);
});
