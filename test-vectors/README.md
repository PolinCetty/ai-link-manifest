# Test vectors

JSON cases that any implementation can run: links that must match their manifest, and links that
must not, each failing case breaking exactly one rule.

## Layout

| Path | What it holds |
|---|---|
| `must-pass.json` | 24 links that must match. Written by hand. |
| `must-fail.json` | 68 links that must not match, covering every reason code. Written by hand. |
| `manifests/` | The signed manifests the cases use. Generated. |
| `key-sets/` | The key sets (JWKS) the cases use. Generated. |
| `table.json` | Table cases: which column each cell of a link belongs in (ENCODING.md 6). Written by hand. |
| `patterns.json` | Pattern cases: query patterns a verifier must accept, with values they do and do not match, and patterns it must refuse (decision 0004, PROPOSED). Generated. |

## A case

```json
{
  "id": "fail-payload-in-query",
  "description": "The rows ride in the query string, where the server would receive them.",
  "manifest": "manifests/prospects-fyi.json",
  "keys": "key-sets/rfc8032-test1.json",
  "url": "https://prospects.fyi/add?k=shipper&d=Acme%20Freight",
  "expect": { "ok": false, "reason": "payload_not_in_fragment", "linkId": "save-list", "effect": null, "payloadBytes": null }
}
```

To run a case: load the `manifest` and `keys` files (paths are relative to this folder), call
`verify(url, manifest, keys)`, and compare the whole result with `expect`. The reference runner is
`verifier/test/vectors.test.ts`, and `verifier/README.md` defines every reason code and the order
the checks run in.

A case with `"read": "text"` is run on the two files as text instead: call
`verifyText(url, manifestText, keysText)`. Those cases hold a member name twice, which only the text
shows. `JSON.parse` keeps the last of the two, so the parsed value is the signed one and `verify`
passes it; a parser that keeps the first would act on the value nobody signed.

Five cases depend on the clock: the expired key (`exp` is 1 January 2000), the key that is not yet
valid (`nbf` is 1 January 2100), the expired manifest (`expires` is 1 January 2000), the manifest
not yet issued (`issued` is 1 January 2100), and the manifest valid from 2000 to 2100. The
directory-shaped key set is valid from 2000 to 2100.

## The key

Every manifest here is signed with the Ed25519 key pair published in **RFC 8032, section 7.1, TEST 1**.
Its `kid` is `kPrK_qmxVWaYVA9wwBF6Iuo3vVzz7TxHCTwXBygrS4k`, the thumbprint RFC 8037 appendix A.3 gives
for it.

This is a public test key. Its secret half is printed in the RFC, so anyone can sign anything with
it, and nothing it signs means anything outside these tests. A client must never accept it for a
real manifest. The unknown-key case uses only the public half of RFC 8032 TEST 2. No real key is in
this repo.

The key set `rfc8032-test1-duplicate-kty.json` is a text case too: the TEST 1 key with `"kty"` twice.

## The manifests

| File | Used for |
|---|---|
| `prospects-fyi.json` | SPEC.md's example manifest, signed. |
| `example-com.json` | A second origin: a `confirm` link capped at 16 bytes, and a read-only link with no payload. |
| `files-example.json` | A third origin, invented: two read-only links whose paths end in a slash, and a query pattern with a repeat inside a repeat. |
| `files-example-lookahead-pattern.json` | The same, with a pattern outside the subset of decision 0004: a lookahead. |
| `prospects-fyi-unsigned.json` | No signature. |
| `prospects-fyi-widened-after-signing.json` | `max_bytes` raised from 60000 to 600000 after signing. |
| `prospects-fyi-alg-none.json` | A header with `"alg": "none"`. |
| `prospects-fyi-version-0.2.json` | An unknown version. |
| `prospects-fyi-and-operator-template.json` | A template outside the v0 subset. |
| `prospects-fyi-redirects-true.json` | A link declaring `redirects: true`. |
| `prospects-fyi-keys-elsewhere.json` | A key directory on another origin. |
| `not-an-object.json` | A manifest that is a JSON array. |
| `prospects-fyi-window-2000-2100.json` | Signed `issued` and `expires`, valid from 2000 to 2100. |
| `prospects-fyi-expired.json` | `expires` is 1 January 2000. |
| `prospects-fyi-not-yet-issued.json` | `issued` is 1 January 2100. |
| `prospects-fyi-duplicate-origin.json` | Text case: the signed example with a second `"origin"` put in front of the real one. Not valid I-JSON on purpose. |

