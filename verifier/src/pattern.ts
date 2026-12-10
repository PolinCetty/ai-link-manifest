/**
 * Query patterns: a small subset of ECMAScript regular expressions, matched in
 * time linear in the value.
 *
 * A pattern is written by the site, which the verifier does not trust. The
 * engine's own RegExp backtracks, and a short pattern can keep it busy for
 * minutes on a short value, so a site's pattern is never handed to it. This
 * module reads the pattern itself in one pass, with no regular expression of
 * its own, and refuses everything outside the subset. It matches by moving a
 * set of states along the value once (a Thompson simulation). One value costs
 * at most states x characters steps, and both are capped below.
 *
 * The subset (PROPOSED, docs/decisions/0004-linear-time-patterns.md):
 *
 * - one character, or "." (any code point but LF, CR, U+2028 and U+2029)
 * - the escapes \d \w \s \D \W \S, \n \r \t, \xHH, \uXXXX and \u{...}, and a
 *   backslash before one of ^ $ \ . * + ? ( ) [ ] { } | /
 * - classes, [...] and [^...], holding characters, ranges and those escapes
 * - groups, (...) and (?:...), and alternatives with |
 * - the greedy quantifiers ? * + {n} {n,} {n,m}
 * - "^" as the first character and "$" as the last. The match is always
 *   against the whole value, so both are allowed and neither changes anything.
 *
 * Every pattern the subset accepts gives the same yes or no as
 * new RegExp('^(?:' + pattern + ')$', 'u').test(value), character by code
 * point. That is the whole promise: another implementation may use any
 * matcher that agrees with ECMAScript on the subset.
 *
 * Where the subset is narrower than ECMAScript on purpose:
 *
 * - No lazy quantifiers (*? +? ?? {n}?). Lazy and greedy pick different
 *   matches but accept the same whole values, so here they would change nothing.
 * - "^" and "$" nowhere else. In the middle they either change nothing or
 *   make the pattern match nothing.
 * - No empty class. ECMAScript reads [] as "never" and [^] as "anything";
 *   other engines read a "]" in first place as a character.
 * - In a class, "[" is written \[, and "-" is itself only first or last;
 *   anywhere else it makes a range or is written \-. ECMAScript allows more
 *   ([a-b-c], [--a], [[]) and other engines disagree about what those mean.
 * - \uXXXX and \u{...} never name half of a surrogate pair (U+D800 to U+DFFF).
 *   Write a character above U+FFFF as itself or as \u{...}.
 * - No x{0} or x{0,0}: a piece repeated zero times is not there.
 * - No \b \B, backreferences, lookaround, named groups, flags, \p{...}, \c,
 *   \0, \f, \v.
 *
 * The size of a pattern, which MAX_PATTERN_STATES caps, is counted from its
 * text, so every implementation refuses the same patterns:
 *
 *   one character, ".", a class or an escape    1
 *   pieces in a row, or a group                 the sum of the pieces
 *   a|b|c                                       the sum, plus 1 for each "|"
 *   x?   x*   x+                                size(x) + 1
 *   x{n}                                        n * size(x)
 *   x{n,}                                       n * size(x) + 1  (size(x) + 1 when n is 0)
 *   x{n,m}                                      n * size(x) + (m - n) * (size(x) + 1)
 *
 * That is the most states the automaton below has, less its final one.
 */

/** Longest pattern read, in UTF-16 code units. Checked before anything else looks at the pattern. */
export const MAX_PATTERN_CHARS = 256;
/** Largest pattern size, counted as the table above says. Also the largest repeat count. */
export const MAX_PATTERN_STATES = 2048;
/** Longest value a pattern is run on, in UTF-16 code units. A longer value does not match. */
export const MAX_PATTERN_VALUE_CHARS = 1024;

