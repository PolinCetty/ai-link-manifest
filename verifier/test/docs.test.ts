/** Keeps the docs in step with the code, and with the repo's writing rules. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { REASON_CODES } from '../src/reasons.ts';
import { REPO_ROOT, readRepoText } from './support/files.ts';

test('verifier/README.md lists every reason code', () => {
  const readme = readRepoText('verifier/README.md');
  assert.deepEqual(REASON_CODES.filter((code) => !readme.includes(`\`${code}\``)), []);
});

/** Text files in the repo, skipping .git and node_modules. */
function textFiles(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === '.git' || name === 'node_modules') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...textFiles(path));
    else if (/\.(md|json|ts|yml)$/.test(name)) found.push(relative(REPO_ROOT, path));
  }
  return found;
}

test('no em dashes in the repo (CLAUDE.md: none in prose Colin will publish)', () => {
  const files = textFiles(REPO_ROOT);
  assert.ok(files.length > 0);
  assert.deepEqual(files.filter((file) => readRepoText(file).includes('\u2014')), []);
});
