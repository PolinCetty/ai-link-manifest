// GENERATED from verifier/src/table.ts by lab/scripts/build.mjs. Do not edit.
/**
 * The table half: how a link says which column each cell belongs in, and how
 * a page reads the cells back under those columns. ENCODING.md 6 is the
 * normative text; this file implements it. codec.ts moves rows of cells; this
 * file gives the cells their columns.
 *
 * Four parts:
 *
 * - ColumnPack, withExtras, isAppendOnly, checkPack: the column contract a
 *   site declares once, which its prompt, its links and its reader all share.
 * - tableShape, tableQuery: the shape a link's address carries (kind, pack
 *   id, extra columns, mode), read without trusting any of it.
 * - splitCells, rejoinCells, stripMarks, isNotFound, restoreLineBreaks: the
 *   cell rules.
 * - readTable, readTableLink: text or a link in; rows keyed by column out,
 *   each with a status, plus every repair and every problem by code.
 *
 * Readers here never throw, cap what they keep, and run in time linear in the
 * input: every scan is a loop, never a pattern that can backtrack. Row values
 * are null-prototype objects, so a column keyed "__proto__" is only a key.
 *
 * No dependencies beyond codec.ts. Pure functions: no I/O, no globals.
 */
import { buildLink, decodeFragment } from './codec.js';
                                                                     

// ------------------------------------------------------------------ limits

/** The most extra columns one link may name (ENCODING.md 6.4). */
export const MAX_EXTRAS = 8;
/** The key rule for an extra column: "x_" and 1 to 24 of a-z, 0-9 and "_". */
export const EXTRA_KEY = /^x_[a-z0-9_]{1,24}$/;
/** A query value longer than this is not read. The verifier holds query values to the same length. */
export const MAX_QUERY_VALUE = 1024;
/** Rows read from one link or one pasted answer. The lab's generator stops at the same number. */
export const MAX_ROWS = 5000;
/** Cells kept from one row that is held back as too long. */
export const MAX_CELLS = 256;
/** Characters kept from one cell. */
export const MAX_CELL_CHARS = 10_000;
/** Characters read from a pasted answer. A link is bounded by the browser (about 2 MB). */
export const MAX_INPUT_CHARS = 2_000_000;
/** A row more than this many cells too long is not rejoined (6.7). */
export const MAX_REJOIN = 4;
/** A value longer than this fits no shape. */
const MAX_SHAPED_CHARS = 2048;
/** The most columns a pack may declare (checkPack). */
const MAX_PACK_COLUMNS = 64;

// ------------------------------------------------------------------- packs

/**
 * A column contract (ENCODING.md 6.2). One declaration, read by the code that
 * builds the prompt, the code that builds the link and the code that reads it.
 */
                             
                                                                                                           
             
                                                                                   
                             
                                                                                                
                            
                                                                                             
                               
                                                                            
                                
                                                                                                                  
                                            
                                                                                   
                              
                                                                      
                                  
 

/** A column added to a pack from the receiving side and named in the link. */
                              
                                                                
              
                              
                
 

/** Whether a string is a usable extra-column key. */
export function isExtraKey(key         )                {
  return typeof key === 'string' && key.length <= 26 && EXTRA_KEY.test(key);
}

/** The label for a key the site has never seen: "x_access_vendor" reads "Access vendor". */
export function extraLabel(key        )         {
  const words = key.slice(2).split('_').filter(Boolean).join(' ');
  return words === '' ? key : words.charAt(0).toUpperCase() + words.slice(1);
}

/** A key for a new extra column, made from its label: "Access vendor" gives "x_access_vendor". */
export function extraKeyFor(label        )         {
  const text = typeof label === 'string' ? label.toLowerCase() : '';
  let slug = '';
  let gap = false;
  for (let i = 0; i < text.length && slug.length < 24; i++) {
    const c = text.charCodeAt(i);
    if (isDigit(c) || (c >= 97 && c <= 122)) {
      if (gap && slug !== '') slug += '_';
      slug += text[i];
      gap = false;
    } else {
      gap = true;
    }
  }
  slug = slug.slice(0, 24);
  while (slug.endsWith('_')) slug = slug.slice(0, -1);
  return `x_${slug || 'col'}`;
}

/** A label made fit for a header: no pipe, no line break, at most 80 characters. */
function cleanLabel(label        )         {
  let out = '';
  for (let i = 0; i < label.length && out.length < 80; i++) {
    const c = label.charCodeAt(i);
    out += c === 124 ? '/' : c < 32 || c === 127 ? ' ' : label[i];
  }
  return out.trim();
}

function labelsByKey(known                                           )                      {
  const out = new Map                ();
  if (!Array.isArray(known)) return out;
  for (const c of known                          ) {
    if (!c || !isExtraKey(c.key) || typeof c.label !== 'string' || out.has(c.key)) continue;
    const label = cleanLabel(c.label);
    if (label !== '') out.set(c.key, label);
  }
  return out;
}

                       
                        
                                                                              
                                                  
                                                         
             
 

/**
 * The keys a link names, in the link's order. Cells map by position, so the
 * list is taken up to the first key that cannot be used and no further:
 * skipping one would move every later extra one place to the left.
 */
function namedExtras(
  keys                    ,
  known                                           ,
  own                   ,
)              {
  const labels = labelsByKey(known);
  const seen = new Set        (own);
  const extras                = [];
  let position = 0;
  for (const raw of keys) {
    const key = typeof raw === 'string' ? raw.trim() : null;
    if (key === '') continue; // a stray comma names nothing
    position++;
    if (extras.length >= MAX_EXTRAS) return { extras, stopped: 'too_many_extras', at: position };
    if (key === null || !isExtraKey(key) || seen.has(key)) return { extras, stopped: 'bad_extra', at: position };
    seen.add(key);
    extras.push({ key, label: labels.get(key) ?? extraLabel(key) });
  }
  return { extras, stopped: null, at: 0 };
}

/**
 * Extra columns in a given key order (the order a link's "x" lists them),
 * labelled by the site where it knows the key and from the key itself where it
 * does not. The link's order wins for reading the cells. Stops at the first
 * key that breaks the rule, repeats, or is a ninth.
 */
export function extrasFromKeys(keys                   , known                                )                {
  return namedExtras(Array.isArray(keys) ? keys : [], known, []).extras;
}

/**
 * The pack with extra columns appended after its own. Same id, so the same
 * wire shape for the pack's own columns; an older link that carries no extras
 * is simply short. Pass the pack as declared, not one that already has extras.
 */
export function withExtras(pack            , extras                                           )             {
  const seen = new Set        (pack.columns);
  const clean                = [];
  for (const c of Array.isArray(extras) ? (extras                          ) : []) {
    if (clean.length >= MAX_EXTRAS) break;
    if (!c || !isExtraKey(c.key) || seen.has(c.key)) continue;
    seen.add(c.key);
    const label = typeof c.label === 'string' ? cleanLabel(c.label) : '';
    clean.push({ key: c.key, label: label || extraLabel(c.key) });
  }
  if (clean.length === 0) return pack;
  return {
    ...pack,
    columns: [...pack.columns, ...clean.map((c) => c.key)],
    labels: [...pack.labels, ...clean.map((c) => c.label)],
    extras: clean,
  };
}

/**
 * Whether a pack change keeps every existing column where it was: the new
 * list starts with the old one, and repeats nothing. A site runs this in CI
 * against the columns it last shipped (6.3).
 */
