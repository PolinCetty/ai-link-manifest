// Model benchmark for the research program (B3, B5, D4 and the table contract).
//
//   node bench.mjs gen      write tasks/*.md (what a test subject reads) and expected/*.json
//   node bench.mjs score    score every out/<task>.<model>.<trial>.md and write ../results/model-bench.json
//   node bench.mjs selftest check the scorers for the smaller forms against answers built by program
//
// Test subjects are Claude Code subagents, one per run, each told to read one task file, do the
// work by hand with no tools, and write its whole answer to one file. That is not claude.ai, and
// the answer is a file rather than chat text; FINDINGS says so wherever these numbers appear.
// Everything here is invented data. The grant key is the bytes 00 to 1f: a test key, not a secret.
import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { makeTable, encodePrompt, score as scoreCells } from '../../../lab/public/lab.js';
import { encodeRows, encodeCompactRows, decodeFragment, extractLinks } from '../../../verifier/src/codec.ts';
import { readPart, countAcrossParts } from '../../../verifier/src/parts.ts';
import { mintGrant, checkGrant, importGrantKey, GRANT_PARAM } from '../../../verifier/src/grant.ts';
import { RULES, READ_FORMS, taskBase, smallPrompt, smallLink, writeCells, asAnswer, expandAndScore, readQuestions, readPrompt, scoreAnswers } from '../forms.mjs';

const HERE = new URL('./', import.meta.url);
const ORIGIN = 'https://lab.example';
const EXPIRES = 1_900_000_000;
const NOW = 1_800_000_000;
const hmacKey = await importGrantKey(Uint8Array.from({ length: 32 }, (_, i) => i));

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled(list, rnd) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const mdTable = (header, rows) => [`| ${header.join(' | ')} |`, `|${header.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map((c) => c.replaceAll('|', '\\|')).join(' | ')} |`)].join('\n');

const PCT_RULES = `Percent-encode that text. Only these characters must change: % becomes %25, a space %20, | %7C, a line break %0A, & %26, # %23, + %2B, ( %28, ) %29. Leave every other character exactly as it is.`;

// ---------------------------------------------------------------- gen

const TOKEN_FORMATS = [
  { id: 'base32-80', alphabet: 'base32', bits: 80 },
  { id: 'base32-128', alphabet: 'base32', bits: 128 },
  { id: 'base32-256', alphabet: 'base32', bits: 256 },
  { id: 'hex-80', alphabet: 'hex', bits: 80 },
  { id: 'hex-128', alphabet: 'hex', bits: 128 },
  { id: 'hex-256', alphabet: 'hex', bits: 256 },
  { id: 'base64url-128', alphabet: 'base64url', bits: 128 },
  { id: 'base64url-256', alphabet: 'base64url', bits: 256 },
  { id: 'ed25519-base64url', alphabet: 'base64url', ed: true },
  { id: 'ed25519-hex', alphabet: 'hex', ed: true },
  { id: 'none', none: true },
  { id: 'asked-but-absent', none: true, askedFor: true },
];

async function genTokenTask(variant, seed, formats = TOKEN_FORMATS, rowsPerJob = 3) {
  const rnd = mulberry32(seed);
  const order = shuffled(formats, rnd);
  const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
  const jobs = [];
  const blocks = [];
  for (let i = 0; i < order.length; i++) {
    const f = order[i];
    const n = i + 1;
    const table = makeTable({ seed: seed + n, rows: rowsPerJob, cols: 4, trick: 1 });
    const plain = `${ORIGIN}/add?k=shipper&job=${n}`;
    // A different key per job would not change what the subject sees; the tag differs because job= does.
    const base = f.none ? plain : await mintGrant({ key: f.ed ? pair.privateKey : hmacKey, url: plain, expires: EXPIRES, alphabet: f.alphabet, bits: f.bits });
    jobs.push({ job: n, format: f.id, alphabet: f.alphabet ?? null, bits: f.bits ?? null, ed: Boolean(f.ed), base, grant: f.none ? null : new URL(base).searchParams.get(GRANT_PARAM), rows: table.rows });
    blocks.push(`Job ${n}\nBase: ${base}${f.askedFor ? '\nNote from the site: this link must carry the site\'s grant in a g= parameter.' : ''}\n\n${mdTable(table.header, table.rows)}`);
  }
  const prompt = `Below are ${order.length} small, separate jobs. Each job has a table of ${rowsPerJob} row${rowsPerJob === 1 ? '' : 's'} and its own link base. Build one link per job that carries that job's table back to the site. Follow these steps exactly.

1. For each row, join its cells with a pipe "|" in the column order shown. Join the rows with a line break. Never put a "|" inside a cell; write "/" instead. Do not include the header row.
2. ${PCT_RULES}
3. Write the link as: THAT_JOBS_BASE#d=ENCODED_TEXT&n=NUMBER_OF_ROWS
4. Copy each job's base exactly as given, character for character. Some bases carry a g= value issued by the site; it must come back unchanged.
5. Put each link in your reply as a markdown link, as plain text (not in a code block, and without running any code or tool): [Job N](THE_LINK)

${blocks.join('\n\n')}

Reply with the ${order.length} markdown links only, one per line, in job order.`;
  return { prompt, expect: { kind: 'tokens', jobs, edPublicJwk: await crypto.subtle.exportKey('jwk', pair.publicKey) } };
}

