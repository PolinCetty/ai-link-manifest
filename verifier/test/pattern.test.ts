/**
 * The query pattern matcher (src/pattern.ts; decision 0004, PROPOSED).
 *
 * The matcher is only right if it agrees with ECMAScript on every pattern it
 * accepts, so most of this file asks the engine's own RegExp and compares. The
 * patterns given to RegExp here are ours, and the values short. The faults this
 * matcher was written to end are timed at the bottom, on the matcher alone.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  compilePattern,
  parsePattern,
  MAX_PATTERN_CHARS,
  MAX_PATTERN_STATES,
  MAX_PATTERN_VALUE_CHARS,
  type LinearPattern,
  type PatternProblem,
} from '../src/pattern.ts';
import { checkManifest, compilePattern as fromManifest } from '../src/manifest.ts';
import * as api from '../src/index.ts';
import { verify, MAX_QUERY_VALUE } from '../src/verify.ts';
import { signManifest } from '../src/sign.ts';
import { buildPatternVectors, checkPatternCases } from '../scripts/generate-pattern-vectors.ts';
import { TEST1, test1PrivateKey } from './support/rfc8032.ts';
import { REPO_ROOT, clone, readRepoJson, readRepoText } from './support/files.ts';

type Json = Record<string, any>;

/** What ECMAScript says: the pattern must compile alone, and then match the whole value. */
function engine(pattern: string): RegExp {
  new RegExp(pattern, 'u');
  return new RegExp(`^(?:${pattern})$`, 'u');
}

/** Starts a four-digit escape in a pattern's text, so that the pattern holds the escape as written and not the character it names. */
const U = '\\u';
const GRIN = '\u{1F600}';
const LEAD = String.fromCharCode(0xd83d); // half of a surrogate pair, on its own
const TRAIL = String.fromCharCode(0xde00);

const BUDGET_MS = 100;
function timed<T>(run: () => T): { ms: number; value: T } {
  const start = performance.now();
  const value = run();
  return { ms: performance.now() - start, value };
}

// ---------------------------------------------------------------------------
// The vectors
// ---------------------------------------------------------------------------

interface PatternVectors {
  limits: { max_pattern_chars: number; max_pattern_size: number; max_repeat_count: number; max_value_chars: number; chars: string };
  accept: Array<{ pattern: string; size: number; backtracks?: boolean; match: string[]; no_match: string[] }>;
  refuse: Array<{ pattern: string; why: PatternProblem }>;
}
const vectors = readRepoJson('test-vectors/patterns.json') as PatternVectors;

test('test-vectors/patterns.json matches scripts/generate-pattern-vectors.ts', () => {
  assert.equal(
    readRepoText('test-vectors/patterns.json'),
    buildPatternVectors(),
    'test-vectors/patterns.json is out of date: run "npm run vectors"',
  );
});

test('every pattern case agrees with pattern.ts, and every accepted one with RegExp', () => {
  assert.deepEqual(checkPatternCases(), []);
});

test('the limits in the vectors are the limits in the code', () => {
  assert.deepEqual(vectors.limits, {
    max_pattern_chars: MAX_PATTERN_CHARS,
    max_pattern_size: MAX_PATTERN_STATES,
    max_repeat_count: MAX_PATTERN_STATES,
    max_value_chars: MAX_PATTERN_VALUE_CHARS,
    chars: 'UTF-16 code units',
  });
  assert.equal(MAX_PATTERN_CHARS, 256);
  assert.equal(MAX_PATTERN_STATES, 2048);
  assert.equal(MAX_PATTERN_VALUE_CHARS, 1024);
  // verify() keeps its own copy of the value limit; the two must not drift.
  assert.equal(MAX_QUERY_VALUE, MAX_PATTERN_VALUE_CHARS);
});

test('patterns.json, read as a file: every accepted pattern matches its values and no others', () => {
  assert.ok(vectors.accept.length >= 100, `only ${vectors.accept.length} patterns to accept`);
  for (const c of vectors.accept) {
    const pattern = compilePattern(c.pattern);
    assert.ok(pattern, `refused: ${JSON.stringify(c.pattern)}`);
    assert.equal(pattern.size, c.size, `size of ${JSON.stringify(c.pattern)}`);
    for (const value of c.match) assert.equal(pattern.test(value), true, `${JSON.stringify(c.pattern)} on ${JSON.stringify(value)}`);
    for (const value of c.no_match) assert.equal(pattern.test(value), false, `${JSON.stringify(c.pattern)} on ${JSON.stringify(value)}`);
  }
});

test('patterns.json, read as a file: every pattern to refuse is refused, for the reason given', () => {
  assert.ok(vectors.refuse.length >= 100, `only ${vectors.refuse.length} patterns to refuse`);
  for (const c of vectors.refuse) {
    assert.equal(compilePattern(c.pattern), null, JSON.stringify(c.pattern));
    const parsed = parsePattern(c.pattern);
    assert.equal(parsed.ok, false);
    if (!parsed.ok) assert.equal(parsed.problem, c.why, JSON.stringify(c.pattern));
  }
});

