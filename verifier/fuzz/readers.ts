/**
 * Every function the fuzzer calls, with a generator for its arguments. A
 * "reader" here is anything exported that takes text a site, an assistant or a
 * link controls: the codec, the manifest and template checks, verify, and the
 * pure halves of the lab's drawing and music pages.
 */
import * as codec from '../src/codec.ts';
import { parsePipeRows } from '../src/formats.ts';
import { parseTemplate } from '../src/template.ts';
import { checkManifest, compilePattern } from '../src/manifest.ts';
import { verify, findLink } from '../src/verify.ts';
import { verifyManifestSignature } from '../src/signature.ts';
import { canonicalize } from '../src/jcs.ts';
import { readKeySet, jwkThumbprint } from '../src/keys.ts';
import { base64urlDecode, percentDecode } from '../src/encoding.ts';
import { signManifest } from '../src/sign.ts';
import { TEST1, test1PrivateKey } from '../test/support/rfc8032.ts';
import type { Rng } from './prng.ts';
import { ALPHABETS, FIXTURE, GOOD_KEYS, GOOD_MANIFESTS, MUST_PASS, ORIGINS, POLLUTION, input, rows, type Kind } from './gen.ts';

// The lab pages are plain browser modules with no type declarations; only their pure exports are used.
interface Shape { kind: string; color: string; color2?: string; opacity: number; blur: number; nums?: number[]; text?: string; w?: number; h?: number; palette?: string[]; idx?: number[] }
interface Drawing { shapes: Shape[]; finish: Record<string, number>; problems: string[]; cells: number }
interface Note { beat: number; beats: number; pitches: (number | string)[] }
interface Music { bpm: number; tracks: { wave: string; volume: number; notes: Note[]; beats: number }[]; notes: number; seconds: number; problems: string[] }
interface DrawModule { parseDrawing(code: string): Drawing; toSvg(shapes: Shape[], size?: number, finish?: Record<string, number>): string; MAX_SHAPES: number; MAX_CELLS: number }
interface PlayModule { parseMusic(code: string): Music; rollSvg(music: Music): string; MAX_SECONDS: number; MAX_NOTES: number; MAX_CHORD: number }
interface LabModule { makeTable(o?: Record<string, unknown>): { header: string[]; rows: string[][] }; COLUMNS: string[] }
interface AdModule { readText(raw: unknown, max: number): string }
const lab = (name: string): Promise<unknown> => import(new URL(`../../lab/public/${name}`, import.meta.url).href);
export const draw = (await lab('draw.js')) as DrawModule;
export const play = (await lab('play.js')) as PlayModule;
export const labTable = (await lab('lab.js')) as LabModule;
export const ad = (await lab('ad.js')) as AdModule;

// ---------------------------------------------------------------- signed fixtures of the fuzzer's own

/**
 * Signs with the RFC 8032 TEST 1 key: a published test key whose secret half
 * is printed in the RFC. Nothing it signs means anything outside these tests.
 */
const KEY = test1PrivateKey();
export const TEST_KEYS = { keys: [{ kty: 'OKP', crv: 'Ed25519', x: TEST1.x }] };
export const sign = <T extends Record<string, unknown>>(manifest: T): T & { signature: string } => signManifest(manifest, KEY);

/**
 * A manifest with the shapes the test vectors lack: a template at the root, a
 * path that ends in "/", a nested path, a pattern that allows any value, an
 * enum holding odd values, and a query field named "__proto__". Parsed from
 * text, as a fetched manifest is, so "__proto__" is an ordinary member.
 */
export const FUZZ_MANIFEST = sign(JSON.parse(`{
  "version": "0.1",
  "origin": "https://fuzz.example",
  "keys": "https://fuzz.example/.well-known/http-message-signatures-directory",
  "links": [
    { "id": "root", "purpose": "Open the home page", "template": "https://fuzz.example/{?q}", "query": { "q": { "pattern": "^[a-z]{0,8}$" } }, "effect": "none", "redirects": false },
    { "id": "dir", "purpose": "Save rows to a folder", "template": "https://fuzz.example/dir/{?any,pick,__proto__}",
      "query": { "any": { "pattern": "^[\\\\s\\\\S]*$" }, "pick": { "enum": ["a", "b c", "%", "__proto__"] }, "__proto__": { "enum": ["x"] } },
      "payload": { "in": "fragment", "param": "d", "format": "pipe-rows", "max_bytes": 64, "data": ["business-contact"] }, "effect": "confirm", "redirects": false },
    { "id": "deep", "purpose": "Open one saved list", "template": "https://fuzz.example/a/b{?id}", "query": { "id": { "pattern": "^\\\\d{1,4}$" } }, "effect": "none", "redirects": false }
  ],
  "contact": "https://fuzz.example/security"
}`) as Record<string, unknown>);
export const FUZZ_PASS = [
  'https://fuzz.example/', 'https://fuzz.example/?q=abc', 'https://fuzz.example/dir/', 'https://fuzz.example/dir/?any=x%20y&pick=b%20c#d=Acme%7CDallas',
  'https://fuzz.example/dir/?__proto__=x&pick=__proto__', 'https://fuzz.example/a/b?id=42', 'https://fuzz.example/dir/#d=',
];

