// Offline stand-in for token-cost.mjs: characters and %XX escapes per encoding.
// No network. Escapes are the expensive part for a model to write: each one is
// three characters that tokenize poorly and must be produced exactly.
import { encodeRows, rowsToText } from '../../lab/public/codec.js';
import { makeTable } from '../../lab/public/lab.js';
const MUST = { '%': '%25', ' ': '%20', '|': '%7C', '\n': '%0A', '&': '%26', '#': '%23', '+': '%2B', '(': '%28', ')': '%29' };
const minimal = (rows) => [...rowsToText(rows).text].map((c) => MUST[c] ?? c).join('');
const COMPACT = { '%': '%25', _: '%5F', '~': '%7E', '!': '%21', '&': '%26', '#': '%23', '+': '%2B', '(': '%28', ')': '%29', ' ': '_' };
const compact = (rows) => rows.map((r) => r.map((cell) => [...cell.replaceAll('|', '/')].map((c) => COMPACT[c] ?? c).join('')).join('~')).join('!');
const reference = (rows) => compact(rows.map((r, i) => [String(i + 1), ...r.slice(1, 5), ...r.slice(6)]));
const out = [];
for (const trick of [1, 2]) {
  const t = makeTable({ seed: 1, rows: 60, cols: 10, trick });
  const plain = rowsToText(t.rows).text;
  for (const [name, s] of Object.entries({ 'plain text (no encoding)': plain, canonical: encodeRows(t.rows), 'minimal (writer rules)': minimal(t.rows), 'compact _ ~ !': compact(t.rows), 'compact + row reference': reference(t.rows), base64url: Buffer.from(plain).toString('base64url') })) {
    const escapes = (s.match(/%[0-9A-F]{2}/gi) || []).length;
    out.push({ trick, variant: name, chars: s.length, escapes, vsPlain: +(s.length / plain.length).toFixed(2) });
  }
}
console.table(out);
