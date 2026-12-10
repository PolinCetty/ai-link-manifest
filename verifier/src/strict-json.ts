/**
 * Strict JSON for signed files.
 *
 * JSON.parse keeps the last of two members with the same name and says nothing.
 * Other parsers keep the first, and some keep both. A signature over the parsed
 * value then covers what this parser saw, not what the next one will see: anyone
 * who can alter the file in transit or in a cache can add a second "origin" or
 * "effect" in front of the signed one, the signature still checks out here, and a
 * first-wins reader downstream acts on the unsigned value.
 *
 * RFC 8785 (the canonical form the signature is over) takes I-JSON as input, and
 * I-JSON (RFC 7493) forbids duplicate names. This module enforces that on the
 * text, before anything is verified.
 */

/** Largest manifest or key set text read, in UTF-16 code units. A real one is a few kilobytes. */
export const MAX_SIGNED_TEXT_CHARS = 1_048_576;
/** Deepest nesting read. A manifest nests six deep; code that walks the value should never meet thousands. */
export const MAX_SIGNED_JSON_DEPTH = 32;

export type StrictJson =
  | { ok: true; value: unknown }
  | { ok: false; problem: 'too_large' | 'not_json' | 'duplicate_member'; member?: string };

/**
 * Parses JSON text, refusing text that is too large or too deeply nested, is not
 * JSON, or has an object with the same member name twice. Names are compared after unescaping,
 * so "a" and "a" are the same name.
 */
export function parseStrictJson(text: unknown): StrictJson {
  if (typeof text !== 'string') return { ok: false, problem: 'not_json' };
  if (text.length > MAX_SIGNED_TEXT_CHARS) return { ok: false, problem: 'too_large' };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // Not JSON, or nested so deep the parser gave up.
    return { ok: false, problem: 'not_json' };
  }
  const scan = scanMembers(text);
  if (scan.tooDeep) return { ok: false, problem: 'too_large' };
  return scan.duplicate === null ? { ok: true, value } : { ok: false, problem: 'duplicate_member', member: scan.duplicate };
}

/**
 * The first repeated member name in text that JSON.parse has already accepted, and
 * whether it nests past the cap. It relies on the text being valid JSON: outside
 * strings, only the six structural characters matter.
 */
function scanMembers(text: string): { duplicate: string | null; tooDeep: boolean } {
  // One entry per open container: the names seen so far for an object, null for an array.
  const open: Array<Set<string> | null> = [];
  let nameNext = false;
  let i = 0;
  while (i < text.length) {
    const ch = text.charCodeAt(i);
    if (ch === 0x22 /* " */) {
      let j = i + 1;
      while (text.charCodeAt(j) !== 0x22) j += text.charCodeAt(j) === 0x5c /* \ */ ? 2 : 1;
      if (nameNext) {
        const name = JSON.parse(text.slice(i, j + 1)) as string;
        const seen = open[open.length - 1];
        if (seen instanceof Set) {
          if (seen.has(name)) return { duplicate: name, tooDeep: false };
          seen.add(name);
        }
        nameNext = false;
      }
      i = j + 1;
      continue;
    }
    if (ch === 0x7b /* { */ || ch === 0x5b /* [ */) {
      if (open.length === MAX_SIGNED_JSON_DEPTH) return { duplicate: null, tooDeep: true };
      open.push(ch === 0x7b ? new Set() : null);
      nameNext = ch === 0x7b;
    } else if (ch === 0x7d /* } */ || ch === 0x5d /* ] */) {
      open.pop();
      nameNext = false;
    } else if (ch === 0x2c /* , */) {
      nameNext = open[open.length - 1] instanceof Set;
    }
    i += 1;
  }
  return { duplicate: null, tooDeep: false };
}