export function isAppendOnly(oldColumns                   , newColumns                   )          {
  if (newColumns.length < oldColumns.length) return false;
  for (let i = 0; i < oldColumns.length; i++) if (newColumns[i] !== oldColumns[i]) return false;
  return new Set(newColumns).size === newColumns.length;
}

const PACK_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const PACK_KEY = /^[a-z][a-z0-9_]{0,31}$/;

/** What is wrong with a pack declaration, as sentences. Empty when it is usable. For a site's own tests. */
export function checkPack(pack            )           {
  const out           = [];
  const id = typeof pack?.id === 'string' ? pack.id : '';
  if (!PACK_ID.test(id)) out.push('the id must be 1 to 64 of letters, digits, ".", "_" and "-"');
  const columns = Array.isArray(pack?.columns) ? pack.columns : [];
  const labels = Array.isArray(pack?.labels) ? pack.labels : [];
  if (columns.length < 1 || columns.length > MAX_PACK_COLUMNS) out.push(`a pack has 1 to ${MAX_PACK_COLUMNS} columns`);
  if (columns.length !== labels.length) out.push(`${columns.length} columns but ${labels.length} labels`);
  const seen = new Set        ();
  for (const key of columns) {
    if (typeof key !== 'string' || !PACK_KEY.test(key)) out.push(`column key ${JSON.stringify(key)} must be a-z, 0-9 and "_", starting with a letter`);
    else if (key.startsWith('x_')) out.push(`column key "${key}" starts with "x_", which is kept for extra columns`);
    if (seen.has(key)) out.push(`column key ${JSON.stringify(key)} appears twice`);
    seen.add(key);
  }
  for (const label of labels) {
    if (typeof label !== 'string' || label.trim() === '') out.push('a label is empty');
    else if (label.includes('|') || label.includes('\n') || label.includes('\r')) out.push(`label ${JSON.stringify(label)} holds a pipe or a line break`);
  }
  for (const [name, list] of [['required', pack?.required], ['multiline', pack?.multiline], ['display', pack?.display]]         ) {
    for (const key of list ?? []) if (!seen.has(key)) out.push(`${name} names "${key}", which is not a column`);
  }
  for (const key of Object.keys(pack?.shapes ?? {})) if (!seen.has(key)) out.push(`shapes names "${key}", which is not a column`);
  return out;
}

/** Column keys in the order to show them: the pack's display list first, then the rest in wire order. */
export function displayOrder(pack                                         )           {
  const have = new Set(pack.columns);
  const used = new Set        ();
  const out           = [];
  for (const key of pack.display ?? []) {
    if (have.has(key) && !used.has(key)) {
      used.add(key);
      out.push(key);
    }
  }
  for (const key of pack.columns) {
    if (!used.has(key)) {
      used.add(key);
      out.push(key);
    }
  }
  return out;
}

// ------------------------------------------------------------------ shapes

/**
 * Whether a value looks like what a column holds. Used only to choose between
 * readings of one row (6.7), so a test has to rank, not prove. A test must run
 * in time linear in the value's length; the reader never gives one a value
 * longer than 2,048 characters.
 */
                                                   

function isDigit(c        )          {
  return c >= 48 && c <= 57;
}

function isSpaceCode(c        )          {
  return (
    c === 32 || (c >= 9 && c <= 13) || c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) ||
    c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000 || c === 0xfeff
  );
}

/** One "@", something before it, and a dot inside what follows. */
export function isEmail(v        )          {
  if (v.length < 3 || v.length > 254) return false;
  let at = -1;
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (c < 32 || c === 127 || isSpaceCode(c)) return false;
    if (c === 64) {
      if (at >= 0) return false;
      at = i;
    }
  }
  if (at <= 0) return false;
  const dot = v.lastIndexOf('.');
  return dot > at + 1 && dot < v.length - 1;
}

const EXTENSION_WORDS = ['extension', 'ext.', 'ext', 'x'];

/** 7 to 15 digits with only spaces, brackets, "+", "." and "-" around them, and an optional extension ("x246", "ext. 12"). */
export function isPhone(v        )          {
  if (v.length < 7 || v.length > 40) return false;
  let end = v.length;
  let i = end;
  while (i > 0 && isDigit(v.charCodeAt(i - 1))) i--;
  const extensionDigits = end - i;
  if (extensionDigits >= 1 && extensionDigits <= 6) {
    let j = i;
    while (j > 0 && v.charCodeAt(j - 1) === 32) j--;
    const head = v.slice(0, j).toLowerCase();
    for (const word of EXTENSION_WORDS) {
      if (!head.endsWith(word)) continue;
      end = j - word.length;
      while (end > 0 && v.charCodeAt(end - 1) === 32) end--;
      break;
    }
  }
  if (end < 7) return false;
  let digits = 0;
  for (let k = 0; k < end; k++) {
    const c = v.charCodeAt(k);
    if (isDigit(c)) digits++;
    else if (!(c === 32 || c === 40 || c === 41 || c === 43 || c === 45 || c === 46)) return false;
  }
  return digits >= 7 && digits <= 15;
}

/** A bare host: optional http(s)://, two or more dot-separated labels ending in letters, optional final "/". No path. */
export function isWebsite(v        )          {
  if (v.length < 4 || v.length > 260) return false;
  let s = v;
  const start = s.slice(0, 8).toLowerCase();
  if (start.startsWith('https://')) s = s.slice(8);
  else if (start.startsWith('http://')) s = s.slice(7);
  if (s.endsWith('/')) s = s.slice(0, -1);
  let labels = 1;
  let labelLength = 0;
  let lettersOnly = true;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 46) {
      if (labelLength === 0) return false;
      labels++;
      labelLength = 0;
      lettersOnly = true;
      continue;
    }
    const letter = (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
    if (!letter && !isDigit(c) && c !== 45 && c !== 95) return false;
    if (!letter) lettersOnly = false;
    labelLength++;
  }
  return labels >= 2 && labelLength >= 2 && lettersOnly;
}

/** Digits only, between min and max of them. For a registration or account number. */
export function digitsShape(min        , max        )            {
  return (v) => {
    if (v.length < min || v.length > max) return false;
    for (let i = 0; i < v.length; i++) if (!isDigit(v.charCodeAt(i))) return false;
    return true;
  };
}

/**
 * A link on one host under one path prefix. Two of these tell columns apart
 * that both hold links: urlShape("social.example", "/in/") for a person's
 * profile and urlShape("social.example", "/company/") for a company's page.
 */
export function urlShape(host        , pathPrefix = '/')            {
  const want = `${host}${pathPrefix}`.toLowerCase();
  return (v) => {
    if (v.length > MAX_SHAPED_CHARS) return false;
    let s = v.toLowerCase();
    if (s.startsWith('https://')) s = s.slice(8);
    else if (s.startsWith('http://')) s = s.slice(7);
    if (s.startsWith('www.')) s = s.slice(4);
    if (s.length <= want.length || !s.startsWith(want)) return false;
    for (let i = 0; i < s.length; i++) if (isSpaceCode(s.charCodeAt(i))) return false;
    return true;
  };
}

/** The shapes every reader knows, by name. A site adds its own: new Map([...DEFAULT_SHAPES, ["profile", urlShape(...)]]). */
export const DEFAULT_SHAPES                                 = new Map                   ([
  ['email', isEmail],
  ['phone', isPhone],
  ['website', isWebsite],
  ['id_number', digitsShape(5, 12)],
]);

