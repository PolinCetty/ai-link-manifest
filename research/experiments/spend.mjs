// Token spend by form, offline. One invented table written every way a site or a pipeline might ask
// for it, with what each way costs to ask for (tokens in) and to write (tokens out).
//
//   node spend.mjs          prints the tables and writes results/spend.json
//
// Token counts are PROXIES: o200k (a public tokenizer other vendors' models have used) and the legacy
// Claude tokenizer Anthropic published for older models. Neither is the tokenizer of a current Claude
// model. Read them as direction and rough size, not as a bill. No network, no key, no model call.
// Everything is invented data (the lab's makeTable). The output has no date in it, so running this
// twice gives the same file.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { encode as o200k } from 'gpt-tokenizer/encoding/o200k_base';
import { countTokens as legacyClaude } from '@anthropic-ai/tokenizer';
import { encodeCompactRows, rowsToText } from '../../verifier/src/codec.ts';
import { makeTable, writerInstructions, compactInstructions } from '../../lab/public/lab.js';
import { drawInstructions } from '../../lab/public/draw.js';
import * as F from './forms.mjs';

const HERE = new URL('./', import.meta.url);
const TABLE = { seed: 11, cols: 10, trick: 2 };
const SIZES = [10, 60, 240, 1000];
const size = (s) => ({ chars: s.length, o200k: o200k(s).length, legacy: legacyClaude(s) });
const add = (...parts) => ({ o200k: parts.reduce((n, p) => n + (p?.o200k ?? 0), 0), legacy: parts.reduce((n, p) => n + (p?.legacy ?? 0), 0) });
const ratio = (a, b) => ({ o200k: +(a.o200k / b.o200k).toFixed(3), legacy: +(a.legacy / b.legacy).toFixed(3) });

/** The forms in the order of the table. `n` is the number the write-up uses. */
const FORMS = [
  { n: '0', id: 'plain', label: 'Plain text lines, cells joined by a pipe (not a link)' },
  { n: '1', id: 'json-pretty', label: 'JSON, array of objects, pretty-printed' },
  { n: '2', id: 'json-min', label: 'JSON, array of objects, on one line' },
  { n: '3', id: 'json-arrays', label: 'JSON, array of arrays with a header row' },
  { n: '4', id: 'markdown', label: 'Markdown table' },
  { n: '5', id: 'csv', label: 'CSV' },
  { n: '6', id: 'pct', label: 'Link, percent form #d=' },
  { n: '7', id: 'compact', label: 'Link, compact form #c=' },
  { n: '8', id: 'ref', label: 'Compact, references (row number; company, email, website not sent)' },
  { n: '9', id: 'refcode', label: 'Compact, references and a codebook (place and title as letters)' },
  { n: '10', id: 'refditto', label: 'The same with ditto marks' },
  { n: '11a', id: 'refmax', label: 'The same with usual values left empty' },
  { n: '11b', id: 'refcol', label: 'References and codebook, column by column' },
  { n: '11c', id: 'code', label: 'Compact and a codebook, no references (all ten columns)' },
  { n: '11d', id: 'refname', label: 'Compact, row number only (email and website still sent)' },
  { n: '11e', id: 'lines-refcode', label: 'Form 9 as plain lines, not a link' },
];

