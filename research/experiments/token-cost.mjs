// How many tokens does a link payload cost, by encoding?
//
// Counts tokens with POST /v1/messages/count_tokens, which counts and does not
// generate. Output tokens are what a link costs the assistant to write, and a
// Claude model counts its own output with the same tokenizer, so input counts
// stand in for output counts here.
//
// Run: ANTHROPIC_API_KEY=... node token-cost.mjs  (writes results/token-cost.json)
import Anthropic from '@anthropic-ai/sdk';
import { writeFileSync, mkdirSync } from 'node:fs';
import { encodeRows, rowsToText } from '../../lab/public/codec.js';
import { makeTable } from '../../lab/public/lab.js';

const client = new Anthropic();
const MODEL = process.env.MODEL ?? 'claude-opus-5-5';

// The writer rules (ENCODING.md 4.2): only the must-encode set, everything else raw.
const MUST = { '%': '%25', ' ': '%20', '|': '%7C', '\n': '%0A', '&': '%26', '#': '%23', '+': '%2B', '(': '%28', ')': '%29' };
const minimal = (rows) => [...rowsToText(rows).text].map((c) => MUST[c] ?? c).join('');

// Compact candidate: spaces become "_", cells are split by "~", rows by "!".
// Those three are literal-safe in a URL and inside a markdown link, so the
// commonest characters need no %XX at all. A literal "_", "~" or "!" in data is escaped.
const COMPACT = { '%': '%25', _: '%5F', '~': '%7E', '!': '%21', '&': '%26', '#': '%23', '+': '%2B', '(': '%28', ')': '%29', ' ': '_' };
const compact = (rows) => rows.map((r) => r.map((cell) => [...cell.replaceAll('|', '/')].map((c) => COMPACT[c] ?? c).join('')).join('~')).join('!');

// Reference, don't repeat: the site sent the company names in its prompt, so
// the link carries a row number instead of the name, and drops the website the
// site can derive. Only fields the assistant added travel.
const reference = (rows) => compact(rows.map((r, i) => [String(i + 1), ...r.slice(1, 5), ...r.slice(6)]));

const markdownTable = (t) => [t.header.join(' | '), ...t.rows.map((r) => r.join(' | '))].join('\n');
const base64url = (rows) => Buffer.from(rowsToText(rows).text, 'utf8').toString('base64url');

async function tokens(text) {
  const r = await client.messages.countTokens({ model: MODEL, messages: [{ role: 'user', content: text }] });
  return r.input_tokens;
}

const overhead = await tokens('x');
const results = [];
for (const rows of [10, 60]) {
  for (const trick of [1, 2]) {
    const t = makeTable({ seed: 1, rows, cols: 10, trick });
    const variants = {
      'plain table text (no link)': markdownTable(t),
      'canonical percent-encoding (reference encoder)': encodeRows(t.rows),
      'minimal percent-encoding (writer rules)': minimal(t.rows),
      'compact alphabet (_ ~ !)': compact(t.rows),
      'compact + reference by row number': reference(t.rows),
      'base64url (for comparison)': base64url(t.rows),
    };
    for (const [name, text] of Object.entries(variants)) {
      const n = (await tokens(text)) - overhead + 1;
      results.push({ rows, trick, variant: name, chars: text.length, tokens: n, charsPerToken: +(text.length / n).toFixed(2) });
    }
  }
}
mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
writeFileSync(new URL('./results/token-cost.json', import.meta.url), JSON.stringify({ model: MODEL, at: new Date().toISOString(), results }, null, 2));
console.table(results);