/**
 * The shape test for each column that has one. A pack's "shapes" names them;
 * a column it does not mention takes the shape named like its key, if there is
 * one ("email", "phone", "website"). Name a shape that does not exist, such as
 * "none", to leave a column without one.
 */
export function shapesFor(
  pack                                        ,
  registry                                 = DEFAULT_SHAPES,
)                         {
  const out = new Map                   ();
  const named = pack.shapes;
  for (const key of pack.columns) {
    const name = named && Object.hasOwn(named, key) ? named[key] : key;
    const test = typeof name === 'string' ? registry.get(name) : undefined;
    if (test) out.set(key, test);
  }
  return out;
}

// ------------------------------------------------------------- cell rules

const OPEN_QUOTES = '"\'“‘';
const CLOSE_QUOTES = '"\'”’';

function isMarkCode(c        )          {
  return c === 42 || c === 95 || c === 96; // * _ `
}

/** A letter or digit, for telling an underscore inside a word from one used as emphasis. Any non-ASCII counts as a letter. */
function isWordCode(c        )          {
  return isDigit(c) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c > 127;
}

/** One link and nothing else: starts with http:// or https:// and holds no white space. */
function isOneLink(s        )          {
  const start = s.slice(0, 8).toLowerCase();
  if (!start.startsWith('https://') && !start.startsWith('http://')) return false;
  for (let i = 0; i < s.length; i++) if (isSpaceCode(s.charCodeAt(i))) return false;
  return true;
}

/**
 * A value without the markdown an assistant wrapped it in (ENCODING.md 6.8).
 *
 * Removed: white space, "*", "_" and backticks at either end; one pair of
 * quotes around the whole value; every "*" and backtick inside; and an
 * underscore that is not between two letters or digits. So "**not found**"
 * reads "not found", and "first_last@site.example" keeps its underscore. A
 * value that is one link loses only what was wrapped around it.
 */
export function stripMarks(value        )         {
  if (typeof value !== 'string') return '';
  let a = 0;
  let b = value.length;
  const trimEnds = ()       => {
    while (a < b && (isMarkCode(value.charCodeAt(a)) || isSpaceCode(value.charCodeAt(a)))) a++;
    while (b > a && (isMarkCode(value.charCodeAt(b - 1)) || isSpaceCode(value.charCodeAt(b - 1)))) b--;
  };
  trimEnds();
  if (b - a >= 2) {
    const quote = OPEN_QUOTES.indexOf(value[a]          );
    const close = quote < 0 ? '' : (CLOSE_QUOTES[quote]          );
    // Only when the closing quote is the first one after the opening: '"A" and "B"' is left alone.
    if (quote >= 0 && value[b - 1] === close && value.indexOf(close, a + 1) === b - 1) {
      a++;
      b--;
      trimEnds();
    }
  }
  if (a >= b) return '';
  const core = value.slice(a, b);
  if (isOneLink(core)) return core;
  let out = '';
  let from = 0;
  for (let i = 0; i < core.length; i++) {
    const c = core.charCodeAt(i);
    const mark = c === 42 || c === 96 || (c === 95 && !(isWordCode(core.charCodeAt(i - 1)) && isWordCode(core.charCodeAt(i + 1))));
    if (!mark) continue;
    out += core.slice(from, i);
    from = i + 1;
  }
  return from === 0 ? core : (out + core.slice(from)).trim();
}

/** The words a cell holds when the assistant found nothing. A site adds its own with notFoundWords(). */
export const NOT_FOUND_WORDS                    = Object.freeze([
  'not found', 'none found', 'none', 'n/a', 'unknown', 'not available', 'not listed', 'not published',
  '-', '--', '---', '\u2013', '\u2014',
]);
const DEFAULT_NOT_FOUND                      = new Set(NOT_FOUND_WORDS);

/** The default not-found words plus a site's own, lower-cased. */
export function notFoundWords(extra                           )                      {
  if (!Array.isArray(extra) || extra.length === 0) return DEFAULT_NOT_FOUND;
  const out = new Set(DEFAULT_NOT_FOUND);
  for (const word of extra                     ) if (typeof word === 'string' && word.trim() !== '') out.add(word.trim().toLowerCase());
  return out;
}

/** A reason that holds something worth keeping: a digit, an address, a link, a domain. */
function carriesValue(reason        )          {
  for (let i = 0; i < reason.length; i++) {
    const c = reason.charCodeAt(i);
    if (isDigit(c) || c === 64 || c === 47) return true;
    if (c === 46 && isWordCode(reason.charCodeAt(i - 1)) && isWordCode(reason.charCodeAt(i + 1))) return true;
  }
  return false;
}

/**
 * Whether a cell is the prompt's "not found", however it came back
 * (ENCODING.md 6.9). Markdown marks, quotes around the value, case and final
 * punctuation are ignored, so "**Not found.**" is not found. A short reason in
 * brackets still means not found ("not found (no public email)") unless it
 * carries a value; anything longer is research and is kept. An empty cell is
 * empty, not "not found".
 */
export function isNotFound(value        , words                      = DEFAULT_NOT_FOUND)          {
  let t = stripMarks(value);
  if (t === '' || t.length > 200) return false;
  let end = t.length;
  while (end > 0 && '.!;:,'.includes(t[end - 1]          )) end--;
  t = t.slice(0, end).trimEnd().toLowerCase();
  if (t === '') return false;
  if (words.has(t)) return true;
  if (!t.endsWith(')')) return false;
  const open = t.indexOf('(');
  if (open <= 0) return false;
  const reason = t.slice(open + 1, -1);
  if (reason.length > 60 || reason.includes('(') || reason.includes(')')) return false;
  return words.has(t.slice(0, open).trimEnd()) && !carriesValue(reason);
}

/**
 * A literal backslash-n back into a line break (ENCODING.md 6.10). A real
 * line break ends the row, so a cell that holds paragraphs carries them this
 * way. The doubled form some clients produce (two backslashes, then n) is read
 * the same. Only for columns a pack marks multiline.
 */
export function restoreLineBreaks(value        )         {
  if (typeof value !== 'string' || !value.includes('\\')) return typeof value === 'string' ? value : '';
  let out = '';
  let from = 0;
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) !== 92) continue;
    const next = value.charCodeAt(i + 1);
    const skip = next === 110 ? 1 : next === 92 && value.charCodeAt(i + 2) === 110 ? 2 : 0;
    if (skip === 0) continue;
    out += `${value.slice(from, i)}\n`;
    i += skip;
    from = i + 1;
  }
  return out + value.slice(from);
}

function cutCells(line        )                                       {
  const cells           = [];
  let current = '';
  let from = 0;
  let escaped = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line.charCodeAt(i);
    if (c === 92 && line.charCodeAt(i + 1) === 124) {
      current += `${line.slice(from, i)}/`;
      escaped++;
      i++;
      from = i + 1;
    } else if (c === 124) {
      cells.push(current + line.slice(from, i));
      current = '';
      from = i + 1;
    }
  }
  cells.push(current + line.slice(from));
  return { cells, escaped };
}

/**
 * One line into its cells (ENCODING.md 6.6). An escaped pipe is part of a
 * value, not a boundary, and becomes "/": a stored value never holds a pipe,
 * because the next link would split on it. Cells are not trimmed.
 */
export function splitCells(line        )           {
  return cutCells(typeof line === 'string' ? line : '').cells;
}

                                
                                                                                                     
                    
                                                                                                
                    
                                                                                               
                                 
 

                           
                                                                          
                  
                                                           
                     
                                                           
                
                    
 

               
                                                                                      
                
                  
                
 

