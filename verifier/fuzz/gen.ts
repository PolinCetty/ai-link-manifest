/**
 * Input generators: random strings over several alphabets, token-level
 * mutation of the seeds in test-vectors/, and a hand-written list of hostile
 * strings. Everything draws from a seeded Rng, so a case is a pure function
 * of its seed. All seed data is synthetic (the test vectors, plus the examples
 * in the lab's own comments).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Rng } from './prng.ts';

const VECTORS = fileURLToPath(new URL('../../test-vectors/', import.meta.url));
const readText = (path: string): string => readFileSync(VECTORS + path, 'utf8');

export type Kind =
  | 'fragment'
  | 'payload'
  | 'compact'
  | 'answer'
  | 'url'
  | 'template'
  | 'pattern'
  | 'json'
  | 'draw'
  | 'music'
  | 'text';

// ---------------------------------------------------------------- seeds

interface VectorCase {
  id: string;
  manifest: string;
  keys: string;
  url: string;
  expect: { ok: boolean };
}
interface EncodingVectors {
  decode: { fragment: string }[];
  extract: { answer: string; origin: string }[];
  roundtrip: { rows: string[][] }[];
}

export const MUST_PASS = (JSON.parse(readText('must-pass.json')) as { cases: VectorCase[] }).cases;
export const MUST_FAIL = (JSON.parse(readText('must-fail.json')) as { cases: VectorCase[] }).cases;
export const ENCODING = JSON.parse(readText('encoding.json')) as EncodingVectors;

/** Every manifest and key set in test-vectors/, as text and parsed, by its path in a vector case. */
export const FIXTURE_TEXT: Record<string, string> = {};
export const FIXTURE: Record<string, unknown> = {};
for (const folder of ['manifests', 'key-sets']) {
  for (const name of readdirSync(VECTORS + folder)) {
    const text = readText(`${folder}/${name}`);
    FIXTURE_TEXT[`${folder}/${name}`] = text;
    FIXTURE[`${folder}/${name}`] = JSON.parse(text);
  }
}

/** Manifests and key sets a must-pass case uses: only these can ever lead to a pass. */
export const GOOD_MANIFESTS = [...new Set(MUST_PASS.map((c) => c.manifest))];
export const GOOD_KEYS = [...new Set(MUST_PASS.map((c) => c.keys))];
export const ORIGINS = ['https://example.com', 'https://prospects.fyi', 'https://ai-link-lab.vercel.app'];

// The lab has no vectors of its own; these are the examples from the comments in draw.js and play.js.
const DRAW_SEEDS = [
  'bfff;r36c,10,10,30,20;c0a0/5,50,50,20;e800,50,50,30,10,45;p00f,10,10,90,10,50,90;l000,2,0,0,100,100;t333,10,90,6,Words_like_this',
  'v8cf,fff,90;k2a6/7~3,20,80,50,40,80,80;u333,1.5,0,50,25,40,50,60,100,50;s8a6/5~3,50,50,30,20,15;jf80,08f,10,10,30,30,45',
  'm~4,4,2,fff.a86.334,01201210;z,b,2;z,g,3;z,v,4;t000,5,50,8,Caf\u00e9_&_<b>bold</b>_"quoted"',
];
const MUSIC_SEEDS = [
  '120;t6:c4-1,e4-1,g4-2;s3:c3_g3-4;d5:k-1,h-0.5,h-0.5,n-1',
  '90;q4:fs3-0.5,as5-0.25,r-2,c4_e4_g4-2;w2:a1-16;d9:k-1,h-1,n-1,h-1',
];

const strip = (fragment: string): string => fragment.replace(/^#?[a-z]=/, '').replace(/&n=\d+$/, '');
const leaves = (value: unknown, name: string, out: string[] = []): string[] => {
  if (Array.isArray(value)) for (const v of value) leaves(v, name, out);
  else if (typeof value === 'object' && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      if (k === name && typeof v === 'string') out.push(v);
      else leaves(v, name, out);
    }
  }
  return out;
};