test('the cases marked "backtracks" answer at once, long values included', () => {
  const marked = vectors.accept.filter((c) => c.backtracks === true);
  assert.ok(marked.length >= 6);
  for (const c of marked) {
    const { ms } = timed(() => {
      const pattern = compilePattern(c.pattern);
      for (const value of [...c.match, ...c.no_match]) pattern?.test(value);
    });
    assert.ok(ms < BUDGET_MS, `${c.pattern} took ${ms.toFixed(1)} ms`);
  }
});

// ---------------------------------------------------------------------------
// Differential tests: patterns and values made from a seed, compared with RegExp
// ---------------------------------------------------------------------------

/** mulberry32: a small generator with a seed, so a failing case can be run again. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Characters values are made of: ordinary ones, the ones each escape is about, and halves of surrogate pairs. */
const VALUE_CHARS = [
  'a', 'b', 'c', 'x', 'A', 'Z', '0', '5', '9', '_', '-', ' ', '.', ',', '*', '+', '?', '\\', '/', '(', ')', '[', ']', '{',
  '}', '|', '^', '$', '&', '\u{e9}', '\u{663}', GRIN, '\u{1F601}', '\n', '\r', '\t', '\u{b}', '\u{85}', '\u{a0}',
  '\u{2028}', '\u{2029}', '\u{feff}', '\u{200b}', LEAD, TRAIL,
];

/** A piece of a generated pattern: its text, and a way to make a value it probably matches. */
interface Piece {
  text: string;
  sample: () => string;
  /** Holds a group that is repeated: the shape RegExp backtracks on, so it is only shown short values. */
  repeatsGroup?: boolean;
}

/** The longest value RegExp is given, for a pattern with a repeated group and for one without. */
const SHORT_VALUE = 8;
const LONG_VALUE = 24;

