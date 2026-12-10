/**
 * The seven fuzz targets. Each one is a generator of cases and a check that
 * throws a Failure naming a bucket: one bucket per distinct fault, so a
 * thousand hits on one bug read as one finding.
 */
import vm from 'node:vm';
import * as codec from '../src/codec.ts';
import { checkManifest } from '../src/manifest.ts';
import { verify, verifyText } from '../src/verify.ts';
import { verifyManifestSignature } from '../src/signature.ts';
import { TEST1 } from '../test/support/rfc8032.ts';
import type { Rng } from './prng.ts';
import { ADVERSARIAL, ALPHABETS, FIXTURE, FIXTURE_TEXT, GOOD_KEYS, GOOD_MANIFESTS, KIND_ALPHABETS, MUST_FAIL, MUST_PASS, POLLUTION, input, longRun, mutate, mutateOneChar, randomString, rows, type Kind } from './gen.ts';
import { SvgFault, checkSvg, dirtyCell, linkRefused, normalCell, pollutedPrototype, sameJson, type ManifestLike } from './oracle.ts';
import { FUZZ_MANIFEST, FUZZ_PASS, READERS, READER_NAMES, TEST_KEYS, URL_ALPHABET, ad, draw, encodeAll, labTable, play, type In } from './readers.ts';

export class Failure extends Error {
  bucket: string;
  constructor(bucket: string, detail: string) {
    super(detail);
    this.name = 'Failure';
    this.bucket = bucket;
  }
}

export interface Case {
  /** The function or sub-check this case exercises. */
  reader: string;
  args: unknown[];
}

export interface Target {
  name: string;
  about: string;
  /** The case for an index, or null when that index holds none. Pure in (r, index). */
  gen(r: Rng, index: number): Case | null;
  /** Throws a Failure when the property does not hold. `quick` shortens time limits, for shrinking. */
  check(c: Case, quick?: boolean): void;
  /** Counts worth printing: documented exceptions met, cases skipped and why. */
  stats: Record<string, number>;
  /** Extra lines for the report. */
  summary?(): string[];
}

// ---------------------------------------------------------------- shared helpers

class TimedOut extends Error {}
const script = new vm.Script('globalThis.__fuzzCall()');
const slot = globalThis as unknown as { __fuzzCall?: () => unknown };