export const SEEDS: Record<Kind, string[]> = {
  fragment: ENCODING.decode.map((c) => c.fragment),
  payload: ENCODING.decode.map((c) => strip(c.fragment)),
  compact: ['Northwind_Freight_1;Dallas;TX;%28214%29_555-1000!Brazos_Haulers_2;Tulsa;OK;%28214%29_555-1001', 'a;b!c;d', 'A%5FB;50%25;x%3By%21'],
  answer: ENCODING.extract.map((c) => c.answer),
  url: [...MUST_PASS, ...MUST_FAIL].map((c) => c.url),
  template: [...new Set(leaves(Object.values(FIXTURE), 'template'))],
  pattern: [...new Set(leaves(Object.values(FIXTURE), 'pattern')), '^(?:a|b){1,3}$', '[\\p{L}\\d_-]{1,64}', '^\\d{4}-\\d{2}$'],
  json: Object.values(FIXTURE_TEXT),
  draw: DRAW_SEEDS,
  music: MUSIC_SEEDS,
  text: ENCODING.roundtrip.flatMap((c) => c.rows.flat()),
};

// ---------------------------------------------------------------- alphabets

const chars = (text: string): string[] => [...text];

/** Names that reach Object.prototype when used as a key on a plain object. */
export const POLLUTION = ['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty', '__defineGetter__', '__lookupSetter__', 'length', 'then'];

const UNICODE = [
  '\u0000', '\u0001', '\u0008', '\u000b', '\u000c', '\u001b', '\u001f', '\u007f', '\u0080', '\u0085', '\u009f', '\u00a0', '\u00ad',
  '\u0301', '\u034f', '\u061c', '\u200b', '\u200c', '\u200d', '\u200e', '\u200f', '\u2028', '\u2029', '\u202a', '\u202b', '\u202c',
  '\u202d', '\u202e', '\u2060', '\u2066', '\u2067', '\u2068', '\u2069', '\ufeff', '\ufffd', '\ufffe', '\uffff',
  '\ud800', '\udbff', '\udc00', '\udfff', // lone surrogates
  '\u{1f600}', '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}', '\u{e0001}', '\u{e0041}', '\u{e0073}', '\u{e007f}', '\u{10ffff}', '\u{1d54f}',
  '\u00e9', '\u00f1', '\u00fc', '\u00df', '\u0130', '\u01c5', '\ufb01', '\u4e2d', '\u0627\u0644', '\u05e2', '\u0660', '\u0967', '\uff11', '\uff05', '\uff5c',
];
const WHITESPACE = [' ', '\t', '\n', '\r', '\r\n', '\u000b', '\u000c', '\u00a0', '\u1680', '\u2000', '\u2003', '\u2028', '\u2029', '\u202f', '\u205f', '\u3000', '\ufeff'];
const ESCAPES = ['%20', '%7C', '%7c', '%0A', '%0a', '%0D', '%25', '%26', '%23', '%2B', '%28', '%29', '%5C', '%5F', '%3B', '%21', '%00', '%09', '%C3%A9', '%E2%82%AC', '%F0%9F%98%80',
  '%', '%%', '%2', '%G0', '%ZZ', '%u0041', '%FF', '%C0%AF', '%ED%A0%80', '%EF%BF%BD', '%E2%80%AE', '%2520', '%257C', '%250A', '%25257C'];
const NUMBERS = ['0', '1', '2', '10', '-1', '-0', '00', '007', '1.5', '999', '1000', '9999', '128', '129', '16384', '65536', '999999', '1000000', '4294967296', '9007199254740993', '1e3', '1e309', '-1e309', '0x10', 'NaN', 'Infinity', '.5', '5.', '99999999999999999999999'];