const patternManifest = (pattern: string): Record<string, unknown> => ({
  version: '0.1',
  origin: 'https://fuzz.example',
  keys: 'https://fuzz.example/.well-known/http-message-signatures-directory',
  links: [{ id: 'p', purpose: 'Open a page', template: 'https://fuzz.example/p{?v}', query: { v: { pattern } }, effect: 'none', redirects: false }],
  contact: 'https://fuzz.example/security',
});

const utf8 = new TextEncoder();
/** Percent-encode every byte: any text becomes a value the URL parser leaves alone. */
export const encodeAll = (text: string): string => [...utf8.encode(text)].map((b) => `%${b.toString(16).toUpperCase().padStart(2, '0')}`).join('');

// ---------------------------------------------------------------- argument generators

/** Where a reader's text comes from. Targets swap this to bias toward long, hostile or polluting input. */
export type In = (kind: Kind) => string;

const clone = <T>(value: T): T => structuredClone(value);
/** Set a member the way JSON.parse does, so "__proto__" becomes an own member and not the prototype. */
const setOwn = (target: object, key: string, value: unknown): void => {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
};

function decodeOpts(r: Rng, inp: In, forFragment: boolean): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  if (r.chance(0.6)) o.columns = r.chance(0.85) ? 1 + r.int(6) : r.pick([0, -1, 1e9, NaN, Infinity, -Infinity, 2.5, 0.5, 2 ** 53]);
  if (r.chance(0.3)) o.repair = r.chance(0.5);
  if (r.chance(0.3)) o.expectCount = r.chance(0.5);
  if (forFragment && r.chance(0.15)) o.param = r.chance(0.6) ? r.pick(['d', 'c', 'rows', 'g', 'n', '__proto__', 'constructor']) : inp('text').slice(0, 16);
  if (forFragment && r.chance(0.15)) o.countParam = r.chance(0.6) ? r.pick(['n', 'count', 'd', '', '.*', '(', '__proto__']) : inp('text').slice(0, 16);
  return o;
}

const KIND_OF_FIELD: Record<string, Kind> = { template: 'template', pattern: 'pattern', origin: 'url', keys: 'url', url: 'url', contact: 'url' };

/** Change one to three things in a JSON value: a leaf, a type, a member name, a repeated element. */
function tweak(r: Rng, value: unknown, inp: In): unknown {
  const spots: { parent: Record<string, unknown> | unknown[]; key: string | number }[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach((v, i) => { spots.push({ parent: node, key: i }); walk(v); });
    else if (typeof node === 'object' && node !== null) {
      for (const k of Object.keys(node)) { spots.push({ parent: node as Record<string, unknown>, key: k }); walk((node as Record<string, unknown>)[k]); }
    }
  };
  walk(value);
  for (let n = 1 + r.int(3); n > 0 && spots.length > 0; n--) {
    const { parent, key } = r.pick(spots);
    const put = (v: unknown): void => { if (Array.isArray(parent)) parent[key as number] = v; else setOwn(parent, String(key), v); };
    const roll = r.next();
    if (roll < 0.5) put(inp(KIND_OF_FIELD[String(key)] ?? 'text'));
    else if (roll < 0.65) put(r.pick([null, true, false, 0, -1, 1.5, 1e21, 2 ** 53, [], {}, [[]], [null], '', ' ']));
    else if (roll < 0.75 && !Array.isArray(parent)) delete parent[String(key)];
    else if (roll < 0.9 && !Array.isArray(parent)) setOwn(parent, r.chance(0.7) ? r.pick(POLLUTION) : inp('text').slice(0, 24), r.chance(0.5) ? clone(parent[String(key)]) : { polluted: true });
    else if (Array.isArray(parent)) parent.push(...Array.from({ length: r.pick([1, 2, 50]) }, () => clone(parent[key as number])));
  }
  return value;
}

