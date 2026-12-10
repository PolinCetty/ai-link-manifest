// Scores the gallery benchmark: every answer in out/<task>.<model>.<trial>.md.
//
// The link is found with the page's own finder and read with the page's own reader (lab/public/gallery.js),
// so an answer scores here exactly as it would draw on the lab's /gallery page. Token counts come from two
// public tokenizers used as proxies (o200k and the legacy Claude tokenizer; neither is the current Claude
// tokenizer). Counts only: this file holds no prices. It runs no model and makes no request.
//
//   node score.mjs                      score out/ and write ../results/gallery-bench.json
//   node score.mjs --out <folder>       score answers in another folder
//   node score.mjs --json <file>        write the results somewhere else
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encode as o200k } from 'gpt-tokenizer/encoding/o200k_base';
import { countTokens as legacyClaude } from '@anthropic-ai/tokenizer';
import { MAX_CAPTION, SHAPES_ASKED, findGalleryLink, plainText, summarize } from '../../../lab/public/gallery.js';
import { MODELS, ORIGIN, TASKS, listAnswers, picturesAsked } from './tasks.mjs';

const arg = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at > 0 && process.argv[at + 1] ? resolve(process.argv[at + 1]) : fallback;
};
const outDir = arg('--out', fileURLToPath(new URL('./out/', import.meta.url)));
const jsonFile = arg('--json', fileURLToPath(new URL('../results/gallery-bench.json', import.meta.url)));