async function measure(rows) {
  const n = rows.length;
  const numbered = size(F.referenceList(rows, true));
  const bare = size(F.referenceList(rows, false));
  const out = [];
  for (const form of FORMS) {
    let answer;
    let payload = null;
    let rules;
    let list = null; // the rows the site must send first
    let numbering = null; // the part of that list that is only there for this form
    if (form.id in F.TEXT_FORMS) {
      answer = F.TEXT_FORMS[form.id](rows);
      rules = F.TEXT_INSTRUCTIONS[form.id];
    } else if (form.id in F.LINK_FORMS) {
      const base = await F.taskBase('general', `enc-${form.id}-${n}`);
      const link = F.LINK_FORMS[form.id](base, rows);
      answer = F.asAnswer(link);
      payload = link.slice(link.indexOf('=', link.indexOf('#')) + 1, link.lastIndexOf('&n='));
      rules = form.id === 'pct' ? writerInstructions(base) : compactInstructions(base);
    } else if (form.id === 'lines-refcode') {
      const rule = F.RULES.refcode;
      answer = rowsToText(F.writeCells(rule, rows)).text;
      // The same rules as form 9 without the link steps and the link alphabet.
      rules = F.smallInstructions('refcode', 'BASE').split('\n').filter((l) => !/^\d+\. (In every cell|Join the cells|Write the link|Put it in your reply)/.test(l)).join('\n')
        .replace('Build one link that carries these rows back to the site.', 'Send these rows back to the site as plain text.')
        .replace('so the link carries only', 'so the answer carries only')
        .replace(', even if the link is very long.', '. Write one line for each row, with its cells joined by a pipe "|". Never put a "|" inside a cell; write "/" instead. Reply with the lines only.');
      list = numbered;
      numbering = add(numbered, { o200k: -bare.o200k, legacy: -bare.legacy });
    } else {
      const rule = F.RULES[form.id];
      const base = await F.taskBase(rule.pack, `enc-${form.id}-${n}`);
      const link = F.smallLink(base, rule, rows);
      answer = F.asAnswer(link);
      payload = F.writePayload(rule, rows);
      rules = F.smallInstructions(form.id, base);
      if (rule.siteHas.length) {
        list = rule.rowNumber ? numbered : bare;
        numbering = rule.rowNumber ? add(numbered, { o200k: -bare.o200k, legacy: -bare.legacy }) : { o200k: 0, legacy: 0 };
      }
    }
    const o = size(answer);
    const r = size(rules);
    out.push({
      n: form.n, id: form.id, label: form.label, link: answer.startsWith('[Save these rows]('),
      out: o, payload: payload === null ? null : { ...size(payload), escapes: (payload.match(/%[0-9A-F]{2}/gi) ?? []).length },
      in: { rules: r, list, numbering },
      roundTrip: add(r, list, o),
      // If the site was going to send its list of companies anyway, only the numbers are extra.
      roundTripListSentAnyway: add(r, numbering, o),
    });
  }
  const json = out.find((f) => f.id === 'json-min');
  const pretty = out.find((f) => f.id === 'json-pretty');
  const plain = out.find((f) => f.id === 'plain');
  for (const f of out) {
    f.vs = {
      jsonMinOut: ratio(f.out, json.out), jsonPrettyOut: ratio(f.out, pretty.out), plainOut: ratio(f.out, plain.out),
      jsonMinRoundTrip: ratio(f.roundTrip, json.roundTrip), jsonPrettyRoundTrip: ratio(f.roundTrip, pretty.roundTrip), plainRoundTrip: ratio(f.roundTrip, plain.roundTrip),
    };
  }
  return out;
}

// ---------------------------------------------------------------- candidates measured and not kept