export const ALPHABETS: Record<string, string[]> = {
  ascii: chars(' !"#$%&\'()*+,-./0123456789:;<=>?@ABCXYZ[\\]^_`abcxyz{|}~'),
  letters: chars('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_'),
  unicode: UNICODE,
  whitespace: WHITESPACE,
  escapes: ESCAPES,
  numbers: NUMBERS,
  pollution: POLLUTION,
  fragment: [...chars('ab1 |&=#+()%;!_\\-.\n'), 'd=', 'c=', 'n=', '&n=', '#d=', '#c=', '&d=', '|', '%7C', '%0A', '\\|', '---', ...ESCAPES, ...NUMBERS],
  answer: [...chars('ab1 \n()[]<>*_`.,;:!?\'"~#&='), '](', '**', '[Save](', 'https://example.com', 'https://example.com/add#d=', 'https://prospects.fyi/add?k=a#d=',
    'https://www.google.com/search?q=', 'https://google.com/search?', '&q=', 'https%3A%2F%2Fexample.com%2F', 'https://example.com.evil.test/', '%7C', '&n=1'],
  url: [...chars('abz09:/?#[]@!$&\'()*+,;=-._~%\\ '), 'https://', 'http://', '//', '/..', '/.', '/./', '../', '%2e', '%2E%2E', '%2F', '%5C', ':443', ':8443', 'xn--', 'prospects.fyi', 'example.com',
    '/add', '/save', '/lists', '?k=', '&v=', 'shipper', '#d=', '#rows=', ...ESCAPES],
  template: [...chars('abz09:/?#{}*+.,;=&!@|_-%'), 'https://', '{?', '{&', '{+', '{#', '{/', '{;', '{.', '}', ',', '*', ':3', 'example.com', '/add', ...POLLUTION],
  pattern: [...chars('ab01()[]{}*+?|^$.\\-,:=!<>'), '(?:', '(?=', '(?!', '(?<=', '(?<n>', '\\1', '\\k<n>', '{2,}', '{2,5}', '{20}', '\\d', '\\w', '\\s', '\\p{L}', '[^', '[a-z]', '\\u{1f600}', 'a*', 'a+', '(a+)', '(a|a)', '.*'],
  json: [...chars('{}[]":,\\ \n01.-+eE'), 'true', 'false', 'null', '"version"', '"0.1"', '"links"', '"keys"', '"signature"', '"query"', '"payload"', '"__proto__"', '"constructor"', '"prototype"', '{"', '":', '\\u0000', '\\ud800', '[[', ']]', ...NUMBERS],
  draw: [...chars('brcepltkusvjmz0123456789abcdefABCDEF,;./~-_ <>"\'&'), 'fff', '000000', '/5', '~3', ',1,1,1,', 't000,1,1,5,', 'm,2,2,fff.000,', 'z,b,', '<script>', '</text>', '"onload="', 'javascript:', '&lt;', ...NUMBERS],
  music: [...chars('stqwd0123456789:,;-_.abcdefgrknh#'), 'c4', 'fs3', 'r-1', '-0.25', '-16', '_', 'd5:', 's9:', 't6:', 'k', 'n', 'h', ...NUMBERS],
};

export const KIND_ALPHABETS: Record<Kind, string[]> = {
  fragment: ['fragment', 'escapes', 'unicode'],
  payload: ['fragment', 'escapes', 'unicode', 'whitespace'],
  compact: ['fragment', 'escapes', 'unicode'],
  answer: ['answer', 'fragment', 'unicode', 'whitespace'],
  url: ['url', 'escapes', 'unicode'],
  template: ['template', 'url', 'unicode'],
  pattern: ['pattern', 'unicode'],
  json: ['json', 'unicode', 'pollution'],
  draw: ['draw', 'unicode', 'numbers'],
  music: ['music', 'unicode', 'numbers'],
  text: ['ascii', 'unicode', 'whitespace', 'letters', 'pollution'],
};

// ---------------------------------------------------------------- hand-written hostile strings

const rep = (chunk: string, n: number): string => chunk.repeat(n);