/**
 * Put back a cell that a bare pipe inside a value split in two
 * (ENCODING.md 6.7).
 *
 * The row arrives one or more cells too long and every value after the split
 * sits a column to the right. Which pipe was part of a value cannot be known,
 * so every way of joining adjacent cells with "/" that brings the row to its
 * columns is scored, and the reading whose cells best fit their columns is
 * kept: +1 for a shaped column holding its shape, -2 for one holding another
 * column's shape. Readings that score the same are settled by position: the
 * one whose joins come earliest, since a pipe inside a value is most often in
 * a name and the name comes first. That is a guess, which is why the result
 * says "repaired" and a page shows it. Without at least one cell that fits
 * (minScore), nothing is joined.
 *
 * `shapes` maps a column key to its test; the default is shapesFor(columns).
 * The search is a table of (cell, joins made so far), so its cost is linear
 * in the row, times MAX_REJOIN squared at most.
 */
export function rejoinCells(
  cells                   ,
  columns                   ,
  shapes                                        ,
  options                = {},
)           {
  const start = (Array.isArray(cells) ? cells : []).map((c) => (typeof c === 'string' ? c : ''));
  const asGiven           = { cells: start, joinedAt: [], score: 0, repaired: false };
  const n = Array.isArray(columns) ? columns.length : 0;
  const maxExtra = Math.max(0, Math.min(options.maxExtra ?? MAX_REJOIN, MAX_REJOIN));
  const m = start.length;
  const k = m - n;
  if (n === 0 || k <= 0 || k > maxExtra) return asGiven;

  const byColumn = shapes ?? shapesFor({ columns });
  const words = options.notFound ?? DEFAULT_NOT_FOUND;
  const tests              = [];
  const testOf           = [];
  for (const key of columns) {
    const test = byColumn.get(key);
    if (!test) {
      testOf.push(-1);
      continue;
    }
    let at = tests.indexOf(test);
    if (at < 0) {
      at = tests.length;
      tests.push(test);
    }
    testOf.push(at);
  }

  const NOTHING      = { some: false, hits: [], count: 0 };
  const judge = (cell        )      => {
    if (cell.length > MAX_SHAPED_CHARS + 64 || isNotFound(cell, words)) return NOTHING;
    const v = stripMarks(cell);
    if (v === '' || v.length > MAX_SHAPED_CHARS) return NOTHING;
    let count = 0;
    const hits = tests.map((test) => {
      let hit = false;
      try {
        hit = test(v) === true;
      } catch {
        hit = false; // a site's test must not stop the reader
      }
      if (hit) count++;
      return hit;
    });
    return { some: true, hits, count };
  };
  const scoreIn = (fit     , column        )         => {
    const test = column >= 0 && column < n ? (testOf[column]          ) : -1;
    if (test < 0 || !fit.some) return 0;
    if (fit.hits[test]) return 1;
    return fit.count > 0 ? -2 : 0;
  };

  // group(j, t): cells j to j+t read as one value. fits[j][t] is how that value fits each shape.
  const trimmed = start.map((c) => c.trim());
  const group = (j        , t        )         => (t === 0 ? (start[j]          ) : trimmed.slice(j, j + t + 1).join('/'));
  const fits          = [];
  for (let j = 0; j < m; j++) {
    const row        = [];
    for (let t = 0; t <= k && j + t < m; t++) row.push(judge(group(j, t)));
    fits.push(row);
  }

  // best[j][s]: the most that cells j onward can score once s joins are made, so that cell j lands in column j - s.
  const NONE = -Infinity;
  const best             = [];
  for (let j = 0; j <= m; j++) best.push(new Array        (k + 1).fill(NONE));
  (best[m]            )[k] = 0;
  const take = (j        , s        , t        )         => {
    const rest = (best[j + t + 1]            )[s + t]          ;
    return rest === NONE ? NONE : scoreIn((fits[j]         )[t]       , j - s) + rest;
  };
  for (let j = m - 1; j >= 0; j--) {
    for (let s = 0; s <= k && s <= j; s++) {
      let top = NONE;
      for (let t = 0; t <= k - s && j + t < m; t++) {
        const value = take(j, s, t);
        if (value > top) top = value;
      }
      (best[j]            )[s] = top;
    }
  }

  const score = (best[0]            )[0]          ;
  if (!(score >= (options.minScore ?? 1))) return { ...asGiven, score: score === NONE ? 0 : score };

  // Walk the kept reading from the left. Where two score the same, the one that joins here, and joins more, comes first.
  const row           = [];
  const joinedAt           = [];
  let j = 0;
  let s = 0;
  while (j < m) {
    let pick = 0;
    for (let t = Math.min(k - s, m - 1 - j); t > 0; t--) {
      if (take(j, s, t) === (best[j]            )[s]) {
        pick = t;
        break;
      }
    }
    if (pick > 0) joinedAt.push(row.length);
    row.push(group(j, pick));
    j += pick + 1;
    s += pick;
  }
  return { cells: row, joinedAt, score, repaired: true };
}

// ---------------------------------------------------------- codes, results

/**
 * The mistakes the table reader corrects, on top of the codec's
 * (ENCODING.md 5.2). Codes are stable: never renamed, never reused.
 */
export const TABLE_REPAIR_CODES = [
  'rejoined_cells', // a bare pipe inside a value split a cell; rejoined with "/" by shape
  'header_row', // a header row among a link's rows; not read as data
  'markdown_marks', // "*", "_", backticks or quotes wrapped around values, removed
]         ;
                                                                               

/** What the table reader reports and does not, or cannot, correct, on top of the codec's. */
export const TABLE_PROBLEM_CODES = [
  'unknown_kind', // the link's kind is not one the site declares; the default was used
  'unknown_mode', // the link's mode is not one the site declares; read as no mode
  'unknown_pack', // the link names a pack the site does not declare; no columns, nothing read
  'no_pack', // no pack in the link and none for its kind
  'bad_extra', // an extra-column key broke the rule, repeated, or matched a pack column
  'too_many_extras', // more than MAX_EXTRAS keys
  'query_value_too_long', // a shape field longer than MAX_QUERY_VALUE; not read
  'row_disagrees_with_header', // a row under a markdown header with another cell count; skipped
  'header_width', // a table's header has a different number of columns from the pack
  'header_labels', // a table's header does not carry the pack's labels in those places
  'required_missing', // a required column is empty or not found
  'unexpected_separator', // a line of dashes between rows, where no second table is declared
  'too_many_rows', // rows past MAX_ROWS were not read
  'cell_truncated', // a cell longer than MAX_CELL_CHARS was cut
  'input_truncated', // text longer than MAX_INPUT_CHARS was cut
  'unreadable', // the reader stopped; nothing is returned as rows
]         ;
                                                                                  

                              
                        
                                                                          
               
                 
 

                               
                         
                                                                           
               
                 
 

/** The codec's row statuses plus "repaired": a long row whose cells were rejoined by shape. */
                                                    

                           
                                                                        
                 
                         
     
                                                                           
                                                                           
                                         
     
                                 
                                                                                                               
                  
                                                   
                     
                                                 
                     
                                                    
                    
 

/** A row under a markdown header that disagreed with it and was not read. */
                             
                                                        
               
                
                   
                                                                                                  
                
 

