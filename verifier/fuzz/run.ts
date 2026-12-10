/**
 * The fuzz runner.
 *
 *   node fuzz/run.ts                       every target: 200,000 cases or 60 s each, whichever comes first
 *   node fuzz/run.ts --seconds 20          a shorter run
 *   node fuzz/run.ts --target round-trip   one target (a name, or several joined by ",")
 *   node fuzz/run.ts --seed 12345          a fixed run seed (printed at the start of every run)
 *   node fuzz/run.ts --target round-trip --seed 12345 --case 678
 *                                          rebuild and re-check one case, printing its input in full
 *
 * A case is a pure function of (run seed, target name, case number), so the
 * three numbers printed beside a failure are all it takes to see it again.
 * Exit code 1 when any target has a failing bucket.
 */
import { caseSeed, rng } from './prng.ts';
import { Failure, TARGETS, copyOf, sizeOf, type Case, type Target } from './targets.ts';

interface Options { targets: string[]; seed: number; cases: number; seconds: number; one: number | null }

function options(argv: string[]): Options {
  const o: Options = { targets: TARGETS.map((t) => t.name), seed: (Date.now() ^ (process.pid << 12)) >>> 0, cases: 200_000, seconds: 60, one: null };
  for (let i = 0; i < argv.length; i++) {
    const [flag, value = ''] = [argv[i], argv[i + 1]];
    if (flag === '--list') { for (const t of TARGETS) console.log(`${t.name}: ${t.about}`); process.exit(0); }
    const number = Number(value);
    if (flag === '--target') o.targets = value.split(',');
    else if (flag === '--seed' && Number.isFinite(number)) o.seed = number >>> 0;
    else if (flag === '--cases' && number > 0) o.cases = Math.floor(number);
    else if (flag === '--seconds' && number > 0) o.seconds = number;
    else if (flag === '--case' && number >= 0) o.one = Math.floor(number);
    else { console.error(`unknown or incomplete option: ${flag}. See the comment at the top of fuzz/run.ts.`); process.exit(2); }
    i++;
  }
  const unknown = o.targets.filter((name) => !TARGETS.some((t) => t.name === name));
  if (unknown.length > 0) { console.error(`no such target: ${unknown.join(', ')}. Try --list.`); process.exit(2); }
  return o;
}

/** A value as text that can be pasted back into code: ASCII only, long strings cut in the middle. */
export function show(value: unknown, max = 400): string {
  let text: string;
  try {
    text = JSON.stringify(value, (_k, v: unknown) => (typeof v === 'number' && !Number.isFinite(v) ? `<${v}>` : v === undefined ? '<undefined>' : v)) ?? 'undefined';
  } catch {
    text = `<a value nested too deeply to print, holding ${sizeOf(value)} characters of text>`;
  }
  const plain = ascii(text);
  return plain.length <= max ? plain : `${plain.slice(0, max * 0.6)} ...[${plain.length - max} more]... ${plain.slice(-max * 0.4)}`;
}

const ascii = (text: string): string => text.replace(/[^\x20-\x7e]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);

const failsAs = (target: Target, c: Case, bucket: string): boolean => {
  try {
    target.check(c, true);
    return false;
  } catch (e) {
    if (e instanceof Failure) return e.bucket === bucket;
    throw e;
  }
};

/** Delete ever smaller pieces of a string for as long as the same failure remains. */
function shrinkText(text: string, still: (candidate: string) => boolean, spend: { left: number; until: number }): string {
  const more = (): boolean => spend.left > 0 && performance.now() < spend.until;
  for (let chunk = Math.ceil(text.length / 2); chunk >= 1 && more(); chunk = chunk === 1 ? 0 : Math.ceil(chunk / 2)) {
    for (let at = 0; at < text.length && more(); ) {
      const candidate = text.slice(0, at) + text.slice(at + chunk);
      spend.left--;
      if (candidate !== text && still(candidate)) text = candidate;
      else at += chunk;
    }
  }
  return text;
}

/** The smallest case found that fails the same way: strings shortened, rows and cells dropped. */
function shrink(target: Target, c: Case, bucket: string): Case {
  // A slow case stops being slow when it is cut, so there is nothing to shrink; its growth is reported instead.
  if (bucket.startsWith('slow:')) return c;
  // At most 1,500 tries or 3 seconds for one bucket; a call that never comes back costs its whole time limit per try.
  const spend = { left: bucket.startsWith('no-result:') ? 60 : 1500, until: performance.now() + 3000 };
  const start = copyOf(c.args);
  if (start === null) return c;
  let best: Case = { reader: c.reader, args: start };
  const tryArgs = (args: unknown[]): boolean => {
    const candidate = { reader: c.reader, args };
    if (!failsAs(target, candidate, bucket)) return false;
    best = candidate;
    return true;
  };
  const visit = (path: (string | number)[], node: unknown): void => {
    const withValue = (value: unknown): unknown[] => {
      const args = copyOf(best.args) as unknown[];
      let holder = args as unknown as Record<string | number, unknown>;
      for (const key of path.slice(0, -1)) holder = holder[key] as Record<string | number, unknown>;
      holder[path[path.length - 1] as string | number] = value;
      return args;
    };
    if (typeof node === 'string') shrinkText(node, (candidate) => tryArgs(withValue(candidate)), spend);
    else if (Array.isArray(node)) {
      let list = node as unknown[];
      for (let i = list.length - 1; i >= 0 && spend.left > 0 && performance.now() < spend.until; i--) {
        const fewer = [...list.slice(0, i), ...list.slice(i + 1)];
        spend.left--;
        if (tryArgs(withValue(fewer))) list = fewer;
      }
      list.forEach((child, i) => visit([...path, i], child));
    }
  };
  // Only top-level strings and lists of strings (rows) are shrunk; a manifest stays as it was generated.
  best.args.forEach((arg, i) => { if (typeof arg === 'string' || (Array.isArray(arg) && arg.every((x) => typeof x === 'string' || Array.isArray(x)))) visit([i], arg); });
  return best;
}

