/**
 * Every reason code verify() can return, in the order its checks run.
 *
 * Codes are stable. A code is never renamed and never reused for a different
 * rule; a new rule gets a new code. The text is for people reading logs and
 * docs, and may be reworded.
 */
export const REASONS = {
  bad_manifest:
    'The manifest is not a JSON object, or breaks a rule of the schema or of the cross-field checks.',
  duplicate_json_member:
    'Only from verifyText: the manifest or key set text has an object with the same member name twice, or is larger or more deeply nested than the caps.',
  unsupported_version:
    'The manifest declares a version this verifier does not implement. It implements "0.1".',
  missing_signature: 'The manifest has no "signature" member.',
  bad_signature:
    'The signature is not a detached compact JWS with the protected header {"alg":"EdDSA","kid":...}, or the Ed25519 check over the canonical manifest fails.',
  bad_key_set:
    'The key set is not a JWKS: an object whose "keys" member is an array of JWK objects, with each Ed25519 key well formed.',
  unknown_key:
    'No usable Ed25519 key in the key set has the JWK thumbprint that the signature names as its kid.',
  key_not_valid_now: 'The signing key has an "nbf" in the future or an "exp" in the past.',
  unsupported_template:
    'A link template uses RFC 6570 syntax outside the v0 subset: one form-style query expansion, like {?a,b}, at the end.',
  manifest_not_valid_now:
    'The manifest has an "issued" more than five minutes in the future or an "expires" in the past, or the caller requires an expiry and the manifest has none.',
  bad_url:
    'The link is not a string holding an absolute URL, or it holds a tab or line break, or starts or ends with a space or control character.',
  not_https: 'The link does not use https.',
  userinfo_not_allowed: 'The link has a user name or password before the host.',
  non_canonical_url:
    'The scheme, host, port or path is not written the way a browser will request it, for example in upper case, with the default port, or with dot segments.',
  origin_mismatch: "The link is not on the manifest's origin.",
  no_template_match: "The link's path is not exactly the path of any template in the manifest.",
  malformed_query:
    'The query has an empty part, a part without "=", a "+" in a value, a bad percent escape, or a value that is not UTF-8.',
  payload_not_in_fragment: 'The payload field appears in the query string instead of the fragment.',
  undeclared_query_field: 'The query has a field the matched link does not declare.',
  duplicate_query_field: 'A declared query field appears more than once.',
  query_value_not_allowed:
    "A query value is not in the field's enum, or does not match the field's pattern in full.",
  malformed_fragment:
    'The fragment has an empty part, a part without "=", or the payload field more than once.',
  undeclared_fragment_field:
    'The fragment holds a field other than the declared payload field, or the matched link declares no payload.',
  payload_too_large: 'The payload is larger than max_bytes, counted as UTF-8 bytes after percent-decoding.',
  payload_bad_format:
    'The payload has a bad percent escape, is not UTF-8, or is not in the declared format.',
} as const;

export type ReasonCode = keyof typeof REASONS;

/** The codes in check order. */
export const REASON_CODES = Object.keys(REASONS) as ReasonCode[];