/** One more rule on top of form 9, payload only, 60 rows. Each is here because it was not worth keeping. */
function measureDropped(rows) {
  const rule = F.RULES.refcode;
  const cells = F.writeCells(rule, rows); // [row number, place, phone, contact, title, fleet, notes]
  const base = size(encodeCompactRows(cells));
  const make = (id, label, text, reason, against = base) => ({ id, label, payload: size(text), vsForm9: ratio(size(text), against), reason });
  const minimalMap = { '%': '%25', _: '%5F', ';': '%3B', '!': '%21', '&': '%26', '#': '%23', '+': '%2B', '(': '%28', ')': '%29', ' ': '_' };
  const minimal = (rs, cellSep = ';', rowSep = '!') => rs.map((r) => r.map((c) => [...c.replaceAll('|', '/')].map((ch) => minimalMap[ch] ?? ch).join('')).join(cellSep)).join(rowSep);
  let last = 0;
  const mnemonicPlace = ['AMA', 'DAL', 'ELP', 'FTW', 'LRD', 'LIT', 'SHV', 'TUL', 'WAC', 'WIC'];
  const mnemonicTitle = ['SALES', 'DISP', 'FLEET', 'LOG', 'OWN', 'VP'];
  const at = (c) => c.charCodeAt(0) - 97;
  return {
    form9Payload: base,
    candidates: [
      make('refpos', 'No row number: rows in the order the site sent them', F.writePayload(F.RULES.refpos, rows),
        'Saves little, and the row number is what keeps one skipped row from putting every later row against the wrong company.'),
      make('refdefault', 'Usual values left empty, without ditto marks', F.writePayload(F.RULES.refdefault, rows),
        'A code letter is already one character, so an empty cell saves almost nothing. Kept only inside form 11a, to test whether a model can follow the rule.'),
      make('packed', 'Place and title letters written together as one cell', encodeCompactRows(cells.map((r) => [r[0], r[1] + r[4], r[2], r[3], r[5], r[6]])),
        'A few percent on one proxy, which is inside the gap between the two tokenizers, and it cannot be combined with the usual-value rule.'),
      make('prefix', 'Shared prefix stated once: phone as its last four digits', encodeCompactRows(cells.map((r) => [r[0], r[1], r[2].slice(6), ...r.slice(3)])),
        'The saving is real only because every invented phone number starts with the same six digits. A list of real numbers would not.'),
      make('delta', 'Fleet size as the difference from the row above', encodeCompactRows(cells.map((r) => { const d = Number(r[5]) - last; last = Number(r[5]); return [...r.slice(0, 5), String(d), r[6]]; })),
        'No saving: the numbers are not sorted, so a difference is as long as the number. It would suit sorted numbers such as dates or a rate ladder.'),
      make('mnemonic', 'Short readable codes (DAL, OWN) in place of single letters', encodeCompactRows(cells.map((r) => [r[0], mnemonicPlace[at(r[1])], r[2], r[3], mnemonicTitle[at(r[4])], r[5], r[6]])),
        'Costs more than letters, so it is not a saving. It is the thing to try next if the write test shows models picking the wrong letter.'),
      make('comma', 'A comma between cells in place of a semicolon', minimal(cells, ',', '!'),
        'One proxy counts fewer tokens and the other counts exactly the same, so it is a property of one tokenizer. Compared with form 9 written with the fewest escapes, since a comma in the data would need one more.', size(minimal(cells))),
    ],
    // What a model following the prompt would write: only the escapes the prompt lists. The codec's
    // own writer also escapes accents, quotes and angle brackets, which the prompt leaves alone.
    fewestEscapes: { form7: size(minimal(rows)), form9: size(minimal(cells)) },
  };
}

// ---------------------------------------------------------------- run

const sizes = {};
for (const n of SIZES) sizes[n] = { rows: n, forms: await measure(makeTable({ ...TABLE, rows: n }).rows) };
const rows60 = makeTable({ ...TABLE, rows: 60 }).rows;

// The same forms on a table with ordinary punctuation (level 1), to show how much of the link forms'
// size comes from the hard characters the level 2 table is full of.
const ordinary = (await measure(makeTable({ ...TABLE, trick: 1, rows: 60 }).rows)).map((f) => ({ n: f.n, id: f.id, out: f.out, roundTrip: f.roundTrip, vsJsonMinOut: f.vs.jsonMinOut }));

