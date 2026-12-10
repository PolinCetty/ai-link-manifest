/**
 * JSON Canonicalization Scheme, RFC 8785, for the values JSON.parse returns:
 * null, booleans, finite numbers, strings, arrays and plain objects. Anything
 * else throws a TypeError. So does a string that is not well-formed Unicode
 * (a lone surrogate), which RFC 8785 section 3.2.2.2 says must end
 * canonicalization with an error.
 *
 * JSON.stringify already writes numbers (the ECMAScript Number-to-string rule)
 * and well-formed strings exactly as RFC 8785 requires, so this uses it for those
 * two leaf types. Object members are sorted by their UTF-16 code units
 * (section 3.2.3), which is what the default Array.prototype.sort comparison does.
 *
 * A value nested more than MAX_DEPTH arrays and objects deep also throws a
 * TypeError. RFC 8785 sets no limit, but this walk is recursive, and without
 * one a deeply nested value ended in a RangeError from the engine's stack
 * instead of the error documented above. A manifest is about six levels deep.
 */
import { isPlainObject } from './util.ts';

export const MAX_DEPTH = 128;

export function canonicalize(value: unknown): string {
  return serialize(value, '', 0);
}

function serialize(value: unknown, at: string, depth: number): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError(`JCS: ${where(at)} is ${value}, which has no JSON form`);
      return JSON.stringify(value);
    case 'string':
      if (!value.isWellFormed()) throw new TypeError(`JCS: ${where(at)} is not well-formed Unicode`);
      return JSON.stringify(value);
    case 'object': {
      if (depth >= MAX_DEPTH) throw new TypeError(`JCS: the value is nested more than ${MAX_DEPTH} levels deep`);
      if (Array.isArray(value)) {
        const items: string[] = [];
        for (let i = 0; i < value.length; i++) items.push(serialize(value[i], `${at}/${i}`, depth + 1));
        return `[${items.join(',')}]`;
      }
      if (!isPlainObject(value)) throw new TypeError(`JCS: ${where(at)} is not a plain object`);
      const members: string[] = [];
      for (const name of Object.keys(value).sort()) {
        if (!name.isWellFormed()) throw new TypeError(`JCS: a member name at ${where(at)} is not well-formed Unicode`);
        members.push(`${JSON.stringify(name)}:${serialize(value[name], `${at}/${name}`, depth + 1)}`);
      }
      return `{${members.join(',')}}`;
    }
    default:
      throw new TypeError(`JCS: ${where(at)} is ${typeof value}, which has no JSON form`);
  }
}

function where(at: string): string {
  return at === '' ? 'the value' : `the value at ${at}`;
}
