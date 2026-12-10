/**
 * Writes test-vectors/patterns.json: query patterns that must be accepted, with
 * values that must and must not match; patterns that must be refused; and the
 * limits (docs/decisions/0004-linear-time-patterns.md, PROPOSED).
 *
 *   node scripts/generate-pattern-vectors.ts          write it
 *   node scripts/generate-pattern-vectors.ts --check  exit 1 if the file differs
 *
 * The cases are written by hand, below. Before anything is written each one is
 * run through src/pattern.ts, and each accepted pattern is also given to the
 * engine's own RegExp, as new RegExp('^(?:' + pattern + ')$', 'u'). A case this
 * file gets wrong, or one where the two disagree, stops the run.
 *
 * The cases marked "backtracks" are the exception, and the reason pattern.ts
 * exists: RegExp takes from seconds to longer than anyone will wait on their
 * long values. For those cases RegExp is asked only about values of up to
 * ENGINE_SAFE_CHARS characters.
 *
 * The file is written in ASCII, with every other character as a \u escape, so
 * that a line end or a no-break space in a value can be seen and reviewed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  parsePattern,
  MAX_PATTERN_CHARS,
  MAX_PATTERN_STATES,
  MAX_PATTERN_VALUE_CHARS,
  type PatternProblem,
} from '../src/pattern.ts';

const FILE = fileURLToPath(new URL('../../test-vectors/patterns.json', import.meta.url));

interface AcceptCase {
  pattern: string;
  note?: string;
  /** A backtracking engine is slow on this pattern's long values. They are here so that an implementation meets them. */
  backtracks?: true;
  match: string[];
  no_match: string[];
}

/** The longest value RegExp is given for a case marked "backtracks". */
const ENGINE_SAFE_CHARS = 16;

interface RefuseCase {
  pattern: string;
  why: PatternProblem;
  note?: string;
}

const r = String.raw;
/** Starts a four-digit escape in a pattern's text, so that the pattern holds the escape as written and not the character it names. */
const U = '\\u';
const GRIN = '\u{1F600}'; // one code point, two UTF-16 code units
const a = (n: number): string => 'a'.repeat(n);