/** A JSON value: parsed fuzz text when it parses, else the text itself or a tweaked copy of a good fixture. */
function jsonValue(r: Rng, inp: In, fixtures: string[]): unknown {
  if (r.chance(0.45)) return tweak(r, clone(FIXTURE[r.pick(fixtures)]), inp);
  const text = inp('json');
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return r.chance(0.3) ? text : tweak(r, clone(FIXTURE[r.pick(fixtures)]), inp);
  }
}

const ALL_MANIFESTS = Object.keys(FIXTURE).filter((p) => p.startsWith('manifests/'));
const ALL_KEYS = Object.keys(FIXTURE).filter((p) => p.startsWith('key-sets/'));
const goodManifest = (r: Rng): unknown => FIXTURE[r.pick(GOOD_MANIFESTS)];
const goodKeys = (r: Rng): unknown => FIXTURE[r.pick(GOOD_KEYS)];
const origin = (r: Rng, inp: In): string => (r.chance(0.8) ? r.pick(ORIGINS) : r.pick(['', '/', ' ', '(', ')', '>', '<', 'https://', 'https://example.com/', 'a', inp('url').slice(0, 40), inp('text').slice(0, 8)]));

/** A small regular-expression grammar: atoms, quantifiers and nested groups, the shapes a site might write. */
export function patternFromGrammar(r: Rng, depth = 0): string {
  const atom = (): string => r.pick(['a', 'b', '[a-z]', '\\d', '.', '\\w', '[^x]', 'ab', 'a|b', '[ab]']);
  const quantifier = (): string => r.pick(['', '', '', '*', '+', '?', '{2}', '{1,3}', '{2,}', '{10}', '*?', '+?']);
  let out = '';
  for (let n = 1 + r.int(4); n > 0; n--) {
    out += depth < 3 && r.chance(0.3) ? `${r.pick(['(', '(?:'])}${patternFromGrammar(r, depth + 1)})${quantifier()}` : atom() + quantifier();
  }
  return out;
}
const patternValue = (r: Rng): string => {
  const n = r.pick([0, 1, 8, 24, 60, 200, 1000]);
  return r.pick(['a'.repeat(n), `${'a'.repeat(n)}!`, `${'ab'.repeat(n >> 1)}!`, `${'1'.repeat(n)}x`, 'x', '']).slice(0, 1024);
};

// ---------------------------------------------------------------- the readers

export interface Reader {
  gen(r: Rng, inp: In): unknown[];
  call(...args: any[]): unknown;
  /** A documented way of failing that is a result, not a crash. */
  allows?(error: unknown): boolean;
  /** Only meaningful when timed: left out of the other targets. */
  timedOnly?: boolean;
}

// canonicalize is documented to throw a TypeError for a value with no canonical JSON form (RFC 8785).
const jcsError = (e: unknown): boolean => e instanceof TypeError && e.message.startsWith('JCS:');

