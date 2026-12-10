// GENERATED from verifier/src/codec.ts by lab/scripts/build.mjs. Do not edit.
/**
 * The encoding half: how an assistant writes rows into a link, and how a site
 * reads them back. ENCODING.md is the normative text; this file implements it.
 *
 * Three parts:
 *
 * - encodeRows / buildLink: the canonical writer. Sites use it to build
 *   examples, test fixtures and their own links. An assistant is held to the
 *   smaller WRITER_MUST_ENCODE list, not to this exact output.
 * - decodeFragment / decodePayload: the reader. It accepts any spelling a
 *   conforming writer may produce, repairs the mistakes models are known to
 *   make, and reports every repair and every problem. Nothing is fixed
 *   silently: a page shows the user what was repaired before it saves.
 * - extractLinks: finds a site's links inside an assistant's answer, however
 *   the answer dressed them up (markdown, bold, a Google search wrapper).
 *
 * Zero dependencies. Pure functions: no I/O, no globals.
 */

/** The field that carries the rows, in the fragment. */
export const DEFAULT_PAYLOAD_PARAM = 'd';
/** The optional end marker and row count, written after the payload. */
export const DEFAULT_COUNT_PARAM = 'n';

/**
 * What a writer MUST percent-encode inside the payload value (ENCODING.md 4.2).
 * Each one either ends the link in markdown or chat text (space, line break,
 * the brackets), splits the fragment ("&"), is ambiguous to readers ("+", "%",
 * "#"), or is the format's own structure ("|" and the line break).
 */
export const WRITER_MUST_ENCODE                                   = Object.freeze({
  '%': '%25',
  ' ': '%20',
  '|': '%7C',
  '\n': '%0A',
  '&': '%26',
  '#': '%23',
  '+': '%2B',
  '(': '%28',
  ')': '%29',
});

