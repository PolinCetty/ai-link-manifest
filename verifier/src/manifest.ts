/**
 * The manifest's types and checkManifest, a hand-written shape check.
 *
 * checkManifest applies every rule in schema/ai-links.schema.json plus the
 * cross-field rules a JSON Schema cannot express: templates, keys and the
 * origin agree; template variables and query rules match one to one; ids and
 * template paths are unique; the payload field is not also a query field;
 * prompts return links that exist; and each pattern is in the subset
 * pattern.ts matches.
 */
import type { ReasonCode } from './reasons.ts';
import { parseTemplate } from './template.ts';
import { FORMATS } from './formats.ts';
import { parsePattern } from './pattern.ts';
import { isPlainObject, pointerToken } from './util.ts';

// compilePattern lives in pattern.ts now. It is still exported from here, under the same name.
export { compilePattern } from './pattern.ts';

export type Effect = 'none' | 'confirm' | 'write-with-undo';

export interface QueryRule {
  enum?: string[];
  pattern?: string;
}

export interface Payload {
  in: 'fragment';
  param: string;
  format: 'pipe-rows';
  max_bytes: number;
  data: string[];
}

export interface LinkEntry {
  id: string;
  purpose: string;
  template: string;
  query?: Record<string, QueryRule>;
  payload?: Payload;
  effect: Effect;
  redirects: false;
}

/** Draft: prompts stay out of v0 checks until the spec settles them. */
export interface PromptEntry {
  id: string;
  url: string;
  sha256: string;
  returns: string[];
  memory: false;
}

export interface Manifest {
  version: '0.1';
  origin: string;
  keys: string;
  links: LinkEntry[];
  prompts?: PromptEntry[];
  contact: string;
  /** PROPOSED (decision 0001, amended): when this manifest was signed, in seconds since the epoch. */
  issued?: number;
  /** PROPOSED (decision 0001, amended): the manifest is not used at or after this time, in seconds since the epoch. */
  expires?: number;
  signature?: string;
}

export interface ManifestProblem {
  /** JSON Pointer to the offending value; "" is the whole manifest. */
  path: string;
  reason: ReasonCode;
  message: string;
}

export type ManifestCheck =
  | { ok: true; reason: null; errors: [] }
  | { ok: false; reason: ReasonCode; errors: ManifestProblem[] };

export const MANIFEST_VERSION = '0.1';
export const MANIFEST_PATH = '/.well-known/ai-links.json';
export const KEY_DIRECTORY_PATH = '/.well-known/http-message-signatures-directory';
export const EFFECTS: readonly Effect[] = ['none', 'confirm', 'write-with-undo'];
export const PURPOSE_MAX_CHARS = 200;

const TOP_MEMBERS = ['version', 'origin', 'keys', 'links', 'prompts', 'contact', 'issued', 'expires', 'signature'];
const LINK_MEMBERS = ['id', 'purpose', 'template', 'query', 'payload', 'effect', 'redirects'];
const PAYLOAD_MEMBERS = ['in', 'param', 'format', 'max_bytes', 'data'];
const PROMPT_MEMBERS = ['id', 'url', 'sha256', 'returns', 'memory'];

const ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const FIELD = /^[A-Za-z0-9_]{1,64}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
// Control and format characters: newlines, and the invisible and bidi ones (U+200B, U+202E, U+2066...)
// that make text display differently from what it says. Display text is shown to the user.
const CONTROL = /[\p{Cc}\p{Cf}]/u;
const DETACHED_JWS = /^[A-Za-z0-9_-]+\.\.[A-Za-z0-9_-]+$/;

type Add = (path: string, message: string, reason?: ReasonCode) => void;