export const ADVERSARIAL: string[] = [
  // Empty, tiny and broken escapes.
  '', ' ', '\u0000', '%', '%%', '%0', '%0G', '%00', '%C0%AF', '%ED%A0%80', '%F4%90%80%80', '%FF%FE', '%2525252525257C', '%25%32%35', '%E2%82', '\ud800', '\udfff\ud800', 'a\udc00b',
  // Bidi, invisible and tag characters.
  '\u202eevil\u202c', '\u2066\u2067\u2068\u2069', '\u{e0001}\u{e0065}\u{e006e}\u{e007f}', 'a\u200bb\u200dc\ufeff', '\u0301\u0301\u0301',
  // Keys that reach prototypes.
  '__proto__', 'constructor', 'constructor.prototype.polluted', '__proto__|__proto__\n__proto__|constructor', '#__proto__=a&constructor=b', '#d=__proto__&n=1', '{"__proto__":{"polluted":true}}',
  '{"constructor":{"prototype":{"polluted":true}}}', '[{"__proto__":[]}]', '{"keys":[{"kty":"OKP","crv":"Ed25519","x":"__proto__","__proto__":{"use":"sig"}}]}',
  // End markers and counts.
  '#d=a&n=999999', '#d=a&n=1000000', '#d=a&n=99999999999999999999', '#d=a&n=-1', '#d=a&n=1e9', '#d=a&n=0', '#d=&n=', '#d=a&n=1&n=2', '#n=1&d=a', '#d=a&d=b', '#c=a;b!c;d&n=2', '#c=', '#d', '#', '##', '#d==',
  '#&d=a', '#x=1&d=a|b&n=1', '#d=a%26n=1', '#c=a%0Ab;c%00d', '#d=a%0Db', '#d=a&n=\u0661', '#d=%7C%7C', '#d=a%5C%7Cb',
  // Markdown shapes the reader repairs.
  '|a|b|', '|---|---|', '| a | b |\n|---|---|\n| c | d |', 'a\\|b|c', '\\|', '|', '||', '|||', '---|---', '|:--|--:|', 'a|b|c|d|e|f',
  // Long runs of one thing.
  rep('a', 20000), rep('%', 20000), rep('|', 20000), rep('\n', 20000), rep('&', 20000), rep('%25', 6666), rep('+', 20000), rep('\\|', 10000), rep('*', 20000), rep('(', 20000), rep(')', 20000),
  rep('[x](', 5000), rep('<', 20000), rep(' ', 20000), rep('\r', 20000), rep('_', 20000), rep(';', 20000), rep('!', 20000), rep(',', 20000), rep('\ud800', 10000), rep('\u202e', 20000),
  rep('https://example.com', 1000), rep('https://example.com ', 1000), rep('(https://example.com', 1000), rep('<https://example.com', 1000), rep('https://example.com**', 900),
  rep('https://google.com/search?', 800), rep('https://google.com/search?q=https%3A%2F%2Fexample.com%2F ', 350), `https://google.a/search?${rep('q=&', 6000)}`, `https://google.${rep('a.', 9000)}`,
  `https://example.com/${rep('*', 19000)} x`, `[a](https://example.com/${rep('(', 19000)}`, `#d=${rep('a|', 9990)}`, `#d=${rep('%0A', 6600)}`, `#d=a${rep('&n=1', 4990)}`,
  // Links and hosts.
  'https://example.com', 'https://example.com/', 'https://example.com/.', 'https://example.com/..', 'https://example.com/a/../', 'https://example.com/%2e%2e/', 'https://example.com\\save',
  'https://EXAMPLE.com/save', 'https://example.com:443/save', 'https://user:pw@example.com/save', 'https://example.com./save', 'https://example.com@evil.test/save', 'https://example.com.evil.test/save',
  'HTTPS://example.com/save', 'https:/example.com/save', 'https:example.com/save', '//example.com/save', 'javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'https://[::1]/',
  'https://ex\u0430mple.com/save', 'https://example.com/save?list=team#rows=a&rows=b', 'https://example.com/lists?', 'https://example.com/lists#',
  // Templates.
  'https://example.com/add{?__proto__,constructor}', 'https://example.com/add{?a,a}', 'https://example.com/add{?a*}', 'https://example.com/add{?a:3}', 'https://example.com/{a}/add', 'https://example.com/add{?}',
  'https://example.com/add{', '}https://example.com/add{', `https://example.com/add{?${rep('a,', 9000)}a}`, 'https://example.com/add?x=1{?a}', 'https://example.com/a b{?a}',
  // Patterns a backtracking engine chokes on.
  '(a+)+b', '((a+))+b', '(a|a)*b', '(a|aa)+$', 'a*a*a*a*a*a*a*a*b', '(a+){20}b', '(?:(?:a+))+b', '(?=(a+))a*b', '\\1', '(?<n>a)\\k<n>', '[', '(', ')', '*', '{', '\\', '(?<', '[a-', '\\u{110000}', '\\p{Foo}',
  `(${rep('*', 19990)}`, `(${rep('a|', 9990)}`, `(${rep('\\a*', 6660)}`, `${rep('(a', 5000)}${rep(')', 5000)}`, rep('[a-z]*', 3000), rep('a?', 9000),
  // Drawing codes.
  't000,1,1,5,<script>alert(1)</script>', 't000,1,1,5,"onload="alert(1)', 't000,1,1,5,</text><script>x</script>', 't000,1,1,5,&lt;script&gt;', 't000,1,1,5,javascript:alert(1)', 't000,1,1,5,]]>&#60;',
  't000"onload="x,1,1,5,a', 'r000,1,1,1,1"/><script>', 'c000/9~9,1e9,1,1', 'r000,NaN,Infinity,-0,1', 'r000,999.99,-999.99,0,0', `m,128,128,000,${rep('0', 16384)}`, 'm,129,1,000,0', 'm,0,0,000,0',
  `m,1,1,${rep('fff.', 62)}fff,0`, `${rep(`m,64,64,000,${rep('0', 4096)};`, 5)}`, rep('b000;', 2500), 'z,b,9;z,g,9;z,v,9', 'z,__proto__,1', `k000,${rep('1,', 9990)}1`, `t000,1,1,5,${rep('x', 200)}`,
  `t000,1,1,5,${rep('x', 79)}\u{1f600}`, 't000,1,1,5,a\u0001b\ufffe', `t000,1,1,5,${rep('&', 100)}`, 'constructor000,1', 'm,2,2,fff.000,__proto__',
  // Music codes.
  `999;s9:${rep('c4-16,', 3000)}`, `s9:${rep('c4_', 8)}c4-1`, `s9:${rep('c4_', 9000)}c4-1`, `s9:${rep('r-16,', 3900)}`, '0;', '40;s1:c4-0.25', 's1:c4-0.24', 's1:c4-16.01', 's1:c4-1e9', 's1:c4--1',
  's1:__proto__-1', 'constructor9:c4', 'd9:k_n_h_k_n_h_k_n-1', 'd9:x-1', `s1:${rep('c4-0.25,', 2400)}`, rep('s1:c4_e4_g4_b4_c5_e5_g5_b5-16;', 600), rep('s1:;', 4999), rep('d9:k_k_k_k_k_k_k_k-16,', 900),
  // JSON shapes.
  '[]', 'null', '0', '""', '{}', '{"version":"0.1"}', `${rep('[', 9999)}${rep(']', 9999)}`, `${rep('{"a":', 3300)}1${rep('}', 3300)}`, '{"version":"0.1","links":[null,1,"x",[],{}]}', '{"keys":[null]}',
  '{"keys":[{"kty":"OKP","crv":"Ed25519","x":""}]}', '{"version":"0.1","signature":"a..b"}', '{"version":"0.1","signature":".."}',
];