const ACCEPT: AcceptCase[] = [
  // Patterns this repo already uses, in manifests, tests, the schema and the decisions.
  {
    pattern: r`^[a-z0-9-]{1,24}$`,
    note: 'SPEC.md example. "$" is the end of the value, never the place before a final line break.',
    match: ['dfw', 'a', '-', 'north-texas-2', a(24)],
    no_match: ['', 'DFW', 'd f', 'dfw\n', '\ndfw', a(25)],
  },
  { pattern: r`^[a-z]{1,8}$`, match: ['team', a(8)], no_match: ['', 'Team', 'team1', a(9)] },
  {
    pattern: 'dfw|tx',
    note: 'No anchors written: the match is still against the whole value.',
    match: ['dfw', 'tx'],
    no_match: ['', 'dfwx', 'xtx', 'dfwtx', 'dfw|tx'],
  },
  { pattern: '[a-z]{0,3}', match: ['', 'a', 'abc'], no_match: ['abcd', 'A'] },
  {
    pattern: r`^https://[^\s]+$`,
    note: 'The no-break space and U+FEFF are \\s in ECMAScript.',
    match: ['https://site.example/a', 'https://x'],
    no_match: ['https://', 'http://site.example/', 'https://site.example/a b', 'https://a\u{a0}b', 'https://a\u{feff}b'],
  },
  {
    pattern: r`^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$`,
    match: ['a', 'ab', 'a-b', 'save-list', `a${'-'.repeat(62)}b`],
    no_match: ['', '-a', 'a-', 'A', `a${'-'.repeat(63)}b`],
  },
  {
    pattern: r`^[0-9a-z]{1,9}\.[a-z2-7]{16}$`,
    note: 'The grant form in decision 0003.',
    match: ['trobo0.ptggwsumnls4kaq3'],
    no_match: ['trobo0.ptggwsumnls4kaq', 'trobo0-ptggwsumnls4kaq3', '.ptggwsumnls4kaq3', 'trobo0.PTGGWSUMNLS4KAQ3'],
  },
  {
    pattern: r`^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$`,
    note: 'A repeat inside a repeat. A backtracking engine can be slow on this shape.',
    match: ['security@site.example', 'a.b+c@mail.site.example'],
    no_match: ['security@site', '@site.example', 'security@site.', 'security site@x.example'],
  },

  // One character.
  { pattern: 'a', match: ['a'], no_match: ['', 'A', 'aa', 'b'] },
  { pattern: 'caf\u{e9}', note: 'A character outside ASCII is itself.', match: ['caf\u{e9}'], no_match: ['cafe', 'cafe\u{301}'] },
  {
    pattern: GRIN,
    note: 'A character above U+FFFF is one character.',
    match: [GRIN],
    no_match: ['', GRIN + GRIN, '\u{263a}'],
  },
  {
    pattern: 'a-b,c:d=e!f<g>h&i#j%k~l/m n',
    note: 'Outside a class these are ordinary characters.',
    match: ['a-b,c:d=e!f<g>h&i#j%k~l/m n'],
    no_match: ['a-b,c:d=e!f<g>h&i#j%k~l/m  n'],
  },
  {
    pattern: '.',
    note: 'Any one code point but LF, CR, U+2028 and U+2029. U+0085 is not a line end here.',
    match: ['a', ' ', '\t', '\u{85}', '\u{e9}', GRIN],
    no_match: ['', 'ab', '\n', '\r', '\u{2028}', '\u{2029}', GRIN + GRIN],
  },
  { pattern: '..', note: 'Counted by code point: one character above U+FFFF is not two.', match: ['ab', `a${GRIN}`, GRIN + GRIN], no_match: ['a', GRIN] },
  { pattern: '.*', match: ['', 'abc', 'a b\tc'], no_match: ['a\nb', '\r'] },

  // Escapes.
  {
    pattern: r`\d`,
    note: 'ASCII digits only.',
    match: ['0', '5', '9'],
    no_match: ['', 'a', '10', '\u{663}', '\u{ff15}'],
  },
  { pattern: r`\D`, match: ['a', ' ', '\n', '\u{663}', GRIN], no_match: ['', '5', 'ab'] },
  {
    pattern: r`\w`,
    note: 'ASCII letters, digits and "_" only.',
    match: ['a', 'Z', '0', '_'],
    no_match: ['', '-', ' ', '\u{e9}', '\u{17f}', '\u{212a}'],
  },
  { pattern: r`\W`, match: ['-', ' ', '\u{e9}', '\u{17f}', GRIN], no_match: ['', 'a', '_', '7'] },
  {
    pattern: r`\s`,
    note: "ECMAScript's list: tab, LF, VT, FF, CR, space, U+00A0, U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F, U+205F, U+3000, U+FEFF.",
    match: [
      ' ', '\t', '\n', '\u{b}', '\u{c}', '\r', '\u{a0}', '\u{1680}', '\u{2000}', '\u{200a}', '\u{2028}', '\u{2029}', '\u{202f}',
      '\u{205f}', '\u{3000}', '\u{feff}',
    ],
    no_match: ['', 'a', '\u{85}', '\u{1c}', '\u{1f}', '\u{180e}', '\u{200b}', '\u{2060}', '  '],
  },
  { pattern: r`\S`, match: ['a', '\u{85}', '\u{200b}', '\u{180e}', GRIN], no_match: ['', ' ', '\t', '\u{a0}', '\u{feff}', '\u{3000}'] },
  { pattern: r`\n`, match: ['\n'], no_match: ['n', '\r', '\\n'] },
  { pattern: r`\r\n`, match: ['\r\n'], no_match: ['\n', '\r'] },
  { pattern: r`\t`, match: ['\t'], no_match: ['t', ' '] },
  { pattern: r`\x41\x7a`, match: ['Az'], no_match: ['az', 'x41x7a'] },
  { pattern: `${U}0041${U}00e9`, match: ['A\u{e9}'], no_match: ['Ae'] },
  { pattern: r`\u{41}\u{000041}\u{1F600}\u{1f600}`, match: [`AA${GRIN}${GRIN}`], no_match: ['AA', `A${GRIN}${GRIN}`] },
  {
    pattern: r`\^\$\\\.\*\+\?\(\)\[\]\{\}\|\/`,
    note: 'A backslash before each character that otherwise has a meaning, and before "/".',
    match: ['^$\\.*+?()[]{}|/'],
    no_match: ['', '^$\\\\.*+?()[]{}|/'],
  },
  { pattern: r`a\.b`, match: ['a.b'], no_match: ['axb', 'ab'] },

  // Classes.
  { pattern: '[abc]', match: ['a', 'b', 'c'], no_match: ['', 'd', 'ab', 'A'] },
  { pattern: '[^abc]', note: 'A negated class takes line ends too.', match: ['d', 'A', '\n', GRIN], no_match: ['', 'a', 'c', 'dd'] },
  { pattern: '[a-cx-z]', match: ['a', 'b', 'c', 'x', 'z'], no_match: ['d', 'w', '-'] },
  { pattern: '[a-a]', match: ['a'], no_match: ['b', '-'] },
  { pattern: '[ -~]', note: 'Printable ASCII.', match: [' ', 'A', '~'], no_match: ['\t', '\u{7f}', '\u{e9}'] },
  { pattern: '[a-]', note: 'A "-" in last place is itself.', match: ['a', '-'], no_match: ['b', ''] },
  { pattern: '[-a]', note: 'A "-" in first place is itself.', match: ['a', '-'], no_match: ['b'] },
  { pattern: '[^-]', match: ['a'], no_match: ['-'] },
  { pattern: '[a-c-]', match: ['a', 'b', 'c', '-'], no_match: ['d'] },
  { pattern: '[--]', note: 'First and last, both themselves.', match: ['-'], no_match: ['', '--', 'a'] },
  { pattern: r`[a\-z]`, match: ['a', '-', 'z'], no_match: ['b', 'm'] },
  { pattern: r`[\--\/]`, note: 'An escaped "-" may start or end a range: U+002D to U+002F.', match: ['-', '.', '/'], no_match: [',', '0'] },
  { pattern: r`[\d\s]`, match: ['5', ' ', '\u{a0}'], no_match: ['a', ''] },
  { pattern: r`[^\d]`, match: ['a', '\u{663}'], no_match: ['5'] },
  { pattern: r`[\D]`, match: ['a'], no_match: ['5'] },
  { pattern: r`[^\D]`, match: ['5'], no_match: ['a', '\u{663}'] },
  { pattern: r`[^\d\D]`, note: 'Every character is one or the other, so nothing is left.', match: [], no_match: ['', 'a', '5', '\n'] },
  { pattern: r`[\w.-]+`, match: ['a.b-c_d', '-'], no_match: ['', 'a b', 'a/b'] },
  { pattern: r`[\w-]`, note: 'After \\w a "-" in last place is itself.', match: ['a', '-', '_'], no_match: ['.'] },
  { pattern: r`[\]]`, match: [']'], no_match: ['[', '\\'] },
  { pattern: r`[\[]`, match: ['['], no_match: [']'] },
  { pattern: r`[\\]`, match: ['\\'], no_match: ['/', ''] },
  { pattern: r`[\^a]`, match: ['^', 'a'], no_match: ['b'] },
  { pattern: '[a^]', note: 'A "^" that is not first is itself.', match: ['^', 'a'], no_match: ['b'] },
  { pattern: '[^^]', match: ['a'], no_match: ['^'] },
  {
    pattern: '[(){}|/?*+.$]',
    note: 'Inside a class these are ordinary characters.',
    match: ['(', ')', '{', '}', '|', '/', '?', '*', '+', '.', '$'],
    no_match: ['a', '\\', ''],
  },
  {
    pattern: '[a&&b]',
    note: 'Two "&" in a class are two ordinary characters, not an operator.',
    match: ['a', '&', 'b'],
    no_match: ['', 'c'],
  },
  { pattern: r`[\x41-\x5A]`, match: ['A', 'M', 'Z'], no_match: ['a', '@', '['] },
  { pattern: `[${U}0041-${U}005a]`, match: ['A', 'Z'], no_match: ['a'] },
  { pattern: `[^${U}0000-${U}001F${U}007F-${U}009F]+`, note: 'From the schema: no control characters.', match: ['Save a list', 'caf\u{e9}'], no_match: ['', 'a\nb', 'a\u{85}b', '\u{7f}'] },
  { pattern: r`[\u{1F600}-\u{1F64F}]`, match: [GRIN, '\u{1F64F}'], no_match: ['\u{1F650}', 'a', GRIN + GRIN] },
  { pattern: `[${GRIN}-\u{1F602}]`, note: 'A range between two characters above U+FFFF.', match: [GRIN, '\u{1F601}', '\u{1F602}'], no_match: ['\u{1F603}', 'a'] },
  { pattern: `[^${GRIN}]`, match: ['a', '\u{1F601}'], no_match: [GRIN, ''] },
  { pattern: r`[\n\r\t]`, match: ['\n', '\r', '\t'], no_match: [' ', 'n'] },
  { pattern: '[\u{e9}]', match: ['\u{e9}'], no_match: ['e'] },

  // Groups and alternatives.
  { pattern: '(a)', match: ['a'], no_match: ['', '(a)'] },
  { pattern: '(?:a)', match: ['a'], no_match: ['', '?:a'] },
  { pattern: '((a)(?:b))', match: ['ab'], no_match: ['a'] },
  { pattern: '()', note: 'An empty group matches the empty value.', match: [''], no_match: ['a'] },
  { pattern: '(?:)', match: [''], no_match: [' '] },
  { pattern: '(a|b)c', match: ['ac', 'bc'], no_match: ['c', 'abc'] },
  { pattern: 'a||b', note: 'An empty alternative matches the empty value.', match: ['', 'a', 'b'], no_match: ['ab'] },
  { pattern: '(|a)b', match: ['b', 'ab'], no_match: ['', 'a'] },
  { pattern: 'a|', match: ['a', ''], no_match: ['|', 'aa'] },
  { pattern: '|a', match: ['a', ''], no_match: ['|a'] },
  { pattern: '(a|ab)(c|bcd)(d*)', match: ['ac', 'abc', 'abcd', 'abcdd', 'acddd'], no_match: ['ab', 'abd'] },
  { pattern: '(?:ab|a)(?:bc|c)?', match: ['a', 'ab', 'ac', 'abc', 'abbc'], no_match: ['abcc', 'b'] },
  { pattern: '(?:general|freight|ltl)', match: ['general', 'freight', 'ltl'], no_match: ['General', 'generalfreight', ''] },

  // "^" first and "$" last.
  { pattern: '^', note: 'Only the empty value.', match: [''], no_match: ['a', '^'] },
  { pattern: '$', match: [''], no_match: ['a', '$'] },
  { pattern: '^$', match: [''], no_match: ['\n', ' '] },
  { pattern: '^a|b$', note: 'The anchors change nothing: each alternative already has to be the whole value.', match: ['a', 'b'], no_match: ['ab', ''] },
  { pattern: 'a|$', match: ['a', ''], no_match: ['a$'] },
  { pattern: r`^\^\$$`, note: 'Escaped, they are characters.', match: ['^$'], no_match: [''] },
  { pattern: r`a\\$`, note: 'An escaped backslash, then the end.', match: ['a\\'], no_match: ['a\\$', 'a'] },

  // Quantifiers.
  { pattern: 'a?', match: ['', 'a'], no_match: ['aa', '?'] },
  { pattern: 'a*', match: ['', 'a', a(40)], no_match: ['b', 'aab'] },
  { pattern: 'a+', match: ['a', a(40)], no_match: ['', 'ab'] },
  { pattern: 'a{2}', match: ['aa'], no_match: ['', 'a', 'aaa', 'a{2}'] },
  { pattern: 'a{2,}', match: ['aa', 'aaa', a(40)], no_match: ['', 'a'] },
  { pattern: 'a{0,}', match: ['', 'a', 'aaa'], no_match: ['b'] },
  { pattern: 'a{1,3}', match: ['a', 'aa', 'aaa'], no_match: ['', 'aaaa'] },
  { pattern: 'a{0,2}', match: ['', 'a', 'aa'], no_match: ['aaa'] },
  { pattern: 'a{02}', note: 'A count may have leading zeros.', match: ['aa'], no_match: ['a'] },
  { pattern: 'a{1}', match: ['a'], no_match: ['', 'aa'] },
  { pattern: '(ab){2}', match: ['abab'], no_match: ['ab', 'ababab'] },
  { pattern: '(a|b){2,3}', match: ['ab', 'ba', 'aab', 'bbb'], no_match: ['a', 'abab'] },
  { pattern: '[ab]{2}c?', match: ['ab', 'bbc'], no_match: ['abcc', 'a'] },
  { pattern: 'x{1,2}y{2,}', match: ['xyy', 'xxyyy'], no_match: ['xy', 'xxxyy'] },
  { pattern: 'a?a?a?aaa', match: ['aaa', 'aaaa', 'aaaaaa'], no_match: ['aa', 'aaaaaaa'] },

  // Repeats inside repeats, and repeats of something that can be empty.
  { pattern: '(a*)*', match: ['', 'aaa'], no_match: ['b'] },
  { pattern: '(?:a?)*b', match: ['b', 'aab'], no_match: ['', 'aa'] },
  { pattern: '(a|a)*b', backtracks: true, match: ['b', 'aaab'], no_match: ['ba', a(12), a(40), a(MAX_PATTERN_VALUE_CHARS)] },
  { pattern: '(a+)+b', backtracks: true, match: ['ab', 'aaaab'], no_match: ['b', a(12), a(40), a(MAX_PATTERN_VALUE_CHARS)] },
  { pattern: '((a+))+b', backtracks: true, match: ['aaaab'], no_match: [a(12), a(27), a(30), a(MAX_PATTERN_VALUE_CHARS)] },
  { pattern: '(?:(?:a+))+b', backtracks: true, match: ['ab'], no_match: [a(12), a(27), a(30), a(MAX_PATTERN_VALUE_CHARS)] },
  { pattern: '(a+){6}b', backtracks: true, match: [`${a(6)}b`, `${a(9)}b`], no_match: [`${a(5)}b`, a(12), a(121), a(MAX_PATTERN_VALUE_CHARS)] },
  { pattern: 'a*a*a*a*a*a*b', backtracks: true, match: ['b', `${a(9)}b`], no_match: ['ba', a(12), a(121), a(MAX_PATTERN_VALUE_CHARS)] },
  { pattern: '([a-z]+){1,}', match: ['abc'], no_match: ['', 'ab1'] },
  { pattern: '(?:[a-z]+-)*[a-z]+', match: ['north', 'north-texas', 'a-b-c'], no_match: ['', '-a', 'a-', 'a--b'] },
  { pattern: '(?:a|){2,3}', match: ['', 'a', 'aa', 'aaa'], no_match: ['aaaa'] },
  { pattern: '(?:a*){2}', match: ['', 'a', 'aaa'], no_match: ['b'] },
  { pattern: '(?:a?){3}', match: ['', 'a', 'aaa'], no_match: ['aaaa'] },
  { pattern: '()*', match: [''], no_match: ['a'] },
  { pattern: '(?:)+', match: [''], no_match: ['a'] },
  { pattern: '(?:){3}', match: [''], no_match: ['a'] },
  { pattern: '(?:){0,3}a', match: ['a'], no_match: ['', 'aa'] },

  // At the limits.
  { pattern: a(MAX_PATTERN_CHARS), note: 'The longest pattern: 256 characters.', match: [a(MAX_PATTERN_CHARS)], no_match: [a(MAX_PATTERN_CHARS - 1)] },
  {
    pattern: GRIN.repeat(MAX_PATTERN_CHARS / 2),
    note: 'Length is counted in UTF-16 code units: 128 characters above U+FFFF are 256.',
    match: [GRIN.repeat(MAX_PATTERN_CHARS / 2)],
    no_match: [GRIN],
  },
  {
    pattern: `[a-z]{1,${MAX_PATTERN_VALUE_CHARS}}`,
    note: 'Size 2047. A value of 1,025 characters is over the value limit and matches nothing.',
    match: ['a', a(MAX_PATTERN_VALUE_CHARS)],
    no_match: ['', a(MAX_PATTERN_VALUE_CHARS + 1)],
  },
  {
    pattern: `(?:a?){${MAX_PATTERN_STATES / 2}}`,
    note: 'Size 2048, the largest.',
    match: ['', a(MAX_PATTERN_VALUE_CHARS)],
    no_match: ['b'],
  },
  { pattern: `a{${MAX_PATTERN_STATES}}`, note: 'Size 2048. It is accepted, and no value is long enough to match it.', match: [], no_match: ['', a(MAX_PATTERN_VALUE_CHARS)] },
  {
    pattern: 'x*',
    note: 'The value limit holds for every pattern: 1,024 characters may match, 1,025 never do.',
    match: ['x'.repeat(MAX_PATTERN_VALUE_CHARS)],
    no_match: ['x'.repeat(MAX_PATTERN_VALUE_CHARS + 1)],
  },
  {
    pattern: r`[^\s]*`,
    note: 'The value limit is counted in UTF-16 code units: 512 characters above U+FFFF are 1,024, and 513 are over.',
    match: [GRIN.repeat(MAX_PATTERN_VALUE_CHARS / 2)],
    no_match: [GRIN.repeat(MAX_PATTERN_VALUE_CHARS / 2 + 1)],
  },
];