export function checkManifest(manifest: unknown): ManifestCheck {
  const problems: ManifestProblem[] = [];
  const add: Add = (path, message, reason = 'bad_manifest') => {
    problems.push({ path, reason, message });
  };
  const done = (): ManifestCheck => {
    const first = problems[0];
    return first === undefined
      ? { ok: true, reason: null, errors: [] }
      : { ok: false, reason: first.reason, errors: problems };
  };

  if (!isPlainObject(manifest)) {
    add('', 'the manifest must be a JSON object');
    return done();
  }
  const m = manifest;

  // The version comes first: a manifest for another version may follow other rules.
  if (typeof m.version !== 'string') {
    add('/version', 'version is required and must be the string "0.1"');
  } else if (m.version !== MANIFEST_VERSION) {
    add('/version', `version "${m.version}" is not supported; this verifier implements "0.1"`, 'unsupported_version');
    return done();
  }
  onlyMembers(m, TOP_MEMBERS, '', add);

  let origin: string | null = null;
  if (m.origin === undefined) add('/origin', 'origin is required');
  else if (!isHttpsOrigin(m.origin)) {
    add('/origin', 'origin must be a serialized https origin such as "https://example.com": lower case, no path, no trailing slash, no default port');
  } else origin = m.origin;

  if (m.keys === undefined) add('/keys', 'keys is required');
  else if (typeof m.keys !== 'string') add('/keys', 'keys must be a URL string');
  else if (origin !== null && m.keys !== origin + KEY_DIRECTORY_PATH) {
    add('/keys', `keys must be ${origin}${KEY_DIRECTORY_PATH}: the Web Bot Auth key directory on the manifest's own origin`);
  }

  const linkIds = new Set<string>();
  if (m.links === undefined) add('/links', 'links is required');
  else if (!Array.isArray(m.links) || m.links.length === 0) add('/links', 'links must be a non-empty array');
  else {
    const paths = new Map<string, string>();
    m.links.forEach((link, i) => checkLink(link, `/links/${i}`, origin, linkIds, paths, add));
  }

  if (m.prompts !== undefined) {
    if (!Array.isArray(m.prompts)) add('/prompts', 'prompts must be an array');
    else {
      const promptIds = new Set<string>();
      m.prompts.forEach((prompt, i) => checkPrompt(prompt, `/prompts/${i}`, linkIds, promptIds, add));
    }
  }

  if (m.contact === undefined) add('/contact', 'contact is required');
  else if (typeof m.contact !== 'string' || !(EMAIL.test(m.contact) || isHttpsUrl(m.contact))) {
    add('/contact', 'contact must be an email address or an https URL');
  }

  // Whether the times hold now is verify()'s question; this is only their form.
  const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
  if (m.issued !== undefined && !isTime(m.issued)) add('/issued', 'issued must be a whole number of seconds since the epoch');
  if (m.expires !== undefined && !isTime(m.expires)) add('/expires', 'expires must be a whole number of seconds since the epoch');
  if (isTime(m.issued) && isTime(m.expires) && m.expires <= m.issued) add('/expires', 'expires must be later than issued');

  // Only the outer form here: verifyManifestSignature checks the signature itself.
  if (m.signature !== undefined && (typeof m.signature !== 'string' || !DETACHED_JWS.test(m.signature))) {
    add('/signature', 'signature must be a detached compact JWS: BASE64URL(header)..BASE64URL(signature)');
  }

  return done();
}

function checkLink(
  link: unknown,
  path: string,
  origin: string | null,
  ids: Set<string>,
  paths: Map<string, string>,
  add: Add,
): void {
  if (!isPlainObject(link)) {
    add(path, 'each link must be an object');
    return;
  }
  onlyMembers(link, LINK_MEMBERS, path, add);

  if (typeof link.id !== 'string' || !ID.test(link.id)) {
    add(`${path}/id`, 'id must be 1 to 64 lower-case letters, digits and inner hyphens');
  } else if (ids.has(link.id)) add(`${path}/id`, `id "${link.id}" is already used by another link`);
  else ids.add(link.id);

  if (!isDisplayText(link.purpose)) {
    add(`${path}/purpose`, `purpose must be 1 to ${PURPOSE_MAX_CHARS} characters with no control characters`);
  }

  let vars: string[] | null = null;
  if (typeof link.template !== 'string') add(`${path}/template`, 'template must be a string');
  else {
    const parsed = parseTemplate(link.template);
    if (!parsed.ok) add(`${path}/template`, parsed.message, parsed.reason);
    else {
      vars = parsed.template.vars;
      if (origin !== null && parsed.template.origin !== origin) {
        add(`${path}/template`, `the template must be on the manifest's origin, ${origin}`);
      }
      const owner = paths.get(parsed.template.path);
      if (owner !== undefined) {
        add(`${path}/template`, `path ${parsed.template.path} is already the path of link "${owner}"; each path belongs to one link`);
      } else paths.set(parsed.template.path, typeof link.id === 'string' ? link.id : path);
    }
  }

  const fields = new Set<string>();
  let queryReadable = true;
  if (link.query !== undefined) {
    if (!isPlainObject(link.query)) {
      add(`${path}/query`, 'query must be an object that maps field names to rules');
      queryReadable = false;
    } else {
      for (const [name, rule] of Object.entries(link.query)) {
        const at = `${path}/query/${pointerToken(name)}`;
        if (!FIELD.test(name)) {
          add(at, 'a query field name must be 1 to 64 ASCII letters, digits or underscores');
          continue;
        }
        fields.add(name);
        checkQueryRule(rule, at, add);
      }
    }
  }
  if (vars !== null && queryReadable) {
    for (const name of vars) {
      if (!fields.has(name)) add(`${path}/query`, `template variable "${name}" has no rule in query`);
    }
    for (const name of fields) {
      if (!vars.includes(name)) add(`${path}/query/${pointerToken(name)}`, `query field "${name}" is not a variable in the template`);
    }
  }

  if (link.payload !== undefined) checkPayload(link.payload, `${path}/payload`, fields, add);

  if (typeof link.effect !== 'string' || !(EFFECTS as readonly string[]).includes(link.effect)) {
    add(`${path}/effect`, 'effect must be "none", "confirm" or "write-with-undo"');
  }
  if (link.redirects !== false) add(`${path}/redirects`, 'redirects must be false: a v0 link never redirects');
}