/** Run fn, but give up after `ms`: V8 interrupts a loop or a regular expression that does not come back. */
export function guarded<T>(fn: () => T, ms: number): T {
  slot.__fuzzCall = fn;
  try {
    return script.runInThisContext({ timeout: ms }) as T;
  } catch (e) {
    if ((e as { code?: string } | null)?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw new TimedOut();
    throw e;
  }
}

/** Characters in every string a case hands over. Walks with its own stack: a case may be nested 100,000 deep. */
export function sizeOf(value: unknown): number {
  let n = 0;
  const todo: unknown[] = [value];
  while (todo.length > 0) {
    const v = todo.pop();
    if (typeof v === 'string') n += v.length;
    else if (Array.isArray(v)) for (const x of v) todo.push(x);
    else if (typeof v === 'object' && v !== null) for (const [k, x] of Object.entries(v)) { n += k.length; todo.push(x); }
  }
  return n;
}

/** A deep copy, or null for a value nested too deeply to copy. */
export function copyOf<T>(value: T): T | null {
  try {
    return structuredClone(value);
  } catch {
    return null;
  }
}

const bump = (stats: Record<string, number>, key: string): void => { stats[key] = (stats[key] ?? 0) + 1; };
const where = (e: unknown): string => /(?:src|lab\/public)\/[\w.-]+:\d+/.exec(e instanceof Error ? (e.stack ?? '') : '')?.[0] ?? 'unknown';
const say = (e: unknown): string => (e instanceof Error ? `${e.name}: ${e.message.split('\n')[0]?.slice(0, 160)}` : String(e));

/** The first SWEEP cases of a reader-driven target: every hand-written hostile string through every reader. */
function sweep(index: number, readers: string[], strings: string[]): { reader: string; forced: string } | null {
  if (index >= readers.length * strings.length) return null;
  return { reader: readers[index % readers.length] as string, forced: strings[Math.floor(index / readers.length)] as string };
}
const forcedFirst = (forced: string, rest: In): In => {
  let used = false;
  return (kind) => { if (used) return rest(kind); used = true; return forced; };
};

const ANY_READERS = READER_NAMES.filter((n) => !READERS[n]?.timedOnly);

// ---------------------------------------------------------------- 1. never throws

const rep = (chunk: string, n: number): string => chunk.repeat(n);
/** Hostile strings at full size: about half a million characters each. Built on first use. */
const HUGE: (() => string)[] = [
  ...['a', '%', '|', '\n', '\r', '&', '+', '(', ')', '*', '[', '{', '<', ';', '!', '_', ',', ' ', '\\', '-', '0', '\u0000', '\ud800', '\u202e', '\u{e0041}'].map((ch) => () => rep(ch, 500_000)),
  () => rep('%25', 170_000), () => rep('a|', 250_000), () => rep('a\n', 250_000), () => rep('a;', 250_000), () => rep('a!', 250_000), () => rep('&n=1', 125_000), () => rep('\\|', 250_000),
  () => `#d=${rep('%7C', 170_000)}&n=1`, () => `#c=${rep('a_;', 170_000)}`, () => rep('s1:;', 150_000), () => `s9:${rep('c4_', 170_000)}c4`, () => `s9:${rep('r-16,', 100_000)}`,
  () => rep('b000;', 100_000), () => `t000,1,1,5,${rep('<', 500_000)}`, () => `k000,${rep('1,', 250_000)}1`, () => `m,128,128,000,${rep('0', 500_000)}`,
  () => `${rep('[', 250_000)}${rep(']', 250_000)}`, () => `${rep('{"a":', 100_000)}1${rep('}', 100_000)}`, () => `{"keys":[${rep('{},', 150_000)}{}]}`,
  () => rep('https://example.com ', 25_000), () => `https://example.com/${rep('*', 500_000)} x`, () => `https://example.com/add{?${rep('a,', 250_000)}a}`, () => `(${rep('a', 500_000)}`,
];

const neverThrows: Target = {
  name: 'never-throws',
  about: 'every exported reader returns a result for any input: no exception, no call that fails to come back',
  stats: {},
  gen(r, index) {
    const fixed = sweep(index, ANY_READERS, ADVERSARIAL);
    const normal: In = (kind) => input(r, kind, 4096);
    if (fixed) return { reader: fixed.reader, args: (READERS[fixed.reader] as (typeof READERS)[string]).gen(r, forcedFirst(fixed.forced, normal)) };
    const hugeIndex = index - ANY_READERS.length * ADVERSARIAL.length;
    if (hugeIndex < ANY_READERS.length * HUGE.length) {
      const reader = ANY_READERS[hugeIndex % ANY_READERS.length] as string;
      const text = (HUGE[Math.floor(hugeIndex / ANY_READERS.length)] as () => string)();
      return { reader, args: (READERS[reader] as (typeof READERS)[string]).gen(r, forcedFirst(text, normal)) };
    }
    const reader = r.pick(ANY_READERS);
    return { reader, args: (READERS[reader] as (typeof READERS)[string]).gen(r, normal) };
  },
  check(c, quick) {
    const reader = READERS[c.reader] as (typeof READERS)[string];
    const limit = quick ? 150 : 500;
    let result: unknown;
    try {
      result = guarded(() => reader.call(...c.args), limit);
    } catch (e) {
      if (e instanceof TimedOut) throw new Failure(`no-result:${c.reader}`, `did not come back within ${limit} ms (${sizeOf(c.args)} characters in)`);
      if (reader.allows?.(e)) { bump(this.stats, `documented: ${c.reader} throws a TypeError for a value with no canonical form`); return; }
      throw new Failure(`throws:${c.reader}:${e instanceof Error ? e.name : typeof e}@${where(e)}`, say(e));
    }
    if (result === undefined) throw new Failure(`no-result:${c.reader}`, 'returned undefined');
  },
};

// ---------------------------------------------------------------- 2. bounded time

export const TIME_LIMIT_MS = 100;
export const TIME_INPUT_MAX = 20_000;
const slowest = new Map<string, { ms: number; size: number; c: Case }>();

function timeOnce(c: Case, capMs: number): number {
  const reader = READERS[c.reader] as (typeof READERS)[string];
  let ms = 0;
  try {
    guarded(() => { const t = performance.now(); try { reader.call(...c.args); } catch { /* target 1 owns exceptions */ } ms = performance.now() - t; }, capMs);
  } catch (e) {
    if (e instanceof TimedOut) return Infinity;
    throw e;
  }
  return ms;
}

/** Cut the longest string in a case to n characters (or, for a negative n, by that many): the probe for how time grows with length. */
function resized(c: Case, n: number): Case {
  let best: { holder: unknown[] | Record<string, unknown>; key: string | number; len: number } | null = null;
  const args = copyOf(c.args);
  if (args === null) return c;
  const walk = (holder: unknown[] | Record<string, unknown>): void => {
    for (const [key, v] of Array.isArray(holder) ? holder.entries() : Object.entries(holder)) {
      if (typeof v === 'string') { if (!best || v.length > best.len) best = { holder, key, len: v.length }; } else if (typeof v === 'object' && v !== null) walk(v as unknown[] | Record<string, unknown>);
    }
  };
  walk(args);
  const b = best as { holder: Record<string, unknown>; key: string | number; len: number } | null;
  if (b) b.holder[b.key] = (b.holder[b.key] as string).slice(0, n < 0 ? Math.max(0, b.len + n) : n);
  return { reader: c.reader, args };
}

/** Time at a quarter, half and full length, and the exponent the last doubling implies. */
export function growth(c: Case): string {
  const full = sizeOf(c.args);
  const at = [full / 4, full / 2, full].map((n) => {
    const cut = resized(c, Math.max(1, Math.round(n)));
    const first = timeOnce(cut, 1500);
    return first > 300 ? first : Math.min(first, timeOnce(cut, 1500));
  });
  const [, half = 0, whole = 0] = at;
  const power = half > 0.05 && Number.isFinite(whole) ? ` (time x${(whole / half).toFixed(1)} when the length doubles, about n^${Math.log2(whole / half).toFixed(1)})` : '';
  return `${at.map((ms, i) => `${Math.round(full / [4, 2, 1][i]!)} chars: ${Number.isFinite(ms) ? `${ms.toFixed(1)} ms` : 'over 1.5 s'}`).join(', ')}${power}`;
}

const boundedTime: Target = {
  name: 'bounded-time',
  about: `no input of up to ${TIME_INPUT_MAX.toLocaleString('en-US')} characters takes any reader more than ${TIME_LIMIT_MS} ms`,
  stats: {},
  gen(r, index) {
    const cap = (text: string): string => text.slice(0, TIME_INPUT_MAX);
    const long: In = (kind) => {
      const roll = r.next();
      if (roll < 0.45) return cap(longRun(r, [...KIND_ALPHABETS[kind], 'ascii'], TIME_INPUT_MAX));
      if (roll < 0.6) return cap(mutate(r, r.pick(ADVERSARIAL), kind));
      return input(r, kind, TIME_INPUT_MAX);
    };
    const fixed = sweep(index, READER_NAMES, ADVERSARIAL);
    const reader = fixed ? fixed.reader : r.pick(READER_NAMES);
    const args = (READERS[reader] as (typeof READERS)[string]).gen(r, fixed ? forcedFirst(cap(fixed.forced), long) : long);
    // The bound is on the whole input, fixtures included: trim the longest string to fit, or leave the case out.
    const over = sizeOf(args) - TIME_INPUT_MAX;
    const fitted = over > 0 ? resized({ reader, args }, -over) : { reader, args };
    return sizeOf(fitted.args) > TIME_INPUT_MAX ? null : fitted;
  },
  check(c, quick) {
    let ms = timeOnce(c, quick ? 300 : 1500);
    // One slow reading can be the collector or a cold start; only a repeatable one counts.
    if (ms > TIME_LIMIT_MS && Number.isFinite(ms)) ms = Math.min(ms, timeOnce(c, 1500), timeOnce(c, 1500));
    const size = sizeOf(c.args);
    const top = slowest.get(c.reader);
    if (!quick && (!top || ms > top.ms)) slowest.set(c.reader, { ms, size, c });
    if (ms > TIME_LIMIT_MS) throw new Failure(`slow:${c.reader}`, `${Number.isFinite(ms) ? `${ms.toFixed(0)} ms` : 'over 1,500 ms'} for ${size} characters`);
  },
  summary() {
    const ranked = [...slowest].sort((a, b) => b[1].ms - a[1].ms);
    const lines = [`slowest call per reader, top 5 of ${ranked.length}:`];
    for (const [reader, s] of ranked.slice(0, 5)) lines.push(`  ${reader}: ${Number.isFinite(s.ms) ? `${s.ms.toFixed(1)} ms` : 'over 1,500 ms'} at ${s.size} characters. Growth: ${growth(s.c)}`);
    return lines;
  },
};

// ---------------------------------------------------------------- 3. round trip

const PCT_CHARSET = /^(?:[A-Za-z0-9\-._~!$'*,;:@/=?]|%[0-9A-F]{2})*$/;
const COMPACT_CHARSET = /^(?:[A-Za-z0-9\-.~$'*,:@/=?_;!]|%[0-9A-F]{2})*$/;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const roundTrip: Target = {
  name: 'round-trip',
  about: 'rows written by encodeRows, encodeCompactRows or buildLink come back the same from the matching reader',
  stats: {},
  gen(r) {
    const mode = r.pick(['percent', 'percent', 'compact', 'link']);
    return { reader: mode, args: [rows(r, true), { columns: r.chance(0.5), ...(r.chance(0.35) ? { repair: false } : {}) }] };
  },
  check(c) {
    const [table, o] = c.args as [string[][], { columns: boolean; repair?: boolean }];
    const mode = c.reader;
    const fail = (what: string, detail: string): never => { throw new Failure(`${mode}:${what}`, detail); };

    // What the writer rules (ENCODING.md 4.1) turn each cell into, worked out apart from the writer.
    const normal = table.map((row) => row.map(normalCell));
    const expected = normal.map((row) => row.map((x) => x.text));
    // A line with nothing on it is not a row (ENCODING.md 5.1): a row of no cells, or of one empty cell, is skipped.
    const kept = expected.filter((row) => !(row.length === 0 || (row.length === 1 && row[0] === '')));
    const blank = expected.length - kept.length;
    if (blank > 0) bump(this.stats, 'documented: a row with nothing in it is a blank line and is skipped');

    const reported = codec.rowsToText(table).problems.map((p) => `${p.row}/${p.cell}/${p.code}`);
    const wanted = normal.flatMap((row, ri) => row.flatMap((x, ci) => x.codes.map((code) => `${ri}/${ci}/${code}`)));
    if (!same(reported, wanted)) fail('writer-report', `the writer reported ${JSON.stringify(reported.slice(0, 6))}, the rules say ${JSON.stringify(wanted.slice(0, 6))}`);

    const width = kept[0]?.length ?? 0;
    const opts: codec.DecodeOptions = {};
    const known = o.columns && width >= 1 && kept.every((row) => row.length === width);
    if (known) opts.columns = width;
    if (o.repair === false) opts.repair = false;

    let res: codec.DecodeResult;
    if (mode === 'percent') {
      const value = codec.encodeRows(table);
      if (!PCT_CHARSET.test(value)) fail('writer-charset', `encodeRows wrote a character outside the canonical set: ${JSON.stringify(value.slice(0, 80))}`);
      res = codec.decodePayload(value, opts);
    } else if (mode === 'compact') {
      const value = codec.encodeCompactRows(table);
      if (!COMPACT_CHARSET.test(value)) fail('writer-charset', `encodeCompactRows wrote a character outside the compact set: ${JSON.stringify(value.slice(0, 80))}`);
      res = codec.decodeCompactPayload(value, opts);
    } else {
      const link = codec.buildLink('https://example.com/add?k=a', table);
      const fragment = link.slice(link.indexOf('#'));
      if (new URL(link).hash !== fragment) fail('url-parser-rewrote', 'the URL parser changed the fragment buildLink wrote');
      const found = codec.extractLinks(`See [Save these rows](${link}) and then ${link} or <${link}>.`, 'https://example.com');
      if (found.length !== 3 || found.some((f) => f.url !== link)) fail('extract', `extractLinks did not hand back the link whole from markdown, bare and angle forms: got ${JSON.stringify(found.map((f) => f.url.length))} of ${link.length}`);
      res = codec.decodeFragment(fragment, { ...opts, expectCount: true });
      if (res.declaredCount !== table.length) fail('count', `the end marker reads ${res.declaredCount}, the link was built from ${table.length} rows`);
      if (same(res.rows, kept) && res.complete !== (blank === 0)) fail('complete', `complete is ${res.complete} with ${blank} blank rows`);
    }
    if (!res.ok) fail('not-ok', `the reader refused its own writer's output: ${res.problems.map((p) => p.code).join(',')}`);

    const repairs = res.repairs.map((x) => x.code);
    if (same(res.rows, kept)) {
      if (repairs.length > 0) fail('spurious-repair', `rows came back right but the reader reported ${repairs.join(',')}`);
      // suspect_underscores (ENCODING.md 7) is a warning the reader cannot settle: canonical rows with
      // underscores and no space anywhere look exactly like spaces written as "%5F".
      const noSpace = kept.every((row) => row.every((cell) => !cell.includes(' ')));
      if (noSpace && res.problems.some((p) => p.code === 'suspect_underscores')) bump(this.stats, 'documented: suspect_underscores on rows with underscores and no space');
      const problems = res.problems.map((p) => p.code).filter((code) => !(code === 'empty_payload' && kept.length === 0) && !(code === 'count_mismatch' && blank > 0) && !(code === 'suspect_underscores' && noSpace));
      if (problems.length > 0) fail('spurious-problem', `rows came back right but the reader reported ${problems.join(',')}`);
      bump(this.stats, 'exact');
      return;
    }

    const detail = `wrote ${JSON.stringify(kept).slice(0, 160)}, read ${JSON.stringify(res.rows).slice(0, 160)}${repairs.length ? `, repairs ${repairs.join(',')}` : ''}`;
    if (o.repair === false) fail('wrong-rows-repair-off', detail);
    if (repairs.length === 0) fail('wrong-rows-silent', detail);
    // With repairs on, two documented repairs (ENCODING.md 5.2) cannot tell a canonical payload from the
    // mistake they fix. Each must be reported, and may only fire on the one shape that is truly ambiguous.
    const oneCell = kept.length === 1 && kept[0]?.length === 1 && /%(7C|0A)/i.test(kept[0][0] ?? '');
    const emptyEnds = kept.some((row) => row.length >= 3 && row[0] === '' && row[row.length - 1] === '');
    // (Once the one cell is decoded a second time, what it reveals can set off further repairs.)
    if (repairs[0] === 'double_encoded' && oneCell) return bump(this.stats, 'documented: double_encoded on a single cell holding the text %7C or %0A');
    if (same(repairs, ['markdown_table_row']) && emptyEnds) return bump(this.stats, 'documented: markdown_table_row on a row whose first and last cells are both empty');
    // escaped_slash reads "\\/" as "/": a cell that truly holds a backslash before a slash comes back without it.
    const unslashed = kept.map((row) => row.map((cell) => cell.replaceAll('\\/', '/')));
    if (repairs.includes('escaped_slash') && same(res.rows, unslashed)) return bump(this.stats, 'documented: escaped_slash on a cell holding a backslash before a slash');
    // Both at once: the row with empty ends is read as a markdown row, and one of its cells holds "\/".
    const slashed = kept.some((row) => row.some((cell) => cell.includes('\\/')));
    if (same(repairs, ['markdown_table_row', 'escaped_slash']) && emptyEnds && slashed) return bump(this.stats, 'documented: markdown_table_row and escaped_slash together');
    fail(`wrong-rows:${repairs.join('+')}${known ? ':columns-known' : ''}`, detail);
  },
};

// ---------------------------------------------------------------- 4. caps hold

const DRAW_ARGS: Record<string, (n: number) => boolean> = {
  b: (n) => n === 0, r: (n) => n === 4, c: (n) => n === 3, e: (n) => n === 4 || n === 5, s: (n) => n === 4 || n === 5,
  p: (n) => n >= 6 && n % 2 === 0, k: (n) => n >= 6 && n % 2 === 0, l: (n) => n >= 5 && n % 2 === 1, u: (n) => n >= 5 && n % 2 === 1,
  t: (n) => n === 3, v: (n) => n === 1, j: (n) => n === 5,
};
const HEX_COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/;

const CAP_CHECKS: Record<string, { gen(r: Rng): unknown[]; check(args: unknown[], fail: (what: string, detail: string) => never): void }> = {
  draw: {
    gen: (r) => [input(r, 'draw', r.chance(0.2) ? 60_000 : 4096)],
    check([code], fail) {
      const d = draw.parseDrawing(code as string);
      if (d.shapes.length > draw.MAX_SHAPES) fail('shapes', `${d.shapes.length} shapes, the cap is ${draw.MAX_SHAPES}`);
      let cells = 0;
      for (const s of d.shapes) {
        if (!(s.opacity > 0 && s.opacity <= 1) || !Number.isInteger(s.blur) || s.blur < 0 || s.blur > 9) fail('opacity-or-blur', `opacity ${s.opacity}, blur ${s.blur}`);
        if (s.kind === 'm') {
          const w = s.w ?? NaN; const h = s.h ?? NaN;
          if (!(w >= 1 && w <= 128 && h >= 1 && h <= 128) || s.idx?.length !== w * h) fail('grid-size', `a ${w} x ${h} grid holding ${s.idx?.length} cells`);
          if (!s.palette || s.palette.length < 1 || s.palette.length > 62 || !s.palette.every((p) => HEX_COLOUR.test(p))) fail('palette', `a palette of ${s.palette?.length}`);
          if (s.idx?.some((k) => !Number.isInteger(k) || k < 0 || k >= (s.palette?.length ?? 0))) fail('palette-index', 'a cell picks a colour outside the palette');
          cells += w * h;
          continue;
        }
        if (!HEX_COLOUR.test(s.color) || (s.color2 !== undefined && !HEX_COLOUR.test(s.color2))) fail('colour', `colour ${s.color} ${s.color2 ?? ''}`);
        const count = DRAW_ARGS[s.kind];
        if (!count || !s.nums || !count(s.nums.length)) fail('shape-arguments', `"${s.kind}" with ${s.nums?.length} numbers`);
        if (s.nums?.some((n) => !Number.isFinite(n) || Math.abs(n) > 999.99)) fail('number-range', `a number outside -999.99 to 999.99 in "${s.kind}"`);
        if (s.kind === 't' && (typeof s.text !== 'string' || s.text.length < 1 || s.text.length > 80)) fail('text-length', `text of ${s.text?.length} characters, the cap is 80`);
      }
      if (cells > draw.MAX_CELLS || cells !== d.cells) fail('grid-cells', `${cells} grid cells (reported ${d.cells}), the cap is ${draw.MAX_CELLS}`);
      if (Object.getPrototypeOf(d.finish) !== Object.prototype || Object.entries(d.finish).some(([k, v]) => !'bgv'.includes(k) || k.length !== 1 || !(v >= 1 && v <= 9))) fail('finish', JSON.stringify(d.finish));
    },
  },
  music: {
    gen: (r) => [input(r, 'music', r.chance(0.2) ? 60_000 : 4096)],
    check([code], fail) {
      const m = play.parseMusic(code as string);
      let voices = 0;
      for (const t of m.tracks) {
        if (!['sine', 'triangle', 'square', 'sawtooth', 'drums'].includes(t.wave) || !(t.volume > 0 && t.volume <= 1)) fail('track', `wave ${t.wave}, volume ${t.volume}`);
        for (const n of t.notes) {
          if (n.pitches.length < 1 || n.pitches.length > play.MAX_CHORD) fail('chord', `a chord of ${n.pitches.length}, the cap is ${play.MAX_CHORD}`);
          if (!(n.beats >= 0.25 && n.beats <= 16) || !(n.beat >= 0)) fail('note-length', `a note of ${n.beats} beats at beat ${n.beat}`);
          if (n.pitches.some((p) => (typeof p === 'number' ? !(p > 20 && p < 8000) : !['k', 'n', 'h'].includes(p)))) fail('pitch', JSON.stringify(n.pitches));
          voices += n.pitches.length;
        }
      }
      if (voices > play.MAX_NOTES || m.notes > play.MAX_NOTES) fail('notes', `${voices} voices (reported ${m.notes}), the cap is ${play.MAX_NOTES}`);
      if (!(m.seconds >= 0 && m.seconds <= play.MAX_SECONDS)) fail('seconds', `${m.seconds} s, the cap is ${play.MAX_SECONDS}`);
      if (!(m.bpm >= 40 && m.bpm <= 240)) fail('tempo', `${m.bpm} beats per minute`);
    },
  },
  queryValue: {
    // The "any" field's pattern allows every value, so only the length cap can refuse one.
    gen: (r) => [randomString(r, [r.pick(['letters', 'ascii', 'unicode', 'whitespace'])], 64).toWellFormed().repeat(1 + r.int(40)).slice(0, r.pick([0, 1, 1000, 1023, 1024, 1025, 1026, 2048, 5000]))],
    check([value], fail) {
      const v = (value as string).toWellFormed();
      const res = verify(`https://fuzz.example/dir/?any=${encodeAll(v)}`, FUZZ_MANIFEST, TEST_KEYS);
      if (res.ok && v.length > 1024) fail('query-value-length', `a query value of ${v.length} characters matched; the cap is 1,024`);
      if (!res.ok && v.length <= 1024) fail('query-value-refused', `a query value of ${v.length} characters was refused: ${res.reason}`);
    },
  },
  payloadBytes: {
    gen: (r) => [randomString(r, [r.pick(['letters', 'unicode'])], 24).toWellFormed().replace(/[\p{Cc}]/gu, '').repeat(1 + r.int(8)).slice(0, r.pick([0, 1, 20, 31, 32, 33, 62, 63, 64, 65, 66, 200]))],
    check([text], fail) {
      const t = (text as string).toWellFormed();
      const bytes = new TextEncoder().encode(t).length;
      const res = verify(`https://fuzz.example/dir/#d=${encodeAll(t)}`, FUZZ_MANIFEST, TEST_KEYS);
      if (res.ok && (bytes > 64 || res.payloadBytes !== bytes)) fail('payload-bytes', `a payload of ${bytes} bytes matched as ${res.payloadBytes}; max_bytes is 64`);
      if (!res.ok && bytes <= 64) fail('payload-refused', `a payload of ${bytes} bytes was refused: ${res.reason}`);
    },
  },
  decoded: {
    gen: (r) => {
      const o: Record<string, unknown> = {};
      if (r.chance(0.6)) o.columns = 1 + r.int(6);
      if (r.chance(0.3)) o.repair = false;
      if (r.chance(0.3)) o.expectCount = true;
      return [r.chance(0.5) ? input(r, 'fragment') : `#${r.pick(['d', 'c'])}=${input(r, r.chance(0.5) ? 'payload' : 'compact')}${r.chance(0.5) ? `&n=${r.pick(ALPHABETS.numbers ?? ['1'])}` : ''}`, o];
    },
    check([fragment, o], fail) {
      const opts = o as codec.DecodeOptions;
      const res = codec.decodeFragment(fragment as string, opts);
      const n = res.declaredCount;
      if (n !== null && !(Number.isInteger(n) && n >= 0 && n <= 999_999)) fail('declared-count', `declaredCount is ${n}`);
      if (res.complete === true && n !== res.rows.length) fail('complete', `complete with ${res.rows.length} rows and a count of ${n}`);
      if (res.status.length !== res.rows.length) fail('status', `${res.status.length} statuses for ${res.rows.length} rows`);
      if (!res.ok && res.rows.length > 0) fail('rows-after-fatal', 'a fatal problem still handed back rows');
      if (opts.repair === false && res.repairs.length > 0) fail('repair-off', `repairs are off and the reader reported ${res.repairs.map((x) => x.code).join(',')}`);
      const escaped = res.repairs.some((x) => x.code === 'escaped_pipe');
      const compact = (fragment as string).replace(/^#/, '').startsWith('c=');
      res.rows.forEach((row, i) => {
        const c = opts.columns;
        if (c !== undefined && res.status[i] !== (row.length < c ? 'short' : row.length > c ? 'long' : 'ok')) fail('status', `row of ${row.length} cells is "${res.status[i]}" against ${c} columns`);
        for (const cell of row) {
          if (typeof cell !== 'string' || dirtyCell(cell)) fail(`cell-holds-control:${compact ? 'compact' : 'percent'}`, `a cell came back holding a control character, a line break or loose space: ${JSON.stringify(cell).slice(0, 60)}`);
          if (cell.includes('|') && !escaped && !compact) fail('cell-holds-pipe', `a cell holds a pipe with no escaped_pipe repair: ${JSON.stringify(cell).slice(0, 60)}`);
        }
      });
    },
  },
  makeTable: {
    gen: (r) => READERS.makeTable!.gen(r, (kind) => input(r, kind, 32)),
    check([o], fail) {
      const t = labTable.makeTable(o as Record<string, unknown>);
      if (t.rows.length < 1 || t.rows.length > 5000 || t.header.length < 1 || t.header.length > labTable.COLUMNS.length) fail('table-size', `${t.rows.length} rows by ${t.header.length} columns`);
      if (t.rows.some((row) => row.length !== t.header.length)) fail('table-shape', 'a row is not as wide as the header');
    },
  },
  readText: {
    gen: (r) => [input(r, 'payload', 8192), r.pick([0, 1, 60, 200, 2000])],
    check([raw, max], fail) {
      const out = ad.readText(raw, max as number);
      if (out.length > (max as number)) fail('copy-length', `${out.length} characters, the cap is ${max}`);
    },
  },
  manifest: {
    gen: (r) => READERS.checkManifest!.gen(r, (kind) => input(r, kind, 2048)),
    check([value], fail) {
      if (!checkManifest(value).ok) return;
      const m = value as { links: { id: string; purpose: string; query?: Record<string, unknown>; payload?: { max_bytes: number; param: string } }[] };
      for (const link of m.links) {
        if ([...link.purpose].length > 200 || /[\p{Cc}\p{Cf}]/u.test(link.purpose)) fail('purpose', `a purpose of ${[...link.purpose].length} characters passed`);
        if (link.id.length > 64 || Object.keys(link.query ?? {}).some((k) => k.length > 64) || (link.payload && link.payload.param.length > 64)) fail('name-length', 'an id or field name over 64 characters passed');
        if (link.payload && !(Number.isSafeInteger(link.payload.max_bytes) && link.payload.max_bytes >= 1)) fail('max-bytes', `max_bytes ${link.payload.max_bytes} passed`);
      }
    },
  },
};
const CAP_NAMES = Object.keys(CAP_CHECKS);

const capsHold: Target = {
  name: 'caps-hold',
  about: 'declared limits (shapes, grid cells, text, notes, chord size, seconds, query value length, payload bytes, rows) are never exceeded, and what a reader hands back is within its own rules',
  stats: {},
  gen(r) {
    const reader = r.pick(CAP_NAMES);
    return { reader, args: (CAP_CHECKS[reader] as (typeof CAP_CHECKS)[string]).gen(r) };
  },
  check(c) {
    (CAP_CHECKS[c.reader] as (typeof CAP_CHECKS)[string]).check(c.args, (what, detail) => { throw new Failure(`${c.reader}:${what}`, detail); });
  },
};

// ---------------------------------------------------------------- 5. no injection in output

const noInjection: Target = {
  name: 'no-injection',
  about: 'the SVG that toSvg and rollSvg write holds only the elements and attributes the lab means to write, numbers and colours in attributes, and escaped text',
  stats: {},
  gen(r, index) {
    const hostile = ADVERSARIAL[index];
    // A browser hands a page well-formed text (location.hash is ASCII; decodeURIComponent never yields half a pair).
    const text = (kind: Kind): string => (hostile ?? input(r, kind, r.chance(0.1) ? 30_000 : 2048)).toWellFormed();
    if (hostile === undefined && r.chance(0.25)) return { reader: 'rollSvg', args: [text('music')] };
    if (hostile !== undefined || r.chance(0.5)) return { reader: 'toSvg', args: [text('draw')] };
    // Text shapes carrying markup, the one place a drawing code puts words into the picture.
    const words = (): string => (r.chance(0.5) ? r.pick(['<script>alert(1)</script>', '"onload="alert(1)', '</text><svg onload=alert(1)>', 'javascript:alert(1)', '&lt;b&gt;', "'><img src=x onerror=alert(1)>", ']]>', '&#x3C;script&#x3E;', '<!--', '\u0001\u0008', '\ufffe', `${'x'.repeat(79)}\u{1f600}`]) : input(r, 'text', 120)).toWellFormed();
    const shapes = Array.from({ length: 1 + r.int(4) }, () => `t${r.pick(['000', 'fff', 'a1B2c3'])}${r.pick(['', '/5', '~3', '/9~9'])},${r.int(100)},${r.int(100)},${1 + r.int(20)},${words()}`);
    return { reader: 'toSvg', args: [shapes.join(';')] };
  },
  check(c) {
    // Checked here as well as in gen, so a shrunk case cannot become half a surrogate pair of its own making.
    const code = (c.args[0] as string).toWellFormed();
    let svg: string;
    let wantTexts: string[] = [];
    if (c.reader === 'toSvg') {
      const d = draw.parseDrawing(code);
      svg = draw.toSvg(d.shapes, 600, d.finish);
      wantTexts = d.shapes.filter((s) => s.kind === 't').map((s) => s.text ?? '');
    } else svg = play.rollSvg(play.parseMusic(code));
    if (/<script|<\/?[a-z]+:|<!|<\?/i.test(svg)) throw new Failure(`${c.reader}:markup`, 'the output holds a script tag, a namespaced tag, a comment, a doctype or a processing instruction');
    let texts: string[];
    try {
      texts = checkSvg(svg).texts;
    } catch (e) {
      if (!(e instanceof SvgFault)) throw e;
      throw new Failure(`${c.reader}:${e.kind}`, e.message);
    }
    if (!same(texts, wantTexts)) throw new Failure(`${c.reader}:text-changed`, `the text in the picture is not the text that was parsed: ${JSON.stringify(texts).slice(0, 80)} against ${JSON.stringify(wantTexts).slice(0, 80)}`);
  },
};

// ---------------------------------------------------------------- 6. no prototype pollution

const noPollution: Target = {
  name: 'no-pollution',
  about: 'Object.prototype, Array.prototype, Function.prototype and String.prototype are unchanged after any call',
  stats: {},
  gen(r, index) {
    const fixed = sweep(index, ANY_READERS, ADVERSARIAL);
    const base: In = (kind) => input(r, kind, 1024);
    // Put a prototype-reaching name where a key, a field name or a cell would sit.
    const tainted: In = (kind) => {
      const text = base(kind);
      if (r.chance(0.25)) return text;
      const name = r.pick(POLLUTION);
      const at = r.int(text.length + 1);
      const wrap = r.pick(['', '=', '|', ';', ',', '&', '"', '.', '[', ':', '{?']);
      return r.chance(0.3) ? `${name}${wrap}${text}` : `${text.slice(0, at)}${wrap}${name}${r.pick(['', '=', ':', '":{"polluted":true}', '.polluted=1', '[polluted]'])}${text.slice(at)}`;
    };
    const reader = fixed ? fixed.reader : r.pick(ANY_READERS);
    return { reader, args: (READERS[reader] as (typeof READERS)[string]).gen(r, fixed ? forcedFirst(fixed.forced, tainted) : tainted) };
  },
  check(c, quick) {
    try {
      guarded(() => (READERS[c.reader] as (typeof READERS)[string]).call(...c.args), quick ? 150 : 500);
    } catch { /* targets 1 and 2 own exceptions and time */ }
    const changed = pollutedPrototype();
    if (changed) throw new Failure(`polluted:${c.reader}`, `${changed} was changed`);
  },
};

// ---------------------------------------------------------------- 7. verification is strict

const manifestOf = (ref: string): unknown => (ref === 'fuzz' ? FUZZ_MANIFEST : FIXTURE[ref]);
const keysOf = (ref: string): unknown => (ref === 'fuzz' ? TEST_KEYS : FIXTURE[ref]);
const textOf = (ref: string): string => (ref === 'fuzz' ? JSON.stringify(FUZZ_MANIFEST, null, 2) : (FIXTURE_TEXT[ref] as string));
const passingUrl = (r: Rng, ref: string): string => (ref === 'fuzz' ? r.pick(FUZZ_PASS) : r.pick(MUST_PASS.filter((c) => c.manifest === ref)).url);
const GOOD = [...GOOD_MANIFESTS, 'fuzz'];
const B64 = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.=+/ '];
const JSON_CHARS = [...'{}[]":,\\ \n0123456789.-+eEabcdefghijklmnopqrstuvwxyz_/?=#%&*()^$|<>'];

const strictVerify: Target = {
  name: 'strict-verify',
  about: 'a link, manifest, signature or key changed by one character passes verify() only if the result is still what the signed manifest declares',
  stats: {},
  gen(r) {
    const roll = r.next();
    if (roll < 0.55) {
      // A link from the vectors (passing or failing) or from the fuzzer's own manifest, one edit away.
      const from = r.next();
      let manifest: string; let keys: string; let url: string;
      if (from < 0.4) { const c = r.pick(MUST_PASS); manifest = c.manifest; keys = c.keys; url = c.url; }
      else if (from < 0.7) { const c = r.pick(MUST_FAIL); manifest = c.manifest; keys = c.keys; url = c.url; }
      else { manifest = 'fuzz'; keys = 'fuzz'; url = r.pick(FUZZ_PASS); }
      const roll2 = r.next();
      if (roll2 < 0.75) url = mutateOneChar(r, url, URL_ALPHABET);
      else if (roll2 < 0.9) url = mutateOneChar(r, mutateOneChar(r, url, URL_ALPHABET), URL_ALPHABET);
      else url = mutate(r, url, 'url', 1);
      return { reader: 'link', args: [manifest, keys, url] };
    }
    const ref = r.pick(GOOD);
    if (roll < 0.75) return { reader: 'manifest', args: [ref, mutateOneChar(r, textOf(ref), JSON_CHARS), passingUrl(r, ref)] };
    const signature = (manifestOf(ref) as { signature: string }).signature;
    if (roll < 0.93) {
      const other = (manifestOf(r.pick(GOOD.filter((g) => g !== ref))) as { signature: string }).signature;
      const changed = r.chance(0.8) ? mutateOneChar(r, signature, B64) : r.pick([other, `${signature.split('..')[0]}..${other.split('..')[1]}`, `${signature.split('..')[0]}..${'A'.repeat(86)}`, signature.replace('..', '.'), `${signature}.`, signature.toLowerCase()]);
      return { reader: 'signature', args: [ref, changed, passingUrl(r, ref)] };
    }
    return { reader: 'key', args: [ref, mutateOneChar(r, TEST1.x, B64), passingUrl(r, ref)] };
  },
  check(c) {
    const fail = (what: string, detail: string): never => { throw new Failure(`${c.reader}:${what}`, detail); };
    if (c.reader === 'link') {
      const [mRef, kRef, url] = c.args as [string, string, string];
      const manifest = manifestOf(mRef);
      // A manifest from the vectors is checked as the text a site serves, which is how a fetched one
      // must be checked: the same name twice in its JSON is refused there and nowhere else.
      const res = mRef === 'fuzz' ? verify(url, manifest, keysOf(kRef)) : verifyText(url, textOf(mRef), kRef === 'fuzz' ? JSON.stringify(TEST_KEYS) : (FIXTURE_TEXT[kRef] as string));
      // Only a manifest and key set that some must-pass case uses can ever lead to a pass.
      const trusted = GOOD.includes(mRef) && (kRef === 'fuzz' || GOOD_KEYS.includes(kRef));
      const refused = trusted ? linkRefused(url, manifest as ManifestLike) : 'manifest';
      if (res.ok && refused !== null) fail(`accepted-undeclared-${refused}`, `verify() passed a link whose ${refused} is not what the manifest declares`);
      if (!res.ok && refused === null) fail(`refused-declared:${res.reason}`, `verify() refused a link the manifest declares: ${res.reason}`);
      return;
    }
    const [ref, changed, url] = c.args as [string, string, string];
    const good = manifestOf(ref) as Record<string, unknown>;
    const keys = keysOf(ref === 'fuzz' ? 'fuzz' : (GOOD_KEYS[0] as string));
    if (c.reader === 'manifest') {
      let parsed: unknown;
      try { parsed = JSON.parse(changed); } catch { return bump(this.stats, 'edit left the manifest unparseable (nothing to check)'); }
      const unchanged = sameJson(parsed, good);
      const res = verify(url, parsed, keys);
      if (res.ok && !unchanged) fail('edited-manifest-passes', 'a manifest edited after signing still passed');
      if (!res.ok && unchanged) fail('same-manifest-refused', `an edit that changes no value made verify() fail: ${res.reason}`);
      return bump(this.stats, unchanged ? 'edit changed no value (must still pass)' : 'edit changed a value (must fail)');
    }
    if (c.reader === 'signature') {
      if (changed === good.signature) return bump(this.stats, 'edit left the text as it was (nothing to check)');
      const edited = { ...good, signature: changed };
      if (verifyManifestSignature(edited, keys).ok || verify(url, edited, keys).ok) fail('edited-signature-verifies', 'a signature changed by one character still verified');
      return;
    }
    if (changed === TEST1.x) return bump(this.stats, 'edit left the text as it was (nothing to check)');
    if (verify(url, good, { keys: [{ kty: 'OKP', crv: 'Ed25519', x: changed }] }).ok) fail('edited-key-verifies', 'a public key changed by one character still verified the manifest');
  },
};

export const TARGETS: Target[] = [neverThrows, boundedTime, roundTrip, capsHold, noInjection, noPollution, strictVerify];
