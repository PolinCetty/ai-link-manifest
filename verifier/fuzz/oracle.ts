/**
 * Independent checks the targets compare the library against. Nothing here
 * calls the code under test: each oracle is a second, simpler statement of a
 * rule, written from SPEC.md, ENCODING.md and the comments in the lab files.
 */

// ---------------------------------------------------------------- what a manifest allows

interface Rule { enum?: string[]; pattern?: string }
interface Link {
  id: string;
  template: string;
  query?: Record<string, Rule>;
  payload?: { param: string; max_bytes: number };
}
export interface ManifestLike { origin: string; links: Link[] }

const strictUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const utf8 = new TextEncoder();

/** RFC 3986 percent-decoding to text; null for a bad escape or bytes that are not UTF-8. */
export function strictDecode(raw: string): { text: string; bytes: number } | null {
  const out: number[] = [];
  for (let i = 0; i < raw.length; ) {
    if (raw[i] === '%') {
      const pair = raw.slice(i + 1, i + 3);
      if (!/^[0-9A-Fa-f]{2}$/.test(pair)) return null;
      out.push(Number.parseInt(pair, 16));
      i += 3;
    } else {
      const char = String.fromCodePoint(raw.codePointAt(i) as number);
      out.push(...utf8.encode(char));
      i += char.length;
    }
  }
  try {
    return { text: strictUtf8.decode(Uint8Array.from(out)), bytes: out.length };
  } catch {
    return null;
  }
}

/**
 * Does the manifest declare this link, read strictly as text? The link must be
 * exactly <template without its expression>[?query][#fragment]: nothing is
 * normalized first, so a link that only becomes a declared one after the URL
 * parser rewrites it is not allowed. Returns null when the link is declared,
 * or the part that is not ("path", "query", "fragment"). `maxQueryValue` is
 * the verifier's cap on a value checked against a pattern.
 */
export function linkRefused(url: string, manifest: ManifestLike, maxQueryValue = 1024): string | null {
  if (/[\t\n\r]/.test(url) || /^[\u0000-\u0020]|[\u0000-\u0020]$/.test(url)) return 'url';
  const hashAt = url.indexOf('#');
  const head = hashAt < 0 ? url : url.slice(0, hashAt);
  const fragment = hashAt < 0 ? '' : url.slice(hashAt + 1);
  const queryAt = head.indexOf('?');
  const base = queryAt < 0 ? head : head.slice(0, queryAt);
  const query = queryAt < 0 ? '' : head.slice(queryAt + 1);

  const link = manifest.links.find((l) => base === l.template.replace(/\{[^}]*\}$/, ''));
  if (link === undefined || !base.startsWith(`${manifest.origin}/`)) return 'path';

  if (query !== '') {
    const rules = link.query ?? {};
    const seen = new Set<string>();
    for (const part of query.split('&')) {
      const eq = part.indexOf('=');
      if (eq <= 0) return 'query';
      const name = part.slice(0, eq);
      const rule = Object.hasOwn(rules, name) ? rules[name] : undefined;
      if (rule === undefined || seen.has(name)) return 'query';
      seen.add(name);
      const raw = part.slice(eq + 1);
      if (raw.includes('+')) return 'query';
      const value = strictDecode(raw.toWellFormed());
      if (value === null) return 'query';
      if (rule.enum !== undefined) {
        if (!rule.enum.includes(value.text)) return 'query';
      } else if (value.text.length > maxQueryValue || !new RegExp(`^(?:${rule.pattern ?? '[]'})$`, 'u').test(value.text)) return 'query';
    }
  }

  if (fragment !== '') {
    if (link.payload === undefined) return 'fragment';
    const prefix = `${link.payload.param}=`;
    if (!fragment.startsWith(prefix) || fragment.includes('&')) return 'fragment';
    const value = strictDecode(fragment.slice(prefix.length).toWellFormed());
    if (value === null || value.bytes > link.payload.max_bytes) return 'fragment';
    if (/\p{Cc}/u.test(value.text.replace(/\r?\n/g, ''))) return 'fragment';
  }
  return null;
}