/** Characters the canonical writer leaves literal. Everything else is encoded. */
const CANONICAL_LITERAL = /[A-Za-z0-9\-._~!$'*,;:@/=?]/;
const utf8 = new TextEncoder();
const strictUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const HEX = /^[0-9A-Fa-f]{2}$/;
const CONTROL_EXCEPT_BREAKS = /[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F-\u009F]/u;

// ---------------------------------------------------------------- writer

/** Percent-encode one payload text the canonical way: UTF-8, upper-case hex. */
export function encodePayloadText(text        )         {
  let out = '';
  for (const char of text) {
    if (CANONICAL_LITERAL.test(char)) {
      out += char;
      continue;
    }
    for (const byte of utf8.encode(char)) out += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

                                
              
               
                                                                    
 

/**
 * Rows to the payload text, before percent-encoding. A writer must not put a
 * pipe or a line break inside a cell (there is no escape), so they are
 * replaced: "|" by "/", a line break by a space. Each replacement is reported.
 */
export function rowsToText(rows            )                                              {
  const problems                  = [];
  const lines = rows.map((cells, r) =>
    cells
      .map((cell, c) => {
        let v = String(cell);
        if (v.includes('|')) {
          problems.push({ row: r, cell: c, code: 'pipe_in_cell' });
          v = v.replaceAll('|', '/');
        }
        if (/[\r\n]/.test(v)) {
          problems.push({ row: r, cell: c, code: 'line_break_in_cell' });
          v = v.replace(/\r?\n|\r/g, ' ');
        }
        if (CONTROL_EXCEPT_BREAKS.test(v)) {
          problems.push({ row: r, cell: c, code: 'control_character' });
          v = v.replace(new RegExp(CONTROL_EXCEPT_BREAKS.source, 'gu'), '');
        }
        v = v.trim();
        // There is no escape for a pipe, yet the reader's escaped_pipe repair reads "\|" as one. So
        // the canonical writer never writes "\|": a cell that ends in "\" gets a space before the
        // separator, and every reader trims it. Without it ["C:\", "TX"] came back as ["C:|TX"].
        return v.endsWith('\\') && c < cells.length - 1 ? `${v} ` : v;
      })
      .join('|'),
  );
  return { text: lines.join('\n'), problems };
}

/** Rows to the encoded payload value: the text after "d=". */
export function encodeRows(rows            )         {
  return encodePayloadText(rowsToText(rows).text);
}

/**
 * The full link: base (which may carry a query) + "#d=<rows>", and by default
 * "&n=<row count>" last. The count doubles as an end marker: a link cut short
 * loses it, and a link that ends in a digit is not trimmed by autolinkers.
 */
export function buildLink(
  base        ,
  rows            ,
  opts                                                 = {},
)         {
  const param = opts.param ?? DEFAULT_PAYLOAD_PARAM;
  const countParam = opts.countParam === undefined ? DEFAULT_COUNT_PARAM : opts.countParam;
  const tail = countParam === null ? '' : `&${countParam}=${rows.length}`;
  // Cut at the first "#" by position. The expression /#.*$/ did this before: "." stops at a line
  // break, so a base holding one kept its old fragment, and a long run of "#" took quadratic time.
  const hash = base.indexOf('#');
  return `${hash < 0 ? base : base.slice(0, hash)}#${param}=${encodeRows(rows)}${tail}`;
}

// ---------------------------------------------------------------- compact

/**
 * The compact alphabet (ENCODING.md 7, experimental), carried as "#c=" so the
 * fragment says which format it holds. A space is "_", cells are split by
 * ";", rows by "!". All three are literal-safe in a URL and inside a markdown
 * link, so most of the payload needs no %XX escape at all, which is what makes
 * it cheaper for a model to write. A literal "_", ";" or "!" in the data is
 * escaped, as are the must-encode characters.
 */
export const COMPACT_PARAM = 'c';
export const COMPACT_MUST_ENCODE                                   = Object.freeze({
  '%': '%25',
  _: '%5F',
  ';': '%3B',
  '!': '%21',
  '&': '%26',
  '#': '%23',
  '+': '%2B',
  '(': '%28',
  ')': '%29',
});
const COMPACT_LITERAL = /[A-Za-z0-9\-.~$'*,:@/=?]/;

export function encodeCompactRows(rows            )         {
  const { text } = rowsToText(rows);
  return text
    .split('\n')
    .map((line) =>
      line
        .split('|')
        .map((cell) => {
          let out = '';
          for (const char of cell) {
            if (char === ' ') out += '_';
            else if (COMPACT_LITERAL.test(char)) out += char;
            else for (const byte of utf8.encode(char)) out += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
          }
          return out;
        })
        .join(';'),
    )
    .join('!');
}

/** Read a compact payload value (the text after "c="). */
export function decodeCompactPayload(value        , opts                = {})               {
  const repairs           = [];
  const problems            = [];
  let literalPercents = 0;
  let escapedSlashes = 0;
  const rows             = [];
  for (const line of value.split('!')) {
    if (line === '') continue;
    const cells           = [];
    let control = false;
    for (const raw of line.split(';')) {
      const decoded = lenientPercentDecode(raw.replaceAll('_', ' '));
      literalPercents += decoded.literalPercents;
      const text = utf8OrNull(decoded.bytes);
      if (text === null) return fatal(problems, 'a cell is not UTF-8 after percent-decoding');
      const cell = text.trim();
      // Rows end at "!", so a line break inside a cell is a control character too. Both used to be
      // handed back inside the cell ("%0A", "%00"), which the pipe reader never does.
      if (CONTROL_EXCEPT_BREAKS.test(text) || /[\r\n]/.test(cell)) control = true;
      cells.push(cell);
    }
    if (control) {
      problems.push({ code: 'control_character', row: rows.length, detail: 'a row holding a control character was dropped' });
      continue;
    }
    if (opts.repair !== false) escapedSlashes += unescapeSlashes(cells);
    rows.push(cells);
  }
  if (literalPercents > 0) {
    // As in decodePayload: keeping a stray "%" is a repair, so with repairs off it is not made.
    if (opts.repair === false) return fatal(problems, 'a "%" is not followed by two hex digits');
    repairs.push({ code: 'literal_percent', detail: `${literalPercents} "%" kept as written` });
  }
  if (escapedSlashes > 0) repairs.push({ code: 'escaped_slash', detail: `${escapedSlashes} "\\/" read as "/" inside a cell` });
  // A writer that mixes the two alphabets up writes "%5F" for every space: every cell then reads with
  // underscores where its spaces were, and nothing else gives it away. The reader cannot know a table
  // of plain_names from this, so it changes nothing and says what it saw (FINDINGS F40).
  if (!value.includes('_') && !/%20/.test(value)) {
    const underscores = value.match(/%5F/gi)?.length ?? 0;
    if (underscores >= SUSPECT_UNDERSCORES) {
      problems.push({ code: 'suspect_underscores', detail: `${underscores} "%5F" and no space in any cell: spaces may have been written as "%5F"` });
    }
  }
  if (rows.length === 0) problems.push({ code: 'empty_payload', detail: 'the payload holds no rows' });
  const columns = opts.columns;
  const status              = rows.map((cells, i) => {
    if (columns === undefined) return 'ok';
    if (cells.length < columns) {
      problems.push({ code: 'short_row', row: i, detail: `${cells.length} of ${columns} cells` });
      return 'short';
    }
    if (cells.length > columns) {
      problems.push({ code: 'long_row', row: i, detail: `${cells.length} cells where ${columns} were expected` });
      return 'long';
    }
    return 'ok';
  });
  return { ok: true, rows, status, repairs, problems, declaredCount: null, complete: null };
}

// ---------------------------------------------------------------- reader

/** A mistake the reader corrected. A page must show these before it saves. */
                        
                                                                            
                                                                 
                                                             
                                                          
                                                                       
                                                                
                                                      
                                                                 
                                                                            
                              // every row on one line, split back by the column count

/** Something wrong that the reader did not or could not correct. */
                         
                                                
                                               
                                                                     
                                                                        
                                                                         
                                                                               
                                                                                                                  
                    

                         
                   
                 
 
                          
                    
                                                                   
               
                 
 

                                                

                               
                                                                               
              
                   
                                                                               
                      
                    
                      
                                                                        
                               
     
                                                                            
                                                         
     
                           
 

                                
                                                                                             
                   
                                                                                          
                   
                                                                
                        
 

/**
 * Read a fragment such as "#d=...&n=5" (the leading "#" is optional).
 *
 * Only the payload field and the count field are known. A part that is
 * neither, or a count that is not last, is taken to be data that held an
 * unencoded "&", and rejoined. This is the one place the reader guesses, and
 * it reports the guess.
 */
export function decodeFragment(
  fragment        ,
  opts                                                          = {},
)               {
  let raw = fragment.startsWith('#') ? fragment.slice(1) : fragment;
  const repairs           = [];
  const repairing = opts.repair !== false;
  // "&amp;" where a field begins: the link was escaped as HTML on its way out. An "&" in the data is
  // written "%26", so this one was a separator. Seen once in 21 hand-written 240-row links (FINDINGS F43).
  if (repairing && raw.includes('&amp;')) {
    const fields = raw.match(HTML_AMPERSAND)?.length ?? 0;
    if (fields > 0) {
      raw = raw.replace(HTML_AMPERSAND, '&');
      repairs.push({ code: 'html_ampersand', detail: `${fields} "&amp;" read as "&"` });
    }
  }
  const compact = opts.param === undefined && raw.startsWith(`${COMPACT_PARAM}=`);
  const param = compact ? COMPACT_PARAM : (opts.param ?? DEFAULT_PAYLOAD_PARAM);
  const countParam = opts.countParam ?? DEFAULT_COUNT_PARAM;

  const prefix = `${param}=`;
  const later = raw.indexOf(`&${prefix}`);
  if (!raw.startsWith(prefix) && later < 0) return emptyResult([], opts, 'no payload field in the fragment');
  const start = raw.startsWith(prefix) ? prefix.length : later + 1 + prefix.length;

  let body = raw.slice(start);
  let declaredCount                = null;
  const countAtEnd = new RegExp(`&${escapeRegExp(countParam)}=(\\d{1,6})$`);
  const takeCount = ()       => {
    const countMatch = countAtEnd.exec(body);
    if (!countMatch) return;
    declaredCount = Number(countMatch[1]);
    body = body.slice(0, countMatch.index);
  };
  takeCount();
  // The link's own address copied after the data: "...last cell&k=shipper#d=ENCODED_TEXT". A "#" in the
  // data is written "%23", so a second payload field after a raw "#" is never data. Everything from
  // there is dropped, and so are the "&name=value" fields written straight before it. A "?" is left
  // alone: a cell may hold an address with a query of its own.
  if (repairing) {
    const echo = echoStart(body, param, countParam);
    if (echo >= 0) {
      repairs.push({ code: 'template_echo', detail: `${body.length - echo} characters after the data repeated the link's own address and were dropped` });
      body = body.slice(0, echo);
      if (declaredCount === null) takeCount();
    }
  }
  if (body.includes('&') && repairing) {
    repairs.push({ code: 'raw_ampersand', detail: `${countOf(body, '&')} unencoded "&" kept as part of the data` });
  } else if (body.includes('&')) {
    body = body.slice(0, body.indexOf('&'));
  }
  const result = compact ? decodeCompactPayload(body, opts) : decodePayload(body, opts);
  result.repairs.unshift(...repairs);
  return withCount(result, declaredCount, opts);
}

/** How many "%5F" a compact payload with no space at all may hold before the reader says so. */
export const SUSPECT_UNDERSCORES = 4;

/** "&amp;" straight before a field name and "=". The name is bounded, so this never backtracks far. */
const HTML_AMPERSAND = /&amp;(?=[A-Za-z_][A-Za-z0-9_.-]{0,31}=)/g;
const ECHO_FIELD = /^&[A-Za-z_][A-Za-z0-9_.-]{0,31}=[^&?#]*$/;

/**
 * Where a copied link address begins in a payload body, or -1. One pass from the second payload field
 * backwards. It stops at an end marker, which belongs to the data before it and is read after the cut.
 */
function echoStart(body        , param        , countParam        )         {
  let at = -1;
  for (const name of new Set([param, DEFAULT_PAYLOAD_PARAM, COMPACT_PARAM])) {
    const i = body.indexOf(`#${name}=`);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  if (at < 0) return -1;
  for (;;) {
    const amp = body.lastIndexOf('&', at - 1);
    if (amp < 0) return at;
    const field = body.slice(amp, at);
    if (!ECHO_FIELD.test(field)) return at;
    if (field.startsWith(`&${countParam}=`) && /^\d{1,6}$/.test(field.slice(countParam.length + 2))) return at;
    at = amp;
  }
}

/** Read the payload value itself: the text after "d=", still percent-encoded. */
export function decodePayload(value        , opts                = {})               {
  const repair = opts.repair !== false;
  const repairs           = [];
  const problems            = [];

  const first = lenientPercentDecode(value);
  if (first.literalPercents > 0) {
    if (!repair) return fatal(problems, 'a "%" is not followed by two hex digits');
    repairs.push({ code: 'literal_percent', detail: `${first.literalPercents} "%" kept as written` });
  }
  let text = utf8OrNull(first.bytes);
  if (text === null) return fatal(problems, 'the payload is not UTF-8 after percent-decoding');

  // Twice-encoded: no structure yet, but decoding again reveals it.
  if (repair && !/[|\n]/.test(text) && /%(7C|0A)/i.test(text)) {
    const second = lenientPercentDecode(text);
    const again = utf8OrNull(second.bytes);
    if (again !== null && /[|\n]/.test(again)) {
      repairs.push({ code: 'double_encoded', detail: 'the payload was percent-encoded twice' });
      text = again;
    }
  }

  // Form-style "+" for spaces: only when nothing in the payload is a real space.
  if (repair && !text.includes(' ') && countOf(text, '+') >= 2 && !/%2B/i.test(value)) {
    repairs.push({ code: 'plus_for_space', detail: `${countOf(text, '+')} "+" read as spaces` });
    text = text.replaceAll('+', ' ');
  }

  if (text.trim() === '') {
    problems.push({ code: 'empty_payload', detail: 'the payload holds no rows' });
    return { ok: true, rows: [], status: [], repairs, problems, declaredCount: null, complete: null };
  }

  let rows             = [];
  let tableRows = 0;
  let escapedPipes = 0;
  let escapedSlashes = 0;
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    let body = line.trim();
    // A carriage return that is not part of a line break is a control character like any other
    // (formats.ts says the same); it used to stay inside the cell.
    if (CONTROL_EXCEPT_BREAKS.test(line) || body.includes('\r')) {
      problems.push({ code: 'control_character', row: rows.length, detail: 'a line holding a control character was dropped' });
      continue;
    }
    let wrapped = false;
    if (repair && body.length > 1 && body.startsWith('|') && body.endsWith('|') && !body.endsWith('\\|')) {
      body = body.slice(1, -1);
      tableRows++;
      wrapped = true;
    }
    const { cells, escaped } = splitCells(body, repair);
    escapedPipes += escaped;
    if (repair) escapedSlashes += unescapeSlashes(cells);
    // A markdown separator row ("|---|---|") carries nothing. A bare line of dashes is not one: it stays,
    // as a row of one cell, because a table reader gives it a meaning (ENCODING.md 6.11).
    if (tableRows > 0 && (wrapped || cells.length > 1) && cells.every((c) => /^:?-{3,}:?$/.test(c.trim()))) continue;
    rows.push(cells.map((c) => c.trim()));
  }
  if (tableRows > 0) repairs.push({ code: 'markdown_table_row', detail: `${tableRows} rows had leading and trailing pipes` });
  if (escapedPipes > 0) repairs.push({ code: 'escaped_pipe', detail: `${escapedPipes} "\\|" kept as a pipe inside a cell` });
  if (escapedSlashes > 0) repairs.push({ code: 'escaped_slash', detail: `${escapedSlashes} "\\/" read as "/" inside a cell` });

  const columns = opts.columns;
  if (repair && columns !== undefined && columns >= 1 && rows.length === 1) {
    const only = rows[0] ?? [];
    if (only.length >= columns * 2 && only.length % columns === 0) {
      const split             = [];
      for (let i = 0; i < only.length; i += columns) split.push(only.slice(i, i + columns));
      repairs.push({ code: 'rows_joined_with_pipes', detail: `one line of ${only.length} cells split into ${split.length} rows of ${columns}` });
      rows = split;
    }
  }

  const status              = rows.map((cells, i) => {
    if (columns === undefined) return 'ok';
    if (cells.length < columns) {
      problems.push({ code: 'short_row', row: i, detail: `${cells.length} of ${columns} cells` });
      return 'short';
    }
    if (cells.length > columns) {
      problems.push({ code: 'long_row', row: i, detail: `${cells.length} cells where ${columns} were expected` });
      return 'long';
    }
    return 'ok';
  });

  return { ok: true, rows, status, repairs, problems, declaredCount: null, complete: null };
}

function withCount(result              , declaredCount               , opts               )               {
  if (!result.ok) return result;
  if (declaredCount === null) {
    if (opts.expectCount) {
      result.problems.push({ code: 'count_missing', detail: 'no end marker: the link may have been cut short' });
      result.complete = false;
    }
    return result;
  }
  result.declaredCount = declaredCount;
  if (declaredCount !== result.rows.length) {
    result.problems.push({
      code: 'count_mismatch',
      detail: `the link says ${declaredCount} rows and ${result.rows.length} were read`,
    });
    result.complete = false;
  } else {
    result.complete = true;
  }
  return result;
}

/**
 * A pipe inside a cell is written "/" (4.1). A writer copying from a markdown table, where that pipe
 * was "\|", sometimes keeps the backslash and writes "\/". Read it as the "/" it stands for, in place.
 */
function unescapeSlashes(cells          )         {
  let n = 0;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]          ;
    if (!cell.includes('\\/')) continue;
    n += countOf(cell, '\\/');
    cells[i] = cell.replaceAll('\\/', '/');
  }
  return n;
}

function splitCells(line        , repair         )                                       {
  if (!repair || !line.includes('\\|')) return { cells: line.split('|'), escaped: 0 };
  const cells           = [];
  let current = '';
  let escaped = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && line[i + 1] === '|') {
      current += '|';
      escaped++;
      i++;
    } else if (ch === '|') {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return { cells, escaped };
}

function lenientPercentDecode(text        )                                                 {
  const out           = [];
  let literalPercents = 0;
  for (let i = 0; i < text.length; ) {
    const ch = text[i]          ;
    if (ch === '%') {
      const pair = text.slice(i + 1, i + 3);
      if (HEX.test(pair)) {
        out.push(Number.parseInt(pair, 16));
        i += 3;
        continue;
      }
      literalPercents++;
      out.push(0x25);
      i += 1;
      continue;
    }
    const cp = text.codePointAt(i)          ;
    const char = String.fromCodePoint(cp);
    for (const b of utf8.encode(char)) out.push(b);
    i += char.length;
  }
  return { bytes: Uint8Array.from(out), literalPercents };
}

function utf8OrNull(bytes            )                {
  try {
    return strictUtf8.decode(bytes);
  } catch {
    return null;
  }
}

function fatal(problems           , detail        )               {
  problems.push({ code: 'not_utf8', detail });
  return { ok: false, rows: [], status: [], repairs: [], problems, declaredCount: null, complete: null };
}

function emptyResult(repairs          , opts               , detail        )               {
  const problems            = [{ code: 'empty_payload', detail }];
  const result               = { ok: true, rows: [], status: [], repairs, problems, declaredCount: null, complete: null };
  if (opts.expectCount) result.complete = false;
  return result;
}

function countOf(text        , needle        )         {
  return text.split(needle).length - 1;
}

function escapeRegExp(s        )         {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---------------------------------------------------------------- extraction

                         
                                                                                      
                                                                           
                      // written as <https://...>

                                
              
                                                        
                
                       
 

/**
 * Every link to `origin` in an assistant's answer, in order.
 *
 * Handles a markdown link target (balanced brackets inside it are kept, the
 * first unmatched ")" ends it), an angle-bracket autolink, and a bare URL
 * (ends at whitespace; trailing markdown and punctuation trimmed). Links that
 * Gemini routes through Google search are unwrapped first.
 */
export function extractLinks(answer        , origin        )                  {
  const wrapped = new Set        ();
  const text = answer.replace(
    /https?:\/\/(?:www\.)?google\.[a-z.]+\/search\?(?:[^\s)\]]*?&)?q=([^\s&)\]]+)[^\s)\]]*/gi,
    (whole, q        ) => {
      try {
        const inner = decodeURIComponent(q.replaceAll('+', ' '));
        if (/^https?:\/\//i.test(inner)) {
          wrapped.add(inner);
          return inner;
        }
      } catch {
        // Not a wrapper we can read; leave it.
      }
      return whole;
    },
  );

  const out                  = [];
  const needle = origin.replace(/\/$/, '');
  // Only something shaped like an origin is searched for. On anything else the loop below either
  // stood still ("" and "/" never came back; ">" and "." read an empty link until memory ran out)
  // or, once it could not stand still, took quadratic time (a long run of ">" with the origin ">").
  if (!ORIGIN_SHAPE.test(needle)) return out;
  let from = 0;
  for (;;) {
    const at = text.indexOf(needle, from);
    if (at < 0) break;
    from = at + needle.length;
    // Must be a whole origin: the next character ends the host.
    const next = text[at + needle.length];
    if (next !== undefined && !/[/?#\s)>\]]/.test(next)) continue;

    const notes                = [];
    const before = text.slice(Math.max(0, at - 2), at);
    let url        ;
    if (before.endsWith('](') || before.endsWith('(')) {
      url = readUntilUnmatchedParen(text, at);
    } else if (before.endsWith('<')) {
      const end = text.indexOf('>', at);
      url = text.slice(at, end < 0 ? undefined : end);
      notes.push('angle_brackets');
    } else {
      const m = /^\S+/.exec(text.slice(at));
      url = m ? m[0] : needle;
      // Trailing markdown and punctuation, trimmed one character at a time from the end.
      // A regex here (it was /(?:\*\*|__|[...])+$/) backtracked exponentially on a long run of
      // "*" that was not at the very end, so one pasted answer could freeze the page.
      let end = url.length;
      while (end > 0 && TRAILING_MARKUP.has(url[end - 1])) end--;
      const trimmed = url.slice(0, end);
      if (trimmed !== url) {
        notes.push('trailing_markup');
        url = trimmed;
      }
    }
    // What was read must still start with the origin, and the search must never step backwards: an
    // origin that ends in punctuation reads back shorter than itself, and that is no link.
    if (!url.startsWith(needle)) continue;
    if (wrapped.has(url) || [...wrapped].some((w) => w.startsWith(url) || url.startsWith(w))) notes.push('google_search_wrapper');
    out.push({ url, index: at, notes });
    from = at + url.length;
  }
  return out;
}

const TRAILING_MARKUP = new Set([...')]}>.,;:!?\'"`*_~']);
/** "scheme://host", with nothing in it that ends a link in chat text. It starts with a letter, so it cannot begin inside trimmed markup. */
const ORIGIN_SHAPE = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s<>()[\]]+$/;

function readUntilUnmatchedParen(text        , start        )         {
  let depth = 0;
  let i = start;
  for (; i < text.length; i++) {
    const ch = text[i];
    if (ch === undefined || /\s/.test(ch)) break;
    if (ch === '(') depth++;
    else if (ch === ')') {
      if (depth === 0) break;
      depth--;
    }
  }
  return text.slice(start, i);
}