// ---------------------------------------------------------------- generators

const TOKEN = /%[0-9A-Fa-f]{2}|https?:\/\/|[A-Za-z]+|\d+|\s+|[\s\S]/gu;

function lengthFor(r: Rng, maxLen: number): number {
  const roll = r.next();
  if (roll < 0.5) return r.int(33);
  if (roll < 0.8) return 33 + r.int(480);
  if (roll < 0.95) return 513 + r.int(3584);
  return r.int(maxLen + 1);
}

/** A string of tokens drawn from one to three alphabets. */
export function randomString(r: Rng, names: string[], maxLen: number): string {
  const pool = [r.pick(names), r.pick(names), r.pick(names)].slice(0, 1 + r.int(3)).map((n) => ALPHABETS[n] ?? []);
  const want = Math.min(lengthFor(r, maxLen), maxLen);
  let out = '';
  while (out.length < want) out += r.pick(r.pick(pool));
  return out;
}

/** One token repeated many times, with a little noise at each end. */
export function longRun(r: Rng, names: string[], maxLen: number): string {
  const alphabet = ALPHABETS[r.pick(names)] ?? [];
  const noise = (): string => (r.chance(0.5) ? '' : randomString(r, names, 12));
  const head = `${noise()}${r.chance(0.5) ? r.pick(alphabet) : ''}`;
  const chunk = r.chance(0.7) ? r.pick(alphabet) : `${r.pick(alphabet)}${r.pick(alphabet)}`;
  const room = Math.max(0, (r.chance(0.6) ? maxLen : r.int(maxLen + 1)) - head.length - 12);
  return head + chunk.repeat(chunk.length === 0 ? 0 : Math.floor(room / chunk.length)) + noise();
}

