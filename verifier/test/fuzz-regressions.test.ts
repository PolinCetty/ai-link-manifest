/**
 * One test per fault the fuzz harness (verifier/fuzz/) found, each with the
 * smallest input that showed it. `npm run fuzz` prints the command that
 * rebuilds any case.
 *
 * None is open. Three were, when the harness was written, because their fixes
 * belonged in files being changed elsewhere (src/manifest.ts, src/verify.ts);
 * the comment above each says what was wrong and what closed it (decision 0004,
 * 9 Dec 2026).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { canonicalize, MAX_DEPTH } from '../src/jcs.ts';
import { jwkThumbprint } from '../src/keys.ts';
import { verifyManifestSignature } from '../src/signature.ts';
import { compilePattern } from '../src/manifest.ts';
import { verify } from '../src/verify.ts';
import { signManifest } from '../src/sign.ts';
import { TEST1, test1PrivateKey } from './support/rfc8032.ts';
import { buildLink, decodeCompactPayload, decodeFragment, decodePayload, encodeCompactRows, encodeRows, extractLinks, rowsToText } from '../src/codec.ts';

/**
 * Run fn, and fail instead of hanging if it has not come back in `ms`. The
 * faults below include endless loops, and a test that never ends tells nobody
 * which one came back.
 */
function within<T>(ms: number, fn: () => T): T {
  const slot = globalThis as unknown as { __regression?: () => unknown };
  slot.__regression = fn;
  try {
    return new vm.Script('globalThis.__regression()').runInThisContext({ timeout: ms }) as T;
  } finally {
    delete slot.__regression;
  }
}

// ---------------------------------------------------------------- codec.ts: extractLinks

test('fuzz: extractLinks comes back for an empty origin (it looped forever on "" and "/")', () => {
  assert.deepEqual(within(1000, () => extractLinks('abc', '')), []);
  assert.deepEqual(within(1000, () => extractLinks('abc', '/')), []);
  assert.deepEqual(within(1000, () => extractLinks('', '')), []);
});

test('fuzz: extractLinks searches only for something shaped like an origin (it ran out of memory, or took quadratic time)', () => {
  // ">" ends an angle-bracket link at once and "." is trailing punctuation, so each read an empty
  // link and the search never moved on.
  for (const [answer, origin] of [['<>', '>'], ['a. b', '.'], ['x ) y', ')'], ['(https://a b) c', 'https://a b'], ['a  b', ' ']] as const) {
    assert.deepEqual(within(1000, () => extractLinks(answer, origin)), [], `${JSON.stringify(origin)} in ${JSON.stringify(answer)}`);
  }
  // Once it could not stand still it was quadratic: 20,000 characters took 630 ms.
  assert.deepEqual(within(100, () => extractLinks('>'.repeat(20_000), '>')), []);
  // A real origin still reads as before, with or without its trailing slash, and whatever the scheme.
  const found = [{ url: 'https://example.com/add#d=a%7Cb&n=1', index: 11, notes: [] }];
  assert.deepEqual(extractLinks('See [Save](https://example.com/add#d=a%7Cb&n=1).', 'https://example.com'), found);
  assert.deepEqual(extractLinks('See [Save](https://example.com/add#d=a%7Cb&n=1).', 'https://example.com/'), found);
  assert.equal(extractLinks('Open http://localhost:3000/add#d=a now', 'http://localhost:3000')[0]?.url, 'http://localhost:3000/add#d=a');
});

test('fuzz: buildLink cuts the old fragment at the first "#" (a line break in it kept it, and a run of "#" was quadratic)', () => {
  assert.equal(buildLink('https://example.com/add?k=a#old', [['a']]), 'https://example.com/add?k=a#d=a&n=1');
  assert.equal(buildLink('https://example.com/add?k=a#old\u2028x#y', [['a']]), 'https://example.com/add?k=a#d=a&n=1');
  assert.equal(buildLink('https://example.com/add?k=a#old\nx', [['a']]), 'https://example.com/add?k=a#d=a&n=1');
  // 20,000 characters took 154 ms.
  assert.equal(within(100, () => buildLink(`${'#'.repeat(20_000)}\n`, [['a']])), '#d=a&n=1');
});

// ---------------------------------------------------------------- codec.ts: the readers

const codes = (list: { code: string }[]): string[] => list.map((x) => x.code);