function patternMaker(random: () => number) {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
  const below = (n: number): number => Math.floor(random() * n);
  const anyChar = (): string => pick(VALUE_CHARS);
  const fixed = (text: string, value: string): Piece => ({ text, sample: () => value });

  // Characters as a pattern writes them outside a class.
  const LITERALS: Piece[] = [
    ...['a', 'b', 'c', 'x', 'A', '0', '5', '_', '-', ' ', ',', '&', ':', '=', '/', '\u{e9}', GRIN].map((c) => fixed(c, c)),
    ...['^', '$', '\\', '.', '*', '+', '?', '(', ')', '[', ']', '{', '}', '|', '/'].map((c) => fixed(`\\${c}`, c)),
    fixed('\\n', '\n'),
    fixed('\\r', '\r'),
    fixed('\\t', '\t'),
    fixed('\\x61', 'a'),
    fixed('\\x2D', '-'),
    fixed(`${U}0062`, 'b'),
    fixed(`${U}00e9`, '\u{e9}'),
    fixed('\\u{63}', 'c'),
    fixed('\\u{00078}', 'x'),
    fixed('\\u{1F600}', GRIN),
  ];
  const SETS: Piece[] = [
    { text: '\\d', sample: () => pick(['0', '5', '9']) },
    { text: '\\w', sample: () => pick(['a', 'Z', '0', '_']) },
    { text: '\\s', sample: () => pick([' ', '\t', '\n', '\u{a0}', '\u{feff}', '\u{2028}', '\u{b}']) },
    { text: '\\D', sample: anyChar },
    { text: '\\W', sample: anyChar },
    { text: '\\S', sample: anyChar },
  ];
  // Characters as a pattern writes them inside a class.
  const CLASS_SINGLES: Piece[] = [
    ...['a', 'b', 'c', 'x', 'A', '0', '5', '_', ' ', ',', '.', '*', '+', '?', '(', ')', '{', '}', '|', '$', '/', '&', '\u{e9}', GRIN].map((c) => fixed(c, c)),
    ...['\\', ']', '[', '-', '^', '.', '$', '/'].map((c) => fixed(`\\${c}`, c)),
    fixed('\\n', '\n'),
    fixed('\\t', '\t'),
    fixed('\\x61', 'a'),
    fixed(`${U}0062`, 'b'),
    fixed('\\u{63}', 'c'),
    fixed('\\u{1F600}', GRIN),
  ];
  const CLASS_RANGES: Piece[] = [
    { text: 'a-c', sample: () => pick(['a', 'b', 'c']) },
    { text: '0-9', sample: () => pick(['0', '5', '9']) },
    { text: 'A-Z', sample: () => pick(['A', 'Z']) },
    { text: '\\x61-\\x63', sample: () => pick(['a', 'c']) },
    { text: `${U}0030-${U}0035`, sample: () => pick(['0', '5']) },
    { text: '\\--\\/', sample: () => pick(['-', '.', '/']) },
    { text: ' -~', sample: () => pick(['a', 'Z', '~', ' ']) },
    { text: `${GRIN}-\\u{1F64F}`, sample: () => pick([GRIN, '\u{1F601}']) },
    { text: '\\u{80}-\\u{10FFFF}', sample: () => pick(['\u{e9}', GRIN, '\u{2028}', LEAD]) },
  ];

  const classPiece = (): Piece => {
    const members: Piece[] = [];
    for (let k = 1 + below(4); k > 0; k--) members.push(pick(pick([CLASS_SINGLES, CLASS_SINGLES, CLASS_RANGES, SETS])));
    const negated = random() < 0.3;
    // A "-" in first or last place is a character.
    const dashFirst = random() < 0.15;
    const dashLast = random() < 0.15;
    const text = `[${negated ? '^' : ''}${dashFirst ? '-' : ''}${members.map((m) => m.text).join('')}${dashLast ? '-' : ''}]`;
    return {
      text,
      sample: () => (negated || random() < 0.2 ? anyChar() : dashFirst || dashLast ? pick(['-', pick(members).sample()]) : pick(members).sample()),
    };
  };

  const atom = (depth: number): Piece => {
    const roll = random();
    if (roll < 0.4) return pick(LITERALS);
    if (roll < 0.5) return pick(SETS);
    if (roll < 0.58) return { text: '.', sample: anyChar };
    if (roll < 0.8 || depth >= 2) return classPiece();
    const inner = choice(depth + 1);
    return { text: `${random() < 0.5 ? '(' : '(?:'}${inner.text})`, sample: inner.sample, repeatsGroup: inner.repeatsGroup };
  };

  const quantified = (piece: Piece): Piece => {
    const roll = random();
    if (roll < 0.5) return piece;
    const repeatsGroup = piece.repeatsGroup === true || piece.text.endsWith(')');
    const many = (suffix: string, min: number, max: number): Piece => ({
      text: `${piece.text}${suffix}`,
      sample: () => {
        let out = '';
        for (let k = min + below(max - min + 1); k > 0; k--) out += piece.sample();
        return out;
      },
      repeatsGroup,
    });
    if (roll < 0.6) return many('?', 0, 1);
    if (roll < 0.7) return many('*', 0, 3);
    if (roll < 0.8) return many('+', 1, 3);
    const min = below(3);
    if (roll < 0.87) return many(`{${min + 1}}`, min + 1, min + 1);
    if (roll < 0.93) return many(`{${min},}`, min, min + 2);
    const max = Math.max(min + below(3), 1);
    return many(`{${min},${max}}`, min, max);
  };

  const row = (depth: number): Piece => {
    const pieces: Piece[] = [];
    for (let k = below(depth === 0 ? 5 : 3); k > 0; k--) pieces.push(quantified(atom(depth)));
    return {
      text: pieces.map((p) => p.text).join(''),
      sample: () => pieces.map((p) => p.sample()).join(''),
      repeatsGroup: pieces.some((p) => p.repeatsGroup === true),
    };
  };

  function choice(depth: number): Piece {
    const rows = [row(depth)];
    while (random() < 0.25 && rows.length < 3) rows.push(row(depth));
    return {
      text: rows.map((p) => p.text).join('|'),
      sample: () => pick(rows).sample(),
      repeatsGroup: rows.some((p) => p.repeatsGroup === true),
    };
  }

  const whole = (): Piece => {
    const inner = choice(0);
    return { ...inner, text: `${random() < 0.2 ? '^' : ''}${inner.text}${random() < 0.2 ? '$' : ''}` };
  };

  /** A value near a given one: a character taken out, doubled, changed or added. */
  const near = (value: string): string => {
    const chars = [...value];
    const at = below(chars.length + 1);
    const roll = random();
    if (roll < 0.25) chars.splice(at, 1);
    else if (roll < 0.5) chars.splice(at, 0, chars[at] ?? anyChar());
    else if (roll < 0.75) chars.splice(at, 1, anyChar());
    else chars.splice(at, 0, anyChar());
    return chars.join('');
  };

  const randomValue = (): string => {
    let out = '';
    for (let k = below(6); k > 0; k--) out += anyChar();
    return out;
  };

  /** Cuts a value to a length, without cutting a character in two. */
  const cut = (value: string, length: number): string => {
    let out = '';
    for (const char of value) {
      if (out.length + char.length > length) break;
      out += char;
    }
    return out;
  };

  return { whole, near, randomValue, cut, pick, below };
}

