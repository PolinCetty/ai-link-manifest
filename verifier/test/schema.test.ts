import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkManifest } from '../src/manifest.ts';
import { isPlainObject } from '../src/util.ts';
import { validate } from './support/json-schema-subset.ts';
import { clone, readRepoJson } from './support/files.ts';

type Json = Record<string, any>;

const schema = readRepoJson('schema/ai-links.schema.json') as Json;
const unsigned = readRepoJson('test-vectors/manifests/prospects-fyi-unsigned.json') as Json;

/** Every subschema in the document, with its JSON Pointer. */
function subschemas(node: unknown, at = ''): Array<[string, Json]> {
  if (!isPlainObject(node)) return [];
  const found: Array<[string, Json]> = [[at, node]];
  for (const [keyword, value] of Object.entries(node)) {
    if (keyword === 'properties' || keyword === '$defs') {
      if (isPlainObject(value)) for (const [name, s] of Object.entries(value)) found.push(...subschemas(s, `${at}/${keyword}/${name}`));
    } else if (keyword === 'anyOf' || keyword === 'oneOf' || keyword === 'allOf') {
      if (Array.isArray(value)) value.forEach((s, i) => found.push(...subschemas(s, `${at}/${keyword}/${i}`)));
    } else if (['items', 'additionalProperties', 'propertyNames', 'not'].includes(keyword)) {
      found.push(...subschemas(value, `${at}/${keyword}`));
    }
  }
  return found;
}

test('the schema is JSON Schema 2020-12', () => {
  assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
});

test('every property and every definition has a description', () => {
  assert.ok(typeof schema.description === 'string' && schema.description.length > 0);
  for (const [at, s] of subschemas(schema)) {
    for (const group of ['properties', '$defs']) {
      if (!isPlainObject(s[group])) continue;
      for (const [name, sub] of Object.entries(s[group])) {
        const description = isPlainObject(sub) ? sub.description : undefined;
        assert.ok(typeof description === 'string' && description.length > 0, `${at}/${group}/${name} has no description`);
      }
    }
  }
});

test('every object schema with properties is closed, and its required members exist', () => {
  for (const [at, s] of subschemas(schema)) {
    if (!isPlainObject(s.properties)) continue;
    assert.equal(s.additionalProperties, false, `${at} must set additionalProperties: false`);
    for (const name of s.required ?? []) assert.ok(Object.hasOwn(s.properties, name), `${at} requires undeclared "${name}"`);
  }
});

test('the example manifests are valid', () => {
  for (const file of ['prospects-fyi.json', 'prospects-fyi-unsigned.json', 'example-com.json', 'files-example.json']) {
    assert.deepEqual(validate(schema, readRepoJson(`test-vectors/manifests/${file}`)), [], file);
  }
});

