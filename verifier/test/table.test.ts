/** Runs every table vector, then the rules and the hostile input the vectors cannot express. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLink, decodeFragment } from '../src/codec.ts';
import {
  DEFAULT_PARAMS,
  DEFAULT_SHAPES,
  EXTRA_KEY,
  MAX_CELL_CHARS,
  MAX_CELLS,
  MAX_EXTRAS,
  MAX_INPUT_CHARS,
  MAX_QUERY_VALUE,
  MAX_REJOIN,
  MAX_ROWS,
  NOT_FOUND_WORDS,
  TABLE_PROBLEM_CODES,
  TABLE_REPAIR_CODES,
  checkPack,
  digitsShape,
  displayOrder,
  extraKeyFor,
  extraLabel,
  extrasFromKeys,
  isAppendOnly,
  isEmail,
  isExtraKey,
  isNotFound,
  isPhone,
  isWebsite,
  linkParts,
  notFoundWords,
  packShape,
  readTable,
  readTableLink,
  rejoinCells,
  restoreLineBreaks,
  roundTripCheck,
  shapesFor,
  splitCells,
  stripMarks,
  tableQuery,
  tableShape,
  urlShape,
  withExtras,
} from '../src/table.ts';
import type { ColumnPack, ReadLinkOptions, ShapeOptions, ShapeTest, TableResult } from '../src/table.ts';
import { readRepoText } from './support/files.ts';

// ---------------------------------------------------------------- vectors

interface ShapeCase {
  name: string;
  query: string;
  expect: {
    kind: string | null;
    mode: string | null;
    pack: string | null;
    columns: string[];
    labels: string[];
    minCells: number;
    second: string[] | null;
    exact: boolean;
    problems: string[];
  };
}
interface ExpectRow {
  section: number;
  status: string;
  values: Record<string, string>;
  repaired?: string[];
  notFound?: string[];
  missing?: string[];
}
interface ReadCase {
  name: string;
  link?: string;
  payload?: string[];
  query?: string;
  text?: string[];
  expectCount?: boolean;
  expect: {
    ok: boolean;
    columns?: string[];
    rows: ExpectRow[];
    repairs: string[];
    problems: string[];
    skipped?: { line: number; cells: number; expected: number }[];
    complete?: boolean | null;
  };
}
interface RejoinCase {
  name: string;
  columns: string[];
  shapes?: Record<string, string>;
  cells: string[];
  expect: { repaired: boolean; cells: string[]; joinedAt: number[]; score: number };
}
interface Vectors {
  packs: ColumnPack[];
  shapes: Record<string, { host: string; path: string }>;
  options: ShapeOptions;
  shape: ShapeCase[];
  read: ReadCase[];
  cells: { name: string; line: string; expect: string[] }[];
  rejoin: RejoinCase[];
  values: { value: string; stripped: string; notFound: boolean }[];
  appendOnly: { name: string; old: string[]; new: string[]; expect: boolean }[];
}

const vectorsText = readRepoText('test-vectors/table.json');
const vectors = JSON.parse(vectorsText) as Vectors;
const PACKS = vectors.packs;
const SHAPES: Map<string, ShapeTest> = new Map([
  ...DEFAULT_SHAPES,
  ...Object.entries(vectors.shapes).map(([name, s]): [string, ShapeTest] => [name, urlShape(s.host, s.path)]),
]);
const OPTIONS: ReadLinkOptions = { ...vectors.options, shapes: SHAPES };
const codes = (list: readonly { code: string }[]): string[] => list.map((x) => x.code);
const pack = (id: string): ColumnPack => {
  const found = PACKS.find((p) => p.id === id);
  assert.ok(found, `the vectors declare no pack "${id}"`);
  return found;
};
const SUPPLIERS = pack('suppliers-v1');
const CONTACTS = pack('contacts-v1');
const MESSAGES = pack('messages-v1');
const PLAIN = pack('plain-v1');

test('the vector file declares usable packs and only invented data', () => {
  for (const p of PACKS) assert.deepEqual(checkPack(p), [], p.id);
  // Every host in the file is a reserved example name (RFC 2606, RFC 6761).
  for (const host of vectorsText.match(/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:example|com|org|net|io)\b/g) ?? []) {
    assert.ok(host === 'example.com' || host.endsWith('.example'), `${host} is not a reserved example host`);
  }
});

for (const c of vectors.shape) {
  test(`table shape vector: ${c.name}`, () => {
    const got = tableShape(c.query, PACKS, OPTIONS);
    const base = got.pack ? got.pack.id : null;
    assert.equal(got.kind, c.expect.kind, 'kind');
    assert.equal(got.mode, c.expect.mode, 'mode');
    assert.equal(base, c.expect.pack, 'pack');
    assert.deepEqual(got.columns, c.expect.columns, 'columns');
    assert.deepEqual(got.labels, c.expect.labels, 'labels');
    assert.equal(got.minCells, c.expect.minCells, 'minCells');
    assert.deepEqual(got.second ? [...got.second.columns] : null, c.expect.second, 'second');
    assert.equal(got.exact, c.expect.exact, 'exact');
    assert.deepEqual(codes(got.problems), c.expect.problems, 'problems');
    // The same answer from a URLSearchParams, which is what a page usually holds.
    const viaParams = tableShape(new URLSearchParams(c.query), PACKS, OPTIONS);
    if (!c.query.includes('%')) assert.deepEqual(viaParams.columns, got.columns, 'URLSearchParams');
  });
}

function checkRead(c: ReadCase, got: TableResult): void {
  assert.equal(got.ok, c.expect.ok, 'ok');
  if (c.expect.columns) assert.deepEqual(got.shape.columns, c.expect.columns, 'columns');
  assert.deepEqual(codes(got.repairs), c.expect.repairs, 'repairs');
  assert.deepEqual(codes(got.problems), c.expect.problems, 'problems');
  assert.equal(got.rows.length, c.expect.rows.length, 'row count');
  c.expect.rows.forEach((want, i) => {
    const row = got.rows[i];
    assert.ok(row);
    assert.equal(row.section, want.section, `row ${i} section`);
    assert.equal(row.status, want.status, `row ${i} status`);
    assert.deepEqual({ ...row.values }, want.values, `row ${i} values`);
    assert.deepEqual(row.repaired, want.repaired ?? [], `row ${i} repaired`);
    assert.deepEqual(row.notFound, want.notFound ?? [], `row ${i} notFound`);
    assert.deepEqual(row.missing, want.missing ?? [], `row ${i} missing`);
  });
  assert.deepEqual(
    got.skipped.map((s) => ({ line: s.line, cells: s.cells, expected: s.expected })),
    c.expect.skipped ?? [],
    'skipped',
  );
  if (c.expect.complete !== undefined) assert.equal(got.complete, c.expect.complete, 'complete');
}

for (const c of vectors.read) {
  test(`table read vector: ${c.name}`, () => {
    if (c.link !== undefined) {
      // "payload" is the fragment as the assistant wrote it, shown for people; the link is what is read.
      if (c.payload) {
        const d = new URLSearchParams(linkParts(c.link).fragment).get('d');
        assert.equal(d, c.payload.join('\n'), 'payload matches the link');
      }
      const options: ReadLinkOptions = { ...OPTIONS };
      if (c.expectCount !== undefined) options.expectCount = c.expectCount;
      checkRead(c, readTableLink(c.link, PACKS, options));
    } else {
      assert.ok(c.text && c.query !== undefined, 'a read case has a link, or a query and text');
      checkRead(c, readTable(c.text.join('\n'), tableShape(c.query, PACKS, OPTIONS), OPTIONS));
    }
  });
}

for (const c of vectors.cells) {
  test(`table cells vector: ${c.name}`, () => {
    assert.deepEqual(splitCells(c.line), c.expect);
  });
}

for (const c of vectors.rejoin) {
  test(`table rejoin vector: ${c.name}`, () => {
    const shapes = shapesFor(c.shapes ? { columns: c.columns, shapes: c.shapes } : { columns: c.columns }, SHAPES);
    const got = rejoinCells(c.cells, c.columns, shapes);
    assert.deepEqual(got, c.expect);
  });
}

test('table values vectors: stripMarks and isNotFound', () => {
  for (const c of vectors.values) {
    assert.equal(stripMarks(c.value), c.stripped, `stripMarks(${JSON.stringify(c.value)})`);
    assert.equal(isNotFound(c.value), c.notFound, `isNotFound(${JSON.stringify(c.value)})`);
  }
});

for (const c of vectors.appendOnly) {
  test(`table appendOnly vector: ${c.name}`, () => {
    assert.equal(isAppendOnly(c.old, c.new), c.expect);
  });
}

// ------------------------------------------------------- packs and extras

test('extra-column keys: the rule, the cap, labels and keys made from each other', () => {
  assert.equal(MAX_EXTRAS, 8);
  assert.equal(String(EXTRA_KEY), '/^x_[a-z0-9_]{1,24}$/');
  for (const key of ['x_a', 'x_units', 'x_dock_doors_2', `x_${'a'.repeat(24)}`, 'x__']) assert.equal(isExtraKey(key), true, key);
  for (const key of ['', 'x_', 'units', 'X_units', 'x_Units', 'x-units', 'x_units ', ' x_units', `x_${'a'.repeat(25)}`, 'x_a\n', '__proto__', 'constructor', 'x_é']) {
    assert.equal(isExtraKey(key), false, JSON.stringify(key));
  }
  for (const notAString of [null, undefined, 7, {}, ['x_a']]) assert.equal(isExtraKey(notAString), false);
  assert.equal(extraLabel('x_access_vendor'), 'Access vendor');
  assert.equal(extraLabel('x_units'), 'Units');
  assert.equal(extraLabel('x___'), 'x___');
  assert.equal(extraKeyFor('Access vendor'), 'x_access_vendor');
  assert.equal(extraKeyFor('  Units on site (2026)! '), 'x_units_on_site_2026');
  assert.equal(extraKeyFor('!!!'), 'x_col');
  assert.equal(extraKeyFor('A label that runs on well past the twenty-four characters allowed'), 'x_a_label_that_runs_on_wel');
  for (const label of ['Access vendor', '!!!', 'É', 'a'.repeat(500), '__proto__']) assert.equal(isExtraKey(extraKeyFor(label)), true, label);
});

test('extrasFromKeys: the link order wins, the site supplies labels, an unknown key gets one from the key', () => {
  const known = [{ key: 'x_units', label: 'Units on site' }, { key: 'x_vendor', label: 'Current vendor' }];
  assert.deepEqual(extrasFromKeys(['x_vendor', 'x_units', 'x_dock_doors'], known), [
    { key: 'x_vendor', label: 'Current vendor' },
    { key: 'x_units', label: 'Units on site' },
    { key: 'x_dock_doors', label: 'Dock doors' },
  ]);
  assert.deepEqual(extrasFromKeys(['x_units'], null), [{ key: 'x_units', label: 'Units' }]);
  // Stops at the first key it cannot use: skipping it would move the later ones a column to the left.
  assert.deepEqual(extrasFromKeys(['x_a', 'nope', 'x_b']).map((c) => c.key), ['x_a']);
  assert.deepEqual(extrasFromKeys(['x_a', 'x_a', 'x_b']).map((c) => c.key), ['x_a']);
  assert.deepEqual(extrasFromKeys(['x_a', '', ' x_b ']).map((c) => c.key), ['x_a', 'x_b']);
  assert.equal(extrasFromKeys(Array.from({ length: 20 }, (_, i) => `x_k${i}`)).length, MAX_EXTRAS);
  // A site label cannot smuggle a pipe or a line break into a header.
  assert.deepEqual(extrasFromKeys(['x_a'], [{ key: 'x_a', label: 'Left|Right\nBelow' }]), [{ key: 'x_a', label: 'Left/Right Below' }]);
  assert.deepEqual(extrasFromKeys('x_a' as unknown as string[]), []);
  assert.deepEqual(extrasFromKeys([null, 7] as unknown as string[]), []);
});

test('withExtras: extras follow the pack\'s own columns and the pack is not changed', () => {
  const before = JSON.stringify(SUPPLIERS);
  const full = withExtras(SUPPLIERS, [{ key: 'x_units', label: 'Units on site' }, { key: 'x_vendor', label: '' }]);
  assert.equal(full.id, SUPPLIERS.id);
  assert.deepEqual(full.columns, [...SUPPLIERS.columns, 'x_units', 'x_vendor']);
  assert.deepEqual(full.labels, [...SUPPLIERS.labels, 'Units on site', 'Vendor']);
  assert.deepEqual(full.extras, [{ key: 'x_units', label: 'Units on site' }, { key: 'x_vendor', label: 'Vendor' }]);
  assert.equal(isAppendOnly(SUPPLIERS.columns, full.columns), true);
  assert.equal(JSON.stringify(SUPPLIERS), before);
  assert.equal(withExtras(SUPPLIERS, []), SUPPLIERS);
  assert.equal(withExtras(SUPPLIERS, null), SUPPLIERS);
  // A key that is not an extra key, repeats, or is already a column is left out; the ninth is dropped.
  const odd = withExtras(SUPPLIERS, [
    { key: 'name', label: 'Name again' },
    { key: '__proto__', label: 'Proto' },
    { key: 'x_a', label: 'A' },
    { key: 'x_a', label: 'A again' },
    null as unknown as { key: string; label: string },
  ]);
  assert.deepEqual(odd.columns.slice(SUPPLIERS.columns.length), ['x_a']);
  const many = withExtras(SUPPLIERS, Array.from({ length: 12 }, (_, i) => ({ key: `x_k${i}`, label: `K${i}` })));
  assert.equal(many.columns.length, SUPPLIERS.columns.length + MAX_EXTRAS);
});

test('isAppendOnly: growth is by appending, never by moving, dropping or repeating', () => {
  assert.equal(isAppendOnly([], ['a']), true);
  assert.equal(isAppendOnly(['a', 'b'], ['a', 'b', 'c', 'd']), true);
  assert.equal(isAppendOnly(['a', 'b'], ['b', 'a']), false);
  assert.equal(isAppendOnly(['a', 'b'], ['a']), false);
  assert.equal(isAppendOnly(['a', 'b'], ['a', 'b', 'b']), false);
});

test('checkPack: what a usable declaration looks like', () => {
  const good: ColumnPack = { id: 'venues-v1', columns: ['name', 'city'], labels: ['Venue', 'City'], required: ['name'], display: ['city', 'name'] };
  assert.deepEqual(checkPack(good), []);
  const problems = (p: unknown): string => checkPack(p as ColumnPack).join(' | ');
  assert.match(problems({ ...good, id: 'has spaces' }), /the id must be/);
  assert.match(problems({ ...good, labels: ['Venue'] }), /2 columns but 1 labels/);
  assert.match(problems({ ...good, columns: ['name', 'name'] }), /appears twice/);
  assert.match(problems({ ...good, columns: ['name', '__proto__'] }), /must be a-z/);
  assert.match(problems({ ...good, columns: ['name', 'x_city'] }), /kept for extra columns/);
  assert.match(problems({ ...good, labels: ['Venue', 'City|Town'] }), /holds a pipe/);
  assert.match(problems({ ...good, labels: ['Venue', ' '] }), /a label is empty/);
  assert.match(problems({ ...good, required: ['phone'] }), /required names "phone"/);
  assert.match(problems({ ...good, multiline: ['body'] }), /multiline names "body"/);
  assert.match(problems({ ...good, shapes: { phone: 'phone' } }), /shapes names "phone"/);
  assert.match(problems({ ...good, columns: [], labels: [] }), /1 to 64 columns/);
  for (const junk of [null, undefined, 7, 'pack', {}, { id: 3, columns: 'a', labels: null }]) {
    assert.ok(checkPack(junk as unknown as ColumnPack).length > 0);
  }
});

test('displayOrder: a page may show columns in any order; the wire order does not move', () => {
  assert.deepEqual(displayOrder(SUPPLIERS), ['name', 'website', 'city', 'makes', 'contact', 'phone', 'email', 'note']);
  assert.deepEqual(SUPPLIERS.columns, ['name', 'city', 'makes', 'contact', 'phone', 'email', 'website', 'note']);
  // Columns the display list leaves out, extras included, follow in wire order; names it does not know are ignored.
  const full = withExtras(SUPPLIERS, [{ key: 'x_units', label: 'Units' }]);
  assert.deepEqual(displayOrder(full).at(-1), 'x_units');
  assert.deepEqual(displayOrder({ columns: ['a', 'b', 'c'], display: ['c', 'zzz', 'c'] }), ['c', 'a', 'b']);
  assert.deepEqual(displayOrder({ columns: ['a', 'b'] }), ['a', 'b']);
});

// ------------------------------------------------------------------ shapes

test('the default shapes: email, phone with an optional extension, website, numeric id', () => {
  for (const v of ['info@northwind.example', 'first_last@northwind.example', 'a@b.example']) assert.equal(isEmail(v), true, v);
  for (const v of ['', 'northwind.example', '@northwind.example', 'a@b', 'a@@b.example', 'a b@c.example', 'a@b.', `${'a'.repeat(250)}@b.example`]) {
    assert.equal(isEmail(v), false, v);
  }
  for (const v of ['(918) 555-0100', '918-555-0100', '+1 918 555 0100', '918.555.0100', '5550100', '(918) 555-0100 x246', '918-555-0100 ext. 12', '918-555-0100 ext 7', '918 555 0100 extension 4410', '(918) 555-0100x9']) {
    assert.equal(isPhone(v), true, v);
  }
  for (const v of ['', '555-01', 'call 918-555-0100', '918-555-0100 or 918-555-0101 a', '1234567890123456', 'x246', '918-555-0100 x', '918-555-0100 x1234567', 'info@northwind.example']) {
    assert.equal(isPhone(v), false, v);
  }
  for (const v of ['northwind.example', 'www.northwind.example', 'https://northwind.example', 'http://shop.northwind.example/', 'NORTHWIND.EXAMPLE']) {
    assert.equal(isWebsite(v), true, v);
  }
  for (const v of ['', 'northwind', 'northwind.example/contact', 'https://northwind.example/in/x', 'north wind.example', 'northwind..example', '.example', 'northwind.e', 'northwind.123', 'info@northwind.example']) {
    assert.equal(isWebsite(v), false, v);
  }
  const id = digitsShape(5, 12);
  for (const v of ['12345', '123456789012']) assert.equal(id(v), true, v);
  for (const v of ['1234', '1234567890123', '12a45', '', '12 345']) assert.equal(id(v), false, v);
  assert.deepEqual([...DEFAULT_SHAPES.keys()], ['email', 'phone', 'website', 'id_number']);
});

test('urlShape: two link columns on one host are told apart by path', () => {
  const profile = urlShape('social.example', '/in/');
  const company = urlShape('social.example', '/company/');
  assert.equal(profile('https://social.example/in/avery-cole'), true);
  assert.equal(profile('https://www.social.example/in/avery-cole'), true);
  assert.equal(profile('social.example/in/avery-cole'), true);
  assert.equal(profile('HTTPS://SOCIAL.EXAMPLE/IN/AVERY'), true);
  assert.equal(profile('https://social.example/company/northwind'), false);
  assert.equal(company('https://social.example/company/northwind'), true);
  assert.equal(profile('https://social.example/in/'), false, 'a prefix with nothing after it');
  assert.equal(profile('https://social.example.evil.example/in/x'), false);
  assert.equal(profile('https://evil.example/social.example/in/x'), false);
  assert.equal(profile('https://social.example/in/a b'), false);
  assert.equal(urlShape('northwind.example')('https://northwind.example/jobs'), true);
});

test('shapesFor: a column takes the shape named like its key unless the pack says otherwise', () => {
  assert.deepEqual([...shapesFor(SUPPLIERS).keys()], ['phone', 'email', 'website']);
  assert.deepEqual([...shapesFor(CONTACTS, SHAPES).keys()], ['email', 'phone', 'profile', 'company_page']);
  assert.deepEqual([...shapesFor(CONTACTS).keys()], ['email', 'phone'], 'a shape the registry does not hold is no shape');
  const renamed = shapesFor({ columns: ['name', 'office_line', 'email'], shapes: { office_line: 'phone', email: 'none' } });
  assert.deepEqual([...renamed.keys()], ['office_line']);
  // A pack cannot reach Object.prototype through a column key.
  assert.deepEqual([...shapesFor({ columns: ['constructor', 'toString', '__proto__'] }).keys()], []);
});

// -------------------------------------------------------------- cell rules

test('splitCells: an escaped pipe is part of the value and is stored as a slash', () => {
  assert.deepEqual(splitCells('A\\|B Steel|Tulsa, OK'), ['A/B Steel', 'Tulsa, OK']);
  assert.deepEqual(splitCells('A|B Steel|Tulsa, OK'), ['A', 'B Steel', 'Tulsa, OK']);
  assert.deepEqual(splitCells('no pipes'), ['no pipes']);
  assert.deepEqual(splitCells('\\|\\|'), ['//']);
  assert.deepEqual(splitCells(undefined as unknown as string), ['']);
  for (const line of ['a|b', 'a\\|b|c', '||', '\\', '\\\\|x']) {
    for (const cell of splitCells(line)) assert.equal(cell.includes('|'), false, `${line} left a pipe in a cell`);
  }
});

test('stripMarks: markdown and wrapping quotes come off; what belongs to the value stays', () => {
  assert.equal(stripMarks('  **Northwind** Fabrication  '), 'Northwind Fabrication');
  assert.equal(stripMarks('`918-555-0100`'), '918-555-0100');
  assert.equal(stripMarks('__Tulsa__'), 'Tulsa');
  assert.equal(stripMarks('*'), '');
  assert.equal(stripMarks('"'), '"', 'one quote mark is not a pair');
  assert.equal(stripMarks('""'), '');
  assert.equal(stripMarks("'Tulsa'"), 'Tulsa');
  assert.equal(stripMarks("O'Brien & Sons'"), "O'Brien & Sons'");
  assert.equal(stripMarks('5 * 4'), '5  4'.replace('  ', '  '));
  assert.equal(stripMarks('a_b _c_ d'), 'a_b c d');
  assert.equal(stripMarks('https://northwind.example/a_b*c`d'), 'https://northwind.example/a_b*c`d', 'one link keeps its inside');
  assert.equal(stripMarks('see https://northwind.example/a_b for *more*'), 'see https://northwind.example/a_b for more');
  assert.equal(stripMarks(null as unknown as string), '');
  assert.equal(stripMarks(42 as unknown as string), '');
});

test('isNotFound: the prompt\'s word however it came back, and never real research', () => {
  for (const v of ['not found', 'NOT FOUND', ' Not Found ', '**not found**', '_not found_', '`n/a`', 'N/A.', 'none', 'Unknown!', '--', '\u2013', '\u2014', '"not found"', 'not found (private company)', '*Not found* (no listing)']) {
    assert.equal(isNotFound(v), true, v);
  }
  for (const v of ['', ' ', 'Northwind Fabrication', 'not found (see northwind.example)', 'not found (2 results)', 'not found (a@b.example)', 'not found (a/b)', `not found (${'reason '.repeat(12)})`, 'not found yet (pending)', 'nothing', 'found', 'not found ((nested))', '(not found)', `${'not found '.repeat(30)}`]) {
    assert.equal(isNotFound(v), false, v);
  }
  assert.ok(NOT_FOUND_WORDS.includes('not found'));
  // A site adds its own words; the defaults stay.
  const words = notFoundWords(['No Listing', ' tbd ', '']);
  assert.equal(isNotFound('no listing', words), true);
  assert.equal(isNotFound('**TBD**', words), true);
  assert.equal(isNotFound('not found', words), true);
  assert.equal(isNotFound('tbd'), false);
  assert.equal(notFoundWords(null), notFoundWords([]));
  assert.equal(isNotFound(undefined as unknown as string), false);
});

test('restoreLineBreaks: a literal backslash-n, single or doubled, is a line break', () => {
  assert.equal(restoreLineBreaks('Hi Avery,\\n\\nThanks.\\nJordan'), 'Hi Avery,\n\nThanks.\nJordan');
  assert.equal(restoreLineBreaks('Hi Avery,\\\\nThanks.'), 'Hi Avery,\nThanks.');
  assert.equal(restoreLineBreaks('C:\\parts\\new'), 'C:\\parts\new', 'the rule is literal: backslash-n is a break wherever it sits');
  assert.equal(restoreLineBreaks('no breaks'), 'no breaks');
  assert.equal(restoreLineBreaks('ends with \\'), 'ends with \\');
  assert.equal(restoreLineBreaks(undefined as unknown as string), '');
});

// ------------------------------------------------------------------ rejoin

test('rejoinCells: pluggable shapes, the score floor and the limit', () => {
  const columns = ['name', 'ref', 'note'];
  const shapes = new Map<string, ShapeTest>([['ref', digitsShape(5, 12)]]);
  const got = rejoinCells(['A', 'B Steel', '123456', 'Family owned'], columns, shapes);
  assert.deepEqual(got, { cells: ['A/B Steel', '123456', 'Family owned'], joinedAt: [0], score: 1, repaired: true });
  // The same row with the pipe in the note: the id stays in its column.
  assert.deepEqual(rejoinCells(['A Steel', '123456', 'Open Mon', 'Fri'], columns, shapes).cells, ['A Steel', '123456', 'Open Mon/Fri']);
  // minScore raises the bar; nothing is joined below it and the cells come back as given.
  const strict = rejoinCells(['A', 'B Steel', '123456', 'Family owned'], columns, shapes, { minScore: 2 });
  assert.equal(strict.repaired, false);
  assert.deepEqual(strict.cells, ['A', 'B Steel', '123456', 'Family owned']);
  // maxExtra lowers the limit and cannot raise it past MAX_REJOIN.
  assert.equal(rejoinCells(['A', 'B', 'C Steel', '123456', 'x'], columns, shapes, { maxExtra: 1 }).repaired, false);
  assert.equal(rejoinCells(['A', 'B', 'C Steel', '123456', 'x'], columns, shapes).repaired, true);
  const tooLong = ['A', 'B', 'C', 'D', 'E', 'F Steel', '123456', 'x'];
  assert.equal(tooLong.length - columns.length, MAX_REJOIN + 1);
  assert.equal(rejoinCells(tooLong, columns, shapes, { maxExtra: 99 }).repaired, false);
  // A site's test that throws, or returns something that is not true, counts as no fit and stops nothing.
  const rude = new Map<string, ShapeTest>([
    ['ref', () => {
      throw new Error('a shape test failed');
    }],
    ['note', (() => 'yes') as unknown as ShapeTest],
  ]);
  assert.equal(rejoinCells(['A', 'B Steel', '123456', 'x'], columns, rude).repaired, false);
  // Nothing to repair: the right length, short, no columns, junk.
  assert.equal(rejoinCells(['a', 'b', 'c'], columns, shapes).repaired, false);
  assert.equal(rejoinCells(['a'], columns, shapes).repaired, false);
  assert.equal(rejoinCells(['a', 'b'], [], shapes).repaired, false);
  assert.deepEqual(rejoinCells([null, 7] as unknown as string[], ['only'], shapes).cells, ['', '']);
  assert.equal(rejoinCells('abc' as unknown as string[], columns, shapes).repaired, false);
});

test('rejoinCells: the best reading over every pair of joins, not the best first join', () => {
  const columns = ['name', 'city', 'phone', 'email', 'website', 'note'];
  // Two bare pipes in the name. Joining once anywhere before the phone leaves the row still one too long.
  const got = rejoinCells(['A', 'B', 'C Steel', 'Tulsa, OK', '(918) 555-0102', 'sales@absteel.example', 'absteel.example', 'x'], columns);
  assert.deepEqual(got.cells, ['A/B/C Steel', 'Tulsa, OK', '(918) 555-0102', 'sales@absteel.example', 'absteel.example', 'x']);
  assert.equal(got.score, 3);
  // One pipe in the name and one in the note.
  const split = rejoinCells(['A', 'B Steel', 'Tulsa, OK', '(918) 555-0102', 'sales@absteel.example', 'absteel.example', 'Open Mon', 'Fri'], columns);
  assert.deepEqual(split.cells, ['A/B Steel', 'Tulsa, OK', '(918) 555-0102', 'sales@absteel.example', 'absteel.example', 'Open Mon/Fri']);
  assert.deepEqual(split.joinedAt, [0, 5]);
  // Four pipes, the limit.
  const four = rejoinCells(['A', 'B', 'C', 'D', 'E Steel', 'Tulsa, OK', '(918) 555-0102', 'sales@absteel.example', 'absteel.example', 'x'], columns);
  assert.deepEqual(four.cells[0], 'A/B/C/D/E Steel');
  assert.equal(four.cells.length, columns.length);
});

// ------------------------------------------------------- shape of a link

test('tableShape: a site may rename the fields, and tableQuery writes what tableShape reads', () => {
  const params = { kind: 'type', pack: 'cols', extras: 'more', mode: 'm' };
  const full = withExtras(SUPPLIERS, [{ key: 'x_units', label: 'Units on site' }]);
  const query = tableQuery({ kind: 'supplier', pack: full, mode: 'account' }, params);
  assert.equal(query, 'type=supplier&cols=suppliers-v1&more=x_units&m=account');
  const got = tableShape(`?${query}`, PACKS, { ...OPTIONS, params });
  assert.deepEqual(got.columns, [...SUPPLIERS.columns, 'x_units']);
  assert.equal(got.mode, 'account');
  assert.deepEqual(got.problems, []);
  // The default names.
  assert.deepEqual(DEFAULT_PARAMS, { kind: 'k', pack: 'p', extras: 'x', mode: 'mode' });
  assert.equal(tableQuery({ kind: 'supplier', pack: 'suppliers-v1', extras: ['x_units', 'not a key', { key: 'x_vendor', label: 'V' }] }), 'k=supplier&p=suppliers-v1&x=x_units,x_vendor');
  assert.equal(tableQuery({}), '');
  // The query never carries a cell: only the shape.
  assert.equal(tableQuery({ kind: 'supplier', pack: SUPPLIERS }).includes('d='), false);
});

test('tableShape: with no pack in the link, the kind\'s pack or the site default; otherwise no_pack', () => {
  assert.equal(tableShape('', PACKS, OPTIONS).pack?.id, 'suppliers-v1');
  assert.equal(tableShape('k=plain', PACKS, OPTIONS).pack?.id, 'plain-v1');
  assert.equal(tableShape('', PACKS, { defaultPack: 'plain-v1' }).pack?.id, 'plain-v1');
  const none = tableShape('', PACKS);
  assert.equal(none.pack, null);
  assert.deepEqual(codes(none.problems), ['no_pack']);
  // With no list of kinds or modes, a short plain token is kept and anything else is not.
  const open = tableShape('k=venue&mode=draft&p=plain-v1', PACKS);
  assert.equal(open.kind, 'venue');
  assert.equal(open.mode, 'draft');
  const odd = tableShape('k=%3Cscript%3E&mode=a%20b&p=plain-v1', PACKS);
  assert.equal(odd.kind, null);
  assert.equal(odd.mode, null);
  assert.deepEqual(codes(odd.problems), ['unknown_kind', 'unknown_mode']);
  // A mode whose second pack the site does not hold is reported.
  const lost = tableShape('p=plain-v1&mode=account', PACKS, { modes: [{ id: 'account', second: 'gone-v1' }] });
  assert.equal(lost.second, null);
  assert.deepEqual(codes(lost.problems), ['unknown_pack']);
  // Whatever follows a "#" is not the query.
  assert.equal(tableShape('p=plain-v1#p=suppliers-v1', PACKS).pack?.id, 'plain-v1');
});

test('tableShape: extras the site holds are used only when the link names none', () => {
  const fallbackExtras = [{ key: 'x_units', label: 'Units on site' }];
  const fallback = tableShape('p=suppliers-v1', PACKS, { fallbackExtras });
  assert.deepEqual(fallback.columns, [...SUPPLIERS.columns, 'x_units']);
  assert.equal(fallback.minCells, SUPPLIERS.columns.length, 'a row without the fallback extra is not short');
  const named = tableShape('p=suppliers-v1&x=x_vendor', PACKS, { fallbackExtras });
  assert.deepEqual(named.columns, [...SUPPLIERS.columns, 'x_vendor'], 'the link wins');
  assert.equal(named.minCells, SUPPLIERS.columns.length + 1);
  // An extra named like one of the pack's own columns cannot be used.
  const clash = tableShape('p=suppliers-v1&x=x_units', [{ ...SUPPLIERS, columns: [...SUPPLIERS.columns, 'x_units'], labels: [...SUPPLIERS.labels, 'Units'] }]);
  assert.deepEqual(codes(clash.problems), ['bad_extra']);
});

test('tableShape and packShape never throw, whatever they are handed', () => {
  const junk: unknown[] = [null, undefined, 7, {}, [], '%', '%%%', '&&&&', '=', '?', '#', 'k', 'p=', 'x=,,,,', 'p=%00', 'p=__proto__', 'k=constructor&p=toString&x=__proto__&mode=hasOwnProperty'];
  for (const q of junk) {
    for (const packs of [PACKS, [], null, 'packs', [null, 7, {}]]) {
      const got = tableShape(q as string, packs as ColumnPack[], OPTIONS);
      assert.ok(Array.isArray(got.columns) && Array.isArray(got.problems));
      tableShape(q as string, packs as ColumnPack[], { kinds: 'no' as never, modes: 7 as never, knownExtras: 'no' as never, fallbackExtras: {} as never });
    }
  }
  for (const p of [null, undefined, 7, {}, { columns: [] }, { columns: 'abc' }]) {
    const got = packShape(p as unknown as ColumnPack);
    assert.equal(got.pack, null);
    assert.deepEqual(codes(got.problems), ['no_pack']);
    assert.equal(readTable('a|b', got).ok, false);
  }
  const proto = tableShape('p=__proto__', PACKS, OPTIONS);
  assert.equal(proto.pack, null);
  assert.deepEqual(codes(proto.problems), ['unknown_pack']);
});

// ----------------------------------------------------------------- reading

const NW = ['Northwind Fabrication', 'Tulsa, OK', 'Steel frames', 'Plant manager', '(918) 555-0100', 'info@northwind.example', 'northwind.example', 'Runs two shifts'];
const supplierLink = (rows: string[][], query = 'k=supplier&p=suppliers-v1'): string => buildLink(`https://example.com/add?${query}`, rows);

test('readTable: a pack can be given directly, and the result names every column', () => {
  const got = readTable(NW.join(' | '), SUPPLIERS);
  assert.equal(got.ok, true);
  assert.equal(got.shape.pack?.id, 'suppliers-v1');
  assert.deepEqual(got.shape.labels, SUPPLIERS.labels);
  assert.deepEqual(Object.keys(got.rows[0]?.values ?? {}), SUPPLIERS.columns);
  assert.deepEqual(got.rows[0]?.cells, NW, 'the cells as they arrived are kept beside the values');
  assert.equal(got.declaredCount, null);
  assert.equal(got.complete, null);
});

test('readTable: row values are null-prototype, so a column keyed __proto__ is only a key', () => {
  const odd: ColumnPack = { id: 'odd-v1', columns: ['__proto__', 'constructor', 'toString'], labels: ['A', 'B', 'C'] };
  const got = readTable('polluted|b|c', odd);
  const row = got.rows[0];
  assert.ok(row);
  assert.equal(Object.getPrototypeOf(row.values), null);
  assert.deepEqual(Object.keys(row.values), ['__proto__', 'constructor', 'toString']);
  assert.equal(row.values['__proto__'], 'polluted');
  assert.equal(({} as Record<string, unknown>)['polluted'], undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted'), false);
  assert.equal(typeof {}.toString, 'function');
  // The same for a clean pack: no inherited keys to trip over.
  const clean = readTable(NW.join('|'), SUPPLIERS).rows[0];
  assert.ok(clean);
  assert.equal('constructor' in clean.values, false);
});

test('readTable: with repair off, a long row is held back and rows on one line are not split', () => {
  const long = ['A|B Steel', ...NW.slice(1)].join('|');
  const off = readTable(long, SUPPLIERS, { repair: false });
  assert.equal(off.rows[0]?.status, 'long');
  assert.deepEqual(codes(off.problems), ['long_row']);
  assert.deepEqual(codes(off.repairs), []);
  const joined = [...NW, ...NW].join('|');
  assert.equal(readTable(joined, SUPPLIERS, { repair: false }).rows[0]?.status, 'long');
  assert.equal(readTable(joined, SUPPLIERS).rows.length, 2);
  // An escaped pipe is a repair too: off, the line is cut at every pipe, as written.
  const escaped = 'A\\|B Steel|Tulsa, OK|note';
  assert.deepEqual(readTable(escaped, PLAIN, { repair: false }).rows[0]?.cells, ['A\\', 'B Steel', 'Tulsa, OK', 'note']);
  assert.equal(readTable(escaped, PLAIN).rows[0]?.values['name'], 'A/B Steel');
  const link = `https://example.com/add?k=plain&p=plain-v1#d=${encodeURIComponent(escaped)}`;
  assert.equal(readTableLink(link, PACKS, { ...OPTIONS, repair: false }).rows[0]?.status, 'long');
  assert.equal(readTableLink(link, PACKS, OPTIONS).rows[0]?.values['name'], 'A/B Steel');
});

test('readTable: a held-back row keeps its cells, capped, and no values', () => {
  const row = Array.from({ length: 601 }, (_, i) => `c${i}`).join('|');
  const got = readTable(row, PLAIN);
  assert.equal(got.rows.length, 1);
  assert.equal(got.rows[0]?.status, 'long');
  assert.deepEqual(Object.keys(got.rows[0]?.values ?? { x: 1 }), []);
  assert.equal(got.rows[0]?.cells.length, MAX_CELLS);
});

test('readTable: the caps on rows, cells and input are reported, not silent', () => {
  const line = 'Northwind Fabrication|Tulsa, OK|note';
  const many = readTable(Array.from({ length: MAX_ROWS + 25 }, () => line).join('\n'), PLAIN);
  assert.equal(many.rows.length, MAX_ROWS);
  assert.deepEqual(codes(many.problems), ['too_many_rows']);
  assert.match(many.problems[0]?.detail ?? '', /25 rows/);

  const wide = readTable(`Northwind Fabrication|Tulsa, OK|${'n'.repeat(MAX_CELL_CHARS + 500)}`, PLAIN);
  assert.equal(wide.rows[0]?.values['note']?.length, MAX_CELL_CHARS);
  assert.equal(wide.rows[0]?.cells[2]?.length, MAX_CELL_CHARS);
  assert.deepEqual(codes(wide.problems), ['cell_truncated']);

  const filler = `${'x'.repeat(99)}\n`.repeat(MAX_INPUT_CHARS / 100);
  const big = readTable(`${line}\n${filler}${line}`, PLAIN);
  assert.equal(big.rows.length, 1, 'the row past the cap is not read');
  assert.deepEqual(codes(big.problems), ['input_truncated']);
});

test('readTable: the site\'s own not-found words and shapes reach the reader', () => {
  const got = readTable('Northwind Fabrication|TBD|note', PLAIN, { notFound: ['tbd'] });
  assert.deepEqual(got.rows[0]?.notFound, ['city']);
  assert.equal(got.rows[0]?.values['city'], '');
  // Without the site's shapes the two link columns cannot be told apart, so nothing is rejoined.
  const cells = ['Avery|Cole', 'Buyer', 'not found', 'not found', 'https://social.example/in/avery-cole', 'https://social.example/company/northwind'].join('|');
  assert.equal(readTable(cells, CONTACTS).rows[0]?.status, 'long');
  const withShapes = readTable(cells, CONTACTS, { shapes: SHAPES });
  assert.equal(withShapes.rows[0]?.status, 'repaired');
  assert.equal(withShapes.rows[0]?.values['person'], 'Avery/Cole');
});

test('readTable: multiline cells keep their marks; other columns do not gain line breaks', () => {
  const got = readTable('avery@northwind.example|*Dock* hours\\n|Hi **Avery**,\\n\\n- one\\n- two_three', MESSAGES);
  const row = got.rows[0];
  assert.ok(row);
  assert.equal(row.values['subject'], 'Dock hours\\n');
  assert.equal(row.values['body'], 'Hi **Avery**,\n\n- one\n- two_three');
  assert.equal(row.values['subject']?.includes('\n'), false);
});

test('readTable: a second table is read only when the shape declares one', () => {
  const text = [NW.join('|'), '---', 'Avery Cole|Buyer|avery@northwind.example|(918) 555-0103|not found|not found'].join('\n');
  const one = readTable(text, SUPPLIERS);
  assert.deepEqual(one.rows.map((r) => r.section), [0, 0]);
  assert.deepEqual(codes(one.problems), ['unexpected_separator', 'short_row']);
  const two = readTable(text, packShape(SUPPLIERS, { second: CONTACTS }));
  assert.deepEqual(two.rows.map((r) => r.section), [0, 1]);
  assert.deepEqual(Object.keys(two.rows[1]?.values ?? {}), CONTACTS.columns);
  assert.deepEqual(codes(two.problems), []);
  // Only the first separator splits; a later one inside the second table carries nothing.
  const three = readTable(`${text}\n---\nJordan Reyes|Buyer|jordan@northwind.example|not found|not found|not found`, packShape(SUPPLIERS, { second: CONTACTS }));
  assert.deepEqual(three.rows.map((r) => r.section), [0, 1, 1]);
});

test('readTableLink: what buildLink wrote comes back under its columns', () => {
  const link = supplierLink([NW, ['Bluebonnet Castings', 'Waco, TX', 'Iron castings', 'Purchasing lead', '(254) 555-0101', 'buy@bluebonnet.example', 'bluebonnet.example', 'Ships weekly']]);
  assert.equal(link.includes('?k=supplier&p=suppliers-v1#d='), true, 'the shape is in the query and the rows are in the fragment');
  const got = readTableLink(link, PACKS, { ...OPTIONS, expectCount: true });
  assert.equal(got.ok, true);
  assert.equal(got.complete, true);
  assert.equal(got.declaredCount, 2);
  assert.deepEqual(got.problems, []);
  assert.deepEqual(got.repairs, []);
  assert.deepEqual(got.rows.map((r) => r.values['name']), ['Northwind Fabrication', 'Bluebonnet Castings']);
});

test('readTableLink: a link cut short is reported through the end marker', () => {
  const whole = supplierLink([NW, NW, NW]);
  const cut = whole.slice(0, whole.lastIndexOf('%0A')) + '&n=3';
  const got = readTableLink(cut, PACKS, OPTIONS);
  assert.equal(got.rows.length, 2);
  assert.equal(got.complete, false);
  assert.deepEqual(codes(got.problems), ['count_mismatch']);
  const unmarked = readTableLink(whole.replace(/&n=3$/, ''), PACKS, { ...OPTIONS, expectCount: true });
  assert.deepEqual(codes(unmarked.problems), ['count_missing']);
});

test('readTableLink: a line break in a multiline cell reads the same with the backslash raw or as %5C', () => {
  const raw = 'https://example.com/add?k=message&p=messages-v1#d=avery@northwind.example%7CDock%20hours%7CHi%20Avery,\\n\\nThanks.&n=1';
  const encoded = raw.replaceAll('\\', '%5C');
  assert.notEqual(raw, encoded);
  for (const link of [raw, encoded]) {
    const got = readTableLink(link, PACKS, OPTIONS);
    assert.equal(got.rows[0]?.values['body'], 'Hi Avery,\n\nThanks.');
    assert.deepEqual(got.problems, []);
    assert.equal(got.complete, true);
  }
});

test('the row reader keeps a bare line of dashes and still drops a markdown delimiter row', () => {
  const rows = (fragment: string): string[][] => decodeFragment(fragment).rows;
  // Between rows written as markdown table rows, the separator of ENCODING.md 6.11 survives.
  assert.deepEqual(rows('#d=%7Ca%7Cb%7C%0A---%0A%7Cc%7Cd%7C'), [['a', 'b'], ['---'], ['c', 'd']]);
  assert.deepEqual(rows('#d=a%7Cb%0A---%0Ac%7Cd'), [['a', 'b'], ['---'], ['c', 'd']]);
  // A delimiter row has pipes, even in a one-column table, and carries nothing.
  assert.deepEqual(rows('#d=%7Ca%7Cb%7C%0A%7C---%7C---%7C%0A%7Cc%7Cd%7C'), [['a', 'b'], ['c', 'd']]);
  assert.deepEqual(rows('#d=%7Ca%7C%0A%7C---%7C%0A%7Cc%7C'), [['a'], ['c']]);
  assert.deepEqual(rows('#d=%7Ca%7Cb%7C%0A:---%7C---:%0A%7Cc%7Cd%7C'), [['a', 'b'], ['c', 'd']]);
});

test('readTableLink: never throws, and a link that is not one reads as nothing', () => {
  const junk: unknown[] = [null, undefined, 7, {}, '', '#', '?', '?#', 'https://example.com/add', '#d=%', '#d=%E0%A4%A', '?p=suppliers-v1#d', '?p=suppliers-v1#d=', '?p=suppliers-v1#n=4', '#c=!!!!', '?p=suppliers-v1#c=%%%', '?p=__proto__#d=a%7Cb', '?p=suppliers-v1&x=__proto__#d=a%7Cb'];
  for (const link of junk) {
    const got = readTableLink(link as string, PACKS, OPTIONS);
    assert.ok(Array.isArray(got.rows) && Array.isArray(got.problems), String(link));
    assert.equal(got.rows.length <= 1, true);
  }
  assert.deepEqual(linkParts('https://example.com/add?k=a#d=b?c#e'), { base: 'https://example.com/add', query: 'k=a', fragment: 'd=b?c#e' });
  assert.deepEqual(linkParts(null as unknown as string), { base: '', query: '', fragment: '' });
});

test('every reader survives a seeded storm of junk', () => {
  let seed = 20261209;
  const next = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed;
  };
  const alphabet = ['|', '\\', '\n', '-', '*', '_', '`', '"', '%', '&', '=', '#', '?', ' ', 'a', '7', '@', '.', '/', '(', ')', ',', 'x_', '__proto__', '\u2014', '\u{1F600}', '%7C', '%0A', '---', 'not found', '\\n', '\r'];
  for (let round = 0; round < 400; round++) {
    let s = '';
    const length = next() % 60;
    for (let i = 0; i < length; i++) s += alphabet[next() % alphabet.length];
    tableShape(s, PACKS, OPTIONS);
    for (const p of PACKS) {
      const got = readTable(s, packShape(p, { second: CONTACTS }), OPTIONS);
      for (const row of got.rows) for (const key of Object.keys(row.values)) assert.equal(row.values[key]?.includes('|'), false, 'a stored value holds a pipe');
    }
    const viaLink = readTableLink(`https://example.com/add?${s}#d=${s}`, PACKS, OPTIONS);
    for (const row of viaLink.rows) for (const key of Object.keys(row.values)) assert.equal(row.values[key]?.includes('|'), false, 'a stored value holds a pipe');
    readTableLink(s, PACKS, OPTIONS);
    stripMarks(s);
    isNotFound(s);
    restoreLineBreaks(s);
    rejoinCells(splitCells(s), SUPPLIERS.columns);
  }
});

// ------------------------------------------------------------- round trip

test('roundTripCheck: a prompt\'s own example must come back under its own columns', () => {
  const link = 'https://example.com/add?k=supplier&p=suppliers-v1&x=x_units&mode=account';
  const second = [['Avery Cole', 'Plant manager', 'avery@northwind.example', '(918) 555-0103', 'https://social.example/in/avery-cole', 'not found']];
  const good = roundTripCheck({ link, rows: [[...NW, '40']], second }, PACKS, OPTIONS);
  assert.deepEqual(good.failures, []);
  assert.equal(good.ok, true);
  assert.match(good.link, /^https:\/\/example\.com\/add\?k=supplier&p=suppliers-v1&x=x_units&mode=account#d=/);

  const fails = (c: Parameters<typeof roundTripCheck>[0], pattern: RegExp): void => {
    const got = roundTripCheck(c, PACKS, OPTIONS);
    assert.equal(got.ok, false);
    assert.match(got.failures.join('\n'), pattern);
  };
  // The example forgot the extra column the link names.
  fails({ link, rows: [NW], second }, /short_row|8 cells for 9 columns/);
  // The prompt asks for a column the link does not name. The reader would fold the stray cell into its
  // neighbour and say "repaired"; the check is what stops that prompt from shipping.
  fails({ link: 'https://example.com/add?k=supplier&p=suppliers-v1', rows: [[...NW, '40']] }, /rejoined_cells[^]*9 cells for 8 columns[^]*read as repaired/);
  fails({ link: 'https://example.com/add?k=plain&p=plain-v1', rows: [['Northwind Fabrication', 'Tulsa, OK', 'A note', '40']] }, /long_row[^]*read as long/);
  // The link names a pack the site no longer declares.
  fails({ link: 'https://example.com/add?k=supplier&p=suppliers-v0', rows: [NW] }, /unknown_pack/);
  // The example has a second table and the mode declares none.
  fails({ link: 'https://example.com/add?k=supplier&p=suppliers-v1', rows: [NW], second }, /unexpected_separator|table 2/);
  // An extras list the reader cannot take whole.
  fails({ link: 'https://example.com/add?k=supplier&p=suppliers-v1&x=x_units,Units', rows: [[...NW, '40', '12']] }, /bad_extra/);
  // An example that only reads after a repair is not a clean example.
  fails({ link: 'https://example.com/add?k=supplier&p=suppliers-v1', rows: [['**Northwind Fabrication**', ...NW.slice(1)]] }, /markdown_marks/);
});

// ---------------------------------------------------------- hostile input

/** Run it, hold it to a time budget that a linear scan meets many times over and a quadratic one cannot. */
function within<T>(ms: number, label: string, run: () => T): T {
  const started = performance.now();
  const out = run();
  const took = performance.now() - started;
  assert.ok(took < ms, `${label} took ${took.toFixed(0)} ms (budget ${ms} ms)`);
  return out;
}
const BUDGET = 1500;

