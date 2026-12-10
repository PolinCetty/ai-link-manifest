// The forms one invented table can travel in: how a program writes each one, what a site would put in
// its prompt to ask an assistant for it, and how a reader expands the smaller ones back into full rows.
//
// Shared by spend.mjs (sizes and round-trip tokens) and bench/bench.mjs (the write and read tests), so
// the prompt that is costed is the prompt that is tested. No tokenizer, no file access and no network
// here. Every row is invented (the lab's makeTable). The grant key is the bytes 00 to 1f: a test key,
// not a secret.
import { encodeRows, encodeCompactRows, rowsToText } from '../../verifier/src/codec.ts';
import { mintGrant, importGrantKey } from '../../verifier/src/grant.ts';

export const ORIGIN = 'https://lab.example';
const EXPIRES = 1_900_000_000;
let grantKey;

/** A link base the way the bench writes them: a kind, a pack, a run name and the site's tag. */
export async function taskBase(pack, run) {
  grantKey ??= importGrantKey(Uint8Array.from({ length: 32 }, (_, i) => i));
  return mintGrant({ key: await grantKey, url: `${ORIGIN}/add?k=shipper&p=${pack}&run=${run}`, expires: EXPIRES });
}

// ---------------------------------------------------------------- the table

export const HEADER = ['Company', 'City', 'State', 'Phone', 'Email', 'Website', 'Contact', 'Title', 'Fleet size', 'Notes'];
export const KEYS = ['company', 'city', 'state', 'phone', 'email', 'website', 'contact', 'title', 'fleet_size', 'notes'];
const FLEET = 8;

// The site's published vocabulary for its two closed columns, in alphabetical order. It is fixed
// before any answer exists: a site cannot order its list by what the assistant will send.
export const PLACES = [['Amarillo', 'TX'], ['Dallas', 'TX'], ['El Paso', 'TX'], ['Fort Worth', 'TX'], ['Laredo', 'TX'], ['Little Rock', 'AR'], ['Shreveport', 'LA'], ['Tulsa', 'OK'], ['Waco', 'TX'], ['Wichita', 'KS']];
export const TITLES = [['Director of Sales'], ['Dispatch Manager'], ['Fleet Manager'], ['Logistics Coordinator'], ['Owner'], ['VP Operations']];
// The usual values a site would name without seeing the answer: its home city and its commonest buyer.
const USUAL_PLACE = 1; // Dallas, TX
const USUAL_TITLE = 4; // Owner
export const DITTO = '=';

const letter = (i) => String.fromCharCode(97 + i);
const text = (col) => ({ kind: 'text', name: HEADER[col], cols: [col], default: null });
const digits = (col) => ({ kind: 'digits', name: HEADER[col], cols: [col], default: null });
const place = (usual = null) => ({ kind: 'code', name: 'Place', cols: [1, 2], list: PLACES, default: usual });
const title = (usual = null) => ({ kind: 'code', name: 'Title', cols: [7], list: TITLES, default: usual });
const coded = (usualPlace = null, usualTitle = null) => [place(usualPlace), digits(3), text(6), title(usualTitle), text(8), text(9)];

/**
 * The smaller forms. Each is a rule a site could publish: which columns it already holds (siteHas),
 * whether a row starts with its number, the cells that travel, the ditto mark, and whether the cells
 * go row by row or column by column. A copy of the rule is saved with each task's expected answer, so
 * an answer is always scored against the rule its prompt stated.
 */