/** Rules the schema states. checkManifest must refuse each one too. */
const SCHEMA_RULES: Array<[string, (m: Json) => void]> = [
  ['version 0.2', (m) => (m.version = '0.2')],
  ['unknown top-level member', (m) => (m.extra = true)],
  ['origin with a path', (m) => (m.origin = 'https://prospects.fyi/app')],
  ['keys at another path', (m) => (m.keys = 'https://prospects.fyi/keys.json')],
  ['no links', (m) => (m.links = [])],
  ['unknown link member', (m) => (m.links[0].extra = 1)],
  ['id in upper case', (m) => (m.links[0].id = 'Save')],
  ['purpose of 201 characters', (m) => (m.links[0].purpose = 'x'.repeat(201))],
  ['purpose with a control character', (m) => (m.links[0].purpose = 'Save\u0007')],
  ['template outside the subset', (m) => (m.links[0].template = 'https://prospects.fyi/add{&k,v,mode}')],
  ['template over http', (m) => (m.links[0].template = 'http://prospects.fyi/add{?k,v,mode}')],
  ['query field name with a hyphen', (m) => (m.links[0].query['utm-source'] = { enum: ['x'] })],
  ['rule with both enum and pattern', (m) => (m.links[0].query.k = { enum: ['a'], pattern: 'a' })],
  ['empty rule', (m) => (m.links[0].query.k = {})],
  ['empty enum', (m) => (m.links[0].query.k = { enum: [] })],
  ['enum with a repeat', (m) => (m.links[0].query.k = { enum: ['a', 'a'] })],
  ['pattern of 257 characters', (m) => (m.links[0].query.v = { pattern: 'a'.repeat(257) })],
  ['payload in the query', (m) => (m.links[0].payload.in = 'query')],
  ['unknown format', (m) => (m.links[0].payload.format = 'csv')],
  ['max_bytes zero', (m) => (m.links[0].payload.max_bytes = 0)],
  ['max_bytes fractional', (m) => (m.links[0].payload.max_bytes = 2.5)],
  ['data empty', (m) => (m.links[0].payload.data = [])],
  ['effect unknown', (m) => (m.links[0].effect = 'delete')],
  ['redirects true', (m) => (m.links[0].redirects = true)],
  ['memory true', (m) => (m.prompts[0].memory = true)],
  ['sha256 in upper case', (m) => (m.prompts[0].sha256 = m.prompts[0].sha256.toUpperCase())],
  ['contact neither email nor https', (m) => (m.contact = 'call us')],
  ['signature not a detached JWS', (m) => (m.signature = 'abc.def.ghi')],
  ['issued as a date string', (m) => (m.issued = '2026-12-09')],
  ['expires fractional', (m) => (m.expires = 1900000000.5)],
  ['expires negative', (m) => (m.expires = -1)],
];

for (const [name, change] of SCHEMA_RULES) {
  test(`schema and checkManifest both refuse: ${name}`, () => {
    const m = clone(unsigned);
    change(m);
    assert.notDeepEqual(validate(schema, m), [], 'the schema should refuse this');
    assert.equal(checkManifest(m).ok, false, 'checkManifest should refuse this');
  });
}

/** Rules that cross fields. JSON Schema cannot state them, so only checkManifest refuses them. */
const CROSS_FIELD_RULES: Array<[string, (m: Json) => void]> = [
  ['keys on another origin', (m) => (m.keys = 'https://keys.example/.well-known/http-message-signatures-directory')],
  ['template on another origin', (m) => (m.links[0].template = 'https://example.com/add{?k,v,mode}')],
  ['template variable without a rule', (m) => delete m.links[0].query.mode],
  ['rule without a template variable', (m) => (m.links[0].query.extra = { enum: ['x'] })],
  ['duplicate link id', (m) => m.links.push({ ...clone(m.links[0]), template: 'https://prospects.fyi/other{?k,v,mode}' })],
  ['duplicate path', (m) => m.links.push({ ...clone(m.links[0]), id: 'save-list-again' })],
  ['payload param that is also a query field', (m) => (m.links[0].payload.param = 'k')],
  ['pattern that does not compile', (m) => (m.links[0].query.v = { pattern: '(' })],
  ['pattern outside the subset a verifier matches', (m) => (m.links[0].query.v = { pattern: '^(?=[a-z])[a-z0-9-]{1,24}$' })],
  ['pattern over the size limit', (m) => (m.links[0].query.v = { pattern: '[a-z0-9-]{1,2048}' })],
  // JSON Schema counts characters and the verifier UTF-16 code units: 200 characters, 400 units.
  ['pattern within 256 characters and over 256 code units', (m) => (m.links[0].query.v = { pattern: '\u{1F600}'.repeat(200) })],
  ['prompt returning an unknown link', (m) => (m.prompts[0].returns = ['save-everything'])],
  ['duplicate prompt id', (m) => m.prompts.push(clone(m.prompts[0]))],
  ['origin with the default port', (m) => (m.origin = 'https://prospects.fyi:443')],
  ['expires not later than issued', (m) => ((m.issued = 1900000000), (m.expires = 1900000000))],
];

for (const [name, change] of CROSS_FIELD_RULES) {
  test(`only checkManifest refuses: ${name}`, () => {
    const m = clone(unsigned);
    change(m);
    assert.deepEqual(validate(schema, m), [], 'the schema cannot state this rule; if it now does, move the case up');
    assert.equal(checkManifest(m).ok, false);
  });
}
