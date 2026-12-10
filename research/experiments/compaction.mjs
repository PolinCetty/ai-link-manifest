// Compaction study, offline. How small can a link payload get, measured in
// characters AND in tokens, and which tricks help tokens versus only characters?
//
// Token counts here are PROXIES: o200k (an open tokenizer used by other vendors'
// models) and the legacy Claude tokenizer Anthropic published for older models.
// Neither is the tokenizer of current Claude models. They show direction and
// rough size, not exact cost. Exact counts need token-cost.mjs (count_tokens).
import { encode as o200k } from 'gpt-tokenizer/encoding/o200k_base';
import { countTokens as legacyClaude } from '@anthropic-ai/tokenizer';
import { encodeRows, encodeCompactRows, rowsToText } from '../../lab/public/codec.js';
import { makeTable } from '../../lab/public/lab.js';

const trick = Number(process.argv[2] ?? 1);
const t = makeTable({ seed: 1, rows: 60, cols: 10, trick });
const rows = t.rows;

// What the site already knows when it asked: the company names it sent, so the
// row number stands in for column 0, and website/email derive from the name.
const NEW_COLS = [1, 2, 3, 6, 7, 8, 9]; // city, state, phone, contact, title, fleet, notes

// Closed vocabularies the site can publish as a codebook in its prompt.
const CITY = [...new Set(rows.map((r) => `${r[1]}, ${r[2]}`))];
const TITLE = [...new Set(rows.map((r) => r[7]))];
const codeOf = (list, v) => String.fromCharCode(97 + list.indexOf(v)); // a, b, c...

const variants = {
  'plain text (not a link)': rowsToText(rows).text,
  'percent (#d=)': encodeRows(rows),
  'compact (#c=)': encodeCompactRows(rows),
  'compact, references': encodeCompactRows(rows.map((r, i) => [String(i + 1), ...NEW_COLS.map((c) => r[c])])),
  'compact, references + codebook': encodeCompactRows(
    rows.map((r, i) => [String(i + 1), codeOf(CITY, `${r[1]}, ${r[2]}`), r[3].replace(/\D/g, ''), r[6], codeOf(TITLE, r[7]), r[8], r[9]]),
  ),
  'compact, references + codebook + ditto': (() => {
    // "^" means "same as the row above"; helps only when neighbours repeat.
    let prev = [];
    const out = rows.map((r, i) => {
      const cur = [String(i + 1), codeOf(CITY, `${r[1]}, ${r[2]}`), r[3].replace(/\D/g, ''), r[6], codeOf(TITLE, r[7]), r[8], r[9]];
      const d = cur.map((v, k) => (k > 0 && v === prev[k] ? '^' : v));
      prev = cur;
      return d;
    });
    return encodeCompactRows(out);
  })(),
  'abbreviated words (first 3 letters)': encodeCompactRows(rows.map((r) => r.map((c) => c.replace(/[A-Za-z]{4,}/g, (w) => w.slice(0, 3))))),
  'base64url of plain text': Buffer.from(rowsToText(rows).text).toString('base64url'),
};

const base = o200k(variants['plain text (not a link)']).length;
const table = Object.entries(variants).map(([name, s]) => {
  const tok = o200k(s).length;
  return {
    variant: name,
    chars: s.length,
    escapes: (s.match(/%[0-9A-F]{2}/gi) || []).length,
    'tokens o200k': tok,
    'tokens legacy-claude': legacyClaude(s),
    'chars/token': +(s.length / tok).toFixed(2),
    'vs plain tokens': +(tok / base).toFixed(2),
  };
});
console.log(`60 rows x 10 columns, character level ${trick}; codebook sizes: ${CITY.length} cities, ${TITLE.length} titles`);
console.table(table);