test('differential: 3,000 generated patterns from the subset agree with RegExp on 36,000 values', () => {
  const SEED = 20261209;
  const make = patternMaker(seeded(SEED));
  const disagreements: string[] = [];
  let compared = 0;
  let matched = 0;
  for (let n = 0; n < 3000; n++) {
    const piece = make.whole();
    const mine = compilePattern(piece.text);
    assert.ok(mine, `seed ${SEED}, pattern ${n}: the generator left the subset with ${JSON.stringify(piece.text)}: ${JSON.stringify(parsePattern(piece.text))}`);
    const theirs = engine(piece.text);
    // RegExp backtracks, and this is its side of the test: a pattern with a repeated group gets
    // short values only. The matcher's own answers on long values are timed further down.
    const longest = piece.repeatsGroup === true ? SHORT_VALUE : LONG_VALUE;
    const values: string[] = [];
    for (let k = 0; k < 4; k++) {
      const sample = make.cut(piece.sample(), longest);
      values.push(sample, make.cut(make.near(sample), longest), make.randomValue());
    }
    for (const value of values) {
      const expected = theirs.test(value);
      compared += 1;
      if (expected) matched += 1;
      if (mine.test(value) !== expected) {
        disagreements.push(`pattern ${JSON.stringify(piece.text)} value ${JSON.stringify(value)}: RegExp says ${expected}`);
      }
    }
  }
  assert.deepEqual(disagreements, [], `seed ${SEED}`);
  assert.equal(compared, 36000);
  // The test means little if nearly every answer is "no".
  assert.ok(matched > compared / 5 && matched < (compared * 4) / 5, `${matched} of ${compared} values matched`);
});

test('differential: whatever the matcher accepts out of 6,000 scrambled patterns is valid ECMAScript and means the same', () => {
  const SEED = 4;
  const random = seeded(SEED);
  const make = patternMaker(random);
  const TOKENS = [
    'a', 'b', '0', ' ', '-', ',', '.', '*', '+', '?', '{2}', '{1,}', '{0,2}', '{,2}', '{2,1}', '{0}', '{', '}', '(', ')', '(?:',
    '(?=', '(?!', '(?<=', '(?<!', '(?<n>', '(?i:', '|', '[', ']', '[^', '^', '$', '\\', '\\d', '\\w', '\\s', '\\D', '\\W', '\\S',
    '\\b', '\\B', '\\1', '\\k<n>', '\\p{L}', '\\n', '\\t', '\\x41', '\\x4', `${U}0041`, '\\u{41}', '\\u{D800}', `${U}D83D`,
    `${U}DE00`, '\\u{110000}', '\\-', '\\/', '\\.', '\\]', '\\[', '\\0', '\\c', '\\e', '\\f', '&&', 'a-z', '--', '-]', '[-',
    GRIN, '\u{e9}', LEAD, ':', '=', '!', '<', '>', '*?', '+?', '??', '[a-z]', '[^a]', '[\\d-]', '(a)', '(?:b)', 'a|b',
  ];
  const disagreements: string[] = [];
  let accepted = 0;
  for (let n = 0; n < 6000; n++) {
    let text = '';
    for (let k = 1 + make.below(7); k > 0; k--) text += make.pick(TOKENS);
    const mine = compilePattern(text);
    if (mine === null) continue;
    accepted += 1;
    let theirs: RegExp;
    try {
      theirs = engine(text);
    } catch {
      disagreements.push(`accepted, and not valid ECMAScript: ${JSON.stringify(text)}`);
      continue;
    }
    // The pattern with its signs taken out is often a value it matches, or nearly: "(a$)b" gives "ab".
    const plain = make.cut(text.replaceAll('(?:', '').replace(/[()[\]{}^$|?*+\\]/g, ''), LONG_VALUE);
    const values = ['', plain, make.near(plain), make.near(plain)];
    while (values.length < 8) values.push(make.randomValue());
    for (const value of values) {
      if (mine.test(value) !== theirs.test(value)) {
        disagreements.push(`pattern ${JSON.stringify(text)} value ${JSON.stringify(value)}: RegExp says ${theirs.test(value)}`);
      }
    }
  }
  assert.deepEqual(disagreements, [], `seed ${SEED}`);
  assert.ok(accepted >= 600, `only ${accepted} of 6000 scrambled patterns were accepted`);
});

test('a value holding half a surrogate pair is read as ECMAScript reads it', () => {
  const values = [LEAD, TRAIL, LEAD + LEAD, TRAIL + LEAD, LEAD + TRAIL, `a${LEAD}`, `${TRAIL}a`, `${LEAD}${GRIN}`];
  for (const p of ['.', '..', '.*', '[^a]', '[^a]+', '\\W', '\\S\\S', '\\D{2}', 'a.', '.a', `[${GRIN}]`, '\\u{1F600}', '\\w', '[\\u{0}-\\u{10FFFF}]+']) {
    const mine = compilePattern(p);
    assert.ok(mine, p);
    for (const value of values) assert.equal(mine.test(value), engine(p).test(value), `${p} on ${JSON.stringify(value)}`);
  }
});

// ---------------------------------------------------------------------------
// What is refused
// ---------------------------------------------------------------------------