const REFUSE: RefuseCase[] = [
  // Over a limit.
  { pattern: a(MAX_PATTERN_CHARS + 1), why: 'too_long', note: '257 characters.' },
  { pattern: `${GRIN.repeat(MAX_PATTERN_CHARS / 2)}a`, why: 'too_long', note: '129 characters, 257 UTF-16 code units.' },
  { pattern: `a{${MAX_PATTERN_STATES + 1}}`, why: 'too_large', note: 'Size 2049.' },
  { pattern: `(?:a?){${MAX_PATTERN_STATES / 2 + 1}}`, why: 'too_large', note: 'Size 2050.' },
  { pattern: `[a-z]{1,${MAX_PATTERN_VALUE_CHARS + 1}}`, why: 'too_large', note: 'Size 2049.' },
  { pattern: `a{1,${MAX_PATTERN_STATES}}`, why: 'too_large', note: 'Size 4095: each copy that may be skipped counts one more.' },
  { pattern: '(?:a{1024}){3}', why: 'too_large', note: 'Size 3072.' },
  { pattern: '(?:(?:a{50}){50}){50}', why: 'too_large' },
  { pattern: `(?:a|b){${Math.floor(MAX_PATTERN_STATES / 3) + 1}}`, why: 'too_large', note: 'Size 2049: "a|b" is 3.' },
  { pattern: `(?:){${MAX_PATTERN_STATES + 1}}`, why: 'too_large', note: 'A count over 2048 is refused even when what it repeats is empty.' },
  { pattern: 'a{99999999999999999999}', why: 'too_large' },
  { pattern: 'a{3,99999999999999999999}', why: 'too_large' },

  // Groups other than (...) and (?:...).
  { pattern: '(?=a)a', why: 'group', note: 'Lookahead.' },
  { pattern: 'a(?!b)', why: 'group', note: 'Negative lookahead.' },
  { pattern: '(?<=a)b', why: 'group', note: 'Lookbehind.' },
  { pattern: '(?<!a)b', why: 'group', note: 'Negative lookbehind.' },
  { pattern: '(?<name>a)', why: 'group', note: 'Named group.' },
  { pattern: '(?i:a)', why: 'group', note: 'Flags.' },
  { pattern: '(?i)a', why: 'group' },

  // Backreferences.
  { pattern: r`(a)\1`, why: 'backreference' },
  { pattern: r`(?:a)\2`, why: 'backreference' },
  { pattern: r`(?<n>a)\k<n>`, why: 'group' },
  { pattern: r`a\k<n>`, why: 'backreference' },

  // Lazy quantifiers.
  { pattern: 'a*?', why: 'lazy_quantifier' },
  { pattern: 'a+?', why: 'lazy_quantifier' },
  { pattern: 'a??', why: 'lazy_quantifier' },
  { pattern: 'a{2}?', why: 'lazy_quantifier' },
  { pattern: 'a{2,}?', why: 'lazy_quantifier' },
  { pattern: 'a{1,3}?b', why: 'lazy_quantifier' },

  // "^" anywhere but first, "$" anywhere but last.
  { pattern: 'a^b', why: 'anchor' },
  { pattern: 'a$b', why: 'anchor' },
  { pattern: '^^a', why: 'anchor' },
  { pattern: 'a$$', why: 'anchor' },
  { pattern: '(^a)', why: 'anchor' },
  { pattern: '(a$)', why: 'anchor' },
  { pattern: 'a|^b', why: 'anchor' },
  { pattern: 'a$|b', why: 'anchor' },
  { pattern: '^a$|^b$', why: 'anchor', note: 'Write ^(?:a|b)$, or just a|b.' },
  { pattern: '$a', why: 'anchor' },

  // Escapes outside the subset, and malformed ones.
  { pattern: r`\b`, why: 'escape', note: 'Word boundary.' },
  { pattern: r`a\B`, why: 'escape' },
  { pattern: r`[\b]`, why: 'escape', note: 'Backspace, in ECMAScript.' },
  { pattern: r`\0`, why: 'escape' },
  { pattern: r`\cA`, why: 'escape' },
  { pattern: r`\f`, why: 'escape' },
  { pattern: r`\v`, why: 'escape' },
  { pattern: r`\p{L}`, why: 'escape', note: 'Unicode property.' },
  { pattern: r`\P{L}`, why: 'escape' },
  { pattern: r`[\p{L}]`, why: 'escape' },
  { pattern: r`\e`, why: 'escape' },
  { pattern: r`\a`, why: 'escape' },
  { pattern: r`\_`, why: 'escape' },
  { pattern: r`\ `, why: 'escape' },
  { pattern: r`\,`, why: 'escape' },
  { pattern: r`\:`, why: 'escape' },
  { pattern: r`\<`, why: 'escape' },
  { pattern: r`\-`, why: 'escape', note: 'An escape only inside a class.' },
  { pattern: `${U}D83D${U}DE00`, why: 'escape', note: 'A surrogate pair written as two escapes. Write \\u{1F600} or the character.' },
  { pattern: `${U}D800`, why: 'escape' },
  { pattern: r`\u{DFFF}`, why: 'escape' },
  { pattern: `[${U}D800-${U}DFFF]`, why: 'escape' },
  { pattern: r`\u{110000}`, why: 'escape' },
  { pattern: r`\u{}`, why: 'escape' },
  { pattern: r`\u{41`, why: 'escape' },
  { pattern: r`\u{4g}`, why: 'escape' },
  { pattern: `${U}00`, why: 'escape' },
  { pattern: `${U}004`, why: 'escape' },
  { pattern: r`\x4`, why: 'escape' },
  { pattern: r`\x4g`, why: 'escape' },
  { pattern: 'a\\', why: 'escape', note: 'A backslash with nothing after it.' },

  // Classes outside the subset, and malformed ones.
  { pattern: '[]', why: 'class', note: 'Empty class.' },
  { pattern: '[^]', why: 'class' },
  { pattern: '[]a]', why: 'class' },
  { pattern: '[a-b-c]', why: 'class', note: 'A "-" in the middle that makes no range.' },
  { pattern: '[--a]', why: 'class' },
  { pattern: '[a--]', why: 'class' },
  { pattern: '[+--]', why: 'class' },
  { pattern: '[---]', why: 'class' },
  { pattern: r`[\d-a]`, why: 'class' },
  { pattern: r`[a-\d]`, why: 'class' },
  { pattern: r`[\w-\d]`, why: 'class' },
  { pattern: '[z-a]', why: 'class', note: 'Out of order.' },
  { pattern: '[[]', why: 'class', note: 'Write [\\[].' },
  { pattern: '[[:alpha:]]', why: 'class' },
  { pattern: '[a[b]]', why: 'class' },
  { pattern: '[a', why: 'class' },
  { pattern: '[a-', why: 'class' },
  { pattern: '[', why: 'class' },
  { pattern: '[^', why: 'class' },

  // Quantifiers with nothing to repeat, and malformed counts.
  { pattern: '*', why: 'quantifier' },
  { pattern: '+a', why: 'quantifier' },
  { pattern: '?', why: 'quantifier' },
  { pattern: 'a**', why: 'quantifier' },
  { pattern: 'a*+', why: 'quantifier', note: 'Possessive, in other engines.' },
  { pattern: 'a++', why: 'quantifier' },
  { pattern: 'a{2}{3}', why: 'quantifier' },
  { pattern: '^*', why: 'quantifier' },
  { pattern: '(*)', why: 'quantifier' },
  { pattern: 'a|*', why: 'quantifier' },
  { pattern: '{2}', why: 'quantifier' },
  { pattern: 'a{,2}', why: 'quantifier' },
  { pattern: 'a{2,1}', why: 'quantifier', note: 'Out of order.' },
  { pattern: 'a{2', why: 'quantifier' },
  { pattern: 'a{2,x}', why: 'quantifier' },
  { pattern: 'a{}', why: 'quantifier' },
  { pattern: 'a{x}', why: 'quantifier' },
  { pattern: 'a{ 2}', why: 'quantifier' },
  { pattern: 'a{2, 3}', why: 'quantifier' },
  { pattern: 'a{', why: 'quantifier' },
  { pattern: 'a{0}', why: 'quantifier', note: 'Repeated zero times.' },
  { pattern: 'a{0,0}', why: 'quantifier' },
  { pattern: '(?:ab){00}', why: 'quantifier' },

  // Brackets that do not pair, and bare closing ones.
  { pattern: '(', why: 'syntax' },
  { pattern: ')', why: 'syntax' },
  { pattern: '(a', why: 'syntax' },
  { pattern: 'a)', why: 'syntax' },
  { pattern: 'a)|(?:b', why: 'syntax', note: 'Would close the group a naive verifier wraps the pattern in.' },
  { pattern: '(?:a', why: 'syntax' },
  { pattern: ']', why: 'syntax' },
  { pattern: 'a]', why: 'syntax' },
  { pattern: '}', why: 'syntax' },
  { pattern: 'a}', why: 'syntax' },
];