/** Why a pattern was refused. The codes are for people and logs; only "refused" is part of the format. */
export type PatternProblem =
  | 'too_long' // over MAX_PATTERN_CHARS
  | 'too_large' // over MAX_PATTERN_STATES, or a repeat count over it
  | 'group' // "(?" followed by anything but ":": lookaround, a named group, flags
  | 'backreference'
  | 'lazy_quantifier'
  | 'anchor' // "^" not first, or "$" not last
  | 'escape' // an escape outside the subset, or a malformed one
  | 'class' // a class outside the subset, or a malformed one
  | 'quantifier' // nothing to repeat, a malformed count, counts out of order, a count of zero
  | 'syntax'; // an unmatched bracket, a bare "]" "{" or "}", half a surrogate pair, not a string

/** A pattern ready to match whole values. */
export interface LinearPattern {
  /** True when the whole value matches. Never throws, and never takes longer than size x value length steps. */
  test(value: string): boolean;
  /** The pattern's size as the table at the top of this file counts it. */
  readonly size: number;
}

export type PatternResult =
  | { ok: true; pattern: LinearPattern }
  | { ok: false; problem: PatternProblem; message: string };

/** A query pattern, compiled to match a whole value, or null when it is outside the subset or over a limit. */
export function compilePattern(pattern: string): LinearPattern | null {
  const result = parsePattern(pattern);
  return result.ok ? result.pattern : null;
}