const REFUSED: Array<[string, string, PatternProblem]> = [
  ['lookahead', '(?=a)a', 'group'],
  ['negative lookahead', 'a(?!b)', 'group'],
  ['lookbehind', '(?<=a)b', 'group'],
  ['negative lookbehind', '(?<!a)b', 'group'],
  ['named group', '(?<year>[0-9]{4})', 'group'],
  ['flags', '(?i:a)', 'group'],
  ['backreference', '(a)\\1', 'backreference'],
  ['named backreference', 'a\\k<n>', 'backreference'],
  ['lazy star', 'a*?', 'lazy_quantifier'],
  ['lazy plus', 'a+?', 'lazy_quantifier'],
  ['lazy question mark', 'a??', 'lazy_quantifier'],
  ['lazy count', 'a{2,3}?', 'lazy_quantifier'],
  ['"^" in the middle', 'a^b', 'anchor'],
  ['"^" at the start of a second alternative', 'a|^b', 'anchor'],
  ['"^" inside a group', '(^a)', 'anchor'],
  ['"$" in the middle', 'a$b', 'anchor'],
  ['"$" at the end of a first alternative', 'a$|b', 'anchor'],
  ['"$" inside a group', '(a$)', 'anchor'],
  ['a pattern of 257 characters', 'a'.repeat(MAX_PATTERN_CHARS + 1), 'too_long'],
  ['an automaton one state over the cap', `a{${MAX_PATTERN_STATES + 1}}`, 'too_large'],
  ['an automaton over the cap through nesting', '(?:(?:a{20}){20}){20}', 'too_large'],
  ['optional copies over the cap', `[a-z]{0,${MAX_PATTERN_STATES / 2 + 1}}`, 'too_large'],
  ['a word boundary', '\\bcat\\b', 'escape'],
  ['a Unicode property', '\\p{L}+', 'escape'],
  ['an escape ECMAScript does not have', '\\e', 'escape'],
  ['"\\-" outside a class', '\\-', 'escape'],
  ['a surrogate pair as two escapes', `${U}D83D${U}DE00`, 'escape'],
  ['an empty class', '[]', 'class'],
  ['a "-" in the middle of a class', '[a-b-c]', 'class'],
  ['an unescaped "[" in a class', '[[]', 'class'],
  ['a range out of order', '[z-a]', 'class'],
  ['nothing to repeat', '*a', 'quantifier'],
  ['counts out of order', 'a{3,2}', 'quantifier'],
  ['a count of zero', 'a{0}', 'quantifier'],
  ['an unclosed group', '(a', 'syntax'],
  ['an attempt to close the wrapping group', 'a)|(?:b', 'syntax'],
  ['a bare "]"', 'a]', 'syntax'],
  ['half a surrogate pair in the pattern', `a${LEAD}`, 'syntax'],
];

for (const [name, pattern, problem] of REFUSED) {
  test(`refused: ${name}`, () => {
    assert.equal(compilePattern(pattern), null);
    const parsed = parsePattern(pattern);
    assert.equal(parsed.ok, false);
    if (!parsed.ok) {
      assert.equal(parsed.problem, problem, parsed.message);
      assert.ok(parsed.message.length > 0 && parsed.message.isWellFormed());
    }
  });
}

test('a pattern that is not a string is refused, and a value that is not a string does not match', () => {
  for (const value of [null, undefined, 7, {}, ['a'], /a/u]) assert.equal(compilePattern(value as unknown as string), null);
  const pattern = compilePattern('.*');
  assert.ok(pattern);
  for (const value of [null, undefined, 7, {}, ['a']]) assert.equal(pattern.test(value as unknown as string), false);
});

test('the three limits sit exactly where they say', () => {
  assert.ok(compilePattern('a'.repeat(MAX_PATTERN_CHARS)));
  assert.equal(compilePattern('a'.repeat(MAX_PATTERN_CHARS + 1)), null);
  // Length is in UTF-16 code units, like the limit on the value.
  assert.ok(compilePattern(GRIN.repeat(MAX_PATTERN_CHARS / 2)));
  assert.equal(compilePattern(`${GRIN.repeat(MAX_PATTERN_CHARS / 2)}a`), null);

  assert.equal(compilePattern(`a{${MAX_PATTERN_STATES}}`)?.size, MAX_PATTERN_STATES);
  assert.equal(compilePattern(`a{${MAX_PATTERN_STATES + 1}}`), null);
  assert.equal(compilePattern(`(?:a?){${MAX_PATTERN_STATES / 2}}`)?.size, MAX_PATTERN_STATES);
  assert.equal(compilePattern(`(?:a?){${MAX_PATTERN_STATES / 2}}b`), null);
  // A count over the cap is refused even when what it repeats has no size.
  assert.equal(compilePattern(`(?:){${MAX_PATTERN_STATES}}`)?.size, 0);
  assert.equal(compilePattern(`(?:){${MAX_PATTERN_STATES + 1}}`), null);

  const any = compilePattern('[^b]*');
  assert.ok(any);
  assert.equal(any.test('a'.repeat(MAX_PATTERN_VALUE_CHARS)), true);
  assert.equal(any.test('a'.repeat(MAX_PATTERN_VALUE_CHARS + 1)), false);
  assert.equal(any.test(GRIN.repeat(MAX_PATTERN_VALUE_CHARS / 2)), true);
  assert.equal(any.test(GRIN.repeat(MAX_PATTERN_VALUE_CHARS / 2 + 1)), false);
});