/** What a link's address says about its rows (ENCODING.md 6.1). */
                             
                                                                                                       
                      
                                                                  
                      
                                                                                                   
                          
                                                                    
                    
                                  
                   
                        
                                                                                              
                   
                                                                                           
                            
                                                                                                       
                 
                           
 

                              
                                                                                                           
              
                    
                   
                        
                         
                           
                                                           
                               
                                                                                                                                  
                           
 

// ------------------------------------------------------------------- shape

                              
               
               
                 
               
 

/** The query field names the reference reader looks for. A site may use its own. */
export const DEFAULT_PARAMS                        = Object.freeze({ kind: 'k', pack: 'p', extras: 'x', mode: 'mode' });

                           
             
                                                                         
                
 

                           
             
                                                                                                
                  
 

                               
                                
                                                                                                                     
                              
                       
                                                                 
                              
                                                                               
                       
                                                                                                  
                                              
                                                                                                                       
                                                 
 

function isToken(s        )          {
  if (s.length < 1 || s.length > 32) return false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (!(isDigit(c) || (c >= 97 && c <= 122) || c === 95 || c === 45)) return false;
  }
  return true;
}

function formDecode(raw        )         {
  const spaced = raw.includes('+') ? raw.replaceAll('+', ' ') : raw;
  try {
    return decodeURIComponent(spaced);
  } catch {
    return spaced; // a broken escape makes an unknown value, not an error
  }
}

/** The named fields of a query. Absent: no entry. Longer than the cap: null. The first of a repeated field wins. */
function queryValues(query                          , names                   )                             {
  const out = new Map                       ();
  if (typeof query !== 'string') {
    const get = query && typeof (query                   ).get === 'function' ? (query                   ) : null;
    for (const name of names) {
      const v = get ? get.get(name) : null;
      if (typeof v === 'string') out.set(name, v.length > MAX_QUERY_VALUE ? null : v);
    }
    return out;
  }
  let s = query;
  const hash = s.indexOf('#');
  if (hash >= 0) s = s.slice(0, hash);
  if (s.startsWith('?')) s = s.slice(1);
  const wanted = new Set(names);
  let at = 0;
  while (at <= s.length && out.size < wanted.size) {
    let amp = s.indexOf('&', at);
    if (amp < 0) amp = s.length;
    const part = s.slice(at, amp);
    const eq = part.indexOf('=');
    const name = eq < 0 ? part : part.slice(0, eq);
    if (wanted.has(name) && !out.has(name)) {
      const raw = eq < 0 ? '' : part.slice(eq + 1);
      out.set(name, raw.length > MAX_QUERY_VALUE ? null : formDecode(raw));
    }
    at = amp + 1;
  }
  return out;
}

function findPack(packs                       , id        )                    {
  if (!Array.isArray(packs)) return null;
  for (const pack of packs                         ) if (pack && pack.id === id) return pack;
  return null;
}

/**
 * Which columns a link carries, decided from its query alone (ENCODING.md
 * 6.1). The one function a page and a site's round-trip check both call, so
 * the check tests the page's own logic.
 *
 * `query` is the part between "?" and "#" (a leading "?" is fine), or a
 * URLSearchParams. Every value in it is untrusted: an unknown kind reads as
 * the default, an unknown mode as none, and an unknown pack as no pack at all,
 * because cells read against a guessed pack land in the wrong columns without
 * a sign. Never throws.
 */
export function tableShape(query                          , packs                       , options               = {})             {
  const params              = { ...DEFAULT_PARAMS, ...options.params };
  const problems                 = [];
  const got = queryValues(query, [params.kind, params.pack, params.extras, params.mode]);
  const tooLong = (name        )       => {
    problems.push({ code: 'query_value_too_long', detail: `the "${name}" field is longer than ${MAX_QUERY_VALUE} characters and was not read` });
  };

  // Kind.
  const kinds = Array.isArray(options.kinds) ? (options.kinds                       ) : [];
  const kindValue = got.get(params.kind);
  if (kindValue === null) tooLong(params.kind);
  const rawKind = typeof kindValue === 'string' ? kindValue.trim().toLowerCase() : '';
  let kindSpec                       = rawKind === '' ? undefined : kinds.find((k) => k.id === rawKind);
  let kind                = kindSpec ? kindSpec.id : null;
  if (!kindSpec) {
    if (kinds.length === 0 && isToken(rawKind)) {
      kind = rawKind;
    } else {
      if (rawKind !== '' || kindValue === null) problems.push({ code: 'unknown_kind', detail: 'the link names a kind this site does not declare' });
      kindSpec = options.defaultKind === undefined ? undefined : kinds.find((k) => k.id === options.defaultKind);
      kind = options.defaultKind ?? null;
    }
  }

  // Mode.
  const modes = Array.isArray(options.modes) ? (options.modes                       ) : [];
  const modeValue = got.get(params.mode);
  if (modeValue === null) tooLong(params.mode);
  const rawMode = typeof modeValue === 'string' ? modeValue.trim() : '';
  const modeSpec = rawMode === '' ? undefined : modes.find((m) => m.id === rawMode);
  let mode                = modeSpec ? modeSpec.id : null;
  if (!modeSpec) {
    if (modes.length === 0 && isToken(rawMode)) mode = rawMode;
    else if (rawMode !== '' || modeValue === null) problems.push({ code: 'unknown_mode', detail: 'the link names a mode this site does not declare' });
  }

  // Pack.
  const packValue = got.get(params.pack);
  let base                    = null;
  if (packValue === null) {
    tooLong(params.pack);
    problems.push({ code: 'unknown_pack', detail: 'the link names a pack this site does not declare; its rows cannot be given columns' });
  } else if (typeof packValue === 'string' && packValue.trim() !== '') {
    base = findPack(packs, packValue.trim());
    if (!base) problems.push({ code: 'unknown_pack', detail: 'the link names a pack this site does not declare; its rows cannot be given columns' });
  } else {
    const id = kindSpec?.pack ?? options.defaultPack;
    base = id === undefined ? null : findPack(packs, id);
    if (!base) problems.push({ code: 'no_pack', detail: 'the link names no pack, and its kind has none' });
  }

  // Extras.
  let extras                = [];
  let exact = true;
  let named = false;
  if (base) {
    const extrasValue = got.get(params.extras);
    if (extrasValue === null) {
      tooLong(params.extras);
      named = true;
      exact = false;
    } else if (typeof extrasValue === 'string' && extrasValue.trim() !== '') {
      named = true;
      const read = namedExtras(extrasValue.split(','), options.knownExtras, base.columns);
      extras = read.extras;
      if (read.stopped === 'too_many_extras') {
        exact = false;
        problems.push({ code: 'too_many_extras', detail: `the link names more than ${MAX_EXTRAS} extra columns; the first ${MAX_EXTRAS} were kept` });
      } else if (read.stopped === 'bad_extra') {
        exact = false;
        problems.push({ code: 'bad_extra', detail: `extra column ${read.at} in the link is not a usable key; the ${extras.length} before it were kept` });
      }
    } else {
      extras = [...(withExtras(base, options.fallbackExtras).extras ?? [])];
    }
  }
  const pack = base ? withExtras(base, extras) : null;

  // The second table.
  let second                    = null;
  if (modeSpec && modeSpec.second !== undefined) {
    second = findPack(packs, modeSpec.second);
    if (!second) problems.push({ code: 'unknown_pack', detail: 'the mode declares a second table whose pack this site does not declare' });
  }

  return {
    kind,
    mode,
    pack,
    columns: pack ? [...pack.columns] : [],
    labels: pack ? [...pack.labels] : [],
    extras,
    minCells: pack && base ? (named ? pack.columns.length : base.columns.length) : 0,
    second,
    exact,
    problems,
  };
}

