/**
 * The lab's chart page: its built files are current, its examples do what they say, and it writes text only.
 * Below it, the gallery page (several pictures in one link): its reader, its caps, its prompt and its finder.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { roundTripCheck, tableShape } from '../src/table.ts';
import type { ColumnPack, ReadLinkOptions, TableResult } from '../src/table.ts';
import { REPO_ROOT, readRepoText } from './support/files.ts';

interface Chosen {
  pack: string;
  extras: string;
  mode: string;
}
interface Example {
  id: string;
  label: string;
  chosen: Chosen;
  text: string;
  expect: { status: string[]; sections?: number[]; repairs: string[]; problems: string[]; skipped?: number };
}
interface Summary {
  source: string;
  pack: string | null;
  status: string[];
  sections: number[];
  skipped: number;
  repairs: string[];
  problems: string[];
}
interface ChartModule {
  PACKS: ColumnPack[];
  CHOICES: { pack: string; kind: string; rows: string[][] }[];
  PEOPLE_ROWS: string[][];
  readerOptions(chosen: Chosen): ReadLinkOptions;
  chosenQuery(chosen: Chosen): string;
  linkBase(base: string, chosen: Chosen): string;
  promptFor(base: string, chosen: Chosen): string;
  examples(base: string): Example[];
  readPasted(text: string, chosen: Chosen, origin: string): { source: string; link: string | null; result: TableResult };
  render(doc: unknown, mount: unknown, read: unknown, view?: { order?: string }): Summary;
}

const ORIGIN = 'https://lab.example';
const BASE = `${ORIGIN}/chart`;
// The page is plain JavaScript with relative imports, so the tests run the file the browser runs.
const chart = (await import(pathToFileURL(join(REPO_ROOT, 'lab/public/chart.js')).href)) as ChartModule;

test('lab: the built codec.js and table.js match the sources they are built from', () => {
  const run = spawnSync(process.execPath, [join(REPO_ROOT, 'lab/scripts/build.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(run.status, 0, `${run.stdout}${run.stderr}\nRun "npm run build" in lab/.`);
});

test('lab chart: the page never builds markup from a string, and makes no request', () => {
  const js = readRepoText('lab/public/chart.js');
  const html = readRepoText('lab/public/chart.html');
  for (const sink of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'DOMParser', 'srcdoc', 'eval(', 'new Function', 'createContextualFragment']) {
    assert.equal(js.includes(sink), false, `chart.js uses ${sink}`);
    assert.equal(html.includes(sink), false, `chart.html uses ${sink}`);
  }
  for (const call of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource']) {
    assert.equal(js.includes(call), false, `chart.js calls ${call}`);
  }
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'chart.html has an inline event handler');
  assert.equal((html.match(/<script/g) ?? []).length, 1);
  assert.ok(html.includes('<script type="module" src="/chart.js"></script>'));
});

for (const example of chart.examples(BASE)) {
  test(`lab chart example: ${example.id}`, () => {
    const read = chart.readPasted(example.text, example.chosen, ORIGIN);
    const { result } = read;
    assert.deepEqual(result.rows.map((r) => r.status), example.expect.status, 'status');
    if (example.expect.sections) assert.deepEqual(result.rows.map((r) => r.section), example.expect.sections, 'sections');
    assert.deepEqual(result.repairs.map((r) => r.code), example.expect.repairs, 'repairs');
    assert.deepEqual(result.problems.map((p) => p.code), example.expect.problems, 'problems');
    assert.equal(result.skipped.length, example.expect.skipped ?? 0, 'skipped');
    // A link carries its rows in the fragment and only names in the query.
    if (read.link) {
      const query = read.link.slice(read.link.indexOf('?') + 1, read.link.indexOf('#'));
      assert.match(query, /^[a-z0-9_=&,-]+$/, 'the query holds names only');
      assert.equal(read.link.startsWith(`${BASE}?`), true);
    }
  });
}

// A stand-in for the DOM that keeps what it is given and refuses markup.
class FakeNode {
  tag: string;
  className = '';
  colSpan = 1;
  kids: (FakeNode | string)[] = [];
  constructor(tag: string) {
    this.tag = tag;
  }
  set textContent(value: string) {
    this.kids = [String(value)];
  }
  get textContent(): string {
    return this.kids.map((k) => (typeof k === 'string' ? k : k.textContent)).join('');
  }
  get childNodes(): (FakeNode | string)[] {
    return this.kids;
  }
  append(...kids: (FakeNode | string)[]): void {
    this.kids.push(...kids);
  }
  replaceChildren(...kids: (FakeNode | string)[]): void {
    this.kids = [...kids];
  }
  set innerHTML(_value: string) {
    throw new Error('the page set innerHTML');
  }
  set outerHTML(_value: string) {
    throw new Error('the page set outerHTML');
  }
  insertAdjacentHTML(): void {
    throw new Error('the page called insertAdjacentHTML');
  }
}
function fakeDocument(): { doc: { createElement(tag: string): FakeNode }; tags: Set<string> } {
  const tags = new Set<string>();
  return {
    tags,
    doc: {
      createElement(tag: string): FakeNode {
        tags.add(tag);
        return new FakeNode(tag);
      },
    },
  };
}
const texts = (node: FakeNode | string, out: string[] = []): string[] => {
  if (typeof node === 'string') out.push(node);
  else for (const kid of node.kids) texts(kid, out);
  return out;
};
const PLAIN_TAGS = ['p', 'dl', 'dt', 'dd', 'div', 'table', 'caption', 'thead', 'tbody', 'tr', 'th', 'td', 'code', 'span', 'h3', 'ul', 'li'];

test('lab chart: every example renders, and the summary it exposes holds codes and counts only', () => {
  for (const example of chart.examples(BASE)) {
    for (const order of ['wire', 'display']) {
      const { doc, tags } = fakeDocument();
      const mount = new FakeNode('div');
      const read = chart.readPasted(example.text, example.chosen, ORIGIN);
      const summary = chart.render(doc, mount, read, { order });
      assert.deepEqual(summary.status, example.expect.status, example.id);
      assert.deepEqual(summary.repairs, example.expect.repairs, example.id);
      assert.deepEqual(summary.problems, example.expect.problems, example.id);
      for (const tag of tags) assert.ok(PLAIN_TAGS.includes(tag), `${example.id} made a <${tag}>`);
      assert.ok(mount.textContent.length > 0);
      assert.equal(JSON.stringify(summary).includes('northwind'), false, 'a cell value reached the summary');
    }
  }
});

test('lab chart: markup in a cell, a key or a header is shown as text and makes no element', () => {
  const nasty = '<img src=x onerror=alert(1)>';
  const script = '<script>alert(1)</script>';
  const cases: { text: string; chosen: Chosen; unread?: boolean }[] = [
    // Held back as too long: the cells are shown as they arrived.
    { text: chart.examples(BASE).find((e) => e.id === 'lies')?.text ?? '', chosen: { pack: 'suppliers-v1', extras: '', mode: '' } },
    // Filed under columns, in a pasted answer, with markup for a header and in the typed extras.
    { text: `${nasty} | ${script} | "><svg onload=alert(1)>\n---\n${script}|${nasty}|a|b|c|d`, chosen: { pack: 'messages-v1', extras: `x_a,${script}`, mode: 'people' } },
    // Skipped under a header: the start of the row is shown.
    { text: `| To | Subject | Body |\n|---|---|---|\n| ${nasty} | b | c | d |`, chosen: { pack: 'messages-v1', extras: '', mode: '' } },
    // A link whose query is markup: the pack is unknown, so its rows are not read at all.
    { text: `https://lab.example/chart?k=${encodeURIComponent(script)}&p=${encodeURIComponent(nasty)}&x=${encodeURIComponent(script)}#d=${encodeURIComponent(nasty)}`, chosen: { pack: 'venues-v1', extras: '', mode: '' }, unread: true },
  ];
  for (const c of cases) {
    const { doc, tags } = fakeDocument();
    const mount = new FakeNode('div');
    chart.render(doc, mount, chart.readPasted(c.text, c.chosen, ORIGIN), { order: 'wire' });
    for (const tag of tags) assert.ok(PLAIN_TAGS.includes(tag), `made a <${tag}>`);
    const shown = texts(mount);
    if (c.unread) assert.ok(shown.some((t) => t.startsWith('Nothing was read')), 'an unknown pack reads nothing');
    else assert.ok(shown.some((t) => t.includes('<')), 'the markup is on the page, as text');
  }
});

test('lab chart: the round-trip check passes for every prompt the page can produce (ENCODING.md 6.15)', () => {
  for (const choice of chart.CHOICES) {
    for (const mode of ['', 'people']) {
      for (const extras of ['', 'x_units, x_vendor']) {
        const chosen = { pack: choice.pack, extras, mode };
        const options = chart.readerOptions(chosen);
        const link = chart.linkBase(BASE, chosen);
        const shape = tableShape(chart.chosenQuery(chosen), chart.PACKS, options);
        const rows = choice.rows.map((row) => [...row, ...(extras ? ['40', 'Acme Supply'] : [])]);
        const got = roundTripCheck(mode ? { link, rows, second: chart.PEOPLE_ROWS } : { link, rows }, chart.PACKS, options);
        assert.deepEqual(got.failures, [], `${choice.pack} mode=${mode} extras=${extras}`);
        // The prompt lists the same columns, in the same order, as the link it hands out names.
        const prompt = chart.promptFor(BASE, chosen);
        assert.ok(prompt.includes(`\n${shape.labels.join(' | ')}\n`), 'the prompt lists the columns in wire order');
        assert.ok(prompt.includes(`${link}#d=ENCODED_TEXT&n=`), 'the prompt hands out the link the check read');
        assert.equal(prompt.includes('---'), mode !== '', 'the separator is asked for only with a second table');
        if (shape.second) assert.ok(prompt.includes(shape.second.labels.join(' | ')));
      }
    }
  }
});

test('lab chart: typed extras that are not keys are reported by the reader, not dropped by the page', () => {
  const chosen = { pack: 'suppliers-v1', extras: 'x_units Units', mode: '' };
  const read = chart.readPasted('Northwind Fabrication|Tulsa, OK|Steel frames|Plant manager|(918) 555-0100|info@northwind.example|northwind.example|note|40', chosen, ORIGIN);
  assert.deepEqual(read.result.shape.problems.map((p) => p.code), ['bad_extra']);
  assert.deepEqual(read.result.shape.columns.at(-1), 'x_units');
  // The link the prompt hands out names only what the reader accepted.
  assert.equal(chart.linkBase(BASE, chosen), `${BASE}?k=supplier&p=suppliers-v1&x=x_units`);
});

// ------------------------------------------------------------ the gallery page

interface Note {
  code: string;
  detail: string;
}
interface GalleryPicture {
  k: number;
  caption: string;
  captionLength: number;
  status: 'ok' | 'bad' | 'missing';
  shapes: unknown[];
  badShapes: number;
  problems: Note[];
}
interface Gallery {
  situation: string;
  pictures: GalleryPicture[];
  declared: number | null;
  arrived: number;
  marker: 'right' | 'wrong' | 'missing';
  complete: boolean;
  problems: Note[];
  repairs: Note[];
  length: number;
}
interface GallerySummary {
  pictures: number;
  readable: number;
  status: string[];
  shapes: number[];
  badShapes: number[];
  marker: string;
  complete: boolean;
  problems: string[];
  pictureProblems: string[][];
  repairs: string[];
}
interface GallerySample {
  id: string;
  label: string;
  situation: string;
  pictures: { caption: string; code: string }[];
}
interface PromptChoices {
  situation: string;
  count?: number | string;
  twists?: string | string[];
}
interface GalleryModule {
  MAX_PICTURES: number;
  MAX_SHAPES_PER_PICTURE: number;
  MAX_FRAGMENT: number;
  MAX_CAPTION: number;
  MAX_SITUATION: number;
  encodeText(text: string): string;
  decodeText(raw: string): string;
  buildGalleryLink(base: string, gallery: { situation: string; pictures: { caption: string; code: string }[] }): string;
  hasGalleryFields(fragment: string): boolean;
  readGallery(fragment: string): Gallery;
  readGalleryLink(link: string): Gallery;
  summarize(gallery: Gallery): GallerySummary;
  findGalleryLink(text: string, origin: string): { link: string | null; fragment: string; how: string; gallery: Gallery; copies: number; distinct: number } | null;
  promptChoices(choices: PromptChoices): { situation: string; count: number; twists: string[]; twistsDropped: number };
  galleryPrompt(base: string, choices: PromptChoices): string;
  pictureSvg(picture: GalleryPicture, size?: number): string;
  sheetSvg(gallery: Gallery, options?: { label?: string }): string;
  render(doc: unknown, mount: unknown, gallery: Gallery): GallerySummary & { drawn: number };
}
interface DrawModule {
  drawRules(level?: number): string;
  drawInstructions(base: string, subject: string, level?: number): string;
}
interface BenchTask {
  id: string;
  mode: string;
  situation: string;
  count?: number;
  twists?: string[];
}
interface BenchModule {
  BASE: string;
  ORIGIN: string;
  TASKS: BenchTask[];
  taskPrompt(task: BenchTask): string;
  picturesAsked(task: BenchTask): number;
}

const labModule = async <T>(path: string): Promise<T> => (await import(pathToFileURL(join(REPO_ROOT, path)).href)) as T;
const gallery = await labModule<GalleryModule>('lab/public/gallery.js');
const draw = await labModule<DrawModule>('lab/public/draw.js');
const { SAMPLES } = await labModule<{ SAMPLES: GallerySample[] }>('lab/public/gallery-samples.js');
const GALLERY = `${ORIGIN}/gallery`;
const SAMPLE = SAMPLES[0] as GallerySample;
const sampleLink = gallery.buildGalleryLink(GALLERY, SAMPLE);
const codes = (notes: Note[]): string[] => notes.map((n) => n.code);
const nodes = (node: FakeNode | string, tag: string, out: FakeNode[] = []): FakeNode[] => {
  if (typeof node === 'string') return out;
  if (node.tag === tag) out.push(node);
  for (const kid of node.kids) nodes(kid, tag, out);
  return out;
};
const GALLERY_TAGS = ['p', 'div', 'figure', 'img', 'figcaption', 'ul', 'li', 'dl', 'dt', 'dd'];
const SVG_TAGS = ['svg', 'defs', 'clipPath', 'g', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'path', 'text', 'filter', 'feGaussianBlur', 'feTurbulence', 'feColorMatrix', 'linearGradient', 'radialGradient', 'stop'];
/** The element names in a piece of SVG markup. Escaped text makes none. */
const svgTags = (svg: string): string[] => [...svg.matchAll(/<\/?([A-Za-z][A-Za-z0-9]*)/g)].map((m) => m[1] ?? '');
const svgOfImage = (img: FakeNode): string => {
  const src = (img as unknown as { src: string }).src;
  assert.ok(src.startsWith('data:image/svg+xml;charset=utf-8,'), 'a picture is an image with an SVG source');
  return decodeURIComponent(src.slice(src.indexOf(',') + 1));
};
// Controls, and the marks that reorder text on screen.
const CONTROLS = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/;

