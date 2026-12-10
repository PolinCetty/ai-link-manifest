# Reference verifier

TypeScript for Node 24, with no dependencies. It answers one question: does this link match the
manifest its origin published and signed? A match says which declared link it is, what opening it
does, and how much data it carries. It does not say the site is honest, and a client should never
present a match as "verified" or "safe". Say what the link does instead.

The check runs in client code, never in the model.

## Run it

```sh
cd verifier
npm test               # unit tests, schema tests and every test vector
npm run vectors        # rewrite the signed manifests and key sets in ../test-vectors
npm run vectors:check  # fail if those files differ from what the generator writes
```

Node 24 runs the `.ts` files directly with its built-in type stripping, so there is nothing to
install or build. CI runs `npm test` on Node 24 for every push and pull request
(`.github/workflows/ci.yml`).

Type stripping does not check types. `tsconfig.json` is set up for `tsc --noEmit` (TypeScript 5.8 or
later, with `@types/node`), but neither is a dependency, so bring your own to run it.

## Use it

```ts
import { verify, findLink } from './src/index.ts';

const result = verify(url, manifest, keySet);
if (result.ok) {
  const link = findLink(manifest, result.linkId);
  // Say what it does, for example: "Sends 71 bytes of business-contact data
  // to prospects.fyi. You can undo this on the page."
} else {
  // Treat the link exactly as today. result.reason says why it did not match.
}
```

`verify` does no network I/O. Around it, the client:

1. Fetches `https://<link origin>/.well-known/ai-links.json` over HTTPS, and caches it.
2. Fetches the key set from the manifest's `"keys"` URL, which must be
   `https://<link origin>/.well-known/http-message-signatures-directory`, or uses keys it has pinned
   from the registry.