interface Bucket { count: number; first: number; detail: string; example: Case }

/**
 * Failures that are written up and wait on a file outside this harness's reach. They are still
 * failures and the exit code stays 1; the note only says where each one is tracked.
 */
const OPEN: [RegExp, string][] = [
  [/^(slow|no-result):(compilePattern|checkManifest)$/, 'the screen for nested quantifiers in src/manifest.ts (UNSAFE_PATTERN) itself backtracks: quadratic to cubic in the pattern length'],
  [/^slow:verifyPattern$/, 'compilePattern in src/manifest.ts still accepts patterns that backtrack without bound'],
  [/^link:accepted-undeclared-path$/, 'verify() in src/verify.ts compares the path as a prefix, so dot segments after a path ending in "/" pass'],
];
const openNote = (bucket: string): string | undefined => OPEN.find(([shape]) => shape.test(bucket))?.[1];

function runTarget(target: Target, o: Options): number {
  const started = performance.now();
  const buckets = new Map<string, Bucket>();
  const muted = new Set<string>();
  let ran = 0;
  let empty = 0;
  let index = 0;
  for (; index < o.cases && performance.now() - started < o.seconds * 1000; index++) {
    const c = target.gen(rng(caseSeed(o.seed, target.name, index)), index);
    if (c === null || muted.has(c.reader)) { empty++; continue; }
    ran++;
    try {
      target.check(c);
    } catch (e) {
      if (!(e instanceof Failure)) throw e;
      const seen = buckets.get(e.bucket);
      if (seen) seen.count++;
      else buckets.set(e.bucket, { count: 1, first: index, detail: e.message, example: shrink(target, c, e.bucket) });
      // A reader that keeps timing out would spend the whole budget on one fault: after 8 hits, stop sending it cases.
      if (/^(slow|no-result):/.test(e.bucket) && (buckets.get(e.bucket)?.count ?? 0) >= 8) muted.add(c.reader);
    }
  }
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  const verdict = buckets.size === 0 ? 'no failures' : `${buckets.size} failing bucket${buckets.size === 1 ? '' : 's'}`;
  console.log(`\n== ${target.name}: ${ran.toLocaleString('en-US')} cases in ${seconds} s, ${verdict}`);
  console.log(`   ${target.about}`);
  if (empty > 0) console.log(`   ${empty.toLocaleString('en-US')} case numbers held no case (over the size bound, or a reader muted after 8 timeouts: ${[...muted].join(', ') || 'none'})`);
  for (const [key, n] of Object.entries(target.stats).sort()) console.log(`   ${n.toLocaleString('en-US')} x ${key}`);
  for (const line of target.summary?.() ?? []) console.log(`   ${line}`);
  for (const [name, b] of buckets) {
    console.log(`   FAIL ${name}  (${b.count.toLocaleString('en-US')} cases, first at case ${b.first})`);
    console.log(`        ${ascii(b.detail).slice(0, 400)}`);
    const note = openNote(name);
    if (note) console.log(`        open, see test/fuzz-regressions.test.ts: ${note}`);
    console.log(`        smallest input found: ${b.example.reader}(${b.example.args.map((a) => show(a)).join(', ')})`);
    console.log(`        reproduce: node fuzz/run.ts --target ${target.name} --seed ${o.seed} --case ${b.first}`);
  }
  return buckets.size;
}

function runOne(target: Target, o: Options, index: number): number {
  const c = target.gen(rng(caseSeed(o.seed, target.name, index)), index);
  if (c === null) { console.log(`${target.name} case ${index}: no case at this number`); return 0; }
  console.log(`${target.name} case ${index} (seed ${o.seed}): ${c.reader}, ${sizeOf(c.args)} characters in`);
  c.args.forEach((arg, i) => console.log(`  argument ${i}: ${show(arg, 4000)}`));
  try {
    target.check(c);
    console.log('  result: the property holds for this case');
    return 0;
  } catch (e) {
    if (!(e instanceof Failure)) throw e;
    console.log(`  result: FAIL ${e.bucket}\n          ${ascii(e.message)}`);
    const small = shrink(target, c, e.bucket);
    console.log(`  smallest input found: ${small.reader}(${small.args.map((a) => show(a, 2000)).join(', ')})`);
    return 1;
  }
}

const o = options(process.argv.slice(2));
console.log(`fuzz: seed ${o.seed}, up to ${o.cases.toLocaleString('en-US')} cases or ${o.seconds} s per target, Node ${process.version}`);
let failing = 0;
for (const target of TARGETS.filter((t) => o.targets.includes(t.name))) failing += o.one === null ? runTarget(target, o) : runOne(target, o, o.one);
console.log(failing === 0 ? '\nfuzz: every target held' : `\nfuzz: ${failing} failing bucket${failing === 1 ? '' : 's'} (see FAIL lines above)`);
process.exit(failing === 0 ? 0 : 1);