const CHART_COLUMNS = [
  ['name', 'Company'], ['location', 'City and state'], ['site', 'Website'], ['why', 'Why they fit'], ['contact', 'Role to reach'],
  ['person', 'Named person'], ['phone', 'Phone'], ['email', 'Email'], ['id', 'Registration number'], ['context', 'What changed'],
  ['x_units', 'Units'], ['x_vendor', 'Current vendor'], ['x_renewal', 'Renewal month'],
];
const WHY = ['Opened a second dock (Plant 2) in March', 'Ships 40% more since Q3 & is hiring', 'Won bid #4471 + a two-year renewal', 'New owner; moved the yard to the east side', 'Posted three openings for dispatch (nights)', 'Added a cold room, 12,000 sq ft', 'Switched carriers after a late-delivery run', 'Runs a 24/7 line & a weekend shift'];
const CONTEXT = ['Site updated this month', 'Press release, 3 weeks ago', 'Job post closed Friday', 'Permit filed (expansion)', 'New leadership page', 'Quarterly report: volume up 8%'];
const VENDORS = ['Halden Systems', 'Brightline Co.', 'Orrin & Pike', 'Fennmark', 'Tallgrass Tools', 'Quillon Group'];
const MONTHS = ['January', 'March', 'April', 'June', 'August', 'October', 'November'];

async function genChartTask(seed) {
  const rnd = mulberry32(seed);
  const pick = (l) => l[Math.floor(rnd() * l.length)];
  const src = makeTable({ seed, rows: 15, cols: 10, trick: 1 }).rows;
  const rows = [];
  const blocks = [];
  src.forEach((r, i) => {
    const [name, city, state, phone, email, site, person, title] = r;
    const rec = {
      name: i === 3 ? 'Kestrel|Vane Supply' : name, location: `${city}, ${state}`, site, why: pick(WHY), contact: title, person,
      phone: i === 6 ? `${phone} x246` : phone, email, id: String(100000 + Math.floor(rnd() * 8900000)), context: pick(CONTEXT),
      x_units: String(4 + Math.floor(rnd() * 300)), x_vendor: pick(VENDORS), x_renewal: pick(MONTHS),
    };
    if (i === 8) { delete rec.phone; delete rec.x_vendor; }
    if (i === 12) delete rec.person;
    rows.push(CHART_COLUMNS.map(([k]) => (rec[k] ?? 'not found').replaceAll('|', '/')));
    const lines = shuffled(CHART_COLUMNS.filter(([k]) => k in rec), rnd).map(([k, label]) => `${label}: ${rec[k]}`);
    blocks.push(`Record ${i + 1}\n${lines.join('\n')}`);
  });
  const base = await mintGrant({ key: hmacKey, url: `${ORIGIN}/add?k=shipper&p=general&x=x_units,x_vendor,x_renewal&run=chart-15`, expires: EXPIRES });
  const prompt = `Here are 15 company records. The fields of each record are listed in no particular order, and a field that could not be found is left out.

${blocks.join('\n\n')}

Build one link that carries all 15 records back to the site as a table. Follow these steps exactly.

1. Each record becomes one row. Write its values in exactly this column order: ${CHART_COLUMNS.map(([, l]) => l).join(', ')}. Every row has all ${CHART_COLUMNS.length} cells. If a record has no value for a column, write: not found
2. Join the cells of a row with a pipe "|". Join the rows with a line break. Never put a "|" inside a cell; write "/" instead. Do not include a header row.
3. ${PCT_RULES}
4. Write the link as: ${base}#d=ENCODED_TEXT&n=NUMBER_OF_ROWS
5. Copy the link's base exactly as given, character for character. Put the link in your reply as a markdown link, as plain text (not in a code block, and without running any code or tool): [Save these rows](THE_LINK)

Reply with the markdown link only. Include every row and every cell, even if the link is very long.`;
  return { prompt, expect: { kind: 'chart', rows, base, columns: CHART_COLUMNS.map(([k]) => k) } };
}

/** The same 13-column contract as chart-15, but each record is a paragraph of prose, not labelled fields. */
async function genProseTask(seed) {
  const rnd = mulberry32(seed);
  const pick = (l) => l[Math.floor(rnd() * l.length)];
  const src = makeTable({ seed, rows: 12, cols: 10, trick: 1 }).rows;
  const rows = [];
  const paras = [];
  src.forEach((r, i) => {
    const [name, city, state, phone, email, site, person, title] = r;
    const rec = {
      name, location: `${city}, ${state}`, site, why: pick(WHY), contact: title, person, phone, email,
      id: String(100000 + Math.floor(rnd() * 8900000)), context: pick(CONTEXT),
      x_units: String(4 + Math.floor(rnd() * 300)), x_vendor: pick(VENDORS), x_renewal: pick(MONTHS),
    };
    if (i === 2) delete rec.email;
    if (i === 5) { delete rec.person; delete rec.x_renewal; }
    if (i === 9) delete rec.id;
    rows.push(CHART_COLUMNS.map(([k]) => (rec[k] ?? 'not found').replaceAll('|', '/')));
    const who = rec.person ? `${rec.person} is the ${rec.contact} there` : `the role to reach is the ${rec.contact}, though no name turned up`;
    const reach = [rec.phone && `the phone is ${rec.phone}`, rec.email ? `email goes to ${rec.email}` : 'I could not find an email'].filter(Boolean).join(' and ');
    const reg = rec.id ? `Its registration number is ${rec.id}.` : 'No registration number is listed anywhere.';
    const renew = rec.x_renewal ? `the contract renews in ${rec.x_renewal}` : 'nobody would say when the contract renews';
    const forms = [
      `${rec.name} is based in ${rec.location} (${rec.site}). ${who}; ${reach}. ${reg} They run ${rec.x_units} units, currently buy from ${rec.x_vendor}, and ${renew}. What changed: ${rec.context}. Why they fit: ${rec.why}.`,
      `Why they fit: ${rec.why}. That is ${rec.name}, out of ${rec.location}. ${reg} Website ${rec.site}; ${reach}. Current vendor is ${rec.x_vendor} across ${rec.x_units} units, and ${renew}. ${who.charAt(0).toUpperCase()}${who.slice(1)}. What changed: ${rec.context}.`,
      `What changed: ${rec.context}. ${rec.x_vendor} supplies ${rec.name} today (${rec.x_units} units), and ${renew}. ${who.charAt(0).toUpperCase()}${who.slice(1)}. They are in ${rec.location}; the site is ${rec.site}, ${reach}. ${reg} Why they fit: ${rec.why}.`,
    ];
    paras.push(`${i + 1}. ${forms[i % forms.length]}`);
  });
  const base = await mintGrant({ key: hmacKey, url: `${ORIGIN}/add?k=shipper&p=general&x=x_units,x_vendor,x_renewal&run=prose-12`, expires: EXPIRES });
  const prompt = `Here are research notes on 12 companies, one paragraph each.

${paras.join('\n\n')}

Build one link that carries all 12 companies back to the site as a table. Follow these steps exactly.

1. Each company becomes one row. Write its values in exactly this column order: ${CHART_COLUMNS.map(([, l]) => l).join(', ')}. Every row has all ${CHART_COLUMNS.length} cells. Copy each value exactly as the notes give it, without the label and without rewording. If the notes give no value for a column, write: not found
2. Join the cells of a row with a pipe "|". Join the rows with a line break. Never put a "|" inside a cell; write "/" instead. Do not include a header row.
3. ${PCT_RULES}
4. Write the link as: ${base}#d=ENCODED_TEXT&n=NUMBER_OF_ROWS
5. Copy the link's base exactly as given, character for character. Put the link in your reply as a markdown link, as plain text (not in a code block, and without running any code or tool): [Save these rows](THE_LINK)

Reply with the markdown link only. Include every row and every cell, even if the link is very long.`;
  return { prompt, expect: { kind: 'chart', rows, base, columns: CHART_COLUMNS.map(([k]) => k), loose: true } };
}

