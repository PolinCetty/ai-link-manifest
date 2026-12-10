// Turns every answer in out/ into pictures to look at.
//
// For out/<task>.<model>.<trial>.md it finds the link with the page's own finder, reads it with the page's
// own reader, and writes into out/img/:
//   <task>.<model>.<trial>.<k>.svg       picture k, as the lab's /gallery page draws it
//   <task>.<model>.<trial>.sheet.svg     a contact sheet: the situation, then every picture with its caption
// and the same files as .png, made by Google Chrome running headless (nothing is installed, no window opens).
// These are flat cartoon drawings made of shapes, not photos. It runs no model and makes no request.
//
//   node render.mjs                     render out/
//   node render.mjs --out <folder>      render answers in another folder (images go in <folder>/img)
//   node render.mjs --no-png            SVG only
//   node render.mjs --chrome <path>     another Chrome or Chromium binary
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findGalleryLink, pictureSvg, sheetSvg } from '../../../lab/public/gallery.js';
import { ORIGIN, listAnswers } from './tasks.mjs';

const arg = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at > 0 && process.argv[at + 1] ? resolve(process.argv[at + 1]) : fallback;
};
const outDir = arg('--out', fileURLToPath(new URL('./out/', import.meta.url)));
const imgDir = join(outDir, 'img');
const chrome = arg('--chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
const wantPng = !process.argv.includes('--no-png');
const PICTURE = 600;

/**
 * One PNG from one SVG file. Chrome runs headless with its own throwaway profile. --use-mock-keychain is
 * required on macOS: without it Chrome asks the login keychain for its "Safe Storage" key and a password
 * prompt appears on screen.
 */
function png(svgFile, pngFile, width, height, scale, profile) {
  return new Promise((done) => {
    const child = spawn(chrome, [
      '--headless=new', '--use-mock-keychain', '--password-store=basic', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--disable-background-networking', '--disable-sync', '--disable-gpu', '--hide-scrollbars',
      `--user-data-dir=${profile}`, `--window-size=${width},${height}`, `--force-device-scale-factor=${scale}`,
      `--screenshot=${pngFile}`, pathToFileURL(svgFile).href,
    ], { stdio: 'ignore' });
    const timer = setTimeout(() => child.kill('SIGKILL'), 30000);
    child.on('error', () => { clearTimeout(timer); done(false); });
    child.on('exit', () => { clearTimeout(timer); done(existsSync(pngFile)); });
  });
}

const { answers, skipped } = listAnswers(outDir);
if (answers.length === 0) {
  console.log(`No answers in ${outDir} yet. Name them <task>.<model>.<trial>.md (see README.md).`);
  process.exit(0);
}
mkdirSync(imgDir, { recursive: true });

const jobs = [];
for (const answer of answers) {
  const found = findGalleryLink(answer.text, ORIGIN);
  if (!found) {
    console.log(`${answer.file}: no link found, nothing to draw`);
    continue;
  }
  const gallery = found.gallery;
  let drawn = 0;
  for (const picture of gallery.pictures) {
    if (picture.status !== 'ok') continue;
    try {
      const file = join(imgDir, `${answer.stem}.${picture.k}.svg`);
      writeFileSync(file, pictureSvg(picture, PICTURE));
      jobs.push({ svg: file, width: PICTURE, height: PICTURE, scale: 1 });
      drawn++;
    } catch {
      // one picture is lost, not the run
    }
  }
  const sheet = sheetSvg(gallery, { label: `${answer.task.id}, ${answer.model}, trial ${answer.trial}` });
  const size = /width="(\d+)" height="(\d+)"/.exec(sheet);
  const sheetFile = join(imgDir, `${answer.stem}.sheet.svg`);
  writeFileSync(sheetFile, sheet);
  jobs.push({ svg: sheetFile, width: Number(size[1]), height: Number(size[2]), scale: 2 });
  console.log(`${answer.file}: ${drawn} of ${gallery.pictures.length} pictures drawn, count marker ${gallery.marker}`);
}
if (skipped.length > 0) console.log(`Skipped: ${skipped.join(', ')}`);

let made = 0;
if (wantPng && !existsSync(chrome)) console.log(`No PNG files: ${chrome} is not there. Pass --chrome <path>, or open the SVG files as they are.`);
else if (wantPng) {
  // A few Chromes at a time, each with its own profile folder, removed at the end.
  const queue = [...jobs];
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
    const profile = mkdtempSync(join(tmpdir(), 'gallery-bench-chrome-'));
    try {
      for (let job = queue.shift(); job; job = queue.shift()) {
        if (await png(job.svg, job.svg.replace(/\.svg$/, '.png'), job.width, job.height, job.scale, profile)) made++;
        else console.log(`no PNG for ${job.svg}`);
      }
    } finally {
      rmSync(profile, { recursive: true, force: true });
    }
  }));
}
console.log(`${jobs.length} SVG file${jobs.length === 1 ? '' : 's'}${wantPng ? ` and ${made} PNG file${made === 1 ? '' : 's'}` : ''} in ${imgDir}`);