/** Deep equality of JSON values. 0 and -0 are equal, as they are in a canonical form. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a); const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

// ---------------------------------------------------------------- what a writer does to a cell (ENCODING.md 4.1)

const isControl = (cp: number): boolean => cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f);

/** The cell a reader should hand back: pipe to slash, line break to space, other controls dropped, trimmed. */
export function normalCell(cell: string): { text: string; codes: string[] } {
  const codes: string[] = [];
  let text = cell;
  if (text.includes('|')) { codes.push('pipe_in_cell'); text = text.split('|').join('/'); }
  if (/[\r\n]/.test(text)) { codes.push('line_break_in_cell'); text = text.split('\r\n').join(' ').split('\r').join(' ').split('\n').join(' '); }
  const kept = [...text].filter((ch) => !isControl(ch.codePointAt(0) as number)).join('');
  if (kept !== text) codes.push('control_character');
  return { text: kept.trim(), codes };
}

/** True when a decoded cell holds something a reader must never hand back: a control, a line break, or loose ends. */
export function dirtyCell(cell: string): boolean {
  return /[\p{Cc}]/u.test(cell) || cell !== cell.trim();
}

// ---------------------------------------------------------------- prototypes

const WATCHED: [string, object][] = [
  ['Object.prototype', Object.prototype],
  ['Array.prototype', Array.prototype],
  ['Function.prototype', Function.prototype],
  ['String.prototype', String.prototype],
];

function describe(target: object): string {
  const keys = Reflect.ownKeys(target);
  return keys
    .map((k) => {
      const d = Object.getOwnPropertyDescriptor(target, k) as PropertyDescriptor;
      const v: unknown = 'value' in d ? d.value : d.get;
      return `${String(k)}:${typeof v}:${typeof v === 'function' || (typeof v === 'object' && v !== null) ? '' : String(v)}`;
    })
    .join('|');
}

const BASELINE = WATCHED.map(([, target]) => ({
  shape: describe(target),
  proto: Object.getPrototypeOf(target) as object | null,
  own: new Map(Reflect.ownKeys(target).map((k) => [k, Object.getOwnPropertyDescriptor(target, k) as PropertyDescriptor])),
}));

/**
 * The name of the first built-in prototype that changed since start-up, or
 * null. A changed prototype is put back, so one bad call does not fail every
 * case after it.
 */
export function pollutedPrototype(): string | null {
  let found: string | null = null;
  for (let i = 0; i < WATCHED.length; i++) {
    const [name, target] = WATCHED[i] as [string, object];
    const base = BASELINE[i] as (typeof BASELINE)[number];
    const sameValues = (): boolean => [...base.own].every(([k, d]) => {
      const now = Object.getOwnPropertyDescriptor(target, k);
      return now !== undefined && now.value === d.value && now.get === d.get && now.set === d.set;
    });
    if (describe(target) === base.shape && Object.getPrototypeOf(target) === base.proto && sameValues()) continue;
    found ??= name;
    for (const k of Reflect.ownKeys(target)) if (!base.own.has(k)) delete (target as Record<PropertyKey, unknown>)[k];
    for (const [k, d] of base.own) Object.defineProperty(target, k, d);
    if (Object.getPrototypeOf(target) !== base.proto) Object.setPrototypeOf(target, base.proto);
  }
  return found;
}

// ---------------------------------------------------------------- SVG

const TAGS = new Set(['svg', 'clipPath', 'defs', 'g', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'path', 'text', 'radialGradient', 'linearGradient', 'stop', 'filter', 'feGaussianBlur', 'feTurbulence', 'feColorMatrix']);
const ATTRS = new Set(['xmlns', 'viewBox', 'width', 'height', 'id', 'x', 'y', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2', 'points', 'd', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
  'opacity', 'filter', 'clip-path', 'transform', 'font-size', 'font-family', 'offset', 'stop-color', 'stop-opacity', 'filterUnits', 'stdDeviation', 'edgeMode', 'type', 'baseFrequency', 'numOctaves', 'seed', 'values', 'style']);