/** The shape of a pack given directly, for text that came with no link (a pasted answer). */
export function packShape(
  pack            ,
  o                                                                                                                     = {},
)             {
  const base = pack && Array.isArray(pack.columns) && pack.columns.length > 0 ? pack : null;
  const full = base ? withExtras(base, o.extras) : null;
  return {
    kind: o.kind ?? null,
    mode: o.mode ?? null,
    pack: full,
    columns: full ? [...full.columns] : [],
    labels: full ? [...full.labels] : [],
    extras: full?.extras ? [...full.extras] : [],
    minCells: full ? full.columns.length : 0,
    second: o.second ?? null,
    exact: true,
    problems: base ? [] : [{ code: 'no_pack', detail: 'no pack was given' }],
  };
}

/**
 * The query that says a table's shape, for the link a site hands to an
 * assistant: "k=supplier&p=suppliers-v1&x=x_units,x_vendor&mode=account".
 * Extras come from `extras`, or from the pack when it carries some.
 */
export function tableQuery(
  o                                                                                                                                      ,
  params                       = {},
)         {
  const names              = { ...DEFAULT_PARAMS, ...params };
  const parts           = [];
  if (o.kind) parts.push(`${names.kind}=${encodeURIComponent(o.kind)}`);
  const packId = typeof o.pack === 'string' ? o.pack : o.pack?.id;
  if (packId) parts.push(`${names.pack}=${encodeURIComponent(packId)}`);
  const listed = o.extras ?? (typeof o.pack === 'object' && o.pack ? o.pack.extras : null) ?? [];
  const keys = listed.map((c) => (typeof c === 'string' ? c : c.key)).filter(isExtraKey).slice(0, MAX_EXTRAS);
  if (keys.length > 0) parts.push(`${names.extras}=${keys.join(',')}`);
  if (o.mode) parts.push(`${names.mode}=${encodeURIComponent(o.mode)}`);
  return parts.join('&');
}

// ----------------------------------------------------------------- reading

                              
                                                                               
                   
                                                               
                                      
                                                                                   
                                          
                                                                   
                    
 

                                                                    
                                                                                  
                        
                                                                                                 
                 
                                           
                      
 

                
                                  
                  
                                                        
               
 

                   
               
                             
                                                                           
                       
                   
                                 
                         
                              
                 
 

               
                   
                  
                    
                             
                                           
                               
                
                  
                   
                                                                                  
                  
 

function isDashLine(t        )          {
  if (t.length < 3) return false;
  for (let i = 0; i < t.length; i++) if (t.charCodeAt(i) !== 45) return false;
  return true;
}

/** A markdown delimiter row: every cell is dashes with an optional colon at either end. */
function isSeparatorRow(cells                   )          {
  if (cells.length === 0) return false;
  for (const cell of cells) {
    let a = 0;
    let b = cell.length;
    if (a < b && cell.charCodeAt(a) === 58) a++;
    if (b > a && cell.charCodeAt(b - 1) === 58) b--;
    if (a >= b) return false;
    for (let i = a; i < b; i++) if (cell.charCodeAt(i) !== 45) return false;
  }
  return true;
}

/** A markdown row without the pipes that open and close it. */
function stripOuterPipes(t        )         {
  let s = t.charCodeAt(0) === 124 ? t.slice(1) : t;
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s;
}

/** A line written as a markdown table row: a pipe at both ends. */
function isWrappedRow(t        )          {
  return t.length > 1 && t.charCodeAt(0) === 124 && t.endsWith('|') && !t.endsWith('\\|');
}

function isSeparatorLine(t        )          {
  if (!t.includes('|')) return false;
  return isSeparatorRow(stripOuterPipes(t).split('|').map((c) => c.trim()));
}

function hasControl(s        )          {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 32 || (c >= 127 && c <= 159)) return true;
  }
  return false;
}

/**
 * The rows of a pasted answer. The answer is taken in parts, divided at each
 * line of dashes. A part where any line has a pipe at both ends holds a
 * markdown table: only its lines that start with a pipe are rows, and the
 * outer pipes come off. In any other part every line with a pipe in it is a
 * row, read as written. Prose is not a row either way.
 */
function linesOfText(text        , ctx     )         {
  const out         = [];
  const raw = text.split('\n').map((line) => line.trim());
  // Whether each part holds a markdown table, by the index of the part's first line.
  const tableFrom = new Map                 ();
  let partStart = 0;
  let wrapped = false;
  for (let i = 0; i <= raw.length; i++) {
    if (i === raw.length || isDashLine(raw[i]          )) {
      tableFrom.set(partStart, wrapped);
      partStart = i + 1;
      wrapped = false;
    } else if (!wrapped && isWrappedRow(raw[i]          )) {
      wrapped = true;
    }
  }
  let table = tableFrom.get(0) === true;
  let controls = 0;
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i]          ;
    if (t === '') continue;
    if (isDashLine(t)) {
      out.push({ kind: 'dash', cells: [], line: i + 1 });
      table = tableFrom.get(i + 1) === true;
      continue;
    }
    if (table ? t.charCodeAt(0) !== 124 : !t.includes('|')) continue;
    const body = table ? stripOuterPipes(t) : t;
    if (hasControl(body)) {
      controls++;
      continue;
    }
    const cut = ctx.repair ? cutCells(body) : { cells: body.split('|'), escaped: 0 };
    const cells = cut.cells.map((c) => c.trim());
    if (isSeparatorRow(cells)) continue;
    ctx.escaped += cut.escaped;
    const header = i + 1 < raw.length && isSeparatorLine(raw[i + 1]          );
    out.push({ kind: header ? 'header' : 'row', cells, line: i + 1 });
  }
  if (controls > 0) ctx.out.problems.push({ code: 'control_character', detail: `${controls} lines holding a control character were dropped` });
  return out;
}

/**
 * The rows of a link, as the codec split them. A pipe still inside a cell was
 * an escaped one, and is stored as "/". A delimiter row written without its
 * outer pipes ("---|---") reaches here; it carries nothing, is not counted,
 * and marks the row above it as a header.
 */
function linesOfRows(rows                                , ctx     )         {
  const out         = [];
  for (let i = 0; i < rows.length; i++) {
    const cells = rows[i]                     ;
    if (cells.length === 1 && isDashLine(cells[0]          )) {
      out.push({ kind: 'dash', cells: [], line: i + 1 });
      continue;
    }
    if (cells.length > 1 && isSeparatorRow(cells)) {
      const above = out[out.length - 1];
      if (above && above.kind === 'row' && above.line === i) above.kind = 'header';
      ctx.counted--;
      continue;
    }
    out.push({ kind: 'row', cells: cells.map((c) => (c.includes('|') ? c.replaceAll('|', '/') : c)), line: i + 1 });
  }
  return out;
}

function sectionOf(index       , pack            , minCells        , exact         , ctx     )          {
  return {
    index,
    columns: pack.columns,
    normLabels: pack.labels.map((l) => stripMarks(String(l)).toLowerCase()),
    minCells,
    shapes: shapesFor(pack, ctx.registry),
    multiline: new Set(pack.multiline ?? []),
    required: pack.required ?? [],
    exact,
  };
}