The `sha256` in the example's draft `prompts` entry stands in for SPEC.md's placeholder. It is the
hash of the text `Illustrative prompt text for the test vectors. Not a real prompt.` followed by a
line feed, not of any real prospects.fyi prompt.

The rows in the links are invented (Acme Freight, domains under `.example`). Nothing here comes from
prospects.fyi beyond the link shape in SPEC.md.

## Regenerating

The manifests and key sets come from `verifier/scripts/generate-vectors.ts`. Ed25519 signatures are
deterministic and the JWS header is fixed, so every run writes the same bytes. `patterns.json` comes
from `verifier/scripts/generate-pattern-vectors.ts`, where the cases are written by hand; the script
adds each pattern's size and refuses to write a case that the reference matcher or ECMAScript's own
`RegExp` disagrees with.

```sh
cd verifier
npm run vectors        # rewrite them
npm run vectors:check  # only check
```

`npm test` fails if a generated file drifts from the generator, if a manifest or key set is not used
by any case, if a reason code has no failing case, or if there are fewer than 25 cases.

## Table cases

`table.json` is for an implementation of the table reader (ENCODING.md 6). Its `packs`, `shapes` and
`options` at the top are the declarations every case is read with: four invented column packs, two
link shapes (a host and a path prefix each), and the kinds, modes and extra-column labels of an
invented site. The cases are in six lists:

| List | A case gives | And expects |
|---|---|---|
| `shape` | A link's `query` | The kind, mode, pack id, columns, labels and problem codes read from it |
| `read` | A `link`, or a `query` with the lines of a pasted answer in `text` | The rows (table, status, values by column), the repair and problem codes in order, and any skipped rows |
| `cells` | One line | Its cells |
| `rejoin` | The cells of a row that is too long, and its columns | The cells after the repair, where they were joined, and the score |
| `values` | One cell | The value without markdown marks, and whether it means not found |
| `appendOnly` | An old and a new column list | Whether the change keeps every old link readable |

In a `read` case, `payload` shows the link's rows before percent-encoding, for people; the link is what
is read. A row's `repaired`, `notFound` and `missing` lists are empty when the case leaves them out.
The reference runner is `verifier/test/table.test.ts`.

## Pattern cases

`patterns.json` is for an implementation of the query pattern subset
(docs/decisions/0004-linear-time-patterns.md, PROPOSED). It has three parts:

| Part | What it holds |
|---|---|
| `limits` | The longest pattern (256), the largest size and repeat count (2,048) and the longest value (1,024). Lengths are in UTF-16 code units. |
| `accept` | Patterns that must be accepted. Each has the values it must match in `match`, the values it must not in `no_match`, and its `size` as the decision counts it. |
| `refuse` | Patterns that must be refused, which makes a manifest holding one `bad_manifest`. `why` is one of ten short codes for people; only the refusal is part of the format. |

A pattern is matched against the whole value. Where a case has `"backtracks": true`, a regex engine
that backtracks is slow on the long values, from seconds to longer than anyone would wait, and an
implementation must still answer at once. Do not run those through such an engine to see what it
says. The file is plain ASCII, so a character outside ASCII appears as a JSON escape, and a
character above U+FFFF as two.

Three things no list of cases can show, and an implementation must still do: refuse a pattern over
256 code units before doing anything else with it, work out a pattern's size before building
anything from it, and never give a site's pattern to a general regex engine. The reference runner
is `verifier/test/pattern.test.ts`.