/** The same, saying why a pattern was refused. */
export function parsePattern(pattern: string): PatternResult {
  if (typeof pattern !== 'string') return { ok: false, problem: 'syntax', message: 'the pattern must be a string' };
  // Before anything reads the pattern: no later step is slower than its length allows.
  if (pattern.length > MAX_PATTERN_CHARS) {
    return { ok: false, problem: 'too_long', message: `the pattern is longer than ${MAX_PATTERN_CHARS} characters` };
  }
  let parsed: Parsed;
  try {
    parsed = parse(pattern);
  } catch (refused) {
    if (refused instanceof Refused) return { ok: false, problem: refused.problem, message: refused.message };
    throw refused;
  }
  // The automaton is built on first use: checking a manifest reads every pattern and runs none.
  let program: Program | null = null;
  return {
    ok: true,
    pattern: {
      size: parsed.root.size,
      test(value: string): boolean {
        if (typeof value !== 'string' || value.length > MAX_PATTERN_VALUE_CHARS) return false;
        program ??= build(parsed);
        return run(program, value);
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Sets of code points
// ---------------------------------------------------------------------------

const MAX_CODE_POINT = 0x10ffff;

/** Pairs of first and last code point, in order, with a gap between each pair and the next. */
type Ranges = number[];

const DIGIT: Ranges = [0x30, 0x39];
const WORD: Ranges = [0x30, 0x39, 0x41, 0x5a, 0x5f, 0x5f, 0x61, 0x7a];
// ECMAScript's WhiteSpace and LineTerminator, written out so that the list does not move with an engine's Unicode tables.
const SPACE: Ranges = [
  0x09, 0x0d, 0x20, 0x20, 0xa0, 0xa0, 0x1680, 0x1680, 0x2000, 0x200a, 0x2028, 0x2029, 0x202f, 0x202f, 0x205f, 0x205f,
  0x3000, 0x3000, 0xfeff, 0xfeff,
];
const LINE_ENDS: Ranges = [0x0a, 0x0a, 0x0d, 0x0d, 0x2028, 0x2029];

function invert(ranges: Ranges): Ranges {
  const out: Ranges = [];
  let from = 0;
  for (let k = 0; k < ranges.length; k += 2) {
    const first = ranges[k] ?? 0;
    if (first > from) out.push(from, first - 1);
    from = (ranges[k + 1] ?? 0) + 1;
  }
  if (from <= MAX_CODE_POINT) out.push(from, MAX_CODE_POINT);
  return out;
}

/** Sorts the pairs and joins those that overlap or touch. */
function tidy(pairs: Ranges): Ranges {
  const spans: Array<[number, number]> = [];
  for (let k = 0; k < pairs.length; k += 2) spans.push([pairs[k] ?? 0, pairs[k + 1] ?? 0]);
  spans.sort((a, b) => a[0] - b[0]);
  const out: Ranges = [];
  for (const [first, last] of spans) {
    const end = out.length - 1;
    const lastSoFar = out[end];
    if (lastSoFar !== undefined && first <= lastSoFar + 1) {
      if (last > lastSoFar) out[end] = last;
    } else out.push(first, last);
  }
  return out;
}

const NOT_DIGIT = invert(DIGIT);
const NOT_WORD = invert(WORD);
const NOT_SPACE = invert(SPACE);
const ANY_BUT_LINE_ENDS = invert(LINE_ENDS);

/** A set as the matcher reads it: a table for ASCII, and the pairs for everything above. */
interface CharSet {
  ascii: Uint8Array;
  ranges: Int32Array;
}

function charSet(ranges: Ranges): CharSet {
  const ascii = new Uint8Array(128);
  for (let k = 0; k < ranges.length; k += 2) {
    const last = Math.min(ranges[k + 1] ?? 0, 127);
    for (let cp = ranges[k] ?? 0; cp <= last; cp++) ascii[cp] = 1;
  }
  return { ascii, ranges: Int32Array.from(ranges) };
}

function inSet(set: CharSet, cp: number): boolean {
  if (cp < 128) return set.ascii[cp] === 1;
  const ranges = set.ranges;
  let low = 0;
  let high = (ranges.length >> 1) - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (cp < (ranges[2 * mid] ?? 0)) high = mid - 1;
    else if (cp > (ranges[2 * mid + 1] ?? 0)) low = mid + 1;
    else return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Reading the pattern
// ---------------------------------------------------------------------------

/**
 * The pattern as a tree. Every node carries its size, and no node is ever
 * larger than MAX_PATTERN_STATES: a size never shrinks on the way up, so the
 * first node over the cap refuses the pattern before anything is built from it.
 */
type Node =
  | { kind: 'set'; size: 1; set: number }
  | { kind: 'row'; size: number; items: Node[] }
  | { kind: 'choice'; size: number; items: Node[] }
  | { kind: 'repeat'; size: number; item: Node; min: number; max: number };

interface Parsed {
  root: Node;
  sets: CharSet[];
}

/** Thrown inside parse() and caught in parsePattern(): the one way out of a pattern that is refused. */
class Refused {
  problem: PatternProblem;
  message: string;
  constructor(problem: PatternProblem, message: string) {
    this.problem = problem;
    this.message = message;
  }
}

const IDENTITY_ESCAPES = '^$\\.*+?()[]{}|/';

function parse(pattern: string): Parsed {
  const length = pattern.length;
  const sets: CharSet[] = [];
  let i = 0;

  // The type is written on the name so that the compiler knows a call to it does not return.
  const refuse: (problem: PatternProblem, message: string) => never = (problem, message) => {
    throw new Refused(problem, message);
  };
  const sized = <T extends Node>(node: T): T => {
    if (node.size > MAX_PATTERN_STATES) {
      refuse('too_large', `the pattern needs more than ${MAX_PATTERN_STATES} states once its counted repeats are written out`);
    }
    return node;
  };
  const setNode = (ranges: Ranges): Node => {
    sets.push(charSet(ranges));
    return { kind: 'set', size: 1, set: sets.length - 1 };
  };
  const sum = (items: Node[]): number => items.reduce((total, item) => total + item.size, 0);

  /** The code point at i, moving past it. Half of a surrogate pair on its own is not a character. */
  const character = (): number => {
    const cp = pattern.codePointAt(i) ?? 0;
    if (cp >= 0xd800 && cp <= 0xdfff) refuse('syntax', 'the pattern holds half of a surrogate pair');
    i += cp > 0xffff ? 2 : 1;
    return cp;
  };

  /** The number written in hex digits, which stops growing just past the largest code point. */
  const hex = (digits: string, what: string): number => {
    if (digits.length === 0) refuse('escape', `${what} needs hex digits`);
    let value = 0;
    for (let k = 0; k < digits.length; k++) {
      const c = digits.charCodeAt(k);
      const digit = c >= 0x30 && c <= 0x39 ? c - 0x30 : c >= 0x41 && c <= 0x46 ? c - 0x37 : c >= 0x61 && c <= 0x66 ? c - 0x57 : -1;
      if (digit < 0) refuse('escape', `${what} needs hex digits`);
      value = Math.min(value * 16 + digit, MAX_CODE_POINT + 1);
    }
    return value;
  };

  /** An escape, with i on the backslash. Returns one code point, or the pairs of \d \w \s \D \W \S. */
  const escape = (inClass: boolean): number | Ranges => {
    i += 1;
    if (i >= length) refuse('escape', 'the pattern ends with a backslash');
    const c = pattern.charAt(i);
    i += 1;
    switch (c) {
      case 'd':
        return DIGIT;
      case 'D':
        return NOT_DIGIT;
      case 'w':
        return WORD;
      case 'W':
        return NOT_WORD;
      case 's':
        return SPACE;
      case 'S':
        return NOT_SPACE;
      case 'n':
        return 0x0a;
      case 'r':
        return 0x0d;
      case 't':
        return 0x09;
      case 'x': {
        const digits = pattern.slice(i, i + 2);
        if (digits.length !== 2) refuse('escape', '\\x needs two hex digits');
        i += 2;
        return hex(digits, '\\x');
      }
      case 'u': {
        let digits: string;
        if (pattern.charAt(i) === '{') {
          const close = pattern.indexOf('}', i);
          if (close === -1) refuse('escape', '\\u{ has no closing }');
          digits = pattern.slice(i + 1, close);
          i = close + 1;
        } else {
          digits = pattern.slice(i, i + 4);
          if (digits.length !== 4) refuse('escape', '\\u needs four hex digits, or {...}');
          i += 4;
        }
        const cp = hex(digits, '\\u');
        if (cp > MAX_CODE_POINT) refuse('escape', '\\u names a code point above U+10FFFF');
        if (cp >= 0xd800 && cp <= 0xdfff) {
          refuse('escape', '\\u names half of a surrogate pair; write the character itself, or \\u{...} with its code point');
        }
        return cp;
      }
      case '-':
        if (inClass) return 0x2d;
        return refuse('escape', '"\\-" is only an escape inside a class; outside one, write "-"');
      case 'k':
        return refuse('backreference', 'backreferences are not in the subset');
      case 'b':
      case 'B':
        return refuse('escape', '\\b and \\B are not in the subset');
      case 'p':
      case 'P':
        return refuse('escape', 'Unicode property escapes, \\p{...}, are not in the subset');
      default:
        if (c >= '1' && c <= '9') return refuse('backreference', 'backreferences are not in the subset');
        if (IDENTITY_ESCAPES.includes(c)) return c.charCodeAt(0);
        return refuse('escape', `the escape "\\${c}" is not in the subset`.toWellFormed());
    }
  };

  /** One member of a class, with i on it: a code point, or the pairs of a class escape. */
  const member = (): { cp: number; bareDash: boolean } | { ranges: Ranges } => {
    if (i >= length) refuse('class', 'a class has no closing "]"');
    const c = pattern.charAt(i);
    if (c === '\\') {
      const escaped = escape(true);
      return typeof escaped === 'number' ? { cp: escaped, bareDash: false } : { ranges: escaped };
    }
    if (c === '[') refuse('class', 'a "[" inside a class must be written "\\["');
    return { cp: character(), bareDash: c === '-' };
  };

  /** A class, with i on its "[". */
  const classNode = (): Node => {
    i += 1;
    const negated = pattern.charAt(i) === '^';
    if (negated) i += 1;
    const pairs: Ranges = [];
    let first = true;
    for (;;) {
      if (i >= length) refuse('class', 'a class has no closing "]"');
      if (pattern.charAt(i) === ']') {
        if (first) refuse('class', 'an empty class, "[]" or "[^]", is not in the subset');
        i += 1;
        break;
      }
      const from = member();
      const rangeFollows = pattern.charAt(i) === '-' && pattern.charAt(i + 1) !== ']';
      if ('ranges' in from) {
        if (rangeFollows) refuse('class', 'a range cannot start at \\d, \\w, \\s or their opposites');
        pairs.push(...from.ranges);
      } else if (rangeFollows) {
        if (from.bareDash) refuse('class', 'a "-" that starts a range must be written "\\-"');
        i += 1;
        const to = member();
        if ('ranges' in to) return refuse('class', 'a range cannot end at \\d, \\w, \\s or their opposites');
        if (to.bareDash) refuse('class', 'a "-" that ends a range must be written "\\-"');
        if (from.cp > to.cp) refuse('class', 'a range is out of order');
        pairs.push(from.cp, to.cp);
      } else {
        if (from.bareDash && !first && pattern.charAt(i) !== ']') {
          refuse('class', 'a "-" in the middle of a class must make a range or be written "\\-"');
        }
        pairs.push(from.cp, from.cp);
      }
      first = false;
    }
    const ranges = tidy(pairs);
    return setNode(negated ? invert(ranges) : ranges);
  };

  const COUNT_FORM = 'a count is written {2}, {2,} or {2,5}; write a literal brace as "\\{"';

  /** A count inside {...}: digits, with a value that stops growing just past the cap. */
  const count = (): number => {
    let value = 0;
    let digits = 0;
    for (; i < length; i++, digits++) {
      const digit = pattern.charCodeAt(i) - 0x30;
      if (digit < 0 || digit > 9) break;
      value = Math.min(value * 10 + digit, MAX_PATTERN_STATES + 1);
    }
    if (digits === 0) refuse('quantifier', COUNT_FORM);
    return value;
  };

  /** The quantifier after an atom, if there is one. */
  const quantified = (item: Node): Node => {
    let min = 0;
    let max = Infinity;
    const c = pattern.charAt(i);
    if (c === '*') i += 1;
    else if (c === '+') {
      min = 1;
      i += 1;
    } else if (c === '?') {
      max = 1;
      i += 1;
    } else if (c === '{') {
      i += 1;
      min = count();
      max = min;
      if (pattern.charAt(i) === ',') {
        i += 1;
        max = pattern.charAt(i) === '}' ? Infinity : count();
      }
      if (pattern.charAt(i) !== '}') refuse('quantifier', COUNT_FORM);
      i += 1;
      if (min > MAX_PATTERN_STATES || (max !== Infinity && max > MAX_PATTERN_STATES)) {
        refuse('too_large', `a repeat count is over ${MAX_PATTERN_STATES}`);
      }
      if (min > max) refuse('quantifier', 'the counts in {n,m} are out of order');
      if (max === 0) refuse('quantifier', 'a piece repeated zero times, {0} or {0,0}, is not in the subset');
    } else return item;
    if (pattern.charAt(i) === '?') {
      refuse('lazy_quantifier', 'lazy quantifiers such as "*?" are not in the subset; against a whole value they change nothing');
    }
    const size = max === Infinity ? Math.max(min, 1) * item.size + 1 : min * item.size + (max - min) * (item.size + 1);
    return sized({ kind: 'repeat', size, item, min, max });
  };

  /** One atom, with i on its first character. */
  const atom = (depth: number): Node => {
    const c = pattern.charAt(i);
    switch (c) {
      case '(': {
        i += 1;
        if (pattern.charAt(i) === '?') {
          if (pattern.charAt(i + 1) !== ':') {
            refuse('group', '"(?" may only begin "(?:": lookahead, lookbehind, named groups and flags are not in the subset');
          }
          i += 2;
        }
        const inner = choice(depth + 1);
        if (pattern.charAt(i) !== ')') refuse('syntax', 'a "(" has no closing ")"');
        i += 1;
        return inner;
      }
      case '[':
        return classNode();
      case '.':
        i += 1;
        return setNode(ANY_BUT_LINE_ENDS);
      case '\\': {
        const escaped = escape(false);
        return setNode(typeof escaped === 'number' ? [escaped, escaped] : escaped);
      }
      case '^':
        return refuse('anchor', '"^" may only be the first character of the pattern; write a literal one as "\\^"');
      case '*':
      case '+':
      case '?':
        return refuse('quantifier', `"${c}" has nothing to repeat`);
      case '{':
        return refuse('quantifier', 'a "{" has nothing to repeat; write a literal brace as "\\{"');
      case '}':
      case ']':
        return refuse('syntax', `a literal "${c}" must be written "\\${c}"`);
      default: {
        const cp = character();
        return setNode([cp, cp]);
      }
    }
  };

  /** Atoms in a row, up to a "|", a ")" or the end. */
  const row = (depth: number): Node => {
    const items: Node[] = [];
    while (i < length) {
      const c = pattern.charAt(i);
      if (c === '|' || c === ')') break;
      if (c === '$') {
        if (i !== length - 1 || depth !== 0) {
          refuse('anchor', '"$" may only be the last character of the pattern; write a literal one as "\\$"');
        }
        i += 1;
        break;
      }
      // A piece of size 0 matches only the empty string, so the row is the same without it.
      const item = quantified(atom(depth));
      if (item.size > 0) items.push(item);
    }
    return sized({ kind: 'row', size: sum(items), items });
  };

  /** Rows with "|" between them. */
  const choice = (depth: number): Node => {
    const first = row(depth);
    if (pattern.charAt(i) !== '|') return first;
    const items = [first];
    while (pattern.charAt(i) === '|') {
      i += 1;
      items.push(row(depth));
    }
    return sized({ kind: 'choice', size: sum(items) + items.length - 1, items });
  };

  if (pattern.charAt(0) === '^') i = 1;
  const root = choice(0);
  if (i < length) refuse('syntax', 'a ")" has no opening "("');
  return { root, sets };
}

// ---------------------------------------------------------------------------
// The automaton
// ---------------------------------------------------------------------------

const SPLIT = -1;
const MATCH = -2;

/**
 * States as three columns. A state with setOf >= 0 takes one code point from
 * that set and goes to out. A SPLIT goes to out and to alt without taking
 * anything. MATCH is the end. The last four arrays are scratch space for
 * run(), kept here so that a match allocates nothing; run() is synchronous and
 * never calls itself, so one pattern's scratch space is never shared.
 */
interface Program {
  setOf: Int32Array;
  out: Int32Array;
  alt: Int32Array;
  start: number;
  sets: CharSet[];
  seen: Int32Array;
  now: Int32Array;
  next: Int32Array;
  stack: Int32Array;
}

function build(parsed: Parsed): Program {
  // The size is the most states the tree needs (a repeat of nothing needs none), and one more for MATCH.
  const states = parsed.root.size + 1;
  const setOf = new Int32Array(states);
  const out = new Int32Array(states);
  const alt = new Int32Array(states);
  let used = 0;
  const state = (set: number, to: number, other: number): number => {
    setOf[used] = set;
    out[used] = to;
    alt[used] = other;
    return used++;
  };

  /**
   * Adds the states for a node, built back to front: returns where the node
   * starts, given where it goes next. Every call adds at least one state or
   * returns at once, so the work is in step with the size.
   */
  const emit = (node: Node, next: number): number => {
    switch (node.kind) {
      case 'set':
        return state(node.set, next, 0);
      case 'row': {
        let at = next;
        for (let k = node.items.length - 1; k >= 0; k--) {
          const item = node.items[k];
          if (item !== undefined) at = emit(item, at);
        }
        return at;
      }
      case 'choice': {
        let at = next;
        for (let k = node.items.length - 1; k >= 0; k--) {
          const item = node.items[k];
          if (item === undefined) continue;
          const branch = emit(item, next);
          at = k === node.items.length - 1 ? branch : state(SPLIT, branch, at);
        }
        return at;
      }
      case 'repeat': {
        // Nothing repeated is nothing. Without this line a count would still be looped over.
        if (node.item.size === 0) return next;
        let at = next;
        if (node.max === Infinity) {
          // x{n,} is n copies with a way back from the end of the last one; x* may also skip that one.
          const again = state(SPLIT, 0, next);
          const body = emit(node.item, again);
          out[again] = body;
          at = node.min === 0 ? again : body;
          for (let k = 1; k < node.min; k++) at = emit(node.item, at);
          return at;
        }
        // x{n,m} is n copies, then m - n more that may each be skipped.
        for (let k = node.min; k < node.max; k++) at = state(SPLIT, emit(node.item, at), at);
        for (let k = 0; k < node.min; k++) at = emit(node.item, at);
        return at;
      }
    }
  };

  const match = state(MATCH, 0, 0);
  const start = emit(parsed.root, match);
  return {
    setOf,
    out,
    alt,
    start,
    sets: parsed.sets,
    seen: new Int32Array(states),
    now: new Int32Array(states),
    next: new Int32Array(states),
    // A SPLIT is opened once a step and pushes two states; one more for where a step begins.
    stack: new Int32Array(2 * states + 1),
  };
}

/**
 * Adds a state to a list, and with it every state reachable through SPLITs
 * without taking a character. A state already added in this step is passed
 * over (seen holds the step each state was last added in), which is what stops
 * a loop of SPLITs, and what keeps a step's cost within the number of states.
 * Returns the list's new length.
 */
function follow(program: Program, first: number, list: Int32Array, held: number, step: number): number {
  const { setOf, out, alt, seen, stack } = program;
  let count = held;
  let top = 0;
  stack[top++] = first;
  while (top > 0) {
    const s = stack[--top] ?? 0;
    if (seen[s] === step) continue;
    seen[s] = step;
    if (setOf[s] === SPLIT) {
      stack[top++] = alt[s] ?? 0;
      stack[top++] = out[s] ?? 0;
    } else list[count++] = s;
  }
  return count;
}

/**
 * Moves every state the pattern could be in along the value, one code point
 * at a time, and says whether MATCH is among them at the end. The value is
 * read once and nothing is ever tried twice, so there is no backtracking.
 */
function run(program: Program, value: string): boolean {
  const { setOf, out, sets, seen } = program;
  let now = program.now;
  let next = program.next;
  let step = 1;
  seen.fill(0);
  let held = follow(program, program.start, now, 0, step);
  for (let i = 0; i < value.length; ) {
    const cp = value.codePointAt(i) ?? 0;
    i += cp > 0xffff ? 2 : 1;
    step += 1;
    let count = 0;
    for (let k = 0; k < held; k++) {
      const s = now[k] ?? 0;
      const set = setOf[s] ?? MATCH;
      if (set < 0) continue;
      const chars = sets[set];
      if (chars === undefined || !inSet(chars, cp)) continue;
      const to = out[s] ?? 0;
      // Most states lead where another state of this step already led.
      if (seen[to] !== step) count = follow(program, to, next, count, step);
    }
    if (count === 0) return false;
    const spare = now;
    now = next;
    next = spare;
    held = count;
  }
  for (let k = 0; k < held; k++) if (setOf[now[k] ?? 0] === MATCH) return true;
  return false;
}