test('lab gallery: the page never builds markup from a string, makes no request and has no inline handler', () => {
  const html = readRepoText('lab/public/gallery.html');
  for (const file of ['lab/public/gallery.js', 'lab/public/gallery-samples.js', 'lab/public/gallery.html']) {
    const text = readRepoText(file);
    for (const sink of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'DOMParser', 'srcdoc', 'eval(', 'new Function', 'createContextualFragment']) {
      assert.equal(text.includes(sink), false, `${file} uses ${sink}`);
    }
    for (const call of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource']) {
      assert.equal(text.includes(call), false, `${file} calls ${call}`);
    }
  }
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'gallery.html has an inline event handler');
  assert.equal(/javascript:/i.test(html), false, 'gallery.html has a javascript: address');
  assert.equal((html.match(/<script/g) ?? []).length, 1);
  assert.ok(html.includes('<script type="module" src="/gallery.js"></script>'));
  assert.ok(html.includes('not photos'), 'the page says what the pictures are');
  assert.ok(readRepoText('lab/public/index.html').includes('<a href="/gallery">'), 'the lab index links to the page');
});

test('lab gallery: the drawing rules were factored out of draw.js and the /draw prompt did not change', () => {
  // Hashes of drawInstructions() taken at commit 7d95d24, before drawRules() existed.
  const before = [
    '1ad345a0fc4d4febc61f1232299575ee29ca4f5cc9daccea1758751bb09b14bb',
    '5d2b9a391c8ba558135ea112b2e84d1e8a2e65c0648483c82cc7d6ef71281eab',
    'bfee3fc0faed83f7e5902123da8e4416818fe8d4d681a7448b8a1eeacd39fd9d',
  ];
  before.forEach((hash, i) => {
    const prompt = draw.drawInstructions('https://lab.example/draw', 'a lighthouse on a rocky shore at sunset', i + 1);
    assert.equal(createHash('sha256').update(prompt).digest('hex'), hash, `level ${i + 1}`);
    assert.ok(prompt.includes(`\n\n${draw.drawRules(i + 1)}\n\n`), 'the prompt holds the rules as one block');
  });
});