test('hostile: 20,000 stars, and other long runs of one character, cost linear time', () => {
  const stars = '*'.repeat(20_000);
  within(BUDGET, 'stripMarks on stars', () => assert.equal(stripMarks(stars), ''));
  within(BUDGET, 'isNotFound on stars', () => assert.equal(isNotFound(stars), false));
  within(BUDGET, 'stars around a value', () => assert.equal(stripMarks(`${stars}not found${stars}`), 'not found'));
  within(BUDGET, 'stars in a row', () => {
    const some = '*'.repeat(4000);
    const got = readTable(`${some}Northwind${some}|${some}|${some}x`, PLAIN);
    assert.deepEqual({ ...got.rows[0]?.values }, { name: 'Northwind', city: '', note: 'x' });
    assert.deepEqual(codes(got.problems), []);
    // Past the cell cap the cell is cut before it is read, and the cut is reported.
    const cut = readTable(`${stars}Northwind${stars}|Tulsa|x`, PLAIN);
    assert.deepEqual({ ...cut.rows[0]?.values }, { name: '', city: 'Tulsa', note: 'x' });
    assert.deepEqual(codes(cut.problems), ['cell_truncated']);
  });
  within(BUDGET, 'stars in a link', () => {
    const some = '*'.repeat(4000);
    const got = readTableLink(`https://example.com/add?k=plain&p=plain-v1#d=${some}%7C${some}%7C${some}`, PACKS, OPTIONS);
    assert.deepEqual(got.rows.map((row) => ({ ...row.values })), [{ name: '', city: '', note: '' }], 'cells of nothing but marks are empty values');
  });
  // Each of these is a character some scan in the reader steps over; a million of each, as a value, a row and a link.
  for (const ch of ['*', '_', '`', '"', '\\', '-', ' ', '.', '(', ')', '@', '/', 'a', '7', '+', ':', '%', '\u2014']) {
    const run = ch.repeat(1_000_000);
    within(BUDGET, `stripMarks on ${JSON.stringify(ch)}`, () => stripMarks(run));
    within(BUDGET, `isNotFound on ${JSON.stringify(ch)}`, () => isNotFound(`not found (${run})`));
    within(BUDGET, `restoreLineBreaks on ${JSON.stringify(ch)}`, () => restoreLineBreaks(run));
    within(BUDGET, `shapes on ${JSON.stringify(ch)}`, () => {
      for (const shape of SHAPES.values()) shape(run);
    });
    within(BUDGET, `readTable on ${JSON.stringify(ch)}`, () => readTable(`${run}|${run}|${run}|${run}`, SUPPLIERS, OPTIONS));
    within(BUDGET, `tableShape on ${JSON.stringify(ch)}`, () => tableShape(`k=${run}&p=${run}&x=${run}&mode=${run}`, PACKS, OPTIONS));
  }
  // The alternations that make a backtracking pattern quadratic: marks between spaces, and near-misses of each shape.
  for (const unit of ['* ', '_a', ' _', '"a', 'a@', 'a.', '1 ', '1-', '(1)', 'x1', '\\n', '\\\\', '\\|', '|\\', '--- ', 'not found ']) {
    const run = unit.repeat(400_000);
    within(BUDGET, `stripMarks on ${JSON.stringify(unit)} repeated`, () => stripMarks(run));
    within(BUDGET, `isNotFound on ${JSON.stringify(unit)} repeated`, () => isNotFound(run));
    within(BUDGET, `restoreLineBreaks on ${JSON.stringify(unit)} repeated`, () => restoreLineBreaks(run));
    within(BUDGET, `splitCells on ${JSON.stringify(unit)} repeated`, () => splitCells(run));
    within(BUDGET, `readTable on ${JSON.stringify(unit)} repeated`, () => readTable(run, packShape(SUPPLIERS, { second: CONTACTS }), OPTIONS));
  }
});