const TAG = /<(\/?)([A-Za-z][A-Za-z0-9]*)((?:\s+[A-Za-z][A-Za-z0-9:-]*="[^"<>&]*")*)\s*(\/?)>/y;
const ATTR = /([A-Za-z][A-Za-z0-9:-]*)="([^"]*)"/g;
// Numbers, colours, ids, path data and a few fixed words: no quote, bracket, ampersand, backslash or "=".
const VALUE = /^[A-Za-z0-9 #().,%:;/_-]*$/;
const TEXT = /^(?:[^<>&"]|&amp;|&lt;|&gt;|&quot;)*$/;
// XML 1.0 Char: what an SVG file may hold at all.
const NOT_XML = /[^\u0009\u000A\u000D -\ud7ff\ue000-\ufffd\u{10000}-\u{10FFFF}]/u;

export interface SvgReport { texts: string[]; elements: number }

/** What checkSvg throws: a short kind (one per fault) and the detail. */
export class SvgFault extends Error {
  kind: string;
  constructor(kind: string, detail: string) {
    super(detail);
    this.kind = kind;
  }
}

/**
 * Read SVG markup the way a strict parser would, allowing only the elements
 * and attributes draw.js and play.js are meant to write. Throws an SvgFault
 * naming the first thing that does not belong. Returns the decoded text nodes.
 */
export function checkSvg(svg: string): SvgReport {
  const stack: string[] = [];
  const texts: string[] = [];
  let elements = 0;
  let pos = 0;
  const fault = (kind: string, detail: string): never => { throw new SvgFault(kind, detail); };
  if (!svg.isWellFormed()) fault('half-surrogate-pair', 'the markup holds half of a surrogate pair, so it is not Unicode text');
  if (NOT_XML.test(svg)) fault('character-xml-forbids', 'the markup holds a character XML does not allow (a control character, U+FFFE or U+FFFF)');
  while (pos < svg.length) {
    if (svg[pos] === '<') {
      TAG.lastIndex = pos;
      const m = TAG.exec(svg);
      if (m === null) return fault('malformed-tag', `malformed tag at ${pos}: ${JSON.stringify(svg.slice(pos, pos + 40))}`);
      const [whole, closing = '', name = '', attrs = '', selfClosing = ''] = m;
      if (!TAGS.has(name)) fault('unknown-element', `element <${name}> is not one the lab writes`);
      if (closing) {
        if (stack.pop() !== name) fault('unbalanced', `</${name}> closes nothing`);
      } else {
        elements++;
        for (const a of attrs.matchAll(ATTR)) {
          const [, attr = '', value = ''] = a;
          if (!ATTRS.has(attr) || /^on/i.test(attr)) fault('unknown-attribute', `attribute ${attr} is not one the lab writes`);
          if (!VALUE.test(value) || /javascript:|data:|expression/i.test(value)) fault('attribute-value', `attribute ${attr} holds ${JSON.stringify(value.slice(0, 40))}`);
          if (/url\(/.test(value) && !/^url\(#d[a-z0-9]{1,16}\)$/.test(value)) fault('attribute-url', `attribute ${attr} points outside the picture: ${value.slice(0, 40)}`);
          // The page names its own ids with a random prefix ("d" and six letters or digits), which can
          // spell "null" by chance, about once in 560,000 pictures. That is a name, not a number gone wrong.
          // So the prefix is set aside and the rest of the value is still checked.
          const rest = value.replace(/^(url\(#)?d[a-z0-9]{6}/, '$1');
          if (/NaN|undefined|Infinity|null|\[object/.test(rest)) fault('attribute-not-a-number', `attribute ${attr} holds a value that is not a number: ${value.slice(0, 40)}`);
        }
        if (!selfClosing) stack.push(name);
      }
      pos += whole.length;
    } else {
      const end = svg.indexOf('<', pos);
      const chunk = svg.slice(pos, end < 0 ? svg.length : end);
      if (stack[stack.length - 1] !== 'text') fault('stray-text', `text outside a <text> element: ${JSON.stringify(chunk.slice(0, 40))}`);
      if (!TEXT.test(chunk)) fault('unescaped-text', `unescaped markup character in text: ${JSON.stringify(chunk.slice(0, 40))}`);
      texts.push(chunk.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
      pos += chunk.length;
    }
  }
  if (stack.length > 0) fault('unbalanced', `<${stack[stack.length - 1]}> is never closed`);
  return { texts, elements };
}