/** A header row: its first two cells are the pack's first two labels (one, for a one-column pack). */
function isHeaderRow(cells                   , sec         )          {
  const need = Math.min(2, sec.normLabels.length);
  if (need === 0 || cells.length < need) return false;
  for (let i = 0; i < need; i++) {
    const cell = cells[i]          ;
    if (cell.length > 200 || stripMarks(cell).toLowerCase() !== sec.normLabels[i]) return false;
  }
  return true;
}

/** A header was found: every row under it is held to its width. Returns that width. */
function noteHeader(cells                   , sec         , ctx     )         {
  let width = cells.length;
  while (width > 1 && cells[width - 1] === '') width--;
  const n = sec.columns.length;
  if (width !== n) ctx.out.problems.push({ code: 'header_width', detail: `a header of ${width} columns where the pack has ${n}` });
  let differ = 0;
  for (let i = 0; i < Math.min(width, n); i++) {
    const cell = cells[i]          ;
    if (cell.length > 200 || stripMarks(cell).toLowerCase() !== sec.normLabels[i]) differ++;
  }
  if (differ > 0) ctx.out.problems.push({ code: 'header_labels', detail: `${differ} of the header's labels are not the pack's labels for those places` });
  if (ctx.fromLink) ctx.out.repairs.push({ code: 'header_row', detail: 'a header row was among the rows; it was not read as data' });
  return width;
}

function addRow(given                   , width               , sec         , ctx     , line        )       {
  const out = ctx.out;
  const n = sec.columns.length;
  // Empty cells past the end carry nothing: a doubled closing pipe makes one.
  const limit = width ?? n;
  let end = given.length;
  while (end > limit && given[end - 1] === '') end--;
  let cells = end === given.length ? [...given] : given.slice(0, end);

  if (width !== null && cells.length !== width) {
    out.skipped.push({ line, cells: cells.length, expected: width, first: (cells[0] ?? '').slice(0, 80) });
    out.problems.push({ code: 'row_disagrees_with_header', detail: `line ${line}: ${cells.length} cells under a header of ${width}; skipped, not repaired` });
    return;
  }

  const row = out.rows.length;
  let status                 = 'ok';
  let joinedAt           = [];
  if (cells.length > n) {
    status = 'long';
    // Only where nothing says how wide the row should be. Under a header a long row was skipped above.
    if (width === null && ctx.repair && sec.exact) {
      const options                = { notFound: ctx.words };
      if (ctx.minScore !== undefined) options.minScore = ctx.minScore;
      const rejoined = rejoinCells(cells, sec.columns, sec.shapes, options);
      if (rejoined.repaired) {
        cells = rejoined.cells;
        joinedAt = rejoined.joinedAt;
        status = 'repaired';
      }
    }
  } else if (cells.length < sec.minCells) {
    status = 'short';
  }

  const values                         = Object.create(null)                          ;
  const notFound           = [];
  const missing           = [];
  let cut = false;
  if (status !== 'long') {
    for (let c = 0; c < n; c++) {
      const key = sec.columns[c]          ;
      let cell = cells[c] ?? '';
      if (cell.length > MAX_CELL_CHARS) {
        cell = cell.slice(0, MAX_CELL_CHARS);
        cut = true;
      }
      let value        ;
      if (isNotFound(cell, ctx.words)) {
        value = '';
        notFound.push(key);
      } else if (sec.multiline.has(key)) {
        value = restoreLineBreaks(cell).trim();
      } else {
        value = stripMarks(cell);
        if (value !== cell) ctx.marks++;
      }
      values[key] = value;
    }
    for (const key of sec.required) if (Object.hasOwn(values, key) && values[key] === '') missing.push(key);
  }

  if (status === 'short') out.problems.push({ code: 'short_row', row, detail: `${cells.length} of ${n} cells` });
  if (status === 'long') out.problems.push({ code: 'long_row', row, detail: `${cells.length} cells where ${n} were expected` });
  if (status === 'repaired') {
    const keys = joinedAt.map((j) => sec.columns[j]          );
    out.repairs.push({ code: 'rejoined_cells', row, detail: `${given.length - n} bare "|" inside a value; rejoined with "/" in ${keys.join(', ')}` });
  }
  if (missing.length > 0) out.problems.push({ code: 'required_missing', row, detail: `nothing in ${missing.join(', ')}` });
  if (cut) {
    out.problems.push({ code: 'cell_truncated', row, detail: `a cell longer than ${MAX_CELL_CHARS} characters was cut` });
  }

  out.rows.push({
    section: sec.index,
    status,
    values,
    cells: cells.slice(0, MAX_CELLS).map((c) => (c.length > MAX_CELL_CHARS ? c.slice(0, MAX_CELL_CHARS) : c)),
    repaired: joinedAt.map((j) => sec.columns[j]          ),
    notFound,
    missing,
  });
}

function readSection(given        , sec         , ctx     )       {
  const n = sec.columns.length;
  let lines = given;
  // Every row on one line (ENCODING.md 5.2, rows_joined_with_pipes), judged for each table on its own.
  if (ctx.repair && lines.length === 1 && (lines[0]        ).kind === 'row') {
    const only = lines[0]        ;
    if (only.cells.length >= n * 2 && only.cells.length % n === 0) {
      lines = [];
      for (let i = 0; i < only.cells.length; i += n) lines.push({ kind: 'row', cells: only.cells.slice(i, i + n), line: only.line });
      ctx.counted += lines.length - 1;
      ctx.out.repairs.push({ code: 'rows_joined_with_pipes', detail: `one line of ${only.cells.length} cells split into ${lines.length} rows of ${n}` });
    }
  }
  let width                = null;
  for (const line of lines) {
    if (line.kind === 'header' || isHeaderRow(line.cells, sec)) {
      width = noteHeader(line.cells, sec, ctx);
      continue;
    }
    if (ctx.out.rows.length + ctx.out.skipped.length >= MAX_ROWS) {
      ctx.overflow++;
      continue;
    }
    addRow(line.cells, width, sec, ctx, line.line);
  }
}

function isBlank(cells                   )          {
  for (const cell of cells) if (cell !== '') return false;
  return true;
}

/** Lines into the main table and, after the first line of dashes that follows a row, the second. */
function fileLines(lines        , ctx     )       {
  const shape = ctx.out.shape;
  const pack = shape.pack              ;
  const main         = [];
  const second         = [];
  let target = main;
  let seen = false;
  let pending = false;
  let stray = 0;
  for (const line of lines) {
    if (line.kind === 'dash') {
      if (shape.second) {
        if (seen && target === main) target = second;
      } else if (seen) {
        pending = true;
      }
      continue;
    }
    if (isBlank(line.cells)) continue;
    if (pending) {
      stray++;
      pending = false;
    }
    seen = true;
    target.push(line);
  }
  if (stray > 0) ctx.out.problems.push({ code: 'unexpected_separator', detail: `${stray} lines of dashes sat between rows, and no second table is declared` });
  readSection(main, sectionOf(0, pack, shape.minCells, shape.exact, ctx), ctx);
  if (shape.second) readSection(second, sectionOf(1, shape.second, shape.second.columns.length, true, ctx), ctx);

  const out = ctx.out;
  if (ctx.escaped > 0) out.repairs.push({ code: 'escaped_pipe', detail: `${ctx.escaped} "\\|" read as "/" inside a cell` });
  if (ctx.marks > 0) out.repairs.push({ code: 'markdown_marks', detail: `${ctx.marks} cells had markdown marks or quotes around them removed` });
  if (ctx.overflow > 0) out.problems.push({ code: 'too_many_rows', detail: `${ctx.overflow} rows past the first ${MAX_ROWS} were not read` });
  if (out.rows.length === 0 && out.skipped.length === 0 && !out.problems.some((p) => p.code === 'empty_payload')) {
    out.problems.push({ code: 'empty_payload', detail: 'no rows were found' });
  }
}

