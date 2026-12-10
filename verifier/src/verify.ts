/**
 * verify(url, manifest, keys): does this link match the manifest its origin
 * published and signed?
 *
 * A passing result means one thing: the link came in the shape this domain
 * declared. It says nothing about whether the site is honest. On any failure,
 * a client treats the link exactly as it does today.
 *
 * verify does no network I/O. The caller fetches the manifest from
 * https://<link origin>/.well-known/ai-links.json and the key set from
 * https://<link origin> + KEY_DIRECTORY_PATH, both over HTTPS, and passes them in.
 * Do not fetch a "keys" URL read from the manifest before it has been checked.
 */
import type { ReasonCode } from './reasons.ts';
import { verifyManifestSignature } from './signature.ts';
import {
  checkManifest,
  compilePattern,
  MANIFEST_VERSION,
  type Effect,
  type LinkEntry,
  type Manifest,
  type QueryRule,
} from './manifest.ts';
import { parseTemplate } from './template.ts';
import { FORMATS } from './formats.ts';
import { percentDecode, utf8Decode } from './encoding.ts';
import { isPlainObject } from './util.ts';
import { parseStrictJson } from './strict-json.ts';

export type VerifyResult =
  | { ok: true; reason: null; linkId: string; effect: Effect; payloadBytes: number }
  | {
      ok: false;
      reason: ReasonCode;
      /** The link whose template matched before a later rule failed, for logs only. */
      linkId: string | null;
      effect: null;
      /** The payload size when it was measured before failing (as for payload_too_large), for logs only. */
      payloadBytes: number | null;
    };

const SPACE_OR_CONTROL_AT_ENDS = /^[\x00-\x20]|[\x00-\x20]$/;
const TAB_OR_LINE_BREAK = /[\t\n\r]/;

export interface VerifyOptions {
  /** The time to check key and manifest validity against, in seconds since the epoch. Defaults to now. */
  now?: number;
  /**
   * Refuse a manifest that has no "expires". Off by default so that v0.1 manifests
   * written before the member existed still verify; a client that can should turn it on.
   */
  requireExpiry?: boolean;
}

/** How far ahead of the caller's clock "issued" may be, in seconds: clocks differ. */
export const ISSUED_LEEWAY_SECONDS = 300;

export function verify(url: string, manifest: unknown, keys: unknown, options: VerifyOptions = {}): VerifyResult {
  if (!isPlainObject(manifest)) return failure('bad_manifest');
  if (manifest.version !== MANIFEST_VERSION) {
    return failure(typeof manifest.version === 'string' ? 'unsupported_version' : 'bad_manifest');
  }
  const now = options.now ?? Date.now() / 1000;
  const signature = verifyManifestSignature(manifest, keys, { now });
  if (!signature.ok) return failure(signature.reason);
  const shape = checkManifest(manifest);
  if (!shape.ok) return failure(shape.reason);
  const checked = manifest as unknown as Manifest;
  // After the signature and the shape: only signed, well-formed times are believed.
  if (
    (checked.issued !== undefined && checked.issued > now + ISSUED_LEEWAY_SECONDS) ||
    (checked.expires !== undefined && now >= checked.expires) ||
    (checked.expires === undefined && options.requireExpiry === true)
  ) {
    return failure('manifest_not_valid_now');
  }
  return checkLink(url, checked);
}

/**
 * verify() for a caller that holds the manifest and key set as fetched text.
 * Prefer it: it refuses a file with the same member name twice, which
 * JSON.parse would accept and read one way while another parser reads it the other.
 */
export function verifyText(url: string, manifestText: string, keysText: string, options: VerifyOptions = {}): VerifyResult {
  const manifest = parseStrictJson(manifestText);
  if (!manifest.ok) return failure(manifest.problem === 'not_json' ? 'bad_manifest' : 'duplicate_json_member');
  const keys = parseStrictJson(keysText);
  if (!keys.ok) return failure(keys.problem === 'not_json' ? 'bad_key_set' : 'duplicate_json_member');
  return verify(url, manifest.value, keys.value, options);
}

/**
 * The declared entry for a link id, such as the linkId verify() returned. Use it
 * for what the client tells the user (purpose, payload.data) and for the
 * declared "redirects" flag, which is always false in v0.
 */
export function findLink(manifest: unknown, linkId: string): LinkEntry | null {
  if (!isPlainObject(manifest) || !Array.isArray(manifest.links)) return null;
  const link: unknown = manifest.links.find((l: unknown) => isPlainObject(l) && l.id === linkId);
  return link === undefined ? null : (link as LinkEntry);
}