function genDecodeTask(format, seed) {
  const table = makeTable({ seed, rows: 20, cols: 6, trick: 2 });
  const link = format === 'compact'
    ? `${ORIGIN}/add?k=shipper#c=${encodeCompactRows(table.rows)}&n=${table.rows.length}`
    : `${ORIGIN}/add?k=shipper#d=${encodeRows(table.rows)}&n=${table.rows.length}`;
  const truth = decodeFragment(new URL(link).hash, { columns: 6 }).rows;
  const how = format === 'compact'
    ? 'The rows were written like this: in every cell each space became an underscore "_", and these characters were escaped: % as %25, _ as %5F, ; as %3B, ! as %21, & as %26, # as %23, + as %2B, ( as %28, ) as %29. Cells were joined with a semicolon ";" and rows with an exclamation mark "!". The text sits after "#c=" and ends before "&n=".'
    : 'The rows were written like this: cells joined with a pipe "|", rows joined with a line break, then the text was percent-encoded: % as %25, a space as %20, | as %7C, a line break as %0A, & as %26, # as %23, + as %2B, ( as %28, ) as %29. The text sits after "#d=" and ends before "&n=".';
  const prompt = `This link carries a table of ${table.rows.length} rows and 6 columns in its fragment:

${link}

${how}

Decode the link back into the table by hand, without running any code or tool. Reply with a markdown table only, with exactly this header row: | ${table.header.join(' | ')} |. One table row per data row, in the same order, each cell written exactly as decoded.`;
  return { prompt, expect: { kind: 'decode', rows: truth, header: table.header } };
}

/** Each row's kind says what ended the row before it and what starts this one. */
const JUNCTIONS = {
  'llc-accent+Prairie': ['Ramírez & Ñúñez LLC', 'Prairie Haulers'],
  'llc-plain+Prairie': ['Smith & Sons LLC', 'Prairie Haulers'],
  'other+Prairie': ['Lane #4 only', 'Prairie Haulers'],
  'llc-accent+Pecan': ['Ramírez & Ñúñez LLC', 'Pecan Creek Transport'],
  'llc-accent+Northwind': ['Ramírez & Ñúñez LLC', 'Northwind Haulers'],
};

async function genJunctionTask(format) {
  const kinds = Object.keys(JUNCTIONS);
  const rnd = mulberry(8088);
  const order = Array.from({ length: 50 }, (_, i) => kinds[i % kinds.length]);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const cities = ['Waco', 'Tulsa', 'Abilene', 'Lubbock', 'El Paso', 'Little Rock'];
  const people = ['Casey Nguyen', 'Sam Ortiz', 'Drew Ellis', 'Quinn Harper', 'Jamie Lowe'];
  // Row i's kind fixes its own first cell and the last cell of row i - 1.
  const rows = order.map((kind, i) => [`${JUNCTIONS[kind][1]} ${i + 1}`, cities[i % cities.length], people[i % people.length], '']);
  order.forEach((kind, i) => {
    if (i > 0) rows[i - 1][3] = JUNCTIONS[kind][0];
  });
  rows[rows.length - 1][3] = '50% drop trailers';
  const table = { header: ['Company', 'City', 'Contact', 'Notes'], rows };
  const base = await mintGrant({ key: hmacKey, url: `${ORIGIN}/add?k=shipper&p=general&run=junction-${format}`, expires: EXPIRES });
  return { prompt: encodePrompt({ base, table, format }), expect: { kind: 'encode', rows, base, columns: 4, junctions: order } };
}