test('the size of a pattern is counted from its text', () => {
  const sizes: Array<[string, number]> = [
    ['', 0],
    ['a', 1],
    ['.', 1],
    ['[a-z0-9-]', 1],
    ['\\d', 1],
    ['abc', 3],
    ['(abc)', 3],
    ['(?:a)(b)', 2],
    ['a|b', 3],
    ['a|b|c', 5],
    ['a||', 3],
    ['a?', 2],
    ['a*', 2],
    ['a+', 2],
    ['(?:ab)*', 3],
    ['a{3}', 3],
    ['(?:ab){3}', 6],
    ['a{1}', 1],
    ['a{0,}', 2],
    ['a{1,}', 2],
    ['a{3,}', 4],
    ['(?:ab){3,}', 7],
    ['a{0,1}', 2],
    ['a{1,3}', 5],
    ['a{2,2}', 2],
    ['(?:ab){1,3}', 8],
    ['^[a-z0-9-]{1,24}$', 47],
    ['(?:a|b){2}', 6],
    ['(a+)+b', 4],
    ['()', 0],
    ['(?:){7}', 0],
    ['(?:)*', 1],
    ['(|)', 1],
  ];
  for (const [pattern, size] of sizes) assert.equal(compilePattern(pattern)?.size, size, JSON.stringify(pattern));
});

// ---------------------------------------------------------------------------
// The same function everywhere, and the patterns the repo already uses
// ---------------------------------------------------------------------------

test('compilePattern is still exported from manifest.ts and index.ts, and answers through test()', () => {
  assert.equal(fromManifest, compilePattern);
  assert.equal(api.compilePattern, compilePattern);
  assert.equal(api.parsePattern, parsePattern);
  assert.equal(api.MAX_PATTERN_CHARS, MAX_PATTERN_CHARS);
  assert.equal(api.MAX_PATTERN_STATES, MAX_PATTERN_STATES);
  assert.equal(api.MAX_PATTERN_VALUE_CHARS, MAX_PATTERN_VALUE_CHARS);
  const pattern = api.compilePattern('^[a-z0-9-]{1,24}$');
  assert.ok(pattern);
  assert.equal(typeof pattern.test, 'function');
  assert.equal(pattern.test('dfw'), true);
  assert.equal(pattern.test('DFW'), false);
  // One compiled pattern can be asked again and again, in any order.
  assert.deepEqual(['a', '', 'dfw\n', 'tx-1', 'a'.repeat(25)].map((v) => pattern.test(v)), [true, false, false, true, false]);
  assert.equal(api.compilePattern('(?=a)a'), null);
});

/** Every string under a "pattern" key, anywhere in a JSON value. */
function patternsIn(value: unknown, found: string[] = []): string[] {
  if (Array.isArray(value)) for (const item of value) patternsIn(item, found);
  else if (typeof value === 'object' && value !== null) {
    for (const [name, member] of Object.entries(value)) {
      if (name === 'pattern' && typeof member === 'string') found.push(member);
      else patternsIn(member, found);
    }
  }
  return found;
}