test('fuzz: a lone carriage return inside a line is a control character (the cell kept it)', () => {
  const lone = decodeFragment('#d=5%0D5');
  assert.deepEqual(lone.rows, []);
  assert.deepEqual(codes(lone.problems), ['control_character']);
  // Only that line is dropped, and CRLF is still one line break.
  const mixed = decodeFragment('#d=a%7Cb%0Ac%0Dd%7Ce%0D%0Af%7Cg');
  assert.deepEqual(mixed.rows, [['a', 'b'], ['f', 'g']]);
  assert.deepEqual(mixed.problems, [{ code: 'control_character', row: 1, detail: 'a line holding a control character was dropped' }]);
});

test('fuzz: the compact reader drops a row holding a control character or a line break (the cell kept them)', () => {
  const res = decodeFragment('#c=a%0Ab;c!d%00;e!f;g');
  assert.deepEqual(res.rows, [['f', 'g']]);
  assert.deepEqual(codes(res.problems), ['control_character', 'control_character']);
  // A literal control character is treated the same as an escaped one.
  assert.deepEqual(decodeFragment('#c=x\u000cy').rows, []);
  // Space and line breaks around a cell are trimmed as before, not treated as a fault.
  const padded = decodeFragment('#c=%0Aa_;_b%0D%0A');
  assert.deepEqual(padded.rows, [['a', 'b']]);
  assert.deepEqual(padded.problems, []);
});

test('fuzz: with repairs off the compact reader does not keep a stray "%" (it reported literal_percent)', () => {
  const off = decodeFragment('#c=%E2%82%AC%', { repair: false });
  assert.equal(off.ok, false);
  assert.deepEqual(off.repairs, []);
  assert.deepEqual(off.rows, []);
  // With repairs on it is kept and reported, as in the percent format.
  const on = decodeFragment('#c=%E2%82%AC%');
  assert.deepEqual(on.rows, [['\u20ac%']]);
  assert.deepEqual(codes(on.repairs), ['literal_percent']);
});

// ---------------------------------------------------------------- codec.ts: the writer

test('fuzz: a cell ending in a backslash survives the round trip (it merged with the next cell)', () => {
  // The writer wrote "C:\|TX", which the reader's escaped_pipe repair reads as one cell, "C:|TX".
  const rows = [['C:\\', 'TX'], ['\\', ''], ['a\\\\', 'b', 'c\\']];
  assert.equal(rowsToText([['C:\\', 'TX']]).text, 'C:\\ |TX');
  const link = buildLink('https://example.com/add?k=a', rows);
  for (const res of [
    decodePayload(encodeRows(rows)),
    decodePayload(encodeRows(rows), { repair: false }),
    decodeCompactPayload(encodeCompactRows(rows)),
    decodeFragment(link.slice(link.indexOf('#')), { expectCount: true }),
  ]) {
    assert.deepEqual(res.rows, rows);
    assert.deepEqual(res.repairs, []);
    assert.deepEqual(res.problems, []);
  }
});

test('fuzz: the two shapes a documented repair still misreads are reported, and exact with repairs off', () => {
  // ENCODING.md 5.2 defines both repairs. A canonical payload of one of these shapes cannot be told
  // from the mistake, so the reader guesses and says so; a reader that wants no guess turns repairs off.
  const wrapped = [['', 'x', '']];
  const table = decodePayload(encodeRows(wrapped), { columns: 3 });
  assert.deepEqual(table.rows, [['x']]);
  assert.deepEqual(codes(table.repairs), ['markdown_table_row']);
  assert.deepEqual(decodePayload(encodeRows(wrapped), { columns: 3, repair: false }).rows, wrapped);

  const escapes = [['a%7Cb']];
  const twice = decodePayload(encodeRows(escapes));
  assert.deepEqual(twice.rows, [['a', 'b']]);
  assert.deepEqual(codes(twice.repairs), ['double_encoded']);
  assert.deepEqual(decodePayload(encodeRows(escapes), { repair: false }).rows, escapes);
});

// ---------------------------------------------------------------- jcs.ts