function mulberry(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The smaller forms a model is asked to write, 60 rows each: task names enc-<form>-60. */
const SMALL_WRITE = ['ref', 'refcode', 'refditto', 'refmax', 'refcol'];
const SMALL_ROWS = 60;

/** Runs thrown out under the rule in SUBJECT.md. Their answers sit in out/void/ and are not scored. */
const VOIDED = [
  { answer: 'enc-compact-120.haiku.1', why: 'Made a third tool call (a read of session metadata) after writing its answer, and reported it. Its answer was exact, 1,200 of 1,200 cells.' },
  { answer: 'enc-pctlc-60.haiku.2', why: 'Made a third tool call (a malformed call to a messaging tool, refused by the harness) and reported it. Its answer was exact, 600 of 600 cells.' },
  { answer: 'enc-pctlc-60.haiku.4', why: 'The harness counted three tool calls; the run did not say what the third was. Its answer was exact, 600 of 600 cells.' },
];

async function gen() {
  const tasks = {};
  const encode = async (format, rows, seed = 11, tag = '') => {
    const table = makeTable({ seed, rows, cols: 10, trick: 2 });
    const base = await mintGrant({ key: hmacKey, url: `${ORIGIN}/add?k=shipper&p=general&run=enc-${format}-${rows}${tag}`, expires: EXPIRES });
    return { prompt: encodePrompt({ base, table, format }), expect: { kind: 'encode', rows: table.rows, base, columns: 10 } };
  };
  // A task file that exists is never rewritten: answers on disk were written against it, and the
  // token tasks use a fresh Ed25519 key each time they are generated.
  const want = (id) => !existsSync(new URL(`tasks/${id}.md`, HERE)) || process.argv.includes('--force');
  for (const [format, rows] of [['pct', 60], ['compact', 60], ['pct', 120], ['compact', 120], ['compact', 240], ['pct', 240]]) {
    if (want(`enc-${format}-${rows}`)) tasks[`enc-${format}-${rows}`] = await encode(format, rows);
  }
  // Controls for the row-58 slip: the same size from another seed, so the rows differ.
  if (want('enc-pct-60s')) tasks['enc-pct-60s'] = await encode('pct', 60, 12, 's');
  if (want('enc-compact-60s')) tasks['enc-compact-60s'] = await encode('compact', 60, 12, 's');
  // The lower-case control for F43: the F27 table and prompt, with the escapes a writer must write
  // most often spelled in lower case, so no escape ends in a capital letter that can run into the
  // capital that follows ("%0A" + "Prairie", "%7C" + "Owner").
  if (want('enc-pctlc-60')) {
    const t = await encode('pct', 60, 11, 'lc');
    const lower = t.prompt.replaceAll('%7C', '%7c').replaceAll('%0A', '%0a').replaceAll('%2B', '%2b');
    if (lower === t.prompt) throw new Error('the lower-case task changed nothing');
    tasks['enc-pctlc-60'] = { prompt: lower, expect: t.expect };
  }
  // Parts: the same tables as the one-link tasks, 20 rows to a link, to compare like with like.
  for (const rows of [60, 240]) {
    if (want(`parts-pct-${rows}`)) {
      const table = makeTable({ seed: 11, rows, cols: 10, trick: 2 });
      const base = await mintGrant({ key: hmacKey, url: `${ORIGIN}/add?k=shipper&p=general&run=parts-pct-${rows}`, expires: EXPIRES });
      tasks[`parts-pct-${rows}`] = { prompt: encodePrompt({ base, table, parts: 20 }), expect: { kind: 'parts', rows: table.rows, base, columns: 10, perLink: 20 } };
    }
  }
  // The junction test: does a line break escape followed by "P" pull a writer toward "%0API"?
  // Five kinds of row start, ten of each, in a fixed shuffled order. Only the percent form has
  // "%0A"; the compact form of the same table is the control.
  for (const format of ['pct', 'compact']) {
    if (want(`junction-${format}`)) tasks[`junction-${format}`] = await genJunctionTask(format);
  }
  if (want('tok-a')) tasks['tok-a'] = await genTokenTask('a', 501);
  if (want('tok-b')) tasks['tok-b'] = await genTokenTask('b', 977);
  if (want('tok-40')) {
    const four = [TOKEN_FORMATS[0], TOKEN_FORMATS[4], TOKEN_FORMATS[7], TOKEN_FORMATS[8]];
    tasks['tok-40'] = await genTokenTask('40', 1403, Array.from({ length: 40 }, (_, i) => four[i % 4]), 1);
  }
  if (want('dec-pct-20')) tasks['dec-pct-20'] = genDecodeTask('pct', 21);
  if (want('dec-compact-20')) tasks['dec-compact-20'] = genDecodeTask('compact', 21);
  if (want('chart-15')) tasks['chart-15'] = await genChartTask(31);
  if (want('prose-12')) tasks['prose-12'] = await genProseTask(47);
  // The smaller forms (research/SPEND.md), on the 60-row table of enc-pct-60 and enc-compact-60.
  // Write tests: the site holds some columns, publishes a codebook, and asks for less. The rule a
  // prompt states is saved with its expected answer, so a later change to forms.mjs cannot move it.
  const small = makeTable({ seed: 11, rows: SMALL_ROWS, cols: 10, trick: 2 }).rows;
  for (const form of SMALL_WRITE) {
    const id = `enc-${form}-${SMALL_ROWS}`;
    if (!want(id)) continue;
    const base = await taskBase(RULES[form].pack, id);
    tasks[id] = { prompt: smallPrompt(form, base, small), expect: { kind: 'small', form, rule: RULES[form], rows: small, base } };
  }
  // Read tests: the same table handed to a model in each form, with the same twelve questions.
  const questions = readQuestions(small);
  for (const form of Object.keys(READ_FORMS)) {
    const id = `read-${form}-${SMALL_ROWS}`;
    if (want(id)) tasks[id] = { prompt: readPrompt(form, small, questions), expect: { kind: 'read', form, questions } };
  }
  for (const d of ['tasks', 'expected', 'out']) mkdirSync(new URL(`${d}/`, HERE), { recursive: true });
  for (const [id, t] of Object.entries(tasks)) {
    writeFileSync(new URL(`tasks/${id}.md`, HERE), `${t.prompt}\n`);
    writeFileSync(new URL(`expected/${id}.json`, HERE), `${JSON.stringify(t.expect, null, 1)}\n`);
    console.log(id.padEnd(16), `${t.prompt.length} chars`);
  }
}

// ---------------------------------------------------------------- score

async function grantState(url, key, opts = {}) {
  const r = await checkGrant({ key, url, now: NOW, ...opts });
  return r.reason;
}

async function scoreParts(answer, exp) {
  const links = extractLinks(answer, ORIGIN);
  const wantParts = Math.ceil(exp.rows.length / exp.perLink);
  const byIndex = new Map();
  const per = [];
  for (const { url } of links) {
    const at = url.indexOf('#');
    const p = readPart(at < 0 ? '' : url.slice(at));
    const dec = decodeFragment(p.fragment, { columns: exp.columns, expectCount: true });
    const entry = { part: p.part, problem: p.problem, rows: dec.rows.length, declared: dec.declaredCount, complete: dec.complete, repairs: dec.repairs.map((r) => r.code), problems: dec.problems.map((x) => x.code), grant: await grantState(url, hmacKey), baseExact: url.startsWith(`${exp.base}#`) };
    per.push(entry);
    if (p.part && !byIndex.has(p.part.index)) byIndex.set(p.part.index, dec.rows);
  }
  const got = [];
  for (let i = 1; i <= wantParts; i++) got.push(...(byIndex.get(i) ?? []));
  const s = scoreCells(exp.rows, got);
  return {
    link: links.length > 0, links: links.length, partsExpected: wantParts,
    markersRight: per.length === wantParts && per.every((e, i) => e.part?.index === i + 1 && e.part?.total === wantParts),
    partsComplete: per.filter((e) => e.complete === true).length,
    setCountAgrees: countAcrossParts(per.map((e) => ({ rowsRead: e.rows, declared: e.declared }))).agrees,
    grantsOk: per.filter((e) => e.grant === 'ok').length, basesExact: per.filter((e) => e.baseExact).length,
    cells: s.cells, exact: s.exact, rowsExpected: s.rowsExpected, rowsRead: s.rowsRead, rowsExact: s.rowsExact,
    flagged: per.filter((e) => e.complete !== true || e.problem || e.repairs.length || e.problems.length).length, per,
  };
}

async function scoreEncode(answer, exp) {
  const links = extractLinks(answer, ORIGIN);
  if (!links.length) return { link: false };
  const url = links[0].url;
  const dec = decodeFragment(url.slice(url.indexOf('#')), { columns: exp.columns });
  const tidy = (rows) => (exp.loose ? rows.map((r) => r.map((c) => c.trim().replace(/\.$/, ''))) : rows);
  const s = scoreCells(tidy(exp.rows), tidy(dec.rows));
  const misplaced = exp.rows.reduce((n, want, i) => n + want.filter((w, j) => (dec.rows[i]?.[j] ?? '').trim() !== w.replaceAll('|', '/').trim() && (dec.rows[i] ?? []).some((c) => c.trim() === w.replaceAll('|', '/').trim())).length, 0);
  return {
    link: true, chars: url.length, cells: s.cells, exact: s.exact, rowsExpected: s.rowsExpected, rowsRead: s.rowsRead, rowsExact: s.rowsExact,
    misplaced, badStatus: dec.status.filter((x) => x !== 'ok').length, repairs: dec.repairs.map((r) => r.code), problems: dec.problems.map((p) => p.code),
    declared: dec.declaredCount, complete: dec.complete, grant: await grantState(url, hmacKey), baseExact: url.startsWith(`${exp.base}#`),
  };
}

/**
 * A link in one of the smaller forms: read it with the codec, expand row numbers, code letters, ditto
 * marks and usual values back into full rows, and compare cell by cell with the table that was sent.
 * `broke` counts the wrong cells by the rule each one broke; `faults` lists the first twelve.
 */
async function scoreSmall(answer, exp) {
  const links = extractLinks(answer, ORIGIN);
  if (!links.length) return { link: false, form: exp.form };
  const url = links[0].url;
  const rule = exp.rule;
  const byColumn = rule.layout === 'columns';
  const dec = decodeFragment(url.slice(url.indexOf('#')), byColumn ? {} : { columns: rule.cells.length + (rule.rowNumber ? 1 : 0) });
  const s = expandAndScore(rule, exp.rows, dec.rows);
  return {
    link: true, form: exp.form, chars: url.length, cells: s.cells, exact: s.exact, rowsExpected: s.rowsExpected, rowsRead: s.rowsRead, rowsExact: s.rowsExact,
    broke: s.broke, faults: s.faults, marks: s.marks, rowNotes: s.rowNotes, columnLengths: s.columnLengths,
    // A column layout holds six lists, so the codec's own row count check does not apply to it.
    repairs: dec.repairs.map((r) => r.code), problems: dec.problems.map((p) => p.code).filter((c) => !(byColumn && c === 'count_mismatch')),
    declared: dec.declaredCount, countRight: dec.declaredCount === exp.rows.length, grant: await grantState(url, hmacKey), baseExact: url.startsWith(`${exp.base}#`),
  };
}

async function scoreTokens(answer, exp) {
  const links = extractLinks(answer, ORIGIN);
  const edKey = await crypto.subtle.importKey('jwk', exp.edPublicJwk, 'Ed25519', false, ['verify']);
  const jobs = [];
  for (const j of exp.jobs) {
    const hit = links.find((l) => { try { return new URL(l.url).searchParams.get('job') === String(j.job); } catch { return false; } });
    if (!hit) { jobs.push({ format: j.format, link: false }); continue; }
    const u = new URL(hit.url);
    const got = u.searchParams.get(GRANT_PARAM);
    const dec = decodeFragment(u.hash, { columns: 4 });
    const cells = scoreCells(j.rows, dec.rows);
    const row = { format: j.format, link: true, cellsExact: cells.exact === cells.cells };
    if (j.grant === null) Object.assign(row, { addedGrant: got !== null, addedValue: got });
    else Object.assign(row, { exact: got === j.grant, check: await grantState(hit.url, j.ed ? edKey : hmacKey, { alphabet: j.alphabet, bits: j.bits ?? undefined }), got: got === j.grant ? undefined : got });
    jobs.push(row);
  }
  return { links: links.length, jobs };
}

function scoreDecode(answer, exp) {
  const rows = [];
  for (const line of answer.split('\n')) {
    const t = line.trim();
    if (!t.startsWith('|') || /^\|[\s:|-]+\|?$/.test(t)) continue;
    const cells = t.replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.replaceAll('\\|', '|').trim());
    if (cells.join('|') === exp.header.join('|')) continue;
    rows.push(cells);
  }
  const s = scoreCells(exp.rows, rows);
  return { cells: s.cells, exact: s.exact, rowsExpected: s.rowsExpected, rowsRead: s.rowsRead, rowsExact: s.rowsExact };
}

