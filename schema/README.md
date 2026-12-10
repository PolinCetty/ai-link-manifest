# Schema

`ai-links.schema.json` is a JSON Schema (draft 2020-12) for the v0.1 manifest in SPEC.md, "The
manifest". Every object in it is closed (`additionalProperties: false`), and every property has a
description.

## What it covers

- `version` (`"0.1"`), `origin` (a serialized https origin), `keys` (the Web Bot Auth key directory
  URL) and `contact` (an email address or an https URL).
- `links[]`: `id`, `purpose`, `template` (the RFC 6570 subset: one `{?a,b}` expression at the end),
  `query` (field name to exactly one of `enum` or `pattern`), `payload` (`in: "fragment"`, `param`,
  `format: "pipe-rows"`, `max_bytes`, `data[]`), `effect` (`none`, `confirm` or `write-with-undo`) and
  `redirects` (`false`).
- `prompts[]`, a DRAFT section that v0 does not check beyond its shape: `id`, `url`, `sha256`,
  `returns[]` and `memory` (`false`).
- `signature`, PROPOSED in
  [docs/decisions/0001-signature-envelope.md](../docs/decisions/0001-signature-envelope.md). It is
  optional in the schema so a manifest can be checked before it is signed; `verify()` refuses a
  manifest without one.

Two things the schema says differently from what its keywords suggest:

- A query rule's `pattern` must match the whole value (as `^(?:pattern)$` does in ECMAScript),
  unlike JSON Schema's own `pattern` keyword, which matches anywhere in a string.
- `max_bytes` counts UTF-8 bytes after percent-decoding the fragment value.

## What it cannot cover

JSON Schema cannot relate one field to another, so the verifier's `checkManifest`
(`verifier/src/manifest.ts`) adds these rules:

- every template is on the manifest's origin, which is in serialized form (no default port);
- `keys` is exactly `<origin>/.well-known/http-message-signatures-directory`;
- templates are written in the URL parser's canonical form;
- each template variable has a query rule, and each query rule has a variable;
- link ids, prompt ids and template paths are unique;
- `payload.param` is not also a query field;
- every prompt's `returns` names a link in the manifest;
- each `pattern` is in the subset of ECMAScript regular expressions a verifier matches without
  backtracking, and within its limits
  ([docs/decisions/0004-linear-time-patterns.md](../docs/decisions/0004-linear-time-patterns.md),
  PROPOSED). The schema states only the length limit, 256, and JSON Schema counts it in characters
  where the verifier counts UTF-16 code units, so the verifier's limit is the stricter one.

So a manifest can pass the schema and still fail `checkManifest`. `checkManifest` is meant to be at
least as strict as the schema everywhere, and the tests check both against each rule.

## Validate with it

Any draft 2020-12 validator works. The schema uses no `format` keyword and no remote references, and
it compiles in Ajv 8's strict mode (checked with Ajv 8.20.0; Ajv is not a dependency here).

There is no `$id` yet. Set one once the final name and home are chosen.

## Tests

`verifier/test/schema.test.ts` runs in `npm test` (from `verifier/`). It uses a small evaluator for the
keywords this schema uses (`verifier/test/support/json-schema-subset.ts`), which throws on any keyword
it does not implement. The tests check that:

- the example manifests in `test-vectors/manifests/` are valid;
- every property and definition has a description, and every object is closed;
- each rule the schema states is refused by both the schema and `checkManifest`;
- each cross-field rule above is refused by `checkManifest` alone.