test('fuzz: canonicalize refuses a value nested too deeply with its own TypeError (the stack overflowed)', () => {
  const nested = (n: number): unknown => JSON.parse('['.repeat(n) + ']'.repeat(n));
  const jcsError = (e: unknown): boolean => e instanceof TypeError && e.message.startsWith('JCS: ');
  assert.throws(() => canonicalize(nested(5000)), jcsError);
  assert.throws(() => canonicalize(JSON.parse('{"a":'.repeat(5000) + '1' + '}'.repeat(5000))), jcsError);
  assert.throws(() => jwkThumbprint({ kty: 'OKP', crv: 'Ed25519', x: nested(5000) } as never), jcsError);
  // The limit is exact, and far above anything a manifest holds.
  assert.equal(canonicalize(nested(MAX_DEPTH)), '['.repeat(MAX_DEPTH) + ']'.repeat(MAX_DEPTH));
  assert.throws(() => canonicalize(nested(MAX_DEPTH + 1)), jcsError);
  // The signature check answers for such a manifest; it does not throw.
  const res = verifyManifestSignature({ version: '0.1', links: nested(5000), signature: 'AA..AA' }, { keys: [] });
  assert.equal(res.ok, false);
});

// ---------------------------------------------------------------- lab/public: the drawing and music codes

// The lab pages are plain browser modules; only their pure halves (no DOM, no Web Audio) are loaded here.
interface DrawModule {
  parseDrawing(code: string): { shapes: { kind: string; text?: string }[]; finish: Record<string, number>; problems: string[] };
  toSvg(shapes: unknown[], size?: number, finish?: Record<string, number>): string;
}
interface PlayModule {
  parseMusic(code: string): { tracks: unknown[]; notes: number; seconds: number; problems: string[] };
  rollSvg(music: unknown): string;
}
const lab = (name: string): Promise<unknown> => import(new URL(`../../lab/public/${name}`, import.meta.url).href);
const draw = (await lab('draw.js')) as DrawModule;
const play = (await lab('play.js')) as PlayModule;

test('fuzz: parseMusic reads a code of 150,000 tracks (spreading them into Math.max overflowed the stack)', () => {
  const music = play.parseMusic('s1:;'.repeat(150_000));
  assert.equal(music.tracks.length, 150_000);
  assert.equal(music.seconds, 0);
  assert.equal(play.rollSvg(music).includes('<rect'), false);
  // The length of a piece is still its longest track.
  assert.equal(play.parseMusic('120;s5:c4-2;t5:c4-1,e4-1,g4-2').seconds, 2);
});

test('fuzz: the 80-character cut of a text shape never leaves half a surrogate pair in the SVG', () => {
  // 79 letters and an emoji: slice(0, 80) kept the first half of the pair, so the SVG was not Unicode
  // text and the PNG export threw a URIError from encodeURIComponent.
  const drawing = draw.parseDrawing(`t000,1,1,5,${'x'.repeat(79)}\u{1f600}`);
  assert.equal(drawing.shapes[0]?.text, 'x'.repeat(79));
  const svg = draw.toSvg(drawing.shapes, 600, drawing.finish);
  assert.ok(svg.isWellFormed());
  assert.doesNotThrow(() => encodeURIComponent(svg));
  // A whole pair that fits is kept. A lone half that arrives in the code is dropped.
  assert.equal(draw.parseDrawing(`t000,1,1,5,${'x'.repeat(78)}\u{1f600}`).shapes[0]?.text, `${'x'.repeat(78)}\u{1f600}`);
  assert.equal(draw.parseDrawing('t000,1,1,5,a\ud83db').shapes[0]?.text, 'ab');
});

test('fuzz: a text shape holds no character XML forbids (the SVG could not be read as a file)', () => {
  const drawing = draw.parseDrawing('t000,1,1,5,a\u0001b\ufffec\u0008d\uffff');
  assert.equal(drawing.shapes[0]?.text, 'abcd');
  assert.doesNotMatch(draw.toSvg(drawing.shapes), /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/);
  // Words made only of such characters are no words: the shape is reported, not drawn empty.
  const none = draw.parseDrawing('t000,1,1,5,\ufffe\u0001');
  assert.equal(none.shapes.length, 0);
  assert.equal(none.problems.length, 1);
  // Markup characters are still escaped, as before.
  const markup = draw.toSvg(draw.parseDrawing('t000,1,1,5,<script>&"').shapes);
  assert.ok(markup.includes('>&lt;script&gt;&amp;&quot;</text>'));
});

// ---------------------------------------------------------------- closed by decision 0004: src/pattern.ts and src/verify.ts

const fastest = (fn: () => unknown, runs = 3): number => {
  let best = Infinity;
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    fn();
    best = Math.min(best, performance.now() - start);
  }
  return best;
};

