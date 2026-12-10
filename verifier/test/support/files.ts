import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/** Read a text file by its path from the repo root, such as "test-vectors/must-pass.json". */
export function readRepoText(path: string): string {
  return readFileSync(join(REPO_ROOT, path), 'utf8');
}

/** Read and parse a JSON file by its path from the repo root. */
export function readRepoJson(path: string): unknown {
  return JSON.parse(readRepoText(path));
}

/** A fresh deep copy, for tests that change a fixture. */
export function clone<T>(value: T): T {
  return structuredClone(value);
}