export const RULES = {
  // The site holds the company, and can work out the website and email (see refname for the split).
  ref: { pack: 'general-ref', siteHas: [0, 4, 5], rowNumber: true, layout: 'rows', ditto: null, cells: [text(1), text(2), text(3), text(6), text(7), text(8), text(9)] },
  refcode: { pack: 'general-refcode', siteHas: [0, 4, 5], rowNumber: true, layout: 'rows', ditto: null, cells: coded() },
  refditto: { pack: 'general-refditto', siteHas: [0, 4, 5], rowNumber: true, layout: 'rows', ditto: DITTO, cells: coded() },
  refmax: { pack: 'general-refmax', siteHas: [0, 4, 5], rowNumber: true, layout: 'rows', ditto: DITTO, cells: coded(USUAL_PLACE, USUAL_TITLE) },
  refcol: { pack: 'general-refcol', siteHas: [0, 4, 5], rowNumber: false, layout: 'columns', ditto: null, cells: coded() },
  // Sizes only (spend.mjs), not model tests.
  refname: { pack: 'general-refname', siteHas: [0], rowNumber: true, layout: 'rows', ditto: null, cells: [1, 2, 3, 4, 5, 6, 7, 8, 9].map(text) },
  code: { pack: 'general-code', siteHas: [], rowNumber: false, layout: 'rows', ditto: null, cells: [text(0), place(), digits(3), text(4), text(5), text(6), title(), text(8), text(9)] },
  refpos: { pack: 'general-refpos', siteHas: [0, 4, 5], rowNumber: false, layout: 'rows', ditto: null, cells: coded() },
  refdefault: { pack: 'general-refdefault', siteHas: [0, 4, 5], rowNumber: true, layout: 'rows', ditto: null, cells: coded(USUAL_PLACE, USUAL_TITLE) },
};

// ---------------------------------------------------------------- writers

/** One row's cells under a rule, before usual values are left empty and before ditto marks. */
export function trueCells(rule, row) {
  return rule.cells.map((spec) => {
    if (spec.kind === 'text') return row[spec.cols[0]];
    if (spec.kind === 'digits') return row[spec.cols[0]].replace(/\D/g, '');
    const i = spec.list.findIndex((entry) => entry.every((v, k) => v === row[spec.cols[k]]));
    // Not in the list: the prompt says to write it in full.
    return i < 0 ? spec.cols.map((c) => row[c]).join(', ') : letter(i);
  });
}

/** The cells a careful writer sends: the row number, usual values left empty, ditto marks. */
export function writeCells(rule, rows) {
  let prev = null;
  return rows.map((row, i) => {
    const cur = trueCells(rule, row);
    const out = cur.map((v, k) => {
      const spec = rule.cells[k];
      if (spec.default !== null && v === letter(spec.default)) return '';
      if (rule.ditto && prev && v === prev[k]) return rule.ditto;
      return v;
    });
    prev = cur;
    return rule.rowNumber ? [String(i + 1), ...out] : out;
  });
}

/** The text after "#c=" for a rule, written with the codec's own compact writer. */
export function writePayload(rule, rows) {
  const cells = writeCells(rule, rows);
  if (rule.layout !== 'columns') return encodeCompactRows(cells);
  return rule.cells
    .map((spec, k) => {
      const column = cells.map((r) => r[k]);
      if (spec.kind !== 'code') return encodeCompactRows([column]);
      if (column.some((v) => v.length !== 1)) throw new Error('a column of letters needs every value in the list');
      return column.join('');
    })
    .join('!');
}

export const smallLink = (base, rule, rows) => `${base}#c=${writePayload(rule, rows)}&n=${rows.length}`;
export const asAnswer = (link) => `[Save these rows](${link})`;