test('every pattern the repo already uses is in the subset, and means what it meant', () => {
  const found = new Map<string, string>();
  const note = (pattern: string, where: string): void => {
    if (!found.has(pattern)) found.set(pattern, where);
  };
  // The manifests in the vectors, and the schema's own JSON Schema patterns.
  for (const name of readdirSync(join(REPO_ROOT, 'test-vectors/manifests'))) {
    for (const p of patternsIn(readRepoJson(`test-vectors/manifests/${name}`))) note(p, `test-vectors/manifests/${name}`);
  }
  for (const p of patternsIn(readRepoJson('schema/ai-links.schema.json'))) note(p, 'schema/ai-links.schema.json');
  // Manifests quoted in the documents.
  for (const file of ['SPEC.md', 'README.md', 'ENCODING.md', 'verifier/README.md', 'schema/README.md', 'test-vectors/README.md']) {
    for (const hit of readRepoText(file).matchAll(/"pattern":\s*("(?:[^"\\\n]|\\.)*")/g)) note(JSON.parse(hit[1] ?? '""') as string, file);
  }
  // Written in tests and decisions, where no scan would find them.
  for (const p of ['dfw|tx', '[a-z]{0,3}', 'a|b', '^s', 'a', '(?:general|freight)', '[0-9]{4}-[0-9]{2}']) note(p, 'verifier/test');
  note('^[0-9a-z]{1,9}\\.[a-z2-7]{16}$', 'docs/decisions/0003-issued-link-grants.md');
  // The old screen refused these four; they are in the subset.
  for (const p of ['(a|a)*b', '(a+)+b', '(?:x*)*', '([a-z]+){1,}']) note(p, 'verifier/test/manifest.test.ts');

  for (const expected of ['^[a-z0-9-]{1,24}$', '^[a-z]{1,8}$', '^https://[^\\s]+$', '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$']) {
    assert.ok(found.has(expected), `the scan no longer finds ${expected}`);
  }
  assert.ok(found.size >= 20, `only ${found.size} patterns found`);

  // One manifest in the vectors is there to be refused for its pattern, and no other is.
  const MADE_TO_FAIL = '^(?=[a-z])[a-z-]{1,24}$';
  assert.equal(found.get(MADE_TO_FAIL), 'test-vectors/manifests/files-example-lookahead-pattern.json');
  found.delete(MADE_TO_FAIL);
  const refused = [...found].filter(([p]) => compilePattern(p) === null).map(([p, where]) => `${p} (${where})`);
  assert.deepEqual(refused, [], 'patterns the repo uses that the subset refuses');

  const values = [
    '', 'a', 'dfw', 'tx', 'DFW', 'dfw\n', 'north-texas', 's', '2026-12', 'general', 'aaab', 'xx', 'abc1', 'https://site.example/a',
    'https://site.example/a b', 'security@site.example', 'trobo0.ptggwsumnls4kaq3', 'save-list', '-a', 'a_b', 'aGVhZGVy..c2ln',
    'https://site.example/.well-known/http-message-signatures-directory', 'https://site.example:8443', 'https://site.example/add{?k,v,mode}',
    'Save a list', 'a\u{7}b', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  ];
  for (const [p, where] of found) {
    const mine = compilePattern(p);
    assert.ok(mine);
    // The schema's patterns are written with their own anchors, so whole-value matching is what they meant too.
    for (const value of values) assert.equal(mine.test(value), engine(p).test(value), `${p} (${where}) on ${JSON.stringify(value)}`);
  }
});

test('the patterns the tests expect to fail still fail', () => {
  for (const p of ['(', 'a)|(?:b', '\\-', '(a)\\1']) assert.equal(compilePattern(p), null, p);
});

// ---------------------------------------------------------------------------
// Through checkManifest and verify
// ---------------------------------------------------------------------------

const keys = { keys: [{ kty: 'OKP', crv: 'Ed25519', x: TEST1.x }] };
const unsigned = readRepoJson('test-vectors/manifests/prospects-fyi-unsigned.json') as Json;

function signedWith(pattern: string): Json {
  const m = clone(unsigned);
  m.links[0].query.v = { pattern };
  return signManifest(m, test1PrivateKey());
}

test('checkManifest says why a pattern is refused', () => {
  const m = clone(unsigned);
  m.links[0].query.v = { pattern: '^(?=[a-z])[a-z0-9-]{1,24}$' };
  const result = checkManifest(m);
  assert.equal(result.reason, 'bad_manifest');
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0]?.path, '/links/0/query/v/pattern');
  assert.match(result.errors[0]?.message ?? '', /decisions\/0004/);
  assert.match(result.errors[0]?.message ?? '', /lookahead/);
});

test('verify: a manifest with a pattern outside the subset is bad_manifest, even when signed', () => {
  for (const pattern of ['(?=a)a', '(a)\\1', 'a*?', 'a'.repeat(MAX_PATTERN_CHARS + 1), `a{${MAX_PATTERN_STATES + 1}}`]) {
    assert.equal(verify('https://prospects.fyi/add?v=a', signedWith(pattern), keys).reason, 'bad_manifest', pattern.slice(0, 40));
  }
});

test('verify: a repeat inside a repeat is an ordinary pattern now', () => {
  const m = signedWith('(?:[a-z]+-)*[a-z]+');
  assert.equal(verify('https://prospects.fyi/add?v=north-texas', m, keys).ok, true);
  assert.equal(verify('https://prospects.fyi/add?v=north--texas', m, keys).reason, 'query_value_not_allowed');
  assert.equal(verify('https://prospects.fyi/add?v=north-texas-', m, keys).reason, 'query_value_not_allowed');
});

test('verify: a value over 1,024 characters fails whatever the pattern', () => {
  const m = signedWith('[a-z]*');
  assert.equal(verify(`https://prospects.fyi/add?v=${'a'.repeat(MAX_QUERY_VALUE)}`, m, keys).ok, true);
  assert.equal(verify(`https://prospects.fyi/add?v=${'a'.repeat(MAX_QUERY_VALUE + 1)}`, m, keys).reason, 'query_value_not_allowed');
});

// ---------------------------------------------------------------------------
// The faults, timed
// ---------------------------------------------------------------------------

test('fault 1: a long pattern is refused before anything reads it', () => {
  // The old screen took 0.3 s on the first of these and 4.8 s on the second.
  for (const length of [20_000, 80_000, 1_000_000]) {
    const pattern = `(${'*'.repeat(length - 1)}`;
    const { ms, value } = timed(() => compilePattern(pattern));
    assert.equal(value, null);
    assert.ok(ms < BUDGET_MS, `${length} characters took ${ms.toFixed(1)} ms`);
  }
  const m = clone(unsigned);
  m.links[0].query.v = { pattern: `(${'*'.repeat(79_999)}` };
  const { ms, value } = timed(() => checkManifest(m));
  assert.equal(value.reason, 'bad_manifest');
  assert.ok(ms < BUDGET_MS, `checkManifest took ${ms.toFixed(1)} ms`);
});