test('hostile: __proto__ and friends as an extras key name no column and touch no prototype', () => {
  for (const key of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', 'x___proto__']) {
    const link = `https://example.com/add?k=supplier&p=suppliers-v1&x=${key}#d=${NW.join('%7C')}%7Cpolluted`;
    const got = readTableLink(link, PACKS, OPTIONS);
    if (key === 'x___proto__') {
      // A legal extra key that merely looks alarming: it is a column like any other.
      assert.deepEqual(got.shape.columns.at(-1), 'x___proto__');
      assert.equal(got.rows[0]?.values['x___proto__'], 'polluted');
    } else {
      assert.deepEqual(got.shape.columns, SUPPLIERS.columns, key);
      assert.deepEqual(codes(got.shape.problems), ['bad_extra'], key);
      assert.equal(got.shape.exact, false);
      assert.equal(got.rows[0]?.status, 'long', 'a row whose columns could not be taken whole is held back, not guessed at');
    }
    assert.equal(Object.getPrototypeOf(got.rows[0]?.values ?? {}), null);
  }
  assert.equal(({} as Record<string, unknown>)['polluted'], undefined);
  assert.equal(Object.keys(Object.prototype).length, 0);
  // The site's own label list cannot be used to do it either.
  const labels = extrasFromKeys(['x_units'], [{ key: '__proto__', label: 'Proto' }, JSON.parse('{"__proto__": {"label": "x"}, "key": "x_units", "label": "Units on site"}')]);
  assert.deepEqual(labels, [{ key: 'x_units', label: 'Units on site' }]);
});