/** Every character outside printable ASCII as a four-digit escape. JSON.stringify has already escaped what JSON requires. */
function asciiOnly(json: string): string {
  let out = '';
  for (let k = 0; k < json.length; k++) {
    const unit = json.charCodeAt(k);
    out += unit < 0x7f ? json.charAt(k) : `${U}${unit.toString(16).padStart(4, '0')}`;
  }
  return out;
}

/** Runs every case, and returns the problems found. An empty list means the file may be written. */
export function checkPatternCases(): string[] {
  const problems: string[] = [];
  const show = (text: string): string => asciiOnly(JSON.stringify(text.length > 60 ? `${text.slice(0, 60)}...` : text));
  const seen = new Set<string>();
  for (const c of [...ACCEPT, ...REFUSE]) {
    if (seen.has(c.pattern)) problems.push(`${show(c.pattern)} is listed twice`);
    seen.add(c.pattern);
  }
  for (const c of ACCEPT) {
    const parsed = parsePattern(c.pattern);
    if (!parsed.ok) {
      problems.push(`${show(c.pattern)} should be accepted, and is refused: ${parsed.message}`);
      continue;
    }
    if (c.match.length + c.no_match.length === 0) problems.push(`${show(c.pattern)} has no values`);
    const engine = new RegExp(`^(?:${c.pattern})$`, 'u');
    for (const [values, expected] of [[c.match, true], [c.no_match, false]] as const) {
      for (const value of values) {
        if (!value.isWellFormed()) problems.push(`${show(c.pattern)} has a value holding half a surrogate pair`);
        if (parsed.pattern.test(value) !== expected) {
          problems.push(`${show(c.pattern)} on ${show(value)}: expected ${expected}, pattern.ts says ${!expected}`);
        }
        if (c.backtracks === true && value.length > ENGINE_SAFE_CHARS) continue;
        // Over the value limit the format says no, whatever the engine would say.
        const engineSays = value.length <= MAX_PATTERN_VALUE_CHARS && engine.test(value);
        if (engineSays !== expected) problems.push(`${show(c.pattern)} on ${show(value)}: expected ${expected}, RegExp says ${engineSays}`);
      }
    }
  }
  for (const c of REFUSE) {
    const parsed = parsePattern(c.pattern);
    if (parsed.ok) problems.push(`${show(c.pattern)} should be refused, and is accepted`);
    else if (parsed.problem !== c.why) problems.push(`${show(c.pattern)} is refused as ${parsed.problem}, not ${c.why}`);
  }
  return problems;
}