function checkLink(url: unknown, manifest: Manifest): VerifyResult {
  // The URL parser silently drops tabs and line breaks and trims the ends, so
  // a link holding them would be checked as something other than it reads.
  if (typeof url !== 'string' || TAB_OR_LINE_BREAK.test(url) || SPACE_OR_CONTROL_AT_ENDS.test(url)) {
    return failure('bad_url');
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return failure('bad_url');
  }
  if (parsed.protocol !== 'https:') return failure('not_https');
  if (parsed.username !== '' || parsed.password !== '') return failure('userinfo_not_allowed');
  // What the link says and what the browser requests must be the same text. All of it, up to
  // the query or fragment: the parser has already taken dot segments out of the path, so a
  // link that only begins with the parsed path could still go on with "/x/.." or "/%2e".
  const pathEnd = url.search(/[?#]/);
  if ((pathEnd === -1 ? url : url.slice(0, pathEnd)) !== parsed.origin + parsed.pathname) {
    return failure('non_canonical_url');
  }
  if (parsed.origin !== manifest.origin) return failure('origin_mismatch');

  const link = manifest.links.find((l) => {
    const t = parseTemplate(l.template);
    return t.ok && t.template.path === parsed.pathname;
  });
  if (link === undefined) return failure('no_template_match');

  const queryProblem = checkQuery(parsed.search, link);
  if (queryProblem !== null) return failure(queryProblem, link.id);
  return checkFragment(parsed.hash, link);
}

function checkQuery(search: string, link: LinkEntry): ReasonCode | null {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  if (raw === '') return null;
  const rules: Record<string, QueryRule> = link.query ?? {};
  const seen = new Set<string>();
  for (const part of raw.split('&')) {
    const eq = part.indexOf('=');
    if (eq <= 0) return 'malformed_query';
    const name = part.slice(0, eq);
    const rawValue = part.slice(eq + 1);
    const rule = Object.hasOwn(rules, name) ? rules[name] : undefined;
    if (rule === undefined) {
      return link.payload !== undefined && name === link.payload.param ? 'payload_not_in_fragment' : 'undeclared_query_field';
    }
    if (seen.has(name)) return 'duplicate_query_field';
    seen.add(name);
    // "+" is a space to a form parser and a plus to RFC 3986. Refuse the guess.
    if (rawValue.includes('+')) return 'malformed_query';
    const bytes = percentDecode(rawValue);
    const value = bytes === null ? null : utf8Decode(bytes);
    if (value === null) return 'malformed_query';
    if (!ruleAllows(rule, value)) return 'query_value_not_allowed';
  }
  return null;
}

/**
 * Longest query value a pattern is run on, in UTF-16 code units. Patterns come from the site,
 * which the verifier does not trust to be fast. The matcher keeps the same cap itself
 * (MAX_PATTERN_VALUE_CHARS in pattern.ts), and its work for one value is at most that many
 * characters times MAX_PATTERN_STATES.
 */
export const MAX_QUERY_VALUE = 1024;

function ruleAllows(rule: QueryRule, value: string): boolean {
  if (rule.enum !== undefined) return rule.enum.includes(value);
  if (value.length > MAX_QUERY_VALUE) return false;
  const pattern = rule.pattern === undefined ? null : compilePattern(rule.pattern);
  return pattern !== null && pattern.test(value);
}

function checkFragment(hash: string, link: LinkEntry): VerifyResult {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const payload = link.payload;
  if (raw === '') return { ok: true, reason: null, linkId: link.id, effect: link.effect, payloadBytes: 0 };
  if (payload === undefined) return failure('undeclared_fragment_field', link.id);

  // Read the way URLSearchParams reads a fragment: "&" separates fields.
  const parts = raw.split('&');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq <= 0) return failure('malformed_fragment', link.id);
    if (part.slice(0, eq) !== payload.param) return failure('undeclared_fragment_field', link.id);
  }
  if (parts.length > 1) return failure('malformed_fragment', link.id);

  const bytes = percentDecode((parts[0] ?? '').slice(payload.param.length + 1));
  if (bytes === null) return failure('payload_bad_format', link.id);
  const payloadBytes = bytes.length;
  if (payloadBytes > payload.max_bytes) return failure('payload_too_large', link.id, payloadBytes);
  const text = utf8Decode(bytes);
  const format = FORMATS[payload.format];
  if (text === null || format === undefined || !format(text).ok) {
    return failure('payload_bad_format', link.id, payloadBytes);
  }
  return { ok: true, reason: null, linkId: link.id, effect: link.effect, payloadBytes };
}

function failure(reason: ReasonCode, linkId: string | null = null, payloadBytes: number | null = null): VerifyResult {
  return { ok: false, reason, linkId, effect: null, payloadBytes };
}