/** Token-level mutation: delete, duplicate, swap, splice, repeat a chunk up to 1,000 times, swap in a hostile token. */
export function mutate(r: Rng, seed: string, kind: Kind, ops = 1 + r.int(3)): string {
  let tokens = seed.match(TOKEN) ?? [];
  const names = KIND_ALPHABETS[kind];
  const hostile = (): string => {
    const roll = r.next();
    if (roll < 0.3) return r.pick(ALPHABETS[r.pick(names)] ?? ['']);
    if (roll < 0.5) return r.pick(NUMBERS);
    if (roll < 0.65) return r.pick(ESCAPES);
    if (roll < 0.8) return r.pick(UNICODE);
    if (roll < 0.9) return r.pick(POLLUTION);
    return r.pick(WHITESPACE);
  };
  for (let n = 0; n < ops; n++) {
    const at = r.int(tokens.length + 1);
    const len = 1 + r.int(Math.min(8, Math.max(1, tokens.length - at)));
    switch (r.int(9)) {
      case 0: tokens.splice(at, len); break; // delete
      case 1: tokens.splice(at, 0, ...tokens.slice(at, at + len)); break; // duplicate
      case 2: { // swap two tokens
        const other = r.int(tokens.length || 1);
        const a = tokens[at]; const b = tokens[other];
        if (a !== undefined && b !== undefined) { tokens[at] = b; tokens[other] = a; }
        break;
      }
      case 3: { // splice: the head of this seed, the tail of another
        const other = r.pick(SEEDS[kind]).match(TOKEN) ?? [];
        tokens = [...tokens.slice(0, at), ...other.slice(r.int(other.length + 1))];
        break;
      }
      case 4: { // repeat a chunk
        const times = r.pick([2, 3, 10, 100, 1000]);
        const chunk = tokens.slice(at, at + len).join('');
        tokens.splice(at, 0, chunk.repeat(Math.min(times, Math.ceil(60000 / (chunk.length || 1)))));
        break;
      }
      case 5: tokens.splice(at, 0, hostile()); break; // insert
      case 6: if (tokens.length > 0) tokens[Math.min(at, tokens.length - 1)] = hostile(); break; // replace
      case 7: { // one character changed inside a token
        const i = Math.min(at, tokens.length - 1);
        const t = tokens[i];
        if (t !== undefined) { const c = r.int(t.length + 1); tokens[i] = t.slice(0, c) + r.pick(ALPHABETS.ascii ?? []) + t.slice(c + r.int(2)); }
        break;
      }
      default: tokens.splice(at, 0, r.pick(ADVERSARIAL).slice(0, 64)); // a piece of a hostile string
    }
  }
  return tokens.join('');
}

/** Any input of a kind: a mutated seed, a random string, a hostile string, a mutated hostile string, or a long run. */
export function input(r: Rng, kind: Kind, maxLen = 4096): string {
  const names = KIND_ALPHABETS[kind];
  const roll = r.next();
  let out: string;
  if (roll < 0.4) out = mutate(r, r.pick(SEEDS[kind]), kind);
  else if (roll < 0.62) out = randomString(r, names, maxLen);
  else if (roll < 0.76) out = r.pick(ADVERSARIAL);
  else if (roll < 0.86) out = mutate(r, r.pick(ADVERSARIAL), kind);
  else if (roll < 0.94) out = longRun(r, names, maxLen);
  else out = `${mutate(r, r.pick(SEEDS[kind]), kind)}${r.pick(['', ' ', '\n', '&', '|', ';'])}${randomString(r, names, 256)}`;
  return out.length > maxLen ? out.slice(0, maxLen) : out;
}

/** One single-character edit: delete, insert, replace, or swap with the next character. */
export function mutateOneChar(r: Rng, text: string, alphabet: string[]): string {
  const at = r.int(text.length + 1);
  const c = r.pick(alphabet);
  switch (r.int(4)) {
    case 0: return text.slice(0, at) + text.slice(at + 1);
    case 1: return text.slice(0, at) + c + text.slice(at);
    case 2: return text.slice(0, at) + c + text.slice(at + 1);
    default: return at + 1 < text.length ? text.slice(0, at) + text[at + 1] + text[at] + text.slice(at + 2) : text.slice(0, at) + c;
  }
}

/** Rows of cells for the writers. `clean` keeps to well-formed Unicode (no lone surrogates). */
export function rows(r: Rng, clean: boolean): string[][] {
  const width = r.chance(0.8) ? 1 + r.int(6) : -1;
  const count = r.chance(0.05) ? 0 : 1 + r.int(r.chance(0.9) ? 6 : 60);
  const cell = (): string => {
    const roll = r.next();
    let s: string;
    if (roll < 0.1) s = '';
    else if (roll < 0.35) s = r.pick(SEEDS.text);
    else if (roll < 0.5) s = r.pick(['%7C', '%0A', 'a%7Cb', '%250A', '\\', 'a\\', '---', ':--', '|', 'a|b', '+', 'a+b+c', '&n=3', 'n=1', '_', ';', '!', '%', '%2', '#', ' x ', 'not found', ...POLLUTION]);
    else if (roll < 0.6) s = mutate(r, r.pick(SEEDS.text), 'text');
    else s = randomString(r, ['ascii', 'unicode', 'whitespace', 'letters', 'escapes'], 40);
    return clean ? s.toWellFormed() : s;
  };
  return Array.from({ length: count }, () => Array.from({ length: width < 0 ? r.int(5) : width }, cell));
}