/** The text of test-vectors/patterns.json. */
export function buildPatternVectors(): string {
  const problems = checkPatternCases();
  if (problems.length > 0) throw new Error(`the pattern cases are wrong:\n${problems.join('\n')}`);
  const size = (pattern: string): number => {
    const parsed = parsePattern(pattern);
    return parsed.ok ? parsed.pattern.size : -1;
  };
  const file = {
    note:
      'Query patterns (docs/decisions/0004-linear-time-patterns.md, PROPOSED). A pattern in "accept" must be accepted, must match the whole of every value in "match", and must match none in "no_match"; "size" is its size as the decision counts it. Where "backtracks" is true, an engine that backtracks is slow on the long values, and an implementation must still answer at once. A pattern in "refuse" must be refused, which makes a manifest that holds it bad_manifest; "why" is for people. Written by verifier/scripts/generate-pattern-vectors.ts, which checks every accepted pattern against ECMAScript.',
    limits: {
      max_pattern_chars: MAX_PATTERN_CHARS,
      max_pattern_size: MAX_PATTERN_STATES,
      max_repeat_count: MAX_PATTERN_STATES,
      max_value_chars: MAX_PATTERN_VALUE_CHARS,
      chars: 'UTF-16 code units',
    },
    accept: ACCEPT.map((c) => ({
      pattern: c.pattern,
      ...(c.note === undefined ? {} : { note: c.note }),
      size: size(c.pattern),
      ...(c.backtracks === true ? { backtracks: true } : {}),
      match: c.match,
      no_match: c.no_match,
    })),
    refuse: REFUSE.map((c) => ({ pattern: c.pattern, why: c.why, ...(c.note === undefined ? {} : { note: c.note }) })),
  };
  return asciiOnly(`${JSON.stringify(file, null, 2)}\n`);
}

// import.meta.main is Node 24; the cast keeps older @types/node happy.
if ((import.meta as ImportMeta & { main?: boolean }).main) {
  const text = buildPatternVectors();
  if (process.argv.includes('--check')) {
    let current: string | null = null;
    try {
      current = readFileSync(FILE, 'utf8');
    } catch {
      current = null;
    }
    if (current !== text) {
      console.error('test-vectors/patterns.json is out of date: run node scripts/generate-pattern-vectors.ts');
      process.exit(1);
    }
    console.log('test-vectors/patterns.json is up to date');
  } else {
    writeFileSync(FILE, text);
    console.log(`test-vectors/patterns.json written: ${ACCEPT.length} patterns to accept, ${REFUSE.length} to refuse`);
  }
}