export const READERS: Record<string, Reader> = {
  decodeFragment: { gen: (r, inp) => [inp('fragment'), decodeOpts(r, inp, true)], call: codec.decodeFragment },
  decodePayload: { gen: (r, inp) => [inp('payload'), decodeOpts(r, inp, false)], call: codec.decodePayload },
  decodeCompactPayload: { gen: (r, inp) => [inp('compact'), decodeOpts(r, inp, false)], call: codec.decodeCompactPayload },
  extractLinks: { gen: (r, inp) => [inp('answer'), origin(r, inp)], call: codec.extractLinks },
  encodePayloadText: { gen: (_r, inp) => [inp('text')], call: codec.encodePayloadText },
  rowsToText: { gen: (r, inp) => [r.chance(0.2) ? [[inp('text')]] : rows(r, false)], call: codec.rowsToText },
  encodeRows: { gen: (r, inp) => [r.chance(0.2) ? [[inp('text'), inp('payload')]] : rows(r, false)], call: codec.encodeRows },
  encodeCompactRows: { gen: (r, inp) => [r.chance(0.2) ? [[inp('text'), inp('compact')]] : rows(r, false)], call: codec.encodeCompactRows },
  buildLink: {
    gen: (r, inp) => [r.chance(0.5) ? 'https://example.com/add?k=a' : inp('url'), rows(r, false), r.chance(0.7) ? {} : { param: inp('text').slice(0, 12), countParam: r.chance(0.5) ? null : inp('text').slice(0, 12) }],
    call: codec.buildLink,
  },
  parsePipeRows: { gen: (_r, inp) => [inp('payload')], call: parsePipeRows },
  parseTemplate: { gen: (_r, inp) => [inp('template')], call: parseTemplate },
  compilePattern: { gen: (_r, inp) => [inp('pattern')], call: (p: string) => compilePattern(p) ?? 'refused' },
  checkManifest: { gen: (r, inp) => [jsonValue(r, inp, ALL_MANIFESTS)], call: checkManifest },
  verify: {
    gen: (r, inp) => {
      const roll = r.next();
      if (roll < 0.55) return [inp('url'), goodManifest(r), goodKeys(r)];
      if (roll < 0.8) return [r.pick(MUST_PASS).url, jsonValue(r, inp, ALL_MANIFESTS), r.chance(0.8) ? goodKeys(r) : jsonValue(r, inp, ALL_KEYS)];
      return [inp('url'), jsonValue(r, inp, ALL_MANIFESTS), jsonValue(r, inp, ALL_KEYS)];
    },
    call: verify,
  },
  verifyManifestSignature: {
    gen: (r, inp) => {
      const manifest = clone(goodManifest(r)) as Record<string, unknown>;
      if (r.chance(0.7)) manifest.signature = r.chance(0.5) ? inp('text') : `${inp('text')}..${inp('text')}`;
      return [r.chance(0.8) ? manifest : jsonValue(r, inp, ALL_MANIFESTS), r.chance(0.6) ? goodKeys(r) : jsonValue(r, inp, ALL_KEYS)];
    },
    call: verifyManifestSignature,
  },
  readKeySet: { gen: (r, inp) => [jsonValue(r, inp, ALL_KEYS)], call: readKeySet },
  findLink: { gen: (r, inp) => [r.chance(0.5) ? goodManifest(r) : jsonValue(r, inp, ALL_MANIFESTS), r.chance(0.3) ? r.pick(['save-list', ...POLLUTION]) : inp('text')], call: (m: unknown, id: string) => findLink(m, id) ?? 'none' },
  canonicalize: { gen: (r, inp) => [jsonValue(r, inp, [...ALL_MANIFESTS, ...ALL_KEYS])], call: canonicalize, allows: jcsError },
  jwkThumbprint: { gen: (_r, inp) => [{ kty: 'OKP', crv: 'Ed25519', x: inp('text') }], call: jwkThumbprint, allows: jcsError },
  base64urlDecode: { gen: (_r, inp) => [inp('text')], call: (s: string) => base64urlDecode(s) ?? 'refused' },
  percentDecode: { gen: (_r, inp) => [inp('payload')], call: (s: string) => percentDecode(s) ?? 'refused' },
  parseDrawing: { gen: (_r, inp) => [inp('draw')], call: draw.parseDrawing },
  toSvg: { gen: (_r, inp) => [inp('draw')], call: (code: string) => { const p = draw.parseDrawing(code); return draw.toSvg(p.shapes, 600, p.finish); } },
  parseMusic: { gen: (_r, inp) => [inp('music')], call: play.parseMusic },
  rollSvg: { gen: (_r, inp) => [inp('music')], call: (code: string) => play.rollSvg(play.parseMusic(code)) },
  makeTable: {
    gen: (r, inp) => {
      const n = (): unknown => r.pick([1, 0, -1, 10, 5000, 5001, 1e9, 2.5, NaN, Infinity, '10', '1e9', 'abc', null, undefined, {}, [], inp('text').slice(0, 12)]);
      return [{ seed: n(), rows: n(), cols: n(), trick: r.pick([0, 1, 2, 3, '2', null]) }];
    },
    call: labTable.makeTable,
  },
  readText: { gen: (r, inp) => [r.chance(0.9) ? inp('payload') : r.pick([null, undefined, 0, {}, []]), r.pick([0, 1, 60, 200, 2000])], call: ad.readText },
  // A site's pattern, compiled by the verifier and run on a query value of at most 1,024 characters.
  verifyPattern: {
    gen: (r, inp) => [r.chance(0.7) ? patternFromGrammar(r) : inp('pattern').slice(0, 200), patternValue(r)],
    call: (pattern: string, value: string) => {
      if (compilePattern(pattern) === null) return 'refused';
      return verify(`https://fuzz.example/p?v=${encodeAll(value)}`, sign(patternManifest(pattern)), TEST_KEYS);
    },
    timedOnly: true,
  },
};

export const READER_NAMES = Object.keys(READERS);
export const URL_ALPHABET = [...(ALPHABETS.url ?? []).filter((t) => t.length === 1), ...(ALPHABETS.unicode ?? []).slice(0, 24), '\t', '\n'];