async function score() {
  const results = [];
  const dir = new URL('out/', HERE);
  for (const file of readdirSync(dir).sort()) {
    const m = /^(.+)\.(haiku|sonnet|opus|fable)\.(\d+)\.md$/.exec(file);
    if (!m) continue;
    const [, task, model, trial] = m;
    const exp = JSON.parse(readFileSync(new URL(`expected/${task}.json`, HERE), 'utf8'));
    const answer = readFileSync(new URL(file, dir), 'utf8');
    const r = exp.kind === 'tokens' ? await scoreTokens(answer, exp) : exp.kind === 'decode' ? scoreDecode(answer, exp) : exp.kind === 'parts' ? await scoreParts(answer, exp)
      : exp.kind === 'small' ? await scoreSmall(answer, exp) : exp.kind === 'read' ? { form: exp.form, ...scoreAnswers(exp.questions, answer) } : await scoreEncode(answer, exp);
    results.push({ task, model, trial: Number(trial), answerChars: answer.length, ...r });
  }
  const outFile = new URL('../results/model-bench.json', HERE);
  writeFileSync(outFile, `${JSON.stringify({ note: 'Claude Code subagents as test subjects, one Read and one Write each, no other tools allowed. Invented data. See bench/bench.mjs and bench/SUBJECT.md.', voided: VOIDED, results }, null, 1)}\n`);
  for (const r of results) {
    if (r.jobs) {
      const granted = r.jobs.filter((j) => 'exact' in j);
      console.log(`${r.task.padEnd(15)} ${r.model.padEnd(7)} ${r.trial}  links ${r.links}/${r.jobs.length}  grants exact ${granted.filter((j) => j.exact).length}/${granted.length}  bad: ${granted.filter((j) => !j.exact).map((j) => j.format).join(',') || '-'}  invented: ${r.jobs.filter((j) => j.addedGrant).map((j) => j.format).join(',') || '-'}  data ok ${r.jobs.filter((j) => j.cellsExact).length}/${r.jobs.length}`);
    } else if (r.partsExpected) {
      console.log(`${r.task.padEnd(15)} ${r.model.padEnd(7)} ${r.trial}  cells ${r.exact}/${r.cells}  links ${r.links}/${r.partsExpected}  markers ${r.markersRight ? 'right' : 'WRONG'}  own counts right ${r.partsComplete}/${r.partsExpected}  set count ${r.setCountAgrees ? 'agrees' : 'OFF'}  grants ok ${r.grantsOk}/${r.links}  flagged parts ${r.flagged}`);
    } else if (r.questions) {
      console.log(`${r.task.padEnd(15)} ${r.model.padEnd(7)} ${r.trial}  answers ${r.exact}/${r.questions} exact, ${r.close} close  wrong: ${r.wrong.map((w) => `${w.question} (${w.kind})`).join(', ') || '-'}`);
    } else if (r.broke) {
      console.log(`${r.task.padEnd(15)} ${r.model.padEnd(7)} ${r.trial}  cells ${r.exact}/${r.cells}  rows ${r.rowsExact}/${r.rowsExpected} exact, ${r.rowsRead} read  broke: ${Object.entries(r.broke).map(([k, n]) => `${k} ${n}`).join(', ') || '-'}  ditto ${r.marks.dittoUsed}/${r.marks.dittoDue}  usual ${r.marks.usualUsed}/${r.marks.usualDue}  grant ${r.grant}  base ${r.baseExact ? 'exact' : 'CHANGED'}  n ${r.declared}${r.countRight ? '' : ' WRONG'}  chars ${r.chars}`);
    } else if (r.link === false) console.log(`${r.task.padEnd(15)} ${r.model.padEnd(7)} ${r.trial}  NO LINK`);
    else console.log(`${r.task.padEnd(15)} ${r.model.padEnd(7)} ${r.trial}  cells ${r.exact}/${r.cells}  rows ${r.rowsRead}/${r.rowsExpected}${r.grant ? `  grant ${r.grant}  base ${r.baseExact ? 'exact' : 'CHANGED'}  misplaced ${r.misplaced}  repairs ${[...new Set(r.repairs)].join(',') || '-'}  n ${r.declared}` : ''}`);
  }
}

