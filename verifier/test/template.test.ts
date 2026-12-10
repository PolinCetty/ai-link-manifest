import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTemplate } from '../src/template.ts';

test('the SPEC example template', () => {
  assert.deepEqual(parseTemplate('https://prospects.fyi/add{?k,v,mode}'), {
    ok: true,
    template: { base: 'https://prospects.fyi/add', origin: 'https://prospects.fyi', path: '/add', vars: ['k', 'v', 'mode'] },
  });
});

test('templates inside the subset', () => {
  const cases: Array<[string, string, string[]]> = [
    ['https://example.com/lists', '/lists', []],
    ['https://example.com/', '/', []],
    ['https://example.com:8443/save{?list}', '/save', ['list']],
    ['https://example.com/a/b-c_d.json{?A_1,b2}', '/a/b-c_d.json', ['A_1', 'b2']],
  ];
  for (const [template, path, vars] of cases) {
    const result = parseTemplate(template);
    assert.ok(result.ok, template);
    assert.equal(result.template.path, path);
    assert.deepEqual(result.template.vars, vars);
  }
});

test('other RFC 6570 syntax is unsupported_template, with a message naming the subset', () => {
  const cases: Array<[string, RegExp]> = [
    ['https://example.com/add{k}', /simple string expansion/],
    ['https://example.com/add{+k}', /reserved expansion/],
    ['https://example.com/add{#k}', /fragment expansion/],
    ['https://example.com/add{.k}', /label expansion/],
    ['https://example.com/add{/k}', /path segment expansion/],
    ['https://example.com/add{;k}', /path-style parameter expansion/],
    ['https://example.com/add{&k}', /form-style query continuation/],
    ['https://example.com/add{=k}', /reserved operator "="/],
    ['https://example.com/add{|k}', /reserved operator "\|"/],
    ['https://example.com/add{?k*}', /explode modifier/],
    ['https://example.com/add{?k:3}', /prefix modifier/],
    ['https://example.com/add{?a.b}', /variable name "a\.b"/],
    ['https://example.com/add{?a%20b}', /variable name/],
    ['https://example.com/add{?a-b}', /variable name "a-b"/],
    ['https://example.com/add{?}', /names no variables/],
    ['https://example.com/add{}', /empty expression/],
    ['https://example.com/add{?a,a}', /named twice/],
    ['https://example.com/add{/x}{?k}', /more than one expression/],
    ['https://example.com/a{?k}/b', /not at the end/],
    ['https://example.com/add{?k', /unmatched brace/],
    ['https://example.com/add}', /unmatched brace/],
    ['https://example.com/add?x=1', /literal query or fragment/],
    ['https://example.com/add?x=1{&k}', /form-style query continuation/],
    ['https://example.com/add#top', /literal query or fragment/],
  ];
  for (const [template, message] of cases) {
    const result = parseTemplate(template);
    assert.equal(result.ok, false, template);
    if (result.ok) continue;
    assert.equal(result.reason, 'unsupported_template', template);
    assert.match(result.message, message, template);
    assert.match(result.message, /v0 supports only one form-style query expansion/);
  }
});

test('a template that is not a canonical https URL is bad_manifest', () => {
  const cases = [
    'http://example.com/add{?k}',
    '/add{?k}',
    'https://Example.com/add',
    'https://example.com:443/add',
    'https://example.com',
    'https://user@example.com/add',
    'https://example.com/a/../add',
    'https://example.com/a b',
  ];
  for (const template of cases) {
    const result = parseTemplate(template);
    assert.equal(result.ok, false, template);
    if (!result.ok) assert.equal(result.reason, 'bad_manifest', template);
  }
});