const tokens = (s) => ({ o200k: o200k(s).length, legacyClaude: legacyClaude(s) });
/** Text compared loosely: case, punctuation and spacing do not count. */
const loose = (s) => plainText(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const cut = (s, max) => Array.from(s).slice(0, max).join('');

function scoreAnswer({ file, task, model, trial, text }) {
  const asked = picturesAsked(task);
  const row = { file, task: task.id, mode: task.mode, model, trial, picturesAsked: asked, linkFound: false, answerChars: text.length, answerTokens: tokens(text) };
  const found = findGalleryLink(text, ORIGIN);
  if (!found) return { ...row, pass: false };
  const gallery = found.gallery;
  const s = summarize(gallery);
  const link = found.link ?? `#${found.fragment}`;
  const captions = gallery.pictures.map((p) => p.caption);
  Object.assign(row, {
    linkFound: true,
    // "link": a link to the lab's own address. "fragment": only the part after "#" matched (another host, or no host).
    foundAs: found.how,
    // The prompt asks for the link twice. copies is how many were found; copiesAgree says whether they are the same text.
    copies: found.copies,
    copiesAgree: found.copies >= 2 && found.distinct === 1,
    picturesArrived: s.arrived,
    picturesParsed: s.readable,
    pictureStatus: s.status,
    shapesPerPicture: s.shapes,
    unreadableShapesPerPicture: s.badShapes,
    picturesWithShapesAsAsked: s.shapes.filter((n) => n >= SHAPES_ASKED[0] && n <= SHAPES_ASKED[1]).length,
    countMarker: s.marker,
    countDeclared: s.declared,
    problems: s.problems,
    pictureProblems: s.pictureProblems,
    repairs: s.repairs,
    captionLengths: s.captionLengths,
    captionsOverLimit: s.captionLengths.filter((n) => n > MAX_CAPTION).length,
    situationEchoed: loose(gallery.situation) === loose(task.situation),
    linkChars: link.length,
    linkTokens: tokens(link),
  });
  // A party round: is each caption its twist (the start of it, where the twist is longer than a caption may be)?
  if (task.mode === 'party') {
    row.captionsAreTwists = task.twists.map((twist, i) => {
      const caption = loose(captions[i] ?? '');
      return caption !== '' && (caption === loose(twist) || caption === loose(cut(plainText(twist), MAX_CAPTION)) || (Array.from(plainText(twist)).length > MAX_CAPTION && loose(twist).startsWith(caption.replace(/\s*\.+$/, ''))));
    });
  }
  // The whole of what was asked: a link, its count right, and every picture readable.
  row.pass = s.marker === 'right' && s.arrived === asked && s.readable === asked;
  return row;
}

const { answers, skipped } = listAnswers(outDir);
const rows = answers.map(scoreAnswer);

const tally = (list) => {
  const withLink = list.filter((r) => r.linkFound);
  const shapes = withLink.flatMap((r) => r.shapesPerPicture.filter((n) => n > 0));
  const avg = (values) => (values.length ? +(values.reduce((a, b) => a + b, 0) / values.length).toFixed(1) : null);
  return {
    answers: list.length,
    linkFound: withLink.length,
    pass: list.filter((r) => r.pass).length,
    countMarkerRight: withLink.filter((r) => r.countMarker === 'right').length,
    picturesAsked: list.reduce((a, r) => a + r.picturesAsked, 0),
    picturesParsed: withLink.reduce((a, r) => a + r.picturesParsed, 0),
    unreadableShapes: withLink.reduce((a, r) => a + r.unreadableShapesPerPicture.reduce((x, y) => x + y, 0), 0),
    meanShapesPerPicture: avg(shapes),
    meanLinkChars: avg(withLink.map((r) => r.linkChars)),
    meanAnswerTokens: { o200k: avg(list.map((r) => r.answerTokens.o200k)), legacyClaude: avg(list.map((r) => r.answerTokens.legacyClaude)) },
  };
};
const byModel = Object.fromEntries(MODELS.filter((m) => rows.some((r) => r.model === m)).map((m) => [m, tally(rows.filter((r) => r.model === m))]));
const byTask = Object.fromEntries(TASKS.filter((t) => rows.some((r) => r.task === t.id)).map((t) => [t.id, tally(rows.filter((r) => r.task === t.id))]));

if (rows.length === 0) console.log(`No answers in ${outDir} yet. Name them <task>.<model>.<trial>.md (see README.md).`);
else {
  console.log('| Answer | Link | Pictures parsed | Shapes per picture | Unreadable shapes | Count marker | Problems | Link chars | Answer tokens o200k | legacy Claude |');
  console.log('|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    if (!r.linkFound) console.log(`| ${r.file} | not found | 0 of ${r.picturesAsked} | | | | | | ${r.answerTokens.o200k} | ${r.answerTokens.legacyClaude} |`);
    else console.log(`| ${r.file} | ${r.foundAs}${r.copies > 1 ? ` x${r.copies}${r.copiesAgree ? '' : ' (differ)'}` : ''} | ${r.picturesParsed} of ${r.picturesAsked} | ${r.shapesPerPicture.join(', ')} | ${r.unreadableShapesPerPicture.reduce((a, b) => a + b, 0)} | ${r.countMarker} | ${[...r.problems, ...r.pictureProblems.flat()].join(' ') || 'none'} | ${r.linkChars} | ${r.answerTokens.o200k} | ${r.answerTokens.legacyClaude} |`);
  }
  console.log('\n| Model | Answers | Link found | Whole and readable | Count marker right | Pictures parsed | Mean shapes | Mean answer tokens o200k | legacy Claude |');
  console.log('|---|---|---|---|---|---|---|---|---|');
  for (const [model, t] of Object.entries(byModel)) console.log(`| ${model} | ${t.answers} | ${t.linkFound} | ${t.pass} | ${t.countMarkerRight} | ${t.picturesParsed} of ${t.picturesAsked} | ${t.meanShapesPerPicture ?? ''} | ${t.meanAnswerTokens.o200k ?? ''} | ${t.meanAnswerTokens.legacyClaude ?? ''} |`);
}
if (skipped.length > 0) console.log(`\nSkipped (not named <task>.<model>.<trial>.md, or an unknown task or model): ${skipped.join(', ')}`);

mkdirSync(dirname(jsonFile), { recursive: true });
writeFileSync(jsonFile, `${JSON.stringify({
  at: new Date().toISOString(),
  what: 'Answers to the gallery tasks, read by the lab /gallery page reader. Flat cartoon drawings made of shapes, not photos. Whether a picture looks like its caption is not scored here: look at the images render.mjs makes.',
  tokenizers: 'o200k (gpt-tokenizer) and the legacy Claude tokenizer (@anthropic-ai/tokenizer), both used as proxies. Neither is the current Claude tokenizer. Counts only, no prices.',
  origin: ORIGIN,
  tasks: TASKS.map((t) => ({ id: t.id, mode: t.mode, picturesAsked: picturesAsked(t) })),
  byModel,
  byTask,
  skipped,
  answers: rows,
}, null, 2)}\n`);
console.log(`\n${rows.length} answer${rows.length === 1 ? '' : 's'} scored; ${jsonFile} written`);