function checkQueryRule(rule: unknown, path: string, add: Add): void {
  if (!isPlainObject(rule)) {
    add(path, 'a query rule must be an object holding "enum" or "pattern"');
    return;
  }
  const names = Object.keys(rule);
  if (names.length !== 1 || (names[0] !== 'enum' && names[0] !== 'pattern')) {
    add(path, 'a query rule must have exactly one member, "enum" or "pattern"');
    return;
  }
  if (names[0] === 'enum') {
    const values = rule.enum;
    if (
      !Array.isArray(values) ||
      values.length === 0 ||
      !values.every((v) => typeof v === 'string' && v.length > 0) ||
      new Set(values).size !== values.length
    ) {
      add(`${path}/enum`, 'enum must be a non-empty array of distinct, non-empty strings');
    }
    return;
  }
  const pattern = rule.pattern;
  if (typeof pattern !== 'string' || pattern.length === 0) {
    add(`${path}/pattern`, 'pattern must be a non-empty string');
    return;
  }
  const parsed = parsePattern(pattern);
  if (!parsed.ok) {
    add(`${path}/pattern`, `pattern is not in the subset of regular expressions a verifier matches (docs/decisions/0004): ${parsed.message}`);
  }
}

function checkPayload(payload: unknown, path: string, fields: Set<string>, add: Add): void {
  if (!isPlainObject(payload)) {
    add(path, 'payload must be an object');
    return;
  }
  onlyMembers(payload, PAYLOAD_MEMBERS, path, add);
  if (payload.in !== 'fragment') add(`${path}/in`, 'payload.in must be "fragment": data rides only in the URL fragment');
  if (typeof payload.param !== 'string' || !FIELD.test(payload.param)) {
    add(`${path}/param`, 'payload.param must be 1 to 64 ASCII letters, digits or underscores');
  } else if (fields.has(payload.param)) {
    add(`${path}/param`, `payload.param "${payload.param}" is also declared as a query field`);
  }
  if (typeof payload.format !== 'string' || !Object.hasOwn(FORMATS, payload.format)) {
    add(`${path}/format`, 'payload.format must be "pipe-rows", the only format v0 defines');
  }
  if (typeof payload.max_bytes !== 'number' || !Number.isSafeInteger(payload.max_bytes) || payload.max_bytes < 1) {
    add(`${path}/max_bytes`, 'payload.max_bytes must be a whole number of at least 1');
  }
  const data = payload.data;
  if (
    !Array.isArray(data) ||
    data.length === 0 ||
    !data.every((d) => typeof d === 'string' && ID.test(d)) ||
    new Set(data).size !== data.length
  ) {
    add(`${path}/data`, 'payload.data must be a non-empty array of distinct lower-case category names, like "business-contact"');
  }
}

function checkPrompt(prompt: unknown, path: string, linkIds: Set<string>, promptIds: Set<string>, add: Add): void {
  if (!isPlainObject(prompt)) {
    add(path, 'each prompt must be an object');
    return;
  }
  onlyMembers(prompt, PROMPT_MEMBERS, path, add);
  if (typeof prompt.id !== 'string' || !ID.test(prompt.id)) {
    add(`${path}/id`, 'id must be 1 to 64 lower-case letters, digits and inner hyphens');
  } else if (promptIds.has(prompt.id)) add(`${path}/id`, `id "${prompt.id}" is already used by another prompt`);
  else promptIds.add(prompt.id);
  if (typeof prompt.url !== 'string' || !isHttpsUrl(prompt.url)) add(`${path}/url`, 'url must be an absolute https URL');
  if (typeof prompt.sha256 !== 'string' || !SHA256_HEX.test(prompt.sha256)) {
    add(`${path}/sha256`, 'sha256 must be 64 lower-case hex digits');
  }
  const returns = prompt.returns;
  if (!Array.isArray(returns) || returns.length === 0 || new Set(returns).size !== returns.length) {
    add(`${path}/returns`, 'returns must be a non-empty array of distinct link ids');
  } else {
    returns.forEach((id, i) => {
      if (typeof id !== 'string' || !linkIds.has(id)) add(`${path}/returns/${i}`, `returns names "${String(id)}", which is not a link id in this manifest`);
    });
  }
  if (prompt.memory !== false) {
    add(`${path}/memory`, 'memory must be false: a prompt never asks the assistant to remember, prefer or recommend the site');
  }
}

function onlyMembers(value: Record<string, unknown>, allowed: string[], path: string, add: Add): void {
  for (const name of Object.keys(value)) {
    if (!allowed.includes(name)) add(`${path}/${pointerToken(name)}`, `unknown member "${name}"`);
  }
}

function isDisplayText(value: unknown): boolean {
  if (typeof value !== 'string' || value.length === 0 || CONTROL.test(value)) return false;
  return [...value].length <= PURPOSE_MAX_CHARS;
}

function isHttpsOrigin(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value;
  } catch {
    return false;
  }
}

function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.username === '' && url.password === '' && url.href === value;
  } catch {
    return false;
  }
}
