// Copies the reference modules (codec, grants, arrival rule, parts, table reader) into the lab as plain JavaScript, so the pages run
// the exact code the tests cover. Run before deploying: node scripts/build.mjs
// With --check it writes nothing and fails if a built file is out of date.
import { readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

/** The modules the browser gets. A module may import another from this list, as "./name.ts". */
const MODULES = ['codec', 'grant', 'arrival', 'parts', 'table'];

/** The browser's copy of one verifier source file: types stripped, imports pointed at the built files. */
function built(name) {
  const src = readFileSync(new URL(`../../verifier/src/${name}.ts`, import.meta.url), 'utf8');
  let js = stripTypeScriptTypes(src, { mode: 'strip' });
  for (const other of MODULES) js = js.replaceAll(`from './${other}.ts'`, `from './${other}.js'`);
  if (js.includes(".ts'")) throw new Error(`${name}.ts imports a module the lab does not build`);
  return `// GENERATED from verifier/src/${name}.ts by lab/scripts/build.mjs. Do not edit.\n${js}`;
}

const check = process.argv.includes('--check');
let stale = 0;
for (const name of MODULES) {
  const target = new URL(`../public/${name}.js`, import.meta.url);
  const js = built(name);
  if (!check) {
    writeFileSync(target, js);
    console.log(`lab/public/${name}.js written`);
    continue;
  }
  let have = null;
  try {
    have = readFileSync(target, 'utf8');
  } catch {
    // a missing file is a stale one
  }
  if (have !== js) {
    stale++;
    console.error(`lab/public/${name}.js is out of date: run "npm run build" in lab/`);
  }
}
if (check) {
  if (stale > 0) process.exit(1);
  console.log(`lab: ${MODULES.length} built files are up to date`);
}