// Was open, closed by src/pattern.ts (decision 0004). The screen for nested quantifiers (the second UNSAFE_PATTERN) is itself a
// backtracking expression. For a "(" that is never closed it tries every split of what follows, so
// one "(" costs the square of the pattern length: "(" and 19,999 "*" took 330 ms, 40,000
// characters 1.3 s, 80,000 4.9 s. With many such "(" it is cubic: "\(?=" repeated to 2,000
// characters took 106 ms, to 4,000 790 ms and to 8,000 6.4 s, which puts 20,000 near two minutes.
// checkManifest inherits it, and a manifest comes from the site being checked.
// Fix: refuse a pattern over a small fixed length (256 characters is generous) before any
// expression runs on it, or replace the screen with one pass that tracks bracket depth.
test('fuzz: compilePattern answers in under 100 ms for a long pattern', () => {
  for (const pattern of [`(${'*'.repeat(19_999)}`, '\\(?='.repeat(1000)]) {
    const ms = fastest(() => within(2000, () => compilePattern(pattern)), 1);
    assert.ok(ms < 100, `${pattern.length} characters took ${ms.toFixed(0)} ms`);
  }
});

// Was open, closed by src/pattern.ts (decision 0004). The screen refused "(a+)+b" but lets through shapes that backtrack just as
// badly: a quantified group around another group, a counted group, and a run of unbounded
// quantifiers over the same character. verify() then runs them on a query value of up to 1,024
// characters. Measured: "((a+))+b" on 27 characters 1 s (and doubling per character); "(a+){6}b"
// and "a*a*a*a*a*a*b" on 61 characters 0.4 to 0.7 s, and over 10 s on 121.
// Fix: stop screening for known bad shapes. Accept only a small documented subset (single
// characters, classes and escapes with bounded repeats, alternation at the top level) and match it
// with a linear-time automaton, never handing a site's text to the backtracking engine; refuse
// everything else as bad_manifest.
test('fuzz: a pattern compilePattern accepts answers in under 100 ms on a 1,024-character value', () => {
  const value = `${'a'.repeat(1023)}!`;
  for (const pattern of ['((a+))+b', '(?:(?:a+))+b', '(a+){6}b', 'a*a*a*a*a*a*b']) {
    const compiled = compilePattern(pattern);
    if (compiled === null) continue; // refused is a fine answer
    const ms = fastest(() => within(1000, () => compiled.test(value)), 1);
    assert.ok(ms < 100, `${pattern} took ${ms.toFixed(0)} ms`);
  }
});

// Was open, closed in src/verify.ts (decision 0004). The canonical-text check was `url.startsWith(parsed.origin + parsed.pathname)`.
// The URL parser has already removed dot segments by then, so when a declared path ends in "/" a
// link that goes on with "." or ".." segments still starts with it and passes. The browser does
// land on the declared path, so no undeclared page is reached, but the link's text is not the
// address requested, which is what non_canonical_url exists to refuse. None of the manifests in
// test-vectors/ has a template ending in "/", so this needs a manifest of its own.
// Fix: compare the whole text before the first "?" or "#" for equality:
//   const end = url.search(/[?#]/);
//   if ((end < 0 ? url : url.slice(0, end)) !== parsed.origin + parsed.pathname) return failure('non_canonical_url');
// All 19 must-pass vectors still pass with that line (checked without changing verify.ts).
test('fuzz: verify refuses a path written with dot segments', () => {
  const keys = { keys: [{ kty: 'OKP', crv: 'Ed25519', x: TEST1.x }] };
  const manifest = signManifest(
    {
      version: '0.1',
      origin: 'https://fuzz.example',
      keys: 'https://fuzz.example/.well-known/http-message-signatures-directory',
      links: [
        { id: 'home', purpose: 'Open the home page', template: 'https://fuzz.example/', effect: 'none', redirects: false },
        { id: 'folder', purpose: 'Open a folder', template: 'https://fuzz.example/dir/{?q}', query: { q: { enum: ['a'] } }, effect: 'none', redirects: false },
      ],
      contact: 'https://fuzz.example/security',
    },
    test1PrivateKey(),
  );
  assert.equal(verify('https://fuzz.example/', manifest, keys).ok, true);
  assert.equal(verify('https://fuzz.example/dir/?q=a', manifest, keys).ok, true);
  for (const url of [
    'https://fuzz.example/.',
    'https://fuzz.example/sign-in/..',
    'https://fuzz.example/dir/.',
    'https://fuzz.example/dir/x/..',
    'https://fuzz.example/dir/%2e%2e/dir/',
    'https://fuzz.example/dir/x/../?q=a',
  ]) {
    assert.equal(verify(url, manifest, keys).reason, 'non_canonical_url', url);
  }
});