test('hostile: 500 pipes in one row are held back in linear time, and 200,000 are too', () => {
  const row = `${NW.join('|')}${'|'.repeat(500)}x`;
  const got = within(BUDGET, '500 pipes', () => readTable(row, SUPPLIERS, OPTIONS));
  assert.equal(got.rows.length, 1);
  assert.equal(got.rows[0]?.status, 'long');
  assert.deepEqual(codes(got.problems), ['long_row']);
  assert.equal((got.rows[0]?.cells.length ?? 0) <= MAX_CELLS, true);
  // As a link, where the codec splits first.
  const link = `https://example.com/add?k=supplier&p=suppliers-v1#d=${encodeURIComponent(row)}`;
  const viaLink = within(BUDGET, '500 pipes in a link', () => readTableLink(link, PACKS, OPTIONS));
  assert.equal(viaLink.rows[0]?.status, 'long');
  // 500 empty cells past the end carry nothing: the row is whole.
  const padded = within(BUDGET, '500 trailing pipes', () => readTable(`${NW.join('|')}${'|'.repeat(500)}`, SUPPLIERS, OPTIONS));
  assert.equal(padded.rows[0]?.status, 'ok');
  // Shaped cells all the way along, so every candidate join has something to weigh.
  const shaped = Array.from({ length: 501 }, (_, i) => (i % 2 ? 'info@northwind.example' : '(918) 555-0100')).join('|');
  within(BUDGET, '500 pipes between shaped cells', () => readTable(shaped, SUPPLIERS, OPTIONS));
  // Exactly at the rejoin limit, with long cells.
  const atLimit = ['A', 'B', 'C', 'D', ...NW].map((c) => c + ' y'.repeat(900)).join('|');
  within(BUDGET, 'rejoin at the limit with long cells', () => readTable(atLimit, SUPPLIERS, OPTIONS));
  for (const sep of ['|', '\\|', '| |', '|-', '|:-:', '||\n']) {
    const many = sep.repeat(200_000);
    within(BUDGET, `${JSON.stringify(sep)} repeated as text`, () => readTable(many, packShape(SUPPLIERS, { second: CONTACTS }), OPTIONS));
    within(BUDGET, `${JSON.stringify(sep)} repeated in a link`, () => readTableLink(`https://example.com/add?p=suppliers-v1&mode=account#d=${encodeURIComponent(many)}`, PACKS, OPTIONS));
    within(BUDGET, `${JSON.stringify(sep)} repeated to rejoin`, () => rejoinCells(splitCells(many.slice(0, 2000)), SUPPLIERS.columns));
  }
});