// The task files of the model tests, as a subject reads them.
const taskSize = (id) => {
  const file = new URL(`bench/tasks/${id}.md`, HERE);
  return existsSync(file) ? size(readFileSync(file, 'utf8')) : null;
};
const questions = F.readQuestions(rows60);
const read = Object.keys(F.READ_FORMS).map((form) => {
  const { intro, table } = F.READ_FORMS[form](rows60);
  const prompt = F.readPrompt(form, rows60, questions);
  const onDisk = taskSize(`read-${form}-60`);
  if (onDisk && onDisk.chars !== prompt.length + 1) throw new Error(`bench/tasks/read-${form}-60.md is not what forms.mjs builds now`);
  return { task: `read-${form}-60`, form, taskFileExists: Boolean(onDisk), prompt: size(prompt), table: size(table), aboutTheForm: size(intro), questions: size(questions.map((x, i) => `${i + 1}. ${x.q}`).join('\n')) };
});
// Measured only, no model test: the codebook on a CSV, which is how a pipeline would use it on the way in.
const csvCoded = size(F.TEXT_FORMS.csv(F.writeCells(F.RULES.code, rows60), F.RULES.code.cells.map((c) => c.name)));
const write = ['ref', 'refcode', 'refditto', 'refmax', 'refcol'].map((id) => ({ task: `enc-${id}-60`, form: id, prompt: taskSize(`enc-${id}-60`) }));

// Where a smaller form starts to pay: its rules and list cost tokens in before the first row is
// sent. A straight line through the 10-row and 60-row round trips gives each form a fixed cost and a
// cost per row, and the row count at which it meets a baseline.
const lineOf = (id) => {
  const at = (n) => sizes[n].forms.find((f) => f.id === id).roundTrip.o200k;
  const perRow = (at(60) - at(10)) / 50;
  return { perRow: +perRow.toFixed(2), fixed: +(at(10) - perRow * 10).toFixed(0) };
};
const meets = (id, baseline) => {
  const f = lineOf(id);
  const g = lineOf(baseline);
  return f.perRow >= g.perRow ? null : Math.max(0, +((f.fixed - g.fixed) / (g.perRow - f.perRow)).toFixed(1));
};
const breakEven = FORMS.map((f) => ({ n: f.n, id: f.id, ...lineOf(f.id), rowsToMeet: { 'json-pretty': meets(f.id, 'json-pretty'), 'json-min': meets(f.id, 'json-min'), csv: meets(f.id, 'csv') } }));

// Dollars: tokens times a quoted list price. Carried 60 rows to a call, which is the size the
// model tests use, so the rules are paid for once in every 60 rows.
const prices = JSON.parse(readFileSync(new URL('prices.json', HERE), 'utf8'));
const CALL = 60;
const calls = 1000 / CALL;
const dollars = (tokensIn, tokensOut, m) => +((tokensIn * m.inPerM + tokensOut * m.outPerM) / 1e6).toFixed(6);
const perThousand = sizes[CALL].forms.map((f) => {
  const tokensIn = +(((f.in.rules.o200k + (f.in.list?.o200k ?? 0)) * calls).toFixed(0));
  const tokensOut = +((f.out.o200k * calls).toFixed(0));
  return { n: f.n, id: f.id, tokensIn, tokensOut, dollars: Object.fromEntries(prices.text.map((m) => [m.model, dollars(tokensIn, tokensOut, m)])) };
});
// What a form saves in a year at 1,000 rows a day, against the three things it would replace.
for (const f of perThousand) {
  f.savedPerYearAt1000RowsADay = Object.fromEntries(['json-pretty', 'json-min', 'csv'].map((baseline) => {
    const b = perThousand.find((x) => x.id === baseline);
    return [baseline, Object.fromEntries(prices.text.map((m) => [m.model, +((b.dollars[m.model] - f.dollars[m.model]) * 365).toFixed(2)]))];
  }));
}
const oneCall = sizes[1000].forms.map((f) => {
  const tokensIn = f.in.rules.o200k + (f.in.list?.o200k ?? 0);
  return { n: f.n, id: f.id, tokensIn, tokensOut: f.out.o200k, dollars: Object.fromEntries(prices.text.map((m) => [m.model, dollars(tokensIn, f.out.o200k, m)])) };
});
// The read side: one prompt of 60 rows and 12 questions, tokens in only.
const readDollars = read.map((r) => ({ task: r.task, tokensInPer1000Rows: +((r.table.o200k * calls).toFixed(0)), dollars: Object.fromEntries(prices.text.map((m) => [m.model, dollars(r.table.o200k * calls, 0, m)])) }));