function blankResult(shape            )              {
  return { ok: shape.pack !== null, shape, rows: [], skipped: [], repairs: [], problems: [...shape.problems], declaredCount: null, complete: null };
}

function contextFor(out             , options             , fromLink         )      {
  return {
    out,
    repair: options.repair !== false,
    fromLink,
    words: notFoundWords(options.notFound),
    registry: options.shapes ?? DEFAULT_SHAPES,
    minScore: options.minScore,
    marks: 0,
    escaped: 0,
    overflow: 0,
    counted: 0,
  };
}

function stopped(out             )              {
  out.ok = false;
  out.rows = [];
  out.problems.push({ code: 'unreadable', detail: 'the reader stopped on input it could not handle; nothing was read' });
  return out;
}

/**
 * Read an assistant's answer, or any text holding rows, against a shape
 * (ENCODING.md 6). `shape` comes from tableShape or packShape; a pack may be
 * given directly.
 *
 * Returns rows keyed by column, each "ok", "short", "long" or "repaired", and
 * every repair and problem by code. A row under a markdown header that
 * disagrees with it is skipped and listed, never repaired (6.12). Never
 * throws.
 */
export function readTable(text        , shape                         , options              = {})              {
  const given = shape && Array.isArray((shape              ).problems) ? (shape              ) : packShape(shape              );
  const out = blankResult(given);
  if (!out.ok) return out;
  try {
    let input = typeof text === 'string' ? text : '';
    if (input.length > MAX_INPUT_CHARS) {
      const lastBreak = input.lastIndexOf('\n', MAX_INPUT_CHARS);
      input = input.slice(0, lastBreak < 0 ? MAX_INPUT_CHARS : lastBreak);
      out.problems.push({ code: 'input_truncated', detail: `text past the first ${MAX_INPUT_CHARS} characters was not read` });
    }
    const ctx = contextFor(out, options, false);
    fileLines(linesOfText(input, ctx), ctx);
    return out;
  } catch {
    return stopped(out);
  }
}

/** A link into the part before "?", the query and the fragment, by position alone. Never throws. */
export function linkParts(link        )                                                    {
  const s = typeof link === 'string' ? link.trim() : '';
  const hash = s.indexOf('#');
  const head = hash < 0 ? s : s.slice(0, hash);
  const q = head.indexOf('?');
  return { base: q < 0 ? head : head.slice(0, q), query: q < 0 ? '' : head.slice(q + 1), fragment: hash < 0 ? '' : s.slice(hash + 1) };
}

/**
 * Read a whole link: its query says the columns (tableShape), its fragment
 * carries the cells (the codec's decodeFragment, repairs included), and the
 * rows come back keyed by column. Data in the query is never read: the rows
 * ride in the fragment.
 *
 * The end marker counts every line of the payload, a separator line included.
 * Never throws.
 */
export function readTableLink(link        , packs                       , options                  = {})              {
  const { query, fragment } = linkParts(link);
  const out = blankResult(tableShape(query, packs, options));
  try {
    const codecOptions                                       = {};
    if (options.repair !== undefined) codecOptions.repair = options.repair;
    if (options.expectCount !== undefined) codecOptions.expectCount = options.expectCount;
    if (options.param !== undefined) codecOptions.param = options.param;
    if (options.countParam !== undefined) codecOptions.countParam = options.countParam;
    const decoded = decodeFragment(fragment, codecOptions);
    out.declaredCount = decoded.declaredCount;
    out.complete = decoded.complete;
    for (const r of decoded.repairs) {
      out.repairs.push(r.code === 'escaped_pipe' ? { code: r.code, detail: r.detail.replace('kept as a pipe', 'read as "/"') } : { code: r.code, detail: r.detail });
    }
    // The codec judged the count before rows joined on one line were split; it is judged again below.
    for (const p of decoded.problems) if (p.code !== 'count_mismatch') out.problems.push({ code: p.code, detail: p.detail });
    if (!decoded.ok) {
      out.ok = false;
      return out;
    }
    if (!out.ok) return out;
    const ctx = contextFor(out, options, true);
    ctx.counted = decoded.rows.length;
    fileLines(linesOfRows(decoded.rows, ctx), ctx);
    if (out.declaredCount !== null) {
      out.complete = out.declaredCount === ctx.counted;
      if (!out.complete) out.problems.push({ code: 'count_mismatch', detail: `the link says ${out.declaredCount} lines and ${ctx.counted} were read` });
    }
    return out;
  } catch {
    return stopped(out);
  }
}

// -------------------------------------------------------------- round trip

                                
                                                                                                                             
               
                                                                        
                                       
                                                                        
                                          
 

/**
 * The check a site runs on every prompt it ships (ENCODING.md 6.15): write the
 * prompt's own example rows into the prompt's own link, read the link with the
 * same code the page uses, and require every value under the column it was
 * written for, with no repair and no problem. A new column, pack or extra then
 * cannot ship unreadable.
 */
export function roundTripCheck(
  c               ,
  packs                       ,
  options                  = {},
)                                                    {
  const failures           = [];
  const { base, query } = linkParts(c.link);
  const main = c.rows.map((r) => [...r]);
  const after = (c.second ?? []).map((r) => [...r]);
  const all = after.length > 0 ? [...main, ['---'], ...after] : main;
  const link = buildLink(query === '' ? base : `${base}?${query}`, all);
  const result = readTableLink(link, packs, { ...options, expectCount: true });
  const words = notFoundWords(options.notFound);

  for (const p of result.problems) failures.push(`problem ${p.code}: ${p.detail}`);
  for (const r of result.repairs) failures.push(`the example needed a repair (${r.code}): ${r.detail}`);
  if (result.complete !== true) failures.push('the end marker did not match the rows read');

  const expectSection = (rows            , section       , pack                   )       => {
    const got = result.rows.filter((r) => r.section === section);
    if (got.length !== rows.length) failures.push(`table ${section + 1}: ${rows.length} rows written, ${got.length} read`);
    if (!pack) return;
    const multiline = new Set(pack.multiline ?? []);
    rows.forEach((cells, i) => {
      const row = got[i];
      if (!row) return;
      if (cells.length !== pack.columns.length) failures.push(`table ${section + 1} row ${i + 1}: ${cells.length} cells for ${pack.columns.length} columns`);
      if (row.status !== 'ok') failures.push(`table ${section + 1} row ${i + 1}: read as ${row.status}`);
      pack.columns.forEach((key, j) => {
        // What the writer rules do to a cell (4.1), then what the reader stores for it.
        const sent = String(cells[j] ?? '').replaceAll('|', '/').replace(/\r?\n|\r/g, ' ').trim();
        const want = isNotFound(sent, words) ? '' : multiline.has(key) ? restoreLineBreaks(sent).trim() : stripMarks(sent);
        if (row.values[key] !== want) failures.push(`table ${section + 1} row ${i + 1}: "${key}" did not come back as written`);
      });
    });
  };
  expectSection(main, 0, result.shape.pack);
  if (after.length > 0 || result.shape.second) expectSection(after, 1, result.shape.second);
  return { ok: failures.length === 0, link, failures };
}