test('hostile: an extras list of 1,000 keys is not read, in linear time', () => {
  const keys = Array.from({ length: 1000 }, (_, i) => `x_k${i}`);
  const asList = within(BUDGET, 'extrasFromKeys', () => extrasFromKeys(keys));
  assert.equal(asList.length, MAX_EXTRAS);
  assert.deepEqual(asList.map((c) => c.key), keys.slice(0, MAX_EXTRAS));
  const added = within(BUDGET, 'withExtras', () => withExtras(SUPPLIERS, keys.map((key) => ({ key, label: key }))));
  assert.equal(added.columns.length, SUPPLIERS.columns.length + MAX_EXTRAS);
  // In a link the field is over the length cap, so none of it is read and the rows are not guessed at.
  const query = `k=supplier&p=suppliers-v1&x=${keys.join(',')}`;
  assert.ok(keys.join(',').length > MAX_QUERY_VALUE);
  const shape = within(BUDGET, 'tableShape', () => tableShape(query, PACKS, OPTIONS));
  assert.deepEqual(shape.columns, SUPPLIERS.columns);
  assert.deepEqual(codes(shape.problems), ['query_value_too_long']);
  assert.equal(shape.exact, false);
  // Under the length cap but over the count: the first eight are kept and the rest reported.
  const short = `k=supplier&p=suppliers-v1&x=${Array.from({ length: 100 }, (_, i) => `x_${i}`).join(',')}`;
  const capped = tableShape(short, PACKS, OPTIONS);
  assert.equal(capped.extras.length, MAX_EXTRAS);
  assert.deepEqual(codes(capped.problems), ['too_many_extras']);
  // A million of them, and a million fields, and a million commas.
  within(BUDGET, 'a million keys', () => extrasFromKeys(Array.from({ length: 1_000_000 }, () => 'x_a')));
  within(BUDGET, 'a million fields', () => tableShape('a=1&'.repeat(1_000_000) + 'p=plain-v1', PACKS, OPTIONS));
  within(BUDGET, 'a million commas', () => tableShape(`p=plain-v1&x=${','.repeat(1_000_000)}`, PACKS, OPTIONS));
  within(BUDGET, 'a million stray fields with no equals', () => tableShape('&'.repeat(1_000_000), PACKS, OPTIONS));
});