// Pictures: a drawing code a text model writes (the lab's /draw format) against a generated image.
const media = JSON.parse(readFileSync(new URL('results/media-tokens.json', HERE), 'utf8')).rows;
const mediaRow = (name) => media.find((r) => r.name === name);
const drawBase = `${F.ORIGIN}/draw`;
const drawPrompt = { level1: size(drawInstructions(drawBase, 'a lighthouse on a rocky shore at sunset', 1)), level3: size(drawInstructions(drawBase, 'a lighthouse on a rocky shore at sunset', 3)) };
const codes = [
  { name: 'Lighthouse, 19 flat shapes, written by a model', source: 'FINDINGS F14 (the code itself is not in the repo, so the count is quoted)', level: 1, out: { chars: 364, o200k: 233, legacy: 251 }, byModel: true, quality: 'A flat drawing. No likeness score: it copies no photo.' },
  { name: 'Misty lake, 55 shapes and a small grid, written by a model', source: 'FINDINGS F20, drawings/lake-v2.txt', level: 3, out: mediaRow('lake-v2'), byModel: true, quality: 'A soft painted scene, second try. No likeness score: it copies no photo.' },
  { name: 'Yosemite photo redrawn as shapes by a model', source: 'FINDINGS F24, drawings/yosemite-hand-v1.txt', level: 3, out: mediaRow('yosemite-hand-v1'), byModel: true, quality: 'Likeness to the photo 0.36 (SSIM, 1.00 is identical).' },
  { name: 'Yosemite photo as a 24 x 24 grid copied by eye by a model', source: 'FINDINGS F24 and F25, drawings/yosemite-eye-24-b3.txt', level: 3, out: mediaRow('yosemite-eye-24-b3'), byModel: true, quality: 'Likeness 0.33 sharp, 0.46 blurred (SSIM).' },
  { name: 'Yosemite photo as a 64 x 64 grid fitted by a program, not written by a model', source: 'FINDINGS F23 and F25', level: 3, out: mediaRow('yosemite-grid64'), byModel: false, quality: 'Likeness 0.84 (SSIM).' },
  { name: 'Yosemite photo as a 120 x 120 grid fitted by a program, not written by a model', source: 'FINDINGS F23 and F25', level: 3, out: mediaRow('yosemite-grid120'), byModel: false, quality: 'Likeness 0.94 to 0.99 across three photos (SSIM): it looks like the photo.' },
].map((c) => {
  const prompt = c.level === 1 ? drawPrompt.level1 : drawPrompt.level3;
  return {
    name: c.name, source: c.source, writtenByAModel: c.byModel, quality: c.quality, promptLevel: c.level, tokensIn: prompt.o200k, tokensOut: c.out.o200k, chars: c.out.chars,
    dollarsEach: Object.fromEntries(prices.text.map((m) => [m.model, dollars(prompt.o200k, c.out.o200k, m)])),
    // Four pictures from one prompt: the rules are paid for once.
    dollarsForFourInOneCall: Object.fromEntries(prices.text.map((m) => [m.model, dollars(prompt.o200k, c.out.o200k * 4, m)])),
  };
});

