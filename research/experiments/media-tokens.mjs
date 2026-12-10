// What does a picture or a sound cost a model to write, in tokens?
//
// Counts the codes in the given folders (one code per .txt file) with two public tokenizers used as proxies
// (o200k and Anthropic's legacy Claude tokenizer; neither is the current Claude tokenizer). Offline, free.
// For grid codes it also splits the cost into palette and cell data.
//
// Run: node media-tokens.mjs <folder> [<folder> ...]   (prints a markdown table and writes results/media-tokens.json)
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { encode as o200k } from 'gpt-tokenizer/encoding/o200k_base';
import { countTokens as legacyClaude } from '@anthropic-ai/tokenizer';

const count = (s) => ({ o200k: o200k(s).length, legacy: legacyClaude(s) });
const GRID = /^m(?:~[1-9])?,(\d+),(\d+),([0-9a-fA-F.]+),([0-9a-zA-Z]+)$/;

// Built-in samples: the music example from the /play prompt.
const samples = { 'music-example (play.js prompt)': '120;t6:c4-1,e4-1,g4-2;s3:c3_g3-4;d5:k-1,h-1,n-1,h-1' };

const rows = [];
const add = (name, code) => {
  const t = count(code);
  const row = { name, chars: code.length, ...t, charsPerToken: +(code.length / t.o200k).toFixed(2) };
  const g = GRID.exec(code.split(';')[0]);
  if (g) {
    row.cells = Number(g[1]) * Number(g[2]);
    row.paletteTokens = o200k(g[3]).length;
    row.cellTokens = o200k(g[4]).length;
    row.cellsPerToken = +(row.cells / row.cellTokens).toFixed(2);
  }
  rows.push(row);
};
for (const [name, code] of Object.entries(samples)) add(name, code);
for (const dir of process.argv.slice(2)) {
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.txt')).sort()) {
    add(basename(f, '.txt'), readFileSync(join(dir, f), 'utf8').trim());
  }
}
console.log('| Code | Chars | Tokens o200k | Tokens legacy | Chars/token | Cells | Cells/token |');
console.log('|---|---|---|---|---|---|---|');
for (const r of rows) console.log(`| ${r.name} | ${r.chars} | ${r.o200k} | ${r.legacy} | ${r.charsPerToken} | ${r.cells ?? ''} | ${r.cellsPerToken ?? ''} |`);
mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
writeFileSync(new URL('./results/media-tokens.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), rows }, null, 2));