// What RegExp took on these, measured on 9 Dec 2026 before the fix: 2.2 s for 27 characters of the
// first, 9.4 s for 30 of the second, 8.4 s for 90 of the third and 3.2 s for 90 of the fourth.
const BACKTRACKERS: Array<[string, number[]]> = [
  ['((a+))+b', [27, 30, 121]],
  ['(?:(?:a+))+b', [27, 30, 121]],
  ['(a+){6}b', [60, 90, 121]],
  ['a*a*a*a*a*a*b', [60, 90, 121]],
  // The two the old screen did refuse.
  ['(a|a)*b', [30, 121]],
  ['(a+)+b', [30, 121]],
];

for (const [pattern, lengths] of BACKTRACKERS) {
  test(`fault 2: ${pattern} answers at once`, () => {
    const compiled = timed(() => compilePattern(pattern));
    assert.ok(compiled.value, 'in the subset');
    assert.ok(compiled.ms < BUDGET_MS);
    const matcher: LinearPattern = compiled.value;
    for (const length of [...lengths, MAX_PATTERN_VALUE_CHARS]) {
      const no = timed(() => matcher.test('a'.repeat(length)));
      assert.equal(no.value, false);
      assert.ok(no.ms < BUDGET_MS, `${length} characters took ${no.ms.toFixed(1)} ms`);
      const yes = timed(() => matcher.test(`${'a'.repeat(length - 1)}b`));
      assert.equal(yes.value, true);
      assert.ok(yes.ms < BUDGET_MS, `${length} characters took ${yes.ms.toFixed(1)} ms`);
    }
  });
}

test('fault 2, through verify: signature, manifest check and a hostile pattern on a 1,024-character value', () => {
  for (const [pattern] of BACKTRACKERS) {
    const m = signedWith(pattern);
    const url = `https://prospects.fyi/add?v=${'a'.repeat(MAX_QUERY_VALUE)}`;
    const { ms, value } = timed(() => verify(url, m, keys));
    assert.equal(value.reason, 'query_value_not_allowed', pattern);
    assert.ok(ms < BUDGET_MS, `${pattern} took ${ms.toFixed(1)} ms`);
  }
});

test('the slowest patterns the limits allow, on the longest value, stay inside the budget', () => {
  const longest = 'a'.repeat(MAX_PATTERN_VALUE_CHARS);
  const many = Array.from({ length: 100 }, () => 'a').join('|');
  const cases: Array<[string, string, boolean]> = [
    [`(?:a?){${MAX_PATTERN_STATES / 2}}`, longest, true],
    [`(?:a*){${MAX_PATTERN_STATES / 2}}`, longest, true],
    ['(?:(?:a*)*){682}', longest, true],
    [`(?:(?:${many})*){10}`, longest, true],
    [`[a-z]{1,${MAX_PATTERN_VALUE_CHARS}}`, longest, true],
    [`(?:.?){${MAX_PATTERN_STATES / 2}}`, '\u{e9}'.repeat(MAX_PATTERN_VALUE_CHARS), true],
    [`(?:[^\\s\\d]?){${MAX_PATTERN_STATES / 2}}`, GRIN.repeat(MAX_PATTERN_VALUE_CHARS / 2), true],
    [`(?:a?){${MAX_PATTERN_STATES / 2}}`, `${'a'.repeat(MAX_PATTERN_VALUE_CHARS - 1)}b`, false],
  ];
  for (const [pattern, value, expected] of cases) {
    const { ms, value: answer } = timed(() => compilePattern(pattern)?.test(value));
    assert.equal(answer, expected, pattern.slice(0, 40));
    assert.ok(ms < BUDGET_MS, `${pattern.slice(0, 40)} took ${ms.toFixed(1)} ms`);
  }
});

test('a count is never looped over before the size is known, and nothing repeated is never built', () => {
  // Refused from arithmetic alone: written out, the first would be 2048 to the fourth power states.
  const big = timed(() => compilePattern('(?:(?:(?:a{2048}){2048}){2048}){2048}'));
  assert.equal(big.value, null);
  assert.ok(big.ms < BUDGET_MS);
  // Size 0, so accepted, and still not a loop of 2048 cubed.
  const empty = timed(() => compilePattern('(?:(?:(?:){2048}){2048}){2048}')?.test(''));
  assert.equal(empty.value, true);
  assert.ok(empty.ms < BUDGET_MS, `took ${empty.ms.toFixed(1)} ms`);
  const nested = timed(() => compilePattern('(?:(?:){2048,}){2047}')?.test(''));
  assert.equal(nested.value, true);
  assert.ok(nested.ms < BUDGET_MS, `took ${nested.ms.toFixed(1)} ms`);
  // Many patterns in one manifest: reading them costs no more than their length.
  const lots = timed(() => {
    for (let k = 0; k < 4000; k++) compilePattern(`(?:[a-z0-9-]{1,24}|\\d{3}-\\d{4}|[^\\s/]+){1,8}${'x'.repeat(k % 7)}`);
  });
  assert.ok(lots.ms < 10 * BUDGET_MS, `4000 patterns took ${lots.ms.toFixed(1)} ms`);
});