const result = {
  note: 'Token counts are proxies: o200k and the legacy Claude tokenizer. Neither is the tokenizer of a current Claude model. Invented data only. Written by research/experiments/spend.mjs; no date inside, so the file is the same on every run.',
  table: { ...TABLE, generator: 'lab/public/lab.js makeTable', note: 'Level 2 fills the Notes column with the characters that break links, so the link forms carry more escapes here than ordinary data would.' },
  tokenizers: { o200k: 'gpt-tokenizer, encoding o200k_base', legacy: '@anthropic-ai/tokenizer (the legacy Claude tokenizer)' },
  codebook: { place: F.PLACES.map(([c, s], i) => `${String.fromCharCode(97 + i)} ${c}, ${s}`), title: F.TITLES.map(([t], i) => `${String.fromCharCode(97 + i)} ${t}`), ditto: F.DITTO, usual: { place: 'Dallas, TX', title: 'Owner' } },
  howToRead: {
    out: 'The whole answer a model would write: the text itself, or for a link the markdown link with its address.',
    payload: 'Links only: the text after #d= or #c=, which is what research/FINDINGS.md counted.',
    'in.rules': 'The instructions the site or pipeline adds to its prompt to get this form, codebook included.',
    'in.list': 'Forms that refer to rows the site already has: the list of companies the site must send first.',
    'in.numbering': 'The part of that list that exists only for this form: the row numbers.',
    roundTrip: 'in.rules + in.list + out.',
    roundTripListSentAnyway: 'in.rules + in.numbering + out: the round trip when the site was sending its list of companies whatever the form.',
    tool: 'The JSON forms can also be asked for with a tool definition in place of the written rules; its size is under toolDefinition.',
  },
  toolDefinition: size(JSON.stringify(F.SAVE_ROWS_TOOL)),
  sizes,
  notKept: measureDropped(rows60),
  ordinaryPunctuationAt60: ordinary,
  breakEven: { basis: 'o200k round trip (rules + list + out). fixed and perRow are a straight line through the 10-row and 60-row tables. rowsToMeet is the row count at which the form costs the same as the baseline; null means it never catches up, 0 means it is cheaper from the first row.', perForm: breakEven },
  bench: { write, read, measuredOnly: { csvWithCodebook: { table: csvCoded, note: 'The table of read-code-60 as CSV: place and title as letters, phone as digits. No model test uses it.' } } },
  prices,
  dollarsPer1000Rows: {
    basis: `o200k proxy tokens times the list prices under "prices". 1,000 rows carried ${CALL} to a call (${calls.toFixed(2)} calls), so the rules and the list are paid for in every call.`,
    perForm: perThousand,
    oneCallOf1000Rows: oneCall,
    readSide: { basis: 'Tokens in for the table alone, in each read form, 60 rows to a prompt, scaled to 1,000 rows. Output is a few lines and is left out.', perForm: readDollars },
  },
  pictures: { note: 'A drawing code is a drawing, not a photo. See FINDINGS F23 and F24 for how far a hand-written code falls short.', prompt: drawPrompt, codes, generated: prices.images.map((g) => ({ ...g, fourImages: +(g.perImage * 4).toFixed(4) })) },
};
mkdirSync(new URL('results/', HERE), { recursive: true });
writeFileSync(new URL('results/spend.json', HERE), `${JSON.stringify(result, null, 1)}\n`);

// ---------------------------------------------------------------- print