test('hostile: a pasted answer of many lines, long lines and long headers costs linear time', () => {
  const header = `| ${SUPPLIERS.labels.join(' | ')} |`;
  const rule = `|${SUPPLIERS.labels.map(() => '---').join('|')}|`;
  const row = `| ${NW.join(' | ')} |`;
  const table = [header, rule, ...Array.from({ length: 20_000 }, () => row)].join('\n');
  const got = within(BUDGET, '20,000 table rows', () => readTable(table, SUPPLIERS, OPTIONS));
  assert.equal(got.rows.length, MAX_ROWS);
  // Every row disagreeing with the header: skipped rows are listed, with a cap on what is kept of each.
  const bad = [header, rule, ...Array.from({ length: 20_000 }, () => `${row} extra |`)].join('\n');
  const skipped = within(BUDGET, '20,000 disagreeing rows', () => readTable(bad, SUPPLIERS, OPTIONS));
  assert.equal(skipped.rows.length, 0);
  assert.equal(skipped.skipped.length, MAX_ROWS, 'skipped rows count toward the row cap');
  // 20,000 of these rows are also more text than a reader takes in, which is reported once.
  assert.deepEqual([...new Set(codes(skipped.problems))], ['input_truncated', 'row_disagrees_with_header', 'too_many_rows']);
  assert.equal(skipped.problems.length, MAX_ROWS + 2);
  assert.equal(skipped.skipped.every((row) => row.first.length <= 80), true);
  // Separators and headers over and over.
  const churn = Array.from({ length: 50_000 }, (_, i) => (i % 3 === 0 ? '---' : i % 3 === 1 ? header : rule)).join('\n');
  within(BUDGET, 'separators and headers repeated', () => readTable(churn, packShape(SUPPLIERS, { second: CONTACTS }), OPTIONS));
  within(BUDGET, 'a million blank lines', () => readTable('\n'.repeat(1_000_000), SUPPLIERS, OPTIONS));
  within(BUDGET, 'a million one-pipe lines', () => readTable('|\n'.repeat(1_000_000), SUPPLIERS, OPTIONS));
});