test('lab gallery: a 4-picture link round-trips, with its data in the fragment only', () => {
  assert.equal(SAMPLES.length, 3);
  for (const sample of SAMPLES) {
    const link = gallery.buildGalleryLink(GALLERY, sample);
    assert.ok(link.startsWith(`${GALLERY}#s=`), 'nothing rides in the query');
    assert.match(link.slice(link.indexOf('#') + 1), /^[A-Za-z0-9.,!?'%_;/~&=-]+$/, 'the fragment needs no escaping in a markdown link');
    assert.ok(link.endsWith('&n=4'), 'the count goes last');
    const read = gallery.readGalleryLink(link);
    assert.equal(read.situation, sample.situation);
    assert.deepEqual(read.pictures.map((p) => p.caption), sample.pictures.map((p) => p.caption));
    assert.deepEqual(read.pictures.map((p) => p.status), ['ok', 'ok', 'ok', 'ok']);
    assert.deepEqual(read.pictures.map((p) => p.shapes.length), sample.pictures.map((p) => p.code.split(';').length));
    for (const picture of read.pictures) assert.ok(picture.shapes.length >= 12 && picture.shapes.length <= 22, `${sample.id}: 12 to 22 shapes`);
    assert.deepEqual([read.declared, read.arrived, read.marker, read.complete], [4, 4, 'right', true]);
    assert.deepEqual([read.problems, read.repairs, read.pictures.flatMap((p) => p.problems)], [[], [], []]);
    // It draws: four images, each caption as text, and the summary carries no text from the link.
    const { doc, tags } = fakeDocument();
    const mount = new FakeNode('div');
    const summary = gallery.render(doc, mount, read);
    assert.equal(summary.drawn, 4);
    assert.equal(nodes(mount, 'img').length, 4);
    for (const tag of tags) assert.ok(GALLERY_TAGS.includes(tag), `made a <${tag}>`);
    for (const caption of sample.pictures.map((p) => p.caption)) assert.ok(texts(mount).includes(caption));
    assert.equal(JSON.stringify(summary).includes(sample.pictures[0]?.caption ?? ''), false);
  }
});

test('lab gallery: text fields round-trip through the writer rule, hard characters included', () => {
  for (const text of ['Salt & pepper: 50% off (today)! #1 "deal"', "It's a_b, a+b = c? Yes.", 'Caf\u00E9 \u{1F600} na\u00EFve', '100%', 'a  b\tc']) {
    const wire = gallery.encodeText(text);
    assert.match(wire, /^[A-Za-z0-9.,!?'%_-]*$/, 'only the characters the prompt allows');
    assert.equal(gallery.decodeText(wire), text.replace(/\s+/g, ' '));
  }
  // What a writer gets wrong still reads: a stray "%", a "+", and an escape that is not UTF-8.
  assert.equal(gallery.decodeText('50%_off_+_more_%E9_%41'), '50% off + more %E9 A');
});

test('lab gallery: a link cut short is noticed at every length, and what arrived still draws', () => {
  const fragment = sampleLink.slice(sampleLink.indexOf('#') + 1);
  for (let end = 0; end < fragment.length; end++) {
    const read = gallery.readGallery(fragment.slice(0, end));
    assert.equal(read.complete, false, `a link cut at ${end} of ${fragment.length} read as whole`);
    assert.notEqual(read.marker, 'right');
  }
  // Cut in the middle of the third picture: two whole pictures, part of a third, and the reason.
  const cut = fragment.slice(0, fragment.indexOf('&g3=') + 120);
  const read = gallery.readGallery(cut);
  assert.deepEqual(read.pictures.map((p) => p.status), ['ok', 'ok', 'ok']);
  assert.deepEqual(read.pictures.slice(0, 2).map((p) => p.shapes.length), [20, 22]);
  assert.ok((read.pictures[2]?.shapes.length ?? 0) < 20, 'the third picture lost its end');
  assert.deepEqual(codes(read.problems), ['count_missing']);
  assert.deepEqual([read.declared, read.arrived, read.marker], [null, 3, 'missing']);
  const mount = new FakeNode('div');
  assert.equal(gallery.render(fakeDocument().doc, mount, read).drawn, 3);
  assert.ok(texts(mount).some((t) => t.includes('probably cut short')), 'the page says so');
  // A count that disagrees with what arrived is reported too.
  const wrong = gallery.readGallery(fragment.replace(/&n=4$/, '&n=5'));
  assert.deepEqual([codes(wrong.problems), wrong.marker, wrong.complete], [['count_mismatch'], 'wrong', false]);
});

test('lab gallery: a bad shape costs one shape, and a bad picture costs one picture', () => {
  // A stray space in one shape (research/FINDINGS.md F15): that shape is skipped and reported.
  const slip = gallery.readGalleryLink(sampleLink.replace('cc84,50,54,9', 'c c84,50,54,9'));
  assert.deepEqual(slip.pictures.map((p) => p.shapes.length), [19, 22, 20, 20]);
  assert.deepEqual(slip.pictures.map((p) => codes(p.problems)), [['bad_shape'], [], [], []]);
  assert.equal(slip.complete, true);

  const [one, two, three] = SAMPLE.pictures as [GallerySample['pictures'][0], GallerySample['pictures'][0], GallerySample['pictures'][0]];
  for (const broken of ['this is not a drawing', '', 'x'.repeat(500), '<svg onload=alert(1)>', ';;;;', '%E0%A4%A', 'm,2,2,fff,0000']) {
    const link = `${GALLERY}#s=x&c1=${gallery.encodeText(one.caption)}&g1=${one.code}&c2=broken&g2=${broken}&c3=${gallery.encodeText(two.caption)}&g3=${two.code}&c4=${gallery.encodeText(three.caption)}&g4=${three.code}&n=4`;
    const read = gallery.readGalleryLink(link);
    assert.deepEqual(read.pictures.map((p) => p.status), ['ok', 'bad', 'ok', 'ok'], broken);
    assert.deepEqual(read.pictures.map((p) => p.shapes.length), [20, 0, 22, 20], broken);
    assert.ok(codes(read.pictures[1]?.problems ?? []).includes('bad_picture'), broken);
    assert.deepEqual([read.marker, read.complete, codes(read.problems)], ['right', true, []], 'the link itself is whole');
    const mount = new FakeNode('div');
    const summary = gallery.render(fakeDocument().doc, mount, read);
    assert.equal(summary.drawn, 3);
    assert.equal(nodes(mount, 'img').length, 3);
    assert.ok(texts(mount).includes('Picture 2 could not be drawn'));
  }
  // A caption with no drawing code, a picture with no caption, and a number that is skipped.
  const gaps = gallery.readGallery(`s=x&c1=only_a_caption&g2=${one.code}&c4=four&g4=${two.code}&n=2`);
  assert.deepEqual(gaps.pictures.map((p) => p.status), ['missing', 'ok', 'missing', 'ok']);
  assert.deepEqual(gaps.pictures.map((p) => codes(p.problems)), [['missing_picture'], ['no_caption'], ['no_caption', 'missing_picture'], []]);
  assert.equal(gaps.complete, true, 'two pictures were declared and two arrived');
});

test('lab gallery: the caps on pictures, shapes and length are reported when hit', () => {
  const dot = (i: number): { caption: string; code: string } => ({ caption: `p${i}`, code: `bfff;c333,50,50,${i + 5}` });
  const nine = gallery.readGalleryLink(gallery.buildGalleryLink(GALLERY, { situation: 'x', pictures: Array.from({ length: 9 }, (_, i) => dot(i)) }));
  assert.equal(nine.pictures.length, gallery.MAX_PICTURES);
  assert.deepEqual(codes(nine.problems), ['too_many_pictures']);
  assert.deepEqual([nine.declared, nine.arrived], [9, 9]);

  const busy = Array.from({ length: gallery.MAX_SHAPES_PER_PICTURE + 15 }, (_, i) => `c333,${i},50,2`).join(';');
  const many = gallery.readGalleryLink(gallery.buildGalleryLink(GALLERY, { situation: 'x', pictures: [{ caption: 'busy', code: busy }, dot(1)] }));
  assert.deepEqual(many.pictures.map((p) => p.shapes.length), [gallery.MAX_SHAPES_PER_PICTURE, 2]);
  assert.deepEqual(many.pictures.map((p) => codes(p.problems)), [['too_many_shapes'], []]);

  // A colour grid is the one shape that is many cells: a gallery leaves it out and says so.
  const grid = gallery.readGallery('s=x&c1=grid&g1=bfff;m,2,2,fff.000,0110;c333,50,50,9&n=1');
  assert.deepEqual([grid.pictures[0]?.shapes.length, codes(grid.pictures[0]?.problems ?? [])], [2, ['grid_not_drawn']]);

  const huge = Array.from({ length: 400 }, (_, i) => `c333,${i % 100},50,2`).join(';');
  const long = gallery.readGalleryLink(gallery.buildGalleryLink(GALLERY, { situation: 'x', pictures: [0, 1, 2, 3].map((i) => ({ caption: `p${i}`, code: huge })) }));
  assert.ok(long.length > gallery.MAX_FRAGMENT);
  assert.deepEqual(codes(long.problems), ['too_long']);
  assert.equal(long.complete, false);
  assert.ok(long.pictures.length >= 1 && long.pictures.every((p) => p.shapes.length <= gallery.MAX_SHAPES_PER_PICTURE), 'what was read still draws, capped');

  const wordy = gallery.readGallery(`s=${'situation_'.repeat(40)}&c1=${'caption_'.repeat(20)}&g1=bfff;c333,50,50,9&n=1`);
  assert.equal(Array.from(wordy.situation).length <= gallery.MAX_SITUATION, true);
  assert.equal(Array.from(wordy.pictures[0]?.caption ?? '').length <= gallery.MAX_CAPTION, true);
  assert.deepEqual([codes(wordy.problems), codes(wordy.pictures[0]?.problems ?? [])], [['long_situation'], ['long_caption']]);
});

test('lab gallery: markup, quotes and control characters in a caption or the situation are shown as text', () => {
  const script = '<script>alert(1)</script>';
  const nasty = `<img src=x onerror=alert(1)>"'\``;
  const hidden = `${String.fromCharCode(0, 7, 27, 127, 0x9b)}\u202Eevil\u2066\u200B\uFEFF\r\n\tend`;
  const hostile = [
    // Percent-encoded, as a careful writer would send it.
    `s=${encodeURIComponent(`${nasty} ${hidden}`)}&c1=${encodeURIComponent(script)}&g1=bfff;t333,10,50,8,${encodeURIComponent('<svg onload=alert(1)>')}&c2=${encodeURIComponent(`"><svg/onload=alert(1)>${hidden}`)}&g2=bfff;c333,50,50,9&n=2`,
    // Raw, as the browser hands over a fragment nobody encoded, with a raw "&" inside the text.
    `s=${nasty}&<b>bold</b>&c1=${script}&g1=bfff;t333,10,50,8,<svg_onload=alert(1)>&c2="><svg/onload=alert(1)>&x=y&g2=bfff;c333,50,50,9&n=2`,
  ];
  for (const fragment of hostile) {
    const read = gallery.readGallery(fragment);
    assert.deepEqual(read.pictures.map((p) => p.status), ['ok', 'ok']);
    assert.ok(read.situation.includes('<img src=x onerror=alert(1)>'), 'the markup is kept, as text');
    assert.equal(read.pictures[0]?.caption, script);
    for (const text of [read.situation, ...read.pictures.map((p) => p.caption)]) assert.equal(CONTROLS.test(text), false, 'no control character survives');

    const { doc, tags } = fakeDocument();
    const mount = new FakeNode('div');
    const summary = gallery.render(doc, mount, read);
    for (const tag of tags) assert.ok(GALLERY_TAGS.includes(tag), `made a <${tag}>`);
    const shown = texts(mount);
    assert.ok(shown.includes(script) && shown.some((t) => t.includes('<img src=x onerror=alert(1)>')), 'on the page as text nodes');
    assert.equal(shown.some((t) => CONTROLS.test(t)), false);
    assert.equal(/alert|script|onerror/.test(JSON.stringify(summary)), false, 'the summary holds codes and counts only');
    // Each picture is an image; its SVG is built from numbers, colours and escaped text.
    const images = nodes(mount, 'img');
    assert.equal(images.length, 2);
    for (const img of images) {
      const svg = svgOfImage(img);
      for (const tag of svgTags(svg)) assert.ok(SVG_TAGS.includes(tag), `a picture holds a <${tag}>`);
      assert.equal(/\son[a-z]+\s*=\s*["']/i.test(svg.replace(/>[^<]*</g, '><')), false, 'no handler attribute');
    }
    assert.ok(svgOfImage(images[0] as FakeNode).includes('&lt;svg onload=alert(1)&gt;'), 'text inside a picture is escaped');
    // The contact sheet is one SVG file: captions and the label are escaped there too.
    const sheet = gallery.sheetSvg(read, { label: `x<y>&"'${String.fromCharCode(0, 27)}` });
    for (const tag of svgTags(sheet)) assert.ok(SVG_TAGS.includes(tag), `the sheet holds a <${tag}>`);
    assert.ok(sheet.includes('&lt;script&gt;alert(1)&lt;/script&gt;') && sheet.includes('x&lt;y&gt;&amp;&quot;&apos;'));
    assert.equal(CONTROLS.test(sheet), false);
    assert.equal(/&(?!amp;|lt;|gt;|quot;|apos;)/.test(sheet), false, 'every "&" in the sheet is an escape');
  }
  const raw = gallery.readGallery(hostile[1] as string);
  assert.deepEqual(codes(raw.repairs), ['raw_ampersand', 'raw_ampersand']);
  assert.ok(raw.situation.endsWith('&<b>bold</b>') && raw.pictures[1]?.caption.endsWith('&x=y'));
});

test('lab gallery: no fragment makes the reader or the page throw, and the caps hold', () => {
  // Seeded, so a failure repeats.
  let seed = 20261209;
  const rnd = (n: number): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  const bits = ['s=', 'c1=', 'g1=', 'c2=', 'g2=', 'g3=', 'g9=', 'c12=', 'g0=', 'n=', 'n=2', '&', '&', '&', 'amp;', ';', ';', ',', '#', '=', '%', '%E0', '%00', '%3C', '<b>', '"', "'", ' ', '_', '4', 'bfff', 'c333,50,50,9', 'r0f0/5~3,1,2,3,4', 'p123,1,2,3,4,5,6', 't000,1,2,3,<i>x', 'm,2,2,fff.000,0110', 'z,b,2', 'v123,456,90', 'q', String.fromCharCode(0), String.fromCharCode(0x202e), String.fromCharCode(0xd800), 'x'.repeat(40), SAMPLE.pictures[0]?.code ?? ''];
  for (let i = 0; i < 3000; i++) {
    const fragment = Array.from({ length: 1 + rnd(40) }, () => bits[rnd(bits.length)]).join('');
    const read = gallery.readGallery(fragment);
    assert.ok(read.pictures.length <= gallery.MAX_PICTURES, fragment);
    assert.ok(read.pictures.every((p) => p.shapes.length <= gallery.MAX_SHAPES_PER_PICTURE), fragment);
    assert.ok(read.problems.length <= 12 && read.repairs.length <= 12, 'each kind of slip is reported once');
    const { doc, tags } = fakeDocument();
    const mount = new FakeNode('div');
    const summary = gallery.render(doc, mount, read);
    assert.equal(summary.drawn, read.pictures.filter((p) => p.status === 'ok').length, fragment);
    for (const tag of tags) assert.ok(GALLERY_TAGS.includes(tag), `made a <${tag}>`);
    assert.equal(texts(mount).some((text) => CONTROLS.test(text)), false, fragment);
    for (const tag of svgTags(gallery.sheetSvg(read))) assert.ok(SVG_TAGS.includes(tag), `the sheet holds a <${tag}>`);
    // The finder reads the same text out of a pasted answer without throwing, and under the same caps.
    const found = gallery.findGalleryLink(`see ${ORIGIN}/gallery#${fragment} here`, ORIGIN);
    assert.ok(found === null || found.gallery.pictures.length <= gallery.MAX_PICTURES, fragment);
  }
  // A link that repeats one slip thousands of times is read once and reported once.
  const noisy = gallery.readGallery(`s=a${'&b'.repeat(2000)}&c1=x&g1=bfff${'&zz'.repeat(2000)}&s=again&s=again&n=1`);
  assert.deepEqual([codes(noisy.problems), codes(noisy.repairs)], [['unknown_field', 'duplicate_field', 'long_situation'], ['raw_ampersand']]);
});

test('lab gallery: the prompt asks for what the page reads, with the drawing rules of /draw word for word', () => {
  for (let n = 2; n <= 8; n++) {
    const prompt = gallery.galleryPrompt(GALLERY, { situation: 'A dog meets the new robot vacuum', count: n });
    assert.ok(prompt.startsWith('Here is a situation: A dog meets the new robot vacuum\n'));
    assert.ok(prompt.includes(`PICTURE: a drawing code. ${draw.drawRules(1)}\n`), 'the rules /draw gives, unchanged');
    assert.ok(prompt.includes(`Draw ${n} clearly different pictures`));
    assert.ok(prompt.includes('Use 10 to 25 shapes in each picture.'));
    assert.ok(prompt.includes('a caption of at most 60 characters'));
    assert.ok(prompt.includes(`Put all ${n} in one link.`));
    assert.ok(prompt.includes('write the same link once more, character for character, as plain text inside a code block'));
    assert.equal(prompt.includes('\u2014'), false);
    // The link it hands out, filled in as told, is one the page reads as whole.
    const template = /^The link is: (\S+)$/m.exec(prompt)?.[1] ?? '';
    assert.ok(template.startsWith(`${GALLERY}#s=SITUATION&c1=CAPTION&g1=PICTURE`) && template.endsWith(`&n=${n}`));
    const read = gallery.readGalleryLink(template.replaceAll('PICTURE', 'bfff;c333,50,50,9').replaceAll('CAPTION', 'A_dot').replace('SITUATION', 'Dots'));
    assert.deepEqual([read.pictures.length, read.arrived, read.declared, read.complete], [n, n, n, true]);
    assert.deepEqual([codes(read.problems), read.pictures.flatMap((p) => codes(p.problems))], [[], []]);
  }
  // A party round: one picture per twist, and the twist is the caption.
  const twists = ['The vacuum chases the cat instead', '  The dog learns to drive it  ', '', 'It maps the house and gets lost'];
  const party = gallery.galleryPrompt(GALLERY, { situation: 'A dog meets the new robot vacuum', count: 7, twists: twists.join('\n') });
  assert.ok(party.includes('3 players each added a twist to it:\n1. The vacuum chases the cat instead\n2. The dog learns to drive it\n3. It maps the house and gets lost\n'));
  assert.ok(party.includes('Draw one picture for each twist, in the order above: 3 clearly different pictures in all.'));
  assert.ok(party.includes('Its caption is its twist, shortened to 60 characters if it is longer.'));
  assert.ok(party.includes('&c3=CAPTION&g3=PICTURE&n=3\n') && party.includes(`PICTURE: a drawing code. ${draw.drawRules(1)}\n`));
  // The choices are clamped, and what is typed goes into the prompt as plain text on one line.
  assert.deepEqual([1, 0, 99, 'x', 4.9].map((count) => gallery.promptChoices({ situation: 'x', count }).count), [2, 4, 8, 4, 4]);
  const ten = gallery.promptChoices({ situation: 'x', twists: Array.from({ length: 10 }, (_, i) => `twist ${i}`) });
  assert.deepEqual([ten.count, ten.twists.length, ten.twistsDropped], [8, 8, 2]);
  assert.equal(gallery.promptChoices({ situation: `a\nb\u0000\u202Ec  d ${'x'.repeat(300)}` }).situation.startsWith('a bc d xxx'), true);
  assert.equal(Array.from(gallery.promptChoices({ situation: 'x'.repeat(300) }).situation).length, gallery.MAX_SITUATION);
  assert.equal(gallery.galleryPrompt(GALLERY, { situation: '   ' }), '');
});

test('lab gallery: the link is found in a pasted answer, and the copy that reads best wins', () => {
  const fragment = sampleLink.slice(sampleLink.indexOf('#') + 1);
  const answer = `[Open the pictures](${sampleLink})\n\n\`\`\`\n${sampleLink}\n\`\`\`\n`;
  const found = gallery.findGalleryLink(answer, ORIGIN);
  assert.deepEqual([found?.how, found?.copies, found?.distinct, found?.fragment, found?.gallery.complete], ['link', 2, 1, fragment, true]);
  // The pressable copy was cut by the chat app; the code block has the whole link.
  const half = gallery.findGalleryLink(`Here you go.\n\n[Open the pictures](${sampleLink.slice(0, 900)})\n\n\`\`\`text\n${sampleLink}\n\`\`\``, ORIGIN);
  assert.deepEqual([half?.copies, half?.distinct, half?.fragment, half?.gallery.complete], [2, 2, fragment, true]);
  // Only a cut copy: it is still found, and read as cut.
  const cut = gallery.findGalleryLink(`[Open the pictures](${sampleLink.slice(0, 900)})`, ORIGIN);
  assert.deepEqual([cut?.gallery.complete, cut?.gallery.marker, cut?.gallery.pictures.length], [false, 'missing', 3]);
  // One link alone, in backticks, with a full stop, or written for another host.
  for (const text of [sampleLink, `\`${sampleLink}\``, `The link is ${sampleLink}.`, `<${sampleLink}>`, sampleLink.replace(ORIGIN, 'https://other.example'), `#${fragment}`]) {
    assert.equal(gallery.findGalleryLink(text, ORIGIN)?.fragment, fragment, text.slice(0, 40));
  }
  assert.equal(gallery.findGalleryLink(sampleLink.replace(ORIGIN, 'https://other.example'), ORIGIN)?.how, 'fragment');
  // Nothing to find.
  for (const text of ['', 'No link here.', `${GALLERY}`, `${ORIGIN}/draw#g=bfff;c333,50,50,9`, `${ORIGIN}/chart?k=supplier#d=a%7Cb&n=1`]) {
    assert.equal(gallery.findGalleryLink(text, ORIGIN), null, text);
  }
  assert.equal(gallery.hasGalleryFields('#g=bfff'), false, 'a /draw link is not a gallery');
});

test('lab gallery: the benchmark task files are the prompts the page makes', async () => {
  const bench = await labModule<BenchModule>('research/experiments/gallery-bench/tasks.mjs');
  assert.equal(bench.TASKS.length, 6);
  assert.deepEqual(bench.TASKS.map((t) => t.mode), ['situation', 'situation', 'situation', 'party', 'party', 'party']);
  for (const task of bench.TASKS) {
    assert.equal(bench.picturesAsked(task), 4, task.id);
    if (task.mode === 'party') assert.equal(task.twists?.length, 4, task.id);
    const prompt = gallery.galleryPrompt(bench.BASE, task);
    assert.equal(bench.taskPrompt(task), prompt);
    assert.equal(readRepoText(`research/experiments/gallery-bench/tasks/${task.id}.md`), `${prompt}\n`, `${task.id}.md is out of date: run "node gen.mjs" in research/experiments/gallery-bench`);
    assert.ok(prompt.includes(`${bench.ORIGIN}/gallery#s=SITUATION`) && prompt.includes('&n=4'));
  }
});