const pad = (v, w) => String(v).padStart(w);
const num = (v) => v.toLocaleString('en-US');
for (const n of SIZES) {
  console.log(`\n${n} rows x 10 columns (seed ${TABLE.seed}, level ${TABLE.trick}). Tokens are o200k and legacy-Claude PROXIES, not the current Claude tokenizer.`);
  console.log(`${'#'.padEnd(4)} ${'form'.padEnd(68)} ${pad('chars', 8)} ${pad('out', 7)} ${pad('legacy', 7)} ${pad('rules', 6)} ${pad('list', 6)} ${pad('round', 7)} ${pad('out/JSON', 8)} ${pad('out/plain', 9)} ${pad('rt/JSON', 7)}`);
  for (const f of sizes[n].forms) {
    console.log(`${f.n.padEnd(4)} ${f.label.padEnd(68)} ${pad(num(f.out.chars), 8)} ${pad(num(f.out.o200k), 7)} ${pad(num(f.out.legacy), 7)} ${pad(num(f.in.rules.o200k), 6)} ${pad(f.in.list ? num(f.in.list.o200k) : '-', 6)} ${pad(num(f.roundTrip.o200k), 7)} ${pad(f.vs.jsonMinOut.o200k.toFixed(2), 8)} ${pad(f.vs.plainOut.o200k.toFixed(2), 9)} ${pad(f.vs.jsonMinRoundTrip.o200k.toFixed(2), 7)}`);
  }
}
console.log('\nout: the whole answer, o200k. legacy: the same, legacy Claude tokenizer. rules and list: tokens in (o200k). round: rules + list + out. Ratios are o200k, against JSON objects on one line (form 2) and plain lines (form 0).');
console.log('\nMeasured and not kept, one more rule on top of form 9, payload only, 60 rows. Proxy tokens, not the current Claude tokenizer:');
for (const c of result.notKept.candidates) console.log(`  ${c.label.padEnd(62)} ${pad(num(c.payload.o200k), 6)} o200k (${c.vsForm9.o200k.toFixed(2)} of form 9)  ${pad(num(c.payload.legacy), 6)} legacy (${c.vsForm9.legacy.toFixed(2)})`);
console.log(`  form 9 payload: ${num(result.notKept.form9Payload.o200k)} o200k, ${num(result.notKept.form9Payload.legacy)} legacy; with the fewest escapes a prompt allows: ${num(result.notKept.fewestEscapes.form9.o200k)} o200k`);
console.log('\nRound trip as a line (o200k proxy, not the current Claude tokenizer): tokens before the first row, tokens per row, and the rows at which the form meets a baseline:');
for (const f of breakEven) console.log(`  ${f.n.padEnd(4)} ${f.id.padEnd(14)} fixed ${pad(f.fixed, 5)}  per row ${pad(f.perRow.toFixed(1), 6)}   meets JSON pretty at ${pad(f.rowsToMeet['json-pretty'] ?? 'never', 5)}  JSON one line at ${pad(f.rowsToMeet['json-min'] ?? 'never', 5)}  CSV at ${pad(f.rowsToMeet.csv ?? 'never', 5)}`);
console.log('\nModel test prompts (60 rows), tokens in, o200k proxy, not the current Claude tokenizer:');
for (const r of read) console.log(`  ${r.task.padEnd(18)} prompt ${pad(num(r.prompt.o200k), 6)}   table alone ${pad(num(r.table.o200k), 6)}${r.taskFileExists ? '' : '   (task file not generated yet)'}`);
console.log(`  ${'(CSV with the codebook)'.padEnd(18)}                table alone ${pad(num(csvCoded.o200k), 6)}   measured only, no task`);
for (const w of write) console.log(`  ${w.task.padEnd(18)} prompt ${w.prompt ? pad(num(w.prompt.o200k), 6) : '   (task file not generated yet)'}`);
console.log(`\nDollars per 1,000 rows, ${CALL} rows to a call, o200k proxy tokens (not the current Claude tokenizer, nor any vendor's own count) times list price (prices.json, read ${prices.read}):`);
console.log(`${'#'.padEnd(4)} ${'form'.padEnd(16)} ${pad('in', 8)} ${pad('out', 8)}  ${prices.text.map((m) => pad(m.model, 21)).join(' ')}`);
for (const f of perThousand) console.log(`${f.n.padEnd(4)} ${f.id.padEnd(16)} ${pad(num(f.tokensIn), 8)} ${pad(num(f.tokensOut), 8)}  ${prices.text.map((m) => pad(`$${f.dollars[m.model].toFixed(4)}`, 21)).join(' ')}`);
console.log('\nwrote results/spend.json');
