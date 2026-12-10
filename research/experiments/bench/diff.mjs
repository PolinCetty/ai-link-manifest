// Prints the cells an answer got wrong: node diff.mjs <task> <model> <trial>
import { readFileSync } from 'node:fs';
import { decodeFragment, extractLinks } from '../../../verifier/src/codec.ts';
import { readPart } from '../../../verifier/src/parts.ts';
const [task, model, trial] = process.argv.slice(2);
const exp = JSON.parse(readFileSync(new URL(`expected/${task}.json`, import.meta.url), 'utf8'));
const text = readFileSync(new URL(`out/${task}.${model}.${trial}.md`, import.meta.url), 'utf8');
// An answer may hold one link or several parts; parts are read in the order of their markers.
const links = extractLinks(text, 'https://lab.example').map(({ url }) => {
  const part = readPart(url.slice(url.indexOf('#')));
  return { index: part.part?.index ?? 1, read: decodeFragment(part.fragment, { columns: exp.rows[0].length }) };
});
links.sort((a, b) => a.index - b.index);
const dec = exp.kind === 'parts'
  ? { rows: links.flatMap((l) => l.read.rows), repairs: links.flatMap((l) => l.read.repairs), problems: links.flatMap((l) => l.read.problems) }
  : (links[0]?.read ?? { rows: [], repairs: [], problems: [] });
const norm = (s) => (s ?? '').replaceAll('|', '/').trim();
let wrong = 0;
exp.rows.forEach((r, i) =>
  r.forEach((c, j) => {
    const g = (dec.rows[i] ?? [])[j];
    if (norm(g) !== norm(c)) {
      wrong += 1;
      if (wrong <= Number(process.env.MAX ?? 12)) console.log(`row ${i + 1} col ${j + 1} ${JSON.stringify(c)} => ${JSON.stringify(g)}`);
    }
  }),
);
console.log(`${task}.${model}.${trial}: ${wrong} wrong, ${dec.rows.length} rows decoded, repairs ${JSON.stringify(dec.repairs ?? [])}, problems ${JSON.stringify((dec.problems ?? []).slice(0, 4))}`);