// ----------------------------------------------------------------- the docs

test('every table repair and problem code is named in ENCODING.md', () => {
  const doc = readRepoText('ENCODING.md');
  for (const code of [...TABLE_REPAIR_CODES, ...TABLE_PROBLEM_CODES]) {
    assert.ok(doc.includes(`\`${code}\``), `ENCODING.md does not name the code "${code}"`);
  }
  assert.equal(new Set([...TABLE_REPAIR_CODES, ...TABLE_PROBLEM_CODES]).size, TABLE_REPAIR_CODES.length + TABLE_PROBLEM_CODES.length);
});

test('ENCODING.md states the limits the reader enforces', () => {
  const doc = readRepoText('ENCODING.md');
  assert.ok(doc.includes('^x_[a-z0-9_]{1,24}$'));
  for (const [limit, text] of [
    [MAX_EXTRAS, '8 extra columns'],
    [MAX_REJOIN, 'more than 4 cells too long'],
    [MAX_ROWS, '5,000 rows'],
    [MAX_QUERY_VALUE, '1,024 characters'],
    [MAX_CELL_CHARS, '10,000 characters'],
  ] as const) {
    assert.ok(doc.includes(text), `ENCODING.md does not say "${text}" (${limit})`);
    assert.equal(Number(text.replace(/[^0-9]/g, '').slice(0, String(limit).length)), limit);
  }
});
