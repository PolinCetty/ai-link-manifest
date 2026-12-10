// What do several pictures in one link cost a model to write, in tokens?
//
// Measures the three sample galleries of the lab's /gallery page (lab/public/gallery-samples.js: four pictures
// each, drawing codes written by hand by Claude in one pass) and the prompt the page makes for a 4-picture
// request. Characters, o200k tokens and legacy Claude tokens, from two public tokenizers used as proxies;
// neither is the current Claude tokenizer. Offline and free. Tokens only: this file holds no prices.
//
// These are flat cartoon drawings made of shapes, not photos.
//
// Run: node gallery-cost.mjs   (prints markdown tables and writes results/gallery-cost.json)
import { mkdirSync, writeFileSync } from 'node:fs';
import { encode as o200k } from 'gpt-tokenizer/encoding/o200k_base';
import { countTokens as legacyClaude } from '@anthropic-ai/tokenizer';
import { buildGalleryLink, encodeText, galleryPrompt, readGalleryLink, summarize } from '../../lab/public/gallery.js';
import { SAMPLES } from '../../lab/public/gallery-samples.js';

const BASE = 'https://ai-link-lab.vercel.app/gallery';
const size = (s) => ({ chars: s.length, o200k: o200k(s).length, legacyClaude: legacyClaude(s) });
const mean = (rows, key) => +(rows.reduce((sum, r) => sum + r[key], 0) / rows.length).toFixed(1);
const spread = (rows) => Object.fromEntries(['chars', 'o200k', 'legacyClaude'].map((key) => [key, { mean: mean(rows, key), min: Math.min(...rows.map((r) => r[key])), max: Math.max(...rows.map((r) => r[key])) }]));

const galleries = SAMPLES.map((sample) => {
  const link = buildGalleryLink(BASE, sample);
  const read = summarize(readGalleryLink(link));
  if (!read.complete || read.readable !== sample.pictures.length || read.problems.length > 0 || read.badShapes.some((n) => n > 0)) throw new Error(`${sample.id} does not read back clean`);
  const pictures = sample.pictures.map((picture, i) => ({
    k: i + 1,
    caption: picture.caption,
    shapes: read.shapes[i],
    // The drawing code alone, and the picture as it sits in the link: "&c1=CAPTION&g1=CODE".
    code: size(picture.code),
    inLink: size(`&c${i + 1}=${encodeText(picture.caption)}&g${i + 1}=${picture.code}`),
  }));
  // What the prompt asks for: the link as a markdown link, then once more in a code block.
  const answer = `[Open the pictures](${link})\n\n\`\`\`\n${link}\n\`\`\``;
  return { id: sample.id, situation: sample.situation, pictures, shapes: read.shapes, link: size(link), answerWithBothCopies: size(answer) };
});

const allPictures = galleries.flatMap((g) => g.pictures);
const first = SAMPLES[0];
const prompts = {
  situationOnly4: size(galleryPrompt(BASE, { situation: first.situation, count: 4 })),
  partyRound4: size(galleryPrompt(BASE, { situation: first.situation, twists: first.pictures.map((p) => p.caption) })),
};
const summary = {
  pictures: allPictures.length,
  shapesPerPicture: { mean: +(allPictures.reduce((s, p) => s + p.shapes, 0) / allPictures.length).toFixed(1), min: Math.min(...allPictures.map((p) => p.shapes)), max: Math.max(...allPictures.map((p) => p.shapes)) },
  drawingCode: spread(allPictures.map((p) => p.code)),
  pictureInLink: spread(allPictures.map((p) => p.inLink)),
  link4Pictures: spread(galleries.map((g) => g.link)),
  answerWithBothCopies: spread(galleries.map((g) => g.answerWithBothCopies)),
};

console.log('| Gallery | Picture | Shapes | Code chars | o200k | Legacy Claude | In link chars | o200k | Legacy Claude |');
console.log('|---|---|---|---|---|---|---|---|---|');
for (const g of galleries) for (const p of g.pictures) console.log(`| ${g.id} | ${p.k} | ${p.shapes} | ${p.code.chars} | ${p.code.o200k} | ${p.code.legacyClaude} | ${p.inLink.chars} | ${p.inLink.o200k} | ${p.inLink.legacyClaude} |`);
console.log('\n| 4-picture link | Chars | o200k | Legacy Claude | Answer with both copies: chars | o200k | Legacy Claude |');
console.log('|---|---|---|---|---|---|---|');
for (const g of galleries) console.log(`| ${g.id} | ${g.link.chars} | ${g.link.o200k} | ${g.link.legacyClaude} | ${g.answerWithBothCopies.chars} | ${g.answerWithBothCopies.o200k} | ${g.answerWithBothCopies.legacyClaude} |`);
console.log('\n| Mean | Chars | o200k | Legacy Claude |');
console.log('|---|---|---|---|');
for (const [name, s] of [['One drawing code', summary.drawingCode], ['One picture in the link (caption and code)', summary.pictureInLink], ['One 4-picture link', summary.link4Pictures], ['The answer as asked (the link twice)', summary.answerWithBothCopies]]) console.log(`| ${name} | ${s.chars.mean} | ${s.o200k.mean} | ${s.legacyClaude.mean} |`);
console.log('\n| Prompt (input) | Chars | o200k | Legacy Claude |');
console.log('|---|---|---|---|');
console.log(`| Situation only, 4 pictures | ${prompts.situationOnly4.chars} | ${prompts.situationOnly4.o200k} | ${prompts.situationOnly4.legacyClaude} |`);
console.log(`| Party round, 4 twists | ${prompts.partyRound4.chars} | ${prompts.partyRound4.o200k} | ${prompts.partyRound4.legacyClaude} |`);

mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
writeFileSync(new URL('./results/gallery-cost.json', import.meta.url), `${JSON.stringify({
  at: new Date().toISOString(),
  what: 'Three sample galleries of four pictures each, as one link to the lab /gallery page, and the prompt the page makes. Flat cartoon drawings made of shapes, not photos.',
  howWritten: 'Every drawing code was written by hand by Claude (Mythos 5.2) in Claude Code, in one pass, with no script computing a shape and before any render was looked at. Source: lab/public/gallery-samples.js.',
  tokenizers: 'o200k (gpt-tokenizer) and the legacy Claude tokenizer (@anthropic-ai/tokenizer), both used as proxies. Neither is the current Claude tokenizer. Counts only, no prices.',
  base: BASE,
  summary,
  prompts,
  galleries,
}, null, 2)}\n`);
console.log('\nresults/gallery-cost.json written');