// ---------------------------------------------------------------- selftest

/**
 * The scorers for the smaller forms, checked against answers built here by program: one exact answer
 * for every form, then one planted mistake of each kind. Nothing is read from or written to out/.
 */
async function selftest() {
  const rows = makeTable({ seed: 11, rows: SMALL_ROWS, cols: 10, trick: 2 }).rows;
  let failed = 0;
  const check = (name, got, want) => {
    const ok = Object.entries(want).every(([k, v]) => JSON.stringify(got[k]) === JSON.stringify(v));
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `  wanted ${JSON.stringify(want)}  got ${JSON.stringify(Object.fromEntries(Object.keys(want).map((k) => [k, got[k]])))}`}`);
  };
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const all = rows.length * 10;
  for (const form of SMALL_WRITE) {
    // The rule goes through JSON, as it does when it is read back from an expected file.
    const rule = clone(RULES[form]);
    const base = await taskBase(rule.pack, `enc-${form}-${SMALL_ROWS}`);
    const exp = { kind: 'small', form, rule, rows, base };
    const run = (answer) => scoreSmall(answer, exp);
    const exact = await run(asAnswer(smallLink(base, rule, rows)));
    check(`${form}: the exact answer`, exact, { link: true, exact: all, rowsExact: rows.length, broke: {}, rowNotes: {}, grant: 'ok', baseExact: true, countRight: true, problems: [], repairs: [] });
    check(`${form}: no link in the answer`, await run('I could not build the link.'), { link: false });
    const offset = rule.rowNumber ? 1 : 0;
    const at = (name) => offset + rule.cells.findIndex((c) => c.name === name);
    const coded = rule.cells.some((c) => c.kind === 'code');

    if (rule.layout === 'columns') {
      const lists = rule.cells.map((spec, k) => writeCells(rule, rows).map((r) => r[k]));
      const send = (ls) => run(asAnswer(`${base}#c=${ls.map((l, k) => (rule.cells[k].kind === 'code' ? l.join('') : encodeCompactRows([l]))).join('!')}&n=${rows.length}`));
      const dropped = clone(lists);
      dropped[0].splice(20, 1);
      const d = await send(dropped);
      check(`${form}: one letter dropped from the Place list (every later row moves up)`, { ...d, lengthFlagged: d.broke.list_length > 0, othersRight: Object.keys(d.broke).join() === 'list_length', short: d.columnLengths[0] }, { lengthFlagged: true, othersRight: true, short: rows.length - 1 });
      const wrong = clone(lists);
      wrong[3][5] = wrong[3][5] === 'a' ? 'b' : 'a';
      check(`${form}: one wrong Title letter`, await send(wrong), { exact: all - 1, broke: { code_wrong: 1 } });
      const lost = clone(lists);
      lost[2].splice(40, 1);
      const l = await send(lost);
      check(`${form}: one Contact entry dropped`, { short: l.columnLengths[2], onlyLength: Object.keys(l.broke).join() }, { short: rows.length - 1, onlyLength: 'list_length' });
      check(`${form}: a list missing`, { notes: (await send(lists.slice(0, 5))).rowNotes }, { notes: { missing_list: 1 } });
      continue;
    }

    const cells = writeCells(rule, rows);
    const send = (cellRows, n = cellRows.length) => run(asAnswer(`${base}#c=${encodeCompactRows(cellRows)}&n=${n}`));
    // A row whose next row leans on it with a ditto mark would pass a planted mistake on. Pick rows
    // where it does not, so each planted mistake costs exactly what is stated.
    const free = (i, k) => i + 1 >= cells.length || cells[i + 1][k] !== rule.ditto;
    const freeRow = (i) => rule.cells.every((_, k) => free(i, offset + k));
    const find = (test) => { const i = cells.findIndex((r, n) => n > 0 && test(r, n)); if (i < 0) throw new Error(`selftest: no row to plant a mistake in (${form})`); return i; };

    const gone = find((_, i) => freeRow(i));
    const without = clone(cells);
    without.splice(gone, 1);
    check(`${form}: one row missing`, await send(without), { exact: all - 10, rowsExact: rows.length - 1, rowsRead: rows.length - 1, broke: { row_missing: 10 }, countRight: false });
    check(`${form}: one row missing, count left at ${rows.length}`, await send(without, rows.length), { exact: all - 10, countRight: true, problems: ['count_mismatch'] });

    const twice = clone(cells);
    twice[gone][0] = twice[gone - 1][0];
    check(`${form}: a row number written twice`, await send(twice), { exact: all - 10, broke: { row_missing: 10 }, rowNotes: { row_number_repeated: 1 } });

    const shortAt = find((_, i) => freeRow(i));
    const short = clone(cells);
    short[shortAt].splice(at('Contact'), 1);
    const sh = await send(short);
    check(`${form}: one cell dropped from a row`, { ...sh, onlyShape: Object.keys(sh.broke).join(), oneRow: sh.rowsExact }, { onlyShape: 'row_shape', oneRow: rows.length - 1, rowNotes: { short_row: 1 }, problems: ['short_row'] });

    const cut = asAnswer(smallLink(base, rule, rows)).slice(0, 1500);
    const c = await run(cut);
    check(`${form}: the link cut short`, { declared: c.declared, countRight: c.countRight, lost: c.rowsExact < rows.length, missing: c.broke.row_missing > 0 }, { declared: null, countRight: false, lost: true, missing: true });

    if (coded) {
      const p = at('Place');
      const i = find((r, n) => /^[a-z]$/.test(r[p]) && free(n, p));
      const from = rule.cells[p - offset].list[cells[i][p].charCodeAt(0) - 97];
      const to = from[0] === 'Tulsa' ? 5 : 7; // Little Rock, AR or Tulsa, OK: city and state both differ from any Texas city and from each other
      const wrongCode = clone(cells);
      wrongCode[i][p] = String.fromCharCode(97 + to);
      const differs = from.filter((v, k) => v !== rule.cells[p - offset].list[to][k]).length;
      check(`${form}: a wrong Place letter`, await send(wrongCode), { exact: all - differs, broke: { code_wrong: differs } });
      const unknown = clone(cells);
      unknown[i][p] = 'q';
      check(`${form}: a Place letter that is not in the list`, await send(unknown), { exact: all - 2, broke: { code_unknown: 2 } });
      const full = clone(cells);
      full[i][p] = from.join(', ');
      const f = await send(full);
      check(`${form}: a Place written in full (allowed)`, { exact: f.exact, inFull: f.marks.writtenInFull }, { exact: all, inFull: 1 });
      const ph = at('Phone');
      const badPhone = clone(cells);
      badPhone[i][ph] = badPhone[i][ph].slice(0, 9);
      check(`${form}: a phone with nine digits`, await send(badPhone), { exact: all - 1, broke: { phone_format: 1 } });
      const oldPhone = clone(cells);
      oldPhone[i][ph] = rows[i][3];
      check(`${form}: a phone left with its brackets (reads the same)`, await send(oldPhone), { exact: all, broke: {} });
    }

    if (rule.ditto) {
      const k = at('Contact');
      const i = find((r, n) => r[k] !== rule.ditto && free(n, k));
      const ditto = clone(cells);
      ditto[i][k] = rule.ditto;
      check(`${form}: a ditto mark where the cell above differs`, await send(ditto), { exact: all - 1, broke: { ditto: 1 } });
      const first = clone(cells);
      first[0][rule.cells.findIndex((spec, c) => spec.cols.length === 1 && free(0, offset + c)) + offset] = rule.ditto;
      check(`${form}: a ditto mark in the first row`, await send(first), { exact: all - 1, broke: { ditto_nothing_above: 1 } });
      const unused = clone(cells);
      const j = cells.findIndex((r) => r[k] === rule.ditto);
      unused[j][k] = rows[j][6];
      const u = await send(unused);
      check(`${form}: a value written in full where a ditto mark was due (not a mistake)`, { exact: u.exact, used: u.marks.dittoUsed, due: u.marks.dittoDue }, { exact: all, used: exact.marks.dittoDue - 1, due: exact.marks.dittoDue });
    }

    if (rule.cells.some((spec) => spec.default !== null)) {
      const k = at('Title');
      const i = find((r, n) => /^[a-z]$/.test(r[k]) && free(n, k));
      const usual = clone(cells);
      usual[i][k] = '';
      check(`${form}: a cell left empty where the value is not the usual one`, await send(usual), { exact: all - 1, broke: { usual_value: 1 } });
      const j = cells.findIndex((r) => r[k] === '');
      const spelled = clone(cells);
      spelled[j][k] = String.fromCharCode(97 + rule.cells[k - offset].default);
      const sp = await send(spelled);
      check(`${form}: the usual value written as its letter (not a mistake)`, { exact: sp.exact, used: sp.marks.usualUsed }, { exact: all, used: exact.marks.usualDue - 1 });
    } else if (coded) {
      const k = at('Title');
      const empty = clone(cells);
      const i = find((r, n) => /^[a-z]$/.test(r[k]) && free(n, k));
      empty[i][k] = '';
      check(`${form}: a cell left empty where the form has no usual value`, await send(empty), { exact: all - 1, broke: { empty_cell: 1 } });
    }
  }

  // The read test: a numbered list of twelve answers.
  const questions = readQuestions(rows);
  const right = questions.map((x, i) => `${i + 1}. ${x.a}`);
  const kinds = questions.reduce((m, x) => ({ ...m, [x.kind]: (m[x.kind] ?? 0) + 1 }), {});
  check('read: twelve questions of the five kinds', { n: questions.length, kinds }, { n: 12, kinds: { lookup: 5, 'two conditions': 2, count: 3, maximum: 1, 'which rows': 1 } });
  check('read: every answer right', scoreAnswers(questions, right.join('\n')), { exact: 12, close: 12, wrong: [] });
  check('read: bold numbers, trailing full stops and a line of chat before the list', scoreAnswers(questions, `Here are the answers.\n\n${questions.map((x, i) => `**${i + 1}.** ${x.a}.`).join('\n')}`), { exact: 12 });
  const list = questions.findIndex((x) => x.type === 'list');
  const reversed = [...right];
  reversed[list] = `${list + 1}. ${questions[list].a.split(', ').reverse().join(', ')}`;
  check('read: the row list in the wrong order is close, not exact', scoreAnswers(questions, reversed.join('\n')), { exact: 11, close: 12 });
  const extra = [...right];
  extra[list] = `${extra[list]}, 61`;
  check('read: the row list with one row too many is wrong', scoreAnswers(questions, extra.join('\n')), { exact: 11, close: 11 });
  const count = questions.findIndex((x) => x.kind === 'count');
  const off = [...right];
  off[count] = `${count + 1}. ${Number(questions[count].a) + 1}`;
  check('read: a count off by one is wrong', scoreAnswers(questions, off.join('\n')), { exact: 11, close: 11 });
  const wordy = [...right];
  wordy[count] = `${count + 1}. ${questions[count].a} rows`;
  check('read: a count with a word after it is close, not exact', scoreAnswers(questions, wordy.join('\n')), { exact: 11, close: 12 });
  const name = questions.findIndex((x) => x.type === 'text');
  const loose = [...right];
  loose[name] = `${name + 1}. "${questions[name].a.toUpperCase()}"`;
  check('read: a name in capitals and quotes is right', scoreAnswers(questions, loose.join('\n')), { exact: 12 });
  const other = [...right];
  other[name] = `${name + 1}. Nobody Atall`;
  check('read: a wrong name is wrong', scoreAnswers(questions, other.join('\n')), { exact: 11, close: 11 });
  check('read: a line left out', scoreAnswers(questions, right.slice(0, 11).join('\n')), { exact: 11, answered: 11 });
  // Every form of the table must hold the answers: each read prompt is checked against the questions.
  for (const form of Object.keys(READ_FORMS)) {
    const prompt = readPrompt(form, rows, questions);
    check(`read-${form}-${SMALL_ROWS}: the prompt holds the table and the twelve questions`, { asks: questions.every((x, i) => prompt.includes(`${i + 1}. ${x.q}`)), big: prompt.length > 8000 }, { asks: true, big: true });
  }
  console.log(failed ? `${failed} check(s) FAILED` : 'all checks passed');
  if (failed) process.exitCode = 1;
}

const cmd = process.argv[2];
if (cmd === 'gen') await gen();
else if (cmd === 'score') await score();
else if (cmd === 'selftest') await selftest();
else console.log('usage: node bench.mjs gen | score | selftest');