const csvCell = (c) => (/[",\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c);
const objects = (rows) => rows.map((r) => Object.fromEntries(r.map((c, k) => [KEYS[k], k === FLEET ? Number(c) : c])));
const typed = (rows) => rows.map((r) => r.map((c, k) => (k === FLEET ? Number(c) : c)));
const mdRow = (r) => `| ${r.map((c) => c.replaceAll('|', '\\|')).join(' | ')} |`;

/** The forms that are not links: what "return JSON", a table or a file costs. */
export const TEXT_FORMS = {
  plain: (rows) => rowsToText(rows).text,
  'json-pretty': (rows) => JSON.stringify(objects(rows), null, 2),
  'json-min': (rows) => JSON.stringify(objects(rows)),
  'json-arrays': (rows) => JSON.stringify([HEADER, ...typed(rows)]),
  markdown: (rows, header = HEADER) => [mdRow(header), `|${header.map(() => '---').join('|')}|`, ...rows.map(mdRow)].join('\n'),
  csv: (rows, header = HEADER) => [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n'),
};

export const LINK_FORMS = {
  pct: (base, rows) => `${base}#d=${encodeRows(rows)}&n=${rows.length}`,
  compact: (base, rows) => `${base}#c=${encodeCompactRows(rows)}&n=${rows.length}`,
};

// ---------------------------------------------------------------- what the site says in its prompt

const ESCAPES = 'Only these characters must change: % becomes %25, _ %5F, ; %3B, ! %21, & %26, # %23, + %2B, ( %28, ) %29. Leave every other character exactly as it is. Never put a "|" in a cell; write "/" instead.';
const PLACE_LIST = PLACES.map(([city, state], i) => `${letter(i)} ${city}, ${state}`).join('; ');
const TITLE_LIST = TITLES.map(([t], i) => `${letter(i)} ${t}`).join('; ');
const PHONE_RULE = 'its ten digits only, with no brackets, spaces or dashes: (405) 555-0142 is written 4055550142';
const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const held = (rule) => rule.siteHas.map((c) => HEADER[c]);
const listWords = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);
const linkSteps = (base, from) => [
  `Write the link as: ${base}#c=THE_TEXT&n=NUMBER_OF_ROWS`,
  'Put it in your reply as a markdown link, as plain text (not in a code block, and without running any code or tool): [Save these rows](THE_LINK)',
].map((s, i) => `${from + i}. ${s}`);

/** The writer rules for one of the smaller forms, in the voice of the lab's compactInstructions. */
export function smallInstructions(id, base) {
  const rule = RULES[id];
  const has = held(rule);
  if (rule.layout === 'columns') {
    return `Build one link that carries these rows back to the site, one column at a time. The site already has the ${listWords(has)} of every row, in the order shown, so the link carries only what the site does not have. Follow these steps exactly.

1. Keep the rows in the order shown. Do not send row numbers, ${listWords(has).replace(' and ', ' or ')}.
2. Write six lists. Each list holds one entry for every row, first row first, so each list has exactly as many entries as the table has rows.
   - List 1, Place: one letter for each row, standing for its City and State together: ${PLACE_LIST}. Write the letters one after another with nothing between them.
   - List 2, Phone: each phone as ${PHONE_RULE}. Join the entries with a semicolon ";".
   - List 3, Contact: join the entries with ";".
   - List 4, Title: one letter for each row: ${TITLE_LIST}. Write the letters one after another with nothing between them.
   - List 5, Fleet size: join the entries with ";".
   - List 6, Notes: join the entries with ";".
3. In Contact and Notes, write each space as an underscore "_". ${ESCAPES}
4. Join the six lists with an exclamation mark "!", in the order above.
${linkSteps(base, 5).join('\n')}

Include every row in every list, even if the link is very long.`;
  }
  const names = [...(rule.rowNumber ? ['the row number from the "#" column'] : []), ...rule.cells.map((s) => s.name)];
  const steps = [];
  const coded = rule.cells.some((s) => s.kind === 'code');
  steps.push(`For each row write ${NUMBER_WORDS[names.length]} cells in this order: ${names.join(', ')}.${has.length ? ` Leave out ${listWords(has)}.` : ''}`);
  if (coded) {
    steps.push(`Place is one letter that stands for the City and State together: ${PLACE_LIST}. If the city is not in this list, write the city, a comma and the state in full.`);
    steps.push(`Title is one letter: ${TITLE_LIST}. If the title is not in this list, write it in full.`);
    steps.push(`Phone is ${PHONE_RULE}.`);
  }
  const usual = rule.cells.filter((s) => s.default !== null);
  if (usual.length) {
    steps.push(`Usual values: ${usual.map((s) => `when the ${s.name} is ${s.list[s.default].join(', ')}, leave the ${s.name} cell empty`).join('; ')}. An empty cell always means the usual value, so never leave a cell empty for any other reason.`);
  }
  if (rule.ditto) {
    steps.push(`Ditto: ${usual.length ? `in a cell that step ${steps.length} does not leave empty, when it holds` : 'when a cell holds'} exactly what the same cell held in the row before it, write an equals sign "${rule.ditto}" in its place. Compare with what the row before really holds, even where that row itself shows "${rule.ditto}"${usual.length ? ' or is empty' : ''}. This applies to every cell except the row number. The first row has no row before it, so it has no ditto marks.`);
  }
  steps.push(`In every cell, write each space as an underscore "_". ${ESCAPES}`);
  steps.push('Join the cells of each row with a semicolon ";". Join the rows with an exclamation mark "!". Do not include the header row.');
  const numbered = steps.map((s, i) => `${i + 1}. ${s}`);
  const lead = has.length
    ? `Build one link that carries these rows back to the site. The site already has the ${listWords(has)} of every row, so the link carries only ${rule.rowNumber ? 'the row number and ' : ''}what the site does not have. Follow these steps exactly.`
    : 'Build one link that carries this whole table back to the site. Follow these steps exactly.';
  return `${lead}

${[...numbered, ...linkSteps(base, numbered.length + 1)].join('\n')}

Include every row and all ${NUMBER_WORDS[names.length]} cells of every row, even if the link is very long.`;
}

/** What a site or a pipeline would say to get the same rows back in a form that is not a link. */
export const TEXT_INSTRUCTIONS = {
  plain: `Return the rows as plain text, one line for each row. Join the cells of a row with a pipe "|" in this order: ${HEADER.join(', ')}. Never put a "|" inside a cell; write "/" instead. No header line. Reply with the lines only.`,
  'json-pretty': `Return the rows as JSON: an array with one object for each row. Use exactly these keys, in this order: ${KEYS.join(', ')}. Every value is a string except fleet_size, which is a number. Reply with the JSON only.`,
  'json-min': `Return the rows as JSON: an array with one object for each row. Use exactly these keys, in this order: ${KEYS.join(', ')}. Every value is a string except fleet_size, which is a number. Write it on one line with no spaces or line breaks between the parts. Reply with the JSON only.`,
  'json-arrays': `Return the rows as JSON: an array of arrays, on one line with no spaces or line breaks between the parts. The first inner array is this header: ${JSON.stringify(HEADER)}. Then one inner array for each row, with its cells in that order. Every cell is a string except Fleet size, which is a number. Reply with the JSON only.`,
  markdown: `Return the rows as a markdown table with exactly this header row: ${mdRow(HEADER)}. Write a "|" inside a cell as "\\|". Reply with the table only.`,
  csv: `Return the rows as CSV with this header line: ${HEADER.join(',')}. Put double quotes around a cell that holds a comma or a double quote, and write a double quote inside such a cell as two. Reply with the CSV only.`,
};

/** A tool definition for the same rows: the other common way to get JSON objects back. */
export const SAVE_ROWS_TOOL = {
  name: 'save_rows',
  description: 'Save the rows of the table to the site.',
  input_schema: {
    type: 'object',
    properties: {
      rows: {
        type: 'array',
        items: {
          type: 'object',
          properties: Object.fromEntries(KEYS.map((k, i) => [k, { type: i === FLEET ? 'number' : 'string', description: HEADER[i] }])),
          required: KEYS,
        },
      },
    },
    required: ['rows'],
  },
};

/** What the site sends first when a form refers to rows by number: its own numbered list. */
export const referenceList = (rows, numbered = true) => rows.map((r, i) => (numbered ? `${i + 1}. ${r[0]}` : r[0])).join('\n');

/** The prompt of a write test: the table with the site's row numbers, then the rules. */
export function smallPrompt(id, base, rows) {
  const rule = RULES[id];
  const header = rule.rowNumber ? ['#', ...HEADER] : HEADER;
  const body = rule.rowNumber ? rows.map((r, i) => [String(i + 1), ...r]) : rows;
  return `Here is a table of ${rows.length} rows.\n\n${TEXT_FORMS.markdown(body, header)}\n\n${smallInstructions(id, base)}\n\nReply with the markdown link only. Do not repeat the table.`;
}

// ---------------------------------------------------------------- reader: expand and say what broke

const norm = (s) => (s ?? '').replaceAll('|', '/').trim();
const TEN_DIGITS = /^\d{10}$/;
const showPhone = (d) => `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;

/** One cell as sent, turned back into the values of its columns. Null when it cannot be read. */
function expandCell(spec, value) {
  if (value === null || value === undefined) return null;
  if (spec.kind === 'text') return [value];
  if (spec.kind === 'digits') return [TEN_DIGITS.test(value) ? showPhone(value) : value];
  if (/^[a-z]$/.test(value)) return spec.list[value.charCodeAt(0) - 97] ?? null;
  if (value === '') return null;
  // Written in full, which the prompt allows for a value that is not in the list.
  if (spec.cols.length === 1) return [value];
  const cut = value.lastIndexOf(',');
  return cut < 0 ? null : [value.slice(0, cut).trim(), value.slice(cut + 1).trim()];
}

/** The rule a wrong cell broke, from how the cell was written. */
function blame(spec, cell, shapeOk) {
  if (!shapeOk || cell.how === 'missing') return 'row_shape';
  if (cell.how === 'ditto') return cell.value === null ? 'ditto_nothing_above' : 'ditto';
  if (cell.how === 'usual') return 'usual_value';
  if (cell.value === '') return 'empty_cell';
  if (spec.kind === 'code') return /^[a-z]$/.test(cell.value) && cell.value.charCodeAt(0) - 97 >= spec.list.length ? 'code_unknown' : 'code_wrong';
  if (spec.kind === 'digits') return TEN_DIGITS.test(cell.value) ? 'digits_wrong' : 'phone_format';
  return 'text';
}

/** Read the cells of one written row: resolve ditto marks and usual values. */
function readCells(rule, body, prev) {
  return rule.cells.map((spec, k) => {
    const raw = body[k];
    if (raw === undefined) return { value: null, how: 'missing' };
    if (rule.ditto && raw === rule.ditto) return { value: prev ? prev[k].value : null, how: 'ditto' };
    if (raw === '' && spec.default !== null) return { value: letter(spec.default), how: 'usual' };
    return { value: raw, how: 'literal' };
  });
}

/**
 * Expand what a link carried into full rows and compare them, cell by cell, with the table that was
 * sent. `got` is the reader's output: rows of cells for a row layout, columns of entries for a column
 * layout. Returns the counts, and for every wrong cell the rule it broke.
 *
 * A row is placed by its number, not by where it sits, so one skipped row does not spoil the rows
 * after it. The columns the site holds are right whenever the row came back, and wrong (with every
 * other cell of the row) when it did not.
 */
export function expandAndScore(rule, truth, got) {
  const out = { cells: 0, exact: 0, rowsExpected: truth.length, rowsRead: 0, rowsExact: 0, broke: {}, faults: [], marks: { dittoUsed: 0, dittoDue: 0, usualUsed: 0, usualDue: 0, writtenInFull: 0 }, rowNotes: {} };
  const note = (k) => { out.rowNotes[k] = (out.rowNotes[k] ?? 0) + 1; };
  const careful = writeCells(rule, truth).map((r) => (rule.rowNumber ? r.slice(1) : r));
  for (const r of careful) r.forEach((v, k) => { if (rule.ditto && v === rule.ditto) out.marks.dittoDue++; if (v === '' && rule.cells[k].default !== null) out.marks.usualDue++; });

  /** Per expected row: the cells read for it and whether the row had the right number of cells. */
  const placed = new Map();
  if (rule.layout === 'columns') {
    const columns = rule.cells.map((spec, k) => (spec.kind === 'code' ? (got[k] ?? []).flatMap((c) => [...c]) : (got[k] ?? [])));
    out.rowsRead = Math.max(0, ...columns.map((c) => c.length));
    out.columnLengths = columns.map((c) => c.length);
    if (got.length !== rule.cells.length) note(got.length < rule.cells.length ? 'missing_list' : 'extra_list');
    truth.forEach((_, i) => placed.set(i, { cells: rule.cells.map((spec, k) => (columns[k][i] === undefined ? { value: null, how: 'missing' } : { value: columns[k][i], how: 'literal' })), shapeOk: true, lengthOk: columns.map((c) => c.length === truth.length) }));
  } else {
    out.rowsRead = got.length;
    let prev = null;
    got.forEach((line, at) => {
      const body = rule.rowNumber ? line.slice(1) : line;
      const cells = readCells(rule, body, prev);
      // The next row's ditto marks point at this row as written, wherever it ends up.
      prev = cells;
      let index = at;
      if (rule.rowNumber) {
        if (!/^\d{1,6}$/.test(line[0] ?? '')) return note('row_number_unreadable');
        index = Number(line[0]) - 1;
      }
      if (index < 0 || index >= truth.length) return note('row_number_out_of_range');
      if (placed.has(index)) return note('row_number_repeated');
      placed.set(index, { cells, shapeOk: body.length === rule.cells.length });
      if (body.length !== rule.cells.length) note(body.length < rule.cells.length ? 'short_row' : 'long_row');
      return undefined;
    });
  }

  const miss = (row, col, why, want, gotValue) => {
    out.broke[why] = (out.broke[why] ?? 0) + 1;
    if (out.faults.length < 12) out.faults.push({ row: row + 1, column: HEADER[col], rule: why, want, got: gotValue });
  };
  truth.forEach((want, i) => {
    const entry = placed.get(i);
    let rowOk = Boolean(entry) && entry.shapeOk;
    for (const col of rule.siteHas) {
      out.cells++;
      if (entry) out.exact++;
      else miss(i, col, 'row_missing', want[col], null);
    }
    rule.cells.forEach((spec, k) => {
      const cell = entry?.cells[k];
      const values = cell ? expandCell(spec, cell.value) : null;
      if (cell?.how === 'ditto') out.marks.dittoUsed++;
      if (cell?.how === 'usual') out.marks.usualUsed++;
      if (cell?.how === 'literal' && spec.kind === 'code' && cell.value.length > 1) out.marks.writtenInFull++;
      spec.cols.forEach((col, j) => {
        out.cells++;
        if (values && norm(values[j]) === norm(want[col])) { out.exact++; return; }
        rowOk = false;
        const why = !entry ? 'row_missing' : entry.lengthOk && !entry.lengthOk[k] ? 'list_length' : blame(spec, cell, entry.shapeOk);
        miss(i, col, why, want[col], values ? values[j] ?? null : cell?.value ?? null);
      });
    });
    if (rowOk) out.rowsExact++;
  });
  return out;
}

// ---------------------------------------------------------------- the read test

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Twelve questions about a table, each with one exact answer worked out here. The same twelve go with
 * every form of the table. Kinds: lookup (5), two conditions (2), count (3), maximum (1), which rows (1).
 */
export function readQuestions(rows, seed = 5) {
  const rnd = seeded(seed);
  const C = Object.fromEntries(KEYS.map((k, i) => [k, i]));
  const fleet = (r) => Number(r[C.fleet_size]);
  const count = (test) => rows.filter(test).length;
  const used = new Set();
  /** A row not asked about yet that passes the test, picked by the seed. */
  const pickRow = (test = () => true) => {
    const pool = rows.filter((r) => !used.has(r) && test(r));
    if (!pool.length) throw new Error('no row fits a question');
    const r = pool[Math.floor(rnd() * pool.length)];
    used.add(r);
    return r;
  };
  const rowNumber = (r) => rows.indexOf(r) + 1;
  const q = [];

  // Not the phone, email or website: in the invented table those follow from the company's number,
  // so a subject could give them without finding the row.
  const a = pickRow();
  q.push({ kind: 'lookup', type: 'number', q: `What is the fleet size of ${a[C.company]}?`, a: a[C.fleet_size] });
  const b = pickRow();
  q.push({ kind: 'lookup', type: 'text', q: `Who is the contact at ${b[C.company]}?`, a: b[C.contact] });
  const c = pickRow((r) => count((o) => fleet(o) === fleet(r)) === 1);
  q.push({ kind: 'lookup', type: 'text', q: `Which company has a fleet size of exactly ${c[C.fleet_size]}?`, a: c[C.company] });
  const d = pickRow((r) => r[C.notes] === 'Smith & Sons (Texas)');
  q.push({ kind: 'lookup', type: 'text', q: `What do the notes say for ${d[C.company]}?`, a: d[C.notes] });
  const e = pickRow();
  q.push({ kind: 'lookup', type: 'text', q: `In which city and state is ${e[C.company]}? Answer as City, ST.`, a: `${e[C.city]}, ${e[C.state]}` });

  const f = pickRow((r) => count((o) => o[C.city] === r[C.city] && o[C.title] === r[C.title]) === 1);
  q.push({ kind: 'two conditions', type: 'text', q: `Which company is in ${f[C.city]} and has a contact with the title ${f[C.title]}?`, a: f[C.company] });
  const g = pickRow((r) => count((o) => o[C.contact] === r[C.contact] && o[C.city] === r[C.city]) === 1);
  q.push({ kind: 'two conditions', type: 'number', q: `What is the fleet size of the company in ${g[C.city]} whose contact is ${g[C.contact]}?`, a: g[C.fleet_size] });

  q.push({ kind: 'count', type: 'number', q: 'How many rows are in the state TX?', a: String(count((r) => r[C.state] === 'TX')) });
  const h = pickRow();
  q.push({ kind: 'count', type: 'number', q: `How many rows have the title ${h[C.title]}?`, a: String(count((r) => r[C.title] === h[C.title])) });
  q.push({ kind: 'count', type: 'number', q: 'How many rows have a fleet size above 300?', a: String(count((r) => fleet(r) > 300)) });

  const top = Math.max(...rows.map(fleet));
  if (count((r) => fleet(r) === top) === 1) q.push({ kind: 'maximum', type: 'text', q: 'Which company has the largest fleet size?', a: rows.find((r) => fleet(r) === top)[C.company] });
  else q.push({ kind: 'maximum', type: 'number', q: 'What is the largest fleet size in the table?', a: String(top) });

  const city = pickRow((r) => { const n = count((o) => o[C.city] === r[C.city]); return n >= 4 && n <= 8; })[C.city];
  q.push({ kind: 'which rows', type: 'list', q: `Which rows are in ${city}? Give the number at the end of each company name, smallest first, separated by commas.`, a: rows.filter((r) => r[C.city] === city).map(rowNumber).join(', ') });
  return q;
}

const READ_COMPACT = 'Rows are separated by an exclamation mark "!" and cells by a semicolon ";". In a cell an underscore "_" is a space, and these characters are written as escapes: % as %25, _ as %5F, ; as %3B, ! as %21, & as %26, # as %23, + as %2B, ( as %28, ) as %29. Other characters may be escaped the same way; a letter with an accent is two escapes (é is %C3%A9).';

/** The same table handed to a model in each form, with what a site would say about the form. */
export const READ_FORMS = {
  json: (rows) => ({ intro: `Here is a table of ${rows.length} rows, as a JSON array with one object for each row.`, table: TEXT_FORMS['json-min'](rows) }),
  md: (rows) => ({ intro: `Here is a table of ${rows.length} rows.`, table: TEXT_FORMS.markdown(rows) }),
  csv: (rows) => ({ intro: `Here is a table of ${rows.length} rows, as CSV with a header line.`, table: TEXT_FORMS.csv(rows) }),
  compact: (rows) => ({
    intro: `Here is a table of ${rows.length} rows in a compact form. ${READ_COMPACT}\nColumns, in order: ${HEADER.join('; ')}.`,
    table: encodeCompactRows(rows),
  }),
  code: (rows) => ({
    intro: `Here is a table of ${rows.length} rows in a compact form. ${READ_COMPACT}\nColumns, in order: ${RULES.code.cells.map((s) => s.name).join('; ')}.\nPlace is one letter for the city and state together: ${PLACE_LIST}.\nTitle is one letter: ${TITLE_LIST}.\nPhone is ten digits: 4055550142 means (405) 555-0142.`,
    table: writePayload(RULES.code, rows),
  }),
};

export function readPrompt(form, rows, questions) {
  const { intro, table } = READ_FORMS[form](rows);
  return `${intro}

${table}

Answer these ${questions.length} questions from the table. Work in your head, without running any code or tool.

${questions.map((x, i) => `${i + 1}. ${x.q}`).join('\n')}

Reply with a numbered list only: one line for each question, in the form "1. answer", and nothing else on the line. Write each value the way a plain table would show it, with ordinary spaces, no escapes and no code letters.`;
}

const plainAnswer = (s) => s.replace(/[*`"“”]/g, '').replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim().toLowerCase().replaceAll('|', '/');
const numbersIn = (s) => (s.match(/\d+/g) ?? []).map(Number);

/** Is one answer right? `exact` is strict; `close` forgives spacing, case and punctuation. */
export function judgeAnswer(question, given) {
  if (given === undefined) return { exact: false, close: false };
  const want = question.a;
  if (question.type === 'number') {
    const tidy = plainAnswer(given).replaceAll(',', '');
    return { exact: tidy === want, close: numbersIn(tidy)[0] === Number(want) && numbersIn(tidy).length === 1 };
  }
  if (question.type === 'list') {
    const wantSet = numbersIn(want);
    const got = numbersIn(given);
    const same = got.length === wantSet.length && [...got].sort((x, y) => x - y).every((n, i) => n === wantSet[i]);
    return { exact: same && got.every((n, i) => n === wantSet[i]), close: same };
  }
  const tidy = plainAnswer(given);
  const squash = (s) => s.replace(/[^a-z0-9]/g, '');
  return { exact: tidy === plainAnswer(want), close: squash(tidy) === squash(plainAnswer(want)) };
}

/** Score a numbered list of answers against the questions. */
export function scoreAnswers(questions, answer) {
  const given = new Map();
  for (const line of answer.split('\n')) {
    const m = /^\s*(?:[-*]\s*)?\**(\d{1,2})\**\s*[.):]\s*(.*)$/.exec(line);
    if (m && !given.has(Number(m[1]))) given.set(Number(m[1]), m[2].trim());
  }
  const byKind = {};
  const wrong = [];
  let exact = 0;
  let close = 0;
  questions.forEach((question, i) => {
    const got = given.get(i + 1);
    const verdict = judgeAnswer(question, got);
    const tally = (byKind[question.kind] ??= { asked: 0, exact: 0 });
    tally.asked++;
    if (verdict.exact) { exact++; tally.exact++; }
    if (verdict.close) close++;
    if (!verdict.exact) wrong.push({ question: i + 1, kind: question.kind, want: question.a, got: got ?? null, close: verdict.close });
  });
  return { questions: questions.length, answered: [...given.keys()].filter((n) => n >= 1 && n <= questions.length).length, exact, close, byKind, wrong };
}
