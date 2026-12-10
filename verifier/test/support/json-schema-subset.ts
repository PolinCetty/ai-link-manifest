/**
 * A small JSON Schema 2020-12 evaluator for the keywords schema/ai-links.schema.json
 * uses, so the schema can be tested with no dependencies. It throws on any
 * keyword it does not implement, so a new keyword in the schema cannot be
 * silently ignored. It is not a general validator: only local "#/..." refs,
 * and "format" is not supported at all.
 */
import { isPlainObject } from '../../src/util.ts';

type Schema = boolean | Record<string, unknown>;

const ANNOTATIONS = new Set(['$schema', '$id', '$comment', 'title', 'description', 'examples', 'default', '$defs']);
const ASSERTIONS = new Set([
  '$ref', 'type', 'const', 'enum', 'pattern', 'minLength', 'maxLength', 'minimum', 'maximum',
  'minItems', 'maxItems', 'uniqueItems', 'items', 'properties', 'required', 'additionalProperties',
  'propertyNames', 'minProperties', 'maxProperties', 'anyOf', 'oneOf', 'allOf', 'not',
]);

/** Validation errors for value against the root schema; empty when it is valid. */
export function validate(root: Record<string, unknown>, value: unknown): string[] {
  const errors: string[] = [];
  walk(root, root, value, '', errors);
  return errors;
}

function walk(root: Record<string, unknown>, schema: Schema, value: unknown, at: string, errors: string[]): void {
  if (schema === true) return;
  if (schema === false) {
    errors.push(`${at || '/'}: no value is allowed here`);
    return;
  }
  for (const keyword of Object.keys(schema)) {
    if (!ANNOTATIONS.has(keyword) && !ASSERTIONS.has(keyword)) {
      throw new Error(`json-schema-subset: keyword "${keyword}" is not implemented`);
    }
  }
  const fail = (message: string): void => {
    errors.push(`${at || '/'}: ${message}`);
  };
  const sub = (s: unknown, v: unknown, path: string): string[] => {
    const e: string[] = [];
    walk(root, s as Schema, v, path, e);
    return e;
  };

  if (typeof schema.$ref === 'string') errors.push(...sub(resolve(root, schema.$ref), value, at));

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => hasType(value, String(t)))) {
      fail(`expected ${types.join(' or ')}`);
      return;
    }
  }
  if (Object.hasOwn(schema, 'const') && !deepEqual(value, schema.const)) fail(`must equal ${JSON.stringify(schema.const)}`);
  if (Array.isArray(schema.enum) && !schema.enum.some((e) => deepEqual(e, value))) fail('must be one of the enum values');

  if (typeof value === 'string') {
    const length = [...value].length;
    if (typeof schema.minLength === 'number' && length < schema.minLength) fail(`shorter than ${schema.minLength}`);
    if (typeof schema.maxLength === 'number' && length > schema.maxLength) fail(`longer than ${schema.maxLength}`);
    if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern, 'u').test(value)) fail(`does not match ${schema.pattern}`);
  }
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) fail(`less than ${schema.minimum}`);
    if (typeof schema.maximum === 'number' && value > schema.maximum) fail(`more than ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) fail(`fewer than ${schema.minItems} items`);
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) fail(`more than ${schema.maxItems} items`);
    if (schema.uniqueItems === true && value.some((v, i) => value.findIndex((w) => deepEqual(v, w)) !== i)) fail('items are not unique');
    if (schema.items !== undefined) value.forEach((v, i) => errors.push(...sub(schema.items, v, `${at}/${i}`)));
  }
  if (isPlainObject(value)) {
    const names = Object.keys(value);
    if (typeof schema.minProperties === 'number' && names.length < schema.minProperties) fail(`fewer than ${schema.minProperties} members`);
    if (typeof schema.maxProperties === 'number' && names.length > schema.maxProperties) fail(`more than ${schema.maxProperties} members`);
    if (Array.isArray(schema.required)) {
      for (const name of schema.required) if (!Object.hasOwn(value, String(name))) fail(`missing required member "${String(name)}"`);
    }
    const properties = isPlainObject(schema.properties) ? schema.properties : {};
    for (const name of names) {
      const path = `${at}/${name}`;
      if (schema.propertyNames !== undefined) errors.push(...sub(schema.propertyNames, name, path));
      if (Object.hasOwn(properties, name)) errors.push(...sub(properties[name], value[name], path));
      else if (schema.additionalProperties !== undefined) errors.push(...sub(schema.additionalProperties, value[name], path));
    }
  }

  if (Array.isArray(schema.allOf)) for (const s of schema.allOf) errors.push(...sub(s, value, at));
  if (Array.isArray(schema.anyOf) && !schema.anyOf.some((s) => sub(s, value, at).length === 0)) fail('matches none of anyOf');
  if (Array.isArray(schema.oneOf) && schema.oneOf.filter((s) => sub(s, value, at).length === 0).length !== 1) fail('does not match exactly one of oneOf');
  if (schema.not !== undefined && sub(schema.not, value, at).length === 0) fail('matches the "not" schema');
}

function resolve(root: Record<string, unknown>, ref: string): Schema {
  if (!ref.startsWith('#')) throw new Error(`json-schema-subset: only local refs are implemented, not ${ref}`);
  let node: unknown = root;
  for (const token of ref.slice(1).split('/').filter((t) => t !== '')) {
    const name = token.replaceAll('~1', '/').replaceAll('~0', '~');
    if (!isPlainObject(node) || !Object.hasOwn(node, name)) throw new Error(`json-schema-subset: ${ref} does not resolve`);
    node = node[name];
  }
  if (typeof node !== 'boolean' && !isPlainObject(node)) throw new Error(`json-schema-subset: ${ref} is not a schema`);
  return node;
}

function hasType(value: unknown, type: string): boolean {
  switch (type) {
    case 'null':
      return value === null;
    case 'boolean':
      return typeof value === 'boolean';
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'array':
      return Array.isArray(value);
    case 'object':
      return isPlainObject(value);
    default:
      throw new Error(`json-schema-subset: unknown type "${type}"`);
  }
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k]));
  }
  return false;
}