3. Passes both, parsed, to `verify`.
4. After a match, never follows a redirect to another origin when it opens or fetches the link (see
   [Redirects](#redirects)).

### Exports

| Export | What it does |
|---|---|
| `verify(url, manifest, keys, { now, requireExpiry })` | Every check below, in order. Returns `{ ok, reason, linkId, effect, payloadBytes }`. `now` (seconds) is the time keys and the manifest's `issued` and `expires` are checked against; `requireExpiry` refuses a manifest with no `expires`. Both are optional. |
| `verifyText(url, manifestText, keysText, options)` | The same, from the two files as fetched text. Prefer it: it refuses a file with the same member name twice (`parseStrictJson`), which `JSON.parse` reads one way and other parsers read another. |
| `parseStrictJson(text)` | `JSON.parse` that refuses a repeated member name at any depth, text over `MAX_SIGNED_TEXT_CHARS` and nesting past `MAX_SIGNED_JSON_DEPTH`. Returns `{ ok, value }` or `{ ok: false, problem }`. |
| `mintGrant`, `checkGrant`, `generateDeviceKey`, `deriveAccountKey` | Issued-link grants (decision 0003, PROPOSED): a short tag a site adds to the link it asks an assistant to write, checked when the link arrives. `checkGrant` returns `{ ok, reason, id, expires }` and never throws on a hostile link. Vectors: `test-vectors/grants.json`. |
| `readPart`, `planParts`, `buildPartLinks`, `partsStatus`, `countAcrossParts` | One table in several links (ENCODING.md 4.4, PROPOSED): the `part=K.N` marker, which parts are still missing, and the row count judged across the set. |
| `tableShape`, `packShape`, `readTable`, `readTableLink`, `roundTripCheck` and the rest of `table.ts` | The table reader (ENCODING.md 6): the link's address names the columns, and the reader puts each cell under the right one, with rejoin by shape, extra columns and not-found values. Vectors: `test-vectors/table.json`. |
| `decideArrival(facts)` | What a receiving page does with a link that just arrived: `auto`, `confirm` or `gate`, and why. Pure and synchronous. |
| `verifyManifestSignature(manifest, keys, { now })` | The signature only. Returns `{ ok, reason, kid }`. `now` (seconds) is optional. |
| `checkManifest(manifest)` | The hand-written shape check: every schema rule plus the cross-field rules. Returns `{ ok, reason, errors }`; each error has a JSON Pointer `path`, a `reason` and a `message`. |
| `compilePattern(pattern)`, `parsePattern(pattern)` | Query patterns (decision 0004, PROPOSED): a subset of ECMAScript regular expressions, matched without backtracking. `compilePattern` returns `null` for a pattern outside the subset or over a limit, and otherwise an object whose `test(value)` says whether the whole value matches. `parsePattern` returns `{ ok, pattern }` or `{ ok: false, problem, message }`. The limits are `MAX_PATTERN_CHARS`, `MAX_PATTERN_STATES` and `MAX_PATTERN_VALUE_CHARS`. Vectors: `test-vectors/patterns.json`. |
| `findLink(manifest, linkId)` | The declared entry for a link: `purpose`, `payload.data`, `effect`, `redirects`. |
| `parseTemplate(template)` | The template subset parser. |
| `parsePipeRows(text)` | The `pipe-rows` format, returning the rows. |
| `canonicalize(value)` | RFC 8785 JSON Canonicalization Scheme. |
| `jwkThumbprint(jwk)`, `readKeySet(keys)` | RFC 7638 thumbprints, and the key set reader. |
| `signManifest(manifest, privateKey)`, `signJws`, `keyThumbprint` | Signing, for tooling and tests. The verifier never signs. |
| `REASONS`, `REASON_CODES` | Every reason code with a one-line description, in check order. |

### The result

- `ok`: true when the link matches the manifest.
- `reason`: null when `ok`, otherwise one of the reason codes below.
- `linkId`: the matched link's id. On a failure it is set only when a template matched before a
  later rule failed, and is for logs.
- `effect`: the matched link's declared effect when `ok`. Always null on a failure, so nothing can act
  on it by mistake.
- `payloadBytes`: the size of the payload in UTF-8 bytes after percent-decoding, and 0 when the link
  carries none. On a failure it is set only when the size was measured (`payload_too_large`, and
  `payload_bad_format` once the value has decoded).

## Reason codes

The first failure in check order is the reason. Codes are stable: none is renamed or reused.

| Code | Meaning |
|---|---|
| `bad_manifest` | The manifest is not a JSON object, or breaks a rule of the schema or of the cross-field checks. |
| `duplicate_json_member` | Only from `verifyText`: the manifest or key set text has an object with the same member name twice, or is larger or more deeply nested than the caps. |
| `unsupported_version` | The manifest's `version` is not `"0.1"`. |
| `missing_signature` | The manifest has no `"signature"` member. |
| `bad_signature` | The signature is not a detached compact JWS with the header `{"alg":"EdDSA","kid":...}`, or the Ed25519 check over the canonical manifest fails. |
| `bad_key_set` | The key set is not a JWKS: an object whose `keys` is an array of objects, with each Ed25519 key well formed. |
| `unknown_key` | No usable Ed25519 key in the key set has the thumbprint the signature names as its `kid`. |
| `key_not_valid_now` | The signing key's `nbf` is in the future or its `exp` is in the past. |
| `unsupported_template` | A template uses RFC 6570 syntax outside the v0 subset. |
| `manifest_not_valid_now` | The manifest's `issued` is more than five minutes in the future or its `expires` is in the past, or the caller set `requireExpiry` and the manifest has no `expires`. |
| `bad_url` | The link is not a string holding an absolute URL, or holds a tab or line break, or starts or ends with a space or control character. |
| `not_https` | The link does not use https. |
| `userinfo_not_allowed` | The link has a user name or password before the host. |
| `non_canonical_url` | The scheme, host, port or path is not written the way a browser will request it. |
| `origin_mismatch` | The link is not on the manifest's origin. |
| `no_template_match` | The link's path is not exactly the path of any template. |
| `malformed_query` | The query has an empty part, a part without `=`, a `+` in a value, a bad percent escape, or a value that is not UTF-8. |
| `payload_not_in_fragment` | The payload field appears in the query string instead of the fragment. |
| `undeclared_query_field` | The query has a field the matched link does not declare. |
| `duplicate_query_field` | A declared query field appears more than once. |
| `query_value_not_allowed` | A query value is not in the field's enum, or does not match its pattern in full. |
| `malformed_fragment` | The fragment has an empty part, a part without `=`, or the payload field more than once. |
| `undeclared_fragment_field` | The fragment holds a field other than the payload field, or the matched link declares no payload. |
| `payload_too_large` | The payload is larger than `max_bytes`, counted in UTF-8 bytes after percent-decoding. |
| `payload_bad_format` | The payload has a bad percent escape, is not UTF-8, or is not in the declared format. |

## Check order

0. `verifyText` only, before anything else: the manifest text is JSON (`bad_manifest`) with no member
   name twice and within the size and depth caps (`duplicate_json_member`); then the same for the key
   set text (`bad_key_set`, `duplicate_json_member`).
1. The manifest is a JSON object (`bad_manifest`) with `version` `"0.1"` (`unsupported_version`).
2. The signature: `missing_signature`, then the envelope (`bad_signature`), the key set
   (`bad_key_set`), the key (`unknown_key`, `key_not_valid_now`), and the Ed25519 check
   (`bad_signature`).
3. The shape check, `checkManifest`: `unsupported_template` or `bad_manifest`, whichever comes first.
   Then the manifest's own times, now that they are signed and well formed: `manifest_not_valid_now`.
4. The URL: `bad_url`, `not_https`, `userinfo_not_allowed`, `non_canonical_url`, `origin_mismatch`,
   `no_template_match`.
5. The query, one part at a time from left to right: `malformed_query`, `payload_not_in_fragment`,
   `undeclared_query_field`, `duplicate_query_field`, `query_value_not_allowed`.
6. The fragment: `malformed_fragment`, `undeclared_fragment_field`; then the payload:
   `payload_bad_format` (bad escape), `payload_too_large`, `payload_bad_format` (not UTF-8, or not the
   declared format).

## The rules in detail

### URL

- The link is parsed with the WHATWG URL parser, the one browsers use.
- Before parsing, a tab, CR or LF anywhere, or a space or control character at either end, is
  refused (`bad_url`). The parser drops or trims these silently, so the link would be checked as
  something other than what it says.
- https only (`not_https`), and no user name or password (`userinfo_not_allowed`).
- Everything in the link before its `?` or `#` must be its origin and path exactly as the parser
  writes them, and nothing more: lower-case scheme and host, no default port, no dot segments, no
  backslashes, an ASCII host (`non_canonical_url`). What the user reads and what the browser requests
  are then the same text. Comparing only the start is not enough: `/dir/x/..` begins with `/dir/`,
  which is what the parser makes of it.
- The origin must equal the manifest's `origin` (`origin_mismatch`). One manifest covers one origin.

### Templates: the RFC 6570 subset

- A template is an absolute https URL on the manifest's origin, in the parser's canonical form,
  ending in at most one expression: form-style query expansion, `{?a,b,c}`.
- Variable names are 1 to 64 ASCII letters, digits or underscores.
- Everything else RFC 6570 defines is refused with `unsupported_template` and a message naming the
  subset: `{var}`, `{+var}`, `{#var}`, `{.var}`, `{/var}`, `{;var}`, `{&var}`, the reserved operators
  `= , ! @ |`, the `*` and `:n` modifiers, dotted or percent-encoded names, a repeated name, two
  expressions, an expression before the end, and a literal query or fragment.
- A link matches the template whose path equals the link's path exactly, as the parser writes it:
  `/add/` is not `/add`, `/Add` is not `/add`, `/ad%64` is not `/add`. Two links in one manifest may
  not share a path.

### Query

- No query, or a bare `?`, has no fields. Every field is optional (RFC 6570 drops undefined
  variables), each may appear once (`duplicate_query_field`), in any order.
- Each part must be `name=value` with a non-empty name (`malformed_query`).
- Names are compared as written, without percent-decoding: `%6B` is not `k`. The payload's own name
  in the query is `payload_not_in_fragment`; any other undeclared name is `undeclared_query_field`.
- Values are percent-decoded as RFC 3986 says and must be UTF-8. A raw `+` is refused, because a form
  parser reads it as a space and RFC 3986 as a plus; write `%20` or `%2B` (`malformed_query`).
- `enum`: the decoded value must equal one of the strings. `pattern`: a regular expression that
  must match the whole decoded value, with the answer ECMAScript gives for `^(?:pattern)$` under the
  `u` flag. The pattern must be in a small subset
  ([docs/decisions/0004-linear-time-patterns.md](../docs/decisions/0004-linear-time-patterns.md),
  PROPOSED): characters, classes, groups, alternatives and greedy quantifiers, with no lookaround,
  backreferences, named groups or lazy quantifiers, at most 256 characters long and 2,048 in size as
  the decision counts it. A pattern outside it is `bad_manifest`. The verifier reads the pattern
  itself and matches it without backtracking (`src/pattern.ts`); the site's text is never given to
  `RegExp`.
- A value longer than 1,024 characters fails any pattern (`query_value_not_allowed`).
- `$` never matches before a final line break, `\d` and `\w` are ASCII only, and matching is by code
  point; an implementation in another language must keep those (see the vector
  `fail-pattern-must-match-whole-value`, and `test-vectors/patterns.json` for the rest).

### Fragment and payload

- No fragment, or an empty one, means no payload: `payloadBytes` is 0.
- If the matched link declares no payload, any fragment is `undeclared_fragment_field`.
- The fragment is read the way `URLSearchParams` reads it, with `&` between fields, and must be
  exactly one field, `<param>=<value>`. Another name is `undeclared_fragment_field`; an empty part, a
  part without `=`, or the param twice is `malformed_fragment`. So a raw `&` inside the data splits it,
  just as it would for the page; write `%26`.
- The value is everything after the first `=`, so a later raw `=` is data.
- `payloadBytes`: percent-decode the value (each `%XX` is one byte, every other character is its own
  UTF-8 bytes, and `+` stays `+`), then count the bytes. A `%` without two hex digits after it is
  `payload_bad_format`. More than `max_bytes` is `payload_too_large`. The bytes must then be
  well-formed UTF-8, with no overlong forms or surrogates (`payload_bad_format`).
- Last, the declared format.

### pipe-rows

v0 defines `pipe-rows` minimally. These are assumptions to confirm in SPEC.md:

- UTF-8 text. Rows are separated by LF; CRLF is accepted. Fields are separated by `|`, with no
  escape for a `|` inside a field.
- Rows may have different numbers of fields, and fields may be empty. Real rows arrive short when an
  assistant leaves out trailing fields, so the format does not fix a width.
- Blank lines are skipped. An empty payload is zero rows.
- No control characters (Unicode category Cc: C0, DEL and C1) except the line breaks.

Possible later tightening: invisible format characters such as bidi controls (category Cf), a row
limit, or a declared column list.

### Redirects

`redirects` is always `false` in v0, and the shape check refuses anything else. The verifier never
fetches the link, so it cannot see a redirect. A client that opens or fetches a link that matched
must not follow a redirect to another origin, and should treat one as the link not matching. The
declared flag is `findLink(manifest, linkId).redirects`. `verify` itself returns only the five fields
CLAUDE.md specifies.

### Signature and keys

PROPOSED in [docs/decisions/0001-signature-envelope.md](../docs/decisions/0001-signature-envelope.md),
not yet in SPEC.md: a detached compact JWS in the manifest's top-level `"signature"` member, header
`{"alg":"EdDSA","kid":<RFC 7638 thumbprint>}`, over the RFC 8785 canonical form of the manifest
without that member.

Keys are a JWKS in the Web Bot Auth directory format. Only `kty` `"OKP"`, `crv` `"Ed25519"` keys are
used; other key types, and keys whose `use` is not `"sig"`, are skipped. Each key's thumbprint is
computed, and a `kid` member in the JWK is ignored. `nbf` and `exp`, when present, are seconds since
the epoch: the key is not usable before `nbf` or from `exp` on.

## Limits

- No network: fetching, caching and the registry's revocation check are the client's job.
- Patterns run in the client, and the site writes them. They are held to a subset that is matched
  in time linear in the value (decision 0004, PROPOSED), so no pattern is slow: the worst one the
  limits allow takes a few milliseconds on the longest value. The time for one link still grows with
  the link's length, which `verify()` does not limit.
- Prompts are shape-checked only. v0 does not fetch prompt text or check its hash.
- The directory draft recommends that the key directory response carry its own HTTP Message
  Signatures. This verifier takes the key set it is given and does not check those.
- It is strict about encoding, so some links a lenient page would still read do not match: a raw `+`
  in a query value, a raw `&` in the payload, a bad `%` escape, or a scheme, host or path not in
  canonical form. Those links get today's treatment, so strictness costs a warning, never a wrong
  match.
