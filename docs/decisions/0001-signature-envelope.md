# 0001. Where the manifest signature rides

**Status: ACCEPTED** by Colin Petty on 10 Dec 2026, as built. Points listed as open below keep the values chosen here and can be revisited. The reference verifier and the
test vectors implement it now, so it can be judged on working code.

Date: 26 Nov 2026

## Context

SPEC.md says the manifest at `/.well-known/ai-links.json` "is signed with an Ed25519 key" and that
the key is published in the Web Bot Auth key directory format. It does not say where the signature
rides or which bytes it covers, and a signer and a verifier cannot agree without both.

The answer has to:

- keep the manifest one plain JSON file that people, the schema and diff tools can read;
- survive copying: into the registry, through caches, into a client's offline snapshot and into test
  vectors, so anyone holding the file and the key can check it later;
- reuse what exists (Ed25519, JOSE and the Web Bot Auth key directory), so a client needs no new key
  code;
- give one signed form per manifest and key, so test vectors and the registry's hashes stay stable.

## Proposal

1. The manifest has a top-level member `"signature"` whose value is a detached JWS in compact
   serialization (RFC 7515, appendix F): `BASE64URL(header) + ".." + BASE64URL(signature)`. The
   middle part, the payload, is left empty.
2. The protected header is exactly `{"alg":"EdDSA","kid":"<thumbprint>"}` and nothing more: no `crit`,
   no `typ`. `kid` is the RFC 7638 JWK SHA-256 thumbprint of the signing key's public JWK, which is
   also how Web Bot Auth names keys (RFC 8037 appendix A.3 for Ed25519).
3. The payload is the UTF-8 bytes of the RFC 8785 (JCS) canonical form of the manifest with the
   top-level `"signature"` member removed.
4. The signing input is the usual JWS one, `BASE64URL(header) + "." + BASE64URL(payload)`, signed
   with Ed25519 (RFC 8032).
5. The key comes from the JWKS at the manifest's `"keys"` URL, which must be the manifest's origin
   followed by `/.well-known/http-message-signatures-directory`. Only `kty` `"OKP"`, `crv`
   `"Ed25519"` keys are used. The verifier computes each key's thumbprint itself and ignores any
   `kid` member in the JWK. A key's `nbf` and `exp`, when present, bound when it may be used.

The signed example in `test-vectors/manifests/prospects-fyi.json`, made with the public RFC 8032
TEST 1 key, has this header:

```json
{"alg":"EdDSA","kid":"kPrK_qmxVWaYVA9wwBF6Iuo3vVzz7TxHCTwXBygrS4k"}
```

## How a client checks it

1. Take `"signature"` out of the parsed manifest. Split it on `"."`: three parts, the middle one empty.
2. Decode the header (strict base64url, UTF-8, JSON). It must be exactly `alg` `"EdDSA"` and a
   43-character `kid`.
3. Fetch the key set from the `"keys"` URL on the manifest's own origin, find the Ed25519 key whose
   thumbprint equals `kid`, and check its `nbf` and `exp`.
4. Canonicalize the manifest without `"signature"` with JCS, base64url the bytes, and check the
   Ed25519 signature over `header-b64 + "." + payload-b64`.

The reference code is `verifyManifestSignature` in `verifier/src/signature.ts`, and signing is
`signManifest` in `verifier/src/sign.ts`.

## Why this shape

- One file and one fetch, and the file stays readable JSON that the schema checks as it is.
- The signature travels with the file. A copy in the registry or a cache can be checked later
  without the HTTP response that delivered it.
- JCS makes the signature independent of whitespace and member order, so pretty-printing or
  re-serializing the file does not break it.
- Ed25519 is deterministic and the header is fixed, so a manifest and a key give exactly one
  signature. Test vectors and registry hashes stay put.
- JWS and JCS have implementations in most languages. A signer with any JOSE library signs the JCS
  bytes and drops the payload part to get the detached form.

## Alternatives considered and rejected

**RFC 9421 HTTP Message Signatures on the response.** The site would sign the HTTP response that
serves the manifest (`Signature` and `Signature-Input` headers, with `Content-Digest` over the
body), the way Web Bot Auth signs requests and its own directory response. Rejected because the
signature then belongs to one HTTP exchange, not to the file: a copy in the registry, a cache or an
offline snapshot can no longer be checked, CDNs and proxies can drop or rewrite headers, and clients
would need RFC 9421 and RFC 9530 code where JWS is enough. Worth revisiting only if the clients
that matter already have that code for Web Bot Auth.

**A sibling signature file, such as `/.well-known/ai-links.json.sig`.** Signing the raw file bytes
needs no canonicalization, which is a real advantage. Rejected because two files must be fetched and
deployed together and can drift (a cache serves the new manifest with the old signature), the
registry would have to track two objects, and any reformatting of the manifest breaks the signature.

**The whole file as a JWS, payload attached.** Serving a compact or JSON-serialized JWS whose
payload is the manifest. Rejected because the file stops being readable JSON: people and the schema
would see base64, and every tool would have to unwrap it first.

**JWS JSON serialization inside the manifest**, as in `"signature": {"protected": "...",
"signature": "..."}`. It is equivalent to the compact detached form with one more level of
structure. The compact string is shorter and easier to copy; either would work.

**RFC 7797 unencoded payload (`"b64": false`).** It signs the JCS bytes directly instead of their
base64url form. Rejected because it needs `crit` handling and fewer libraries support it, for no
gain when the payload is detached anyway.

**Other signature formats** (minisign, SSH signatures, COSE, Sigstore). Rejected because each brings
its own key format, and the spec asks for the Web Bot Auth directory so clients need no new key
code.

**Carrying the key in the header** (`jwk`, `x5c`, `jku`). Rejected because the key must come from
the domain's own directory. A key inside the signed object proves nothing about who controls the
domain.

## Amendment, 9 Dec 2026: expiry and strict JSON

Two gaps in the proposal above, found while reading it as an attacker would. Both are closed in the
reference verifier and covered by vectors. Both are part of this decision, accepted on 10 Dec 2026.

**1. A signed manifest never went stale.** The signature proves who wrote a manifest, not that it is
the current one. Anyone who once fetched a signed manifest that allowed more than the site allows
today can serve it again for as long as the signing key is published. That is a rollback, and a
client has no way to notice.

- The manifest gains two optional signed members, `issued` and `expires`, in whole seconds since the
  Unix epoch. `expires` must be later than `issued`.
- A client refuses a manifest whose `issued` is more than five minutes ahead of its clock or whose
  `expires` has passed: reason `manifest_not_valid_now`.
- `verify(url, manifest, keys, { now, requireExpiry })`: with `requireExpiry` a manifest that has no
  `expires` is refused too. The default accepts it, so manifests written before this amendment still
  verify.
- Recommended: a client sets `requireExpiry`, and a site re-signs at least every 30 days. Rotating the
  key remains the way to kill a manifest before it expires.

**2. The same member name twice.** JCS (RFC 8785) takes its input from I-JSON, which forbids an object
with two members of the same name. `JSON.parse` does not refuse one. It keeps the last. So a manifest
text with a second `"origin"` put in front of the signed one verifies here, because the value this
verifier sees is the signed one, while a parser that keeps the first hands its caller the origin
nobody signed. Two parsers, one signature, two meanings.

- `parseStrictJson(text)` refuses text with a repeated member name at any depth (names compared after
  unescaping), text over 1,048,576 characters, and nesting deeper than 32.
- `verifyText(url, manifestText, keysText, options)` runs it on both files and then `verify`. A
  repeat, or text over either cap, is reason `duplicate_json_member`.
- A client must check the text it fetched, not a value some other layer already parsed. `verify` on a
  parsed value stays available for tests and for callers that parsed strictly themselves.

Vectors: `fail-manifest-expired`, `fail-manifest-not-yet-issued`, `pass-manifest-inside-its-window`,
and the two text cases `fail-duplicate-origin-in-manifest-text` and
`fail-duplicate-member-in-key-set-text` (test-vectors/README.md, "A case").

## Open points for Colin

1. **`"EdDSA"` or `"Ed25519"`.** RFC 9864 (October 2025) registered the fully-specified JOSE alg
   `"Ed25519"` and marked `"EdDSA"` Deprecated, meaning new deployments should use the replacement.
   The brief asked for `"EdDSA"`, so the code uses it. Switching is a one-line change plus
   regenerated vectors, and is cheapest before anyone signs a real manifest.
2. **Explicit typing.** RFC 8725 recommends a `typ` header so a signature made for one purpose cannot
   be passed off as another. It is left out because the name is a placeholder; a value such as
   `"ai-links+jws"` could come with the final name.
3. **Where the keys live.** The verifier requires `"keys"` to be the origin's
   `/.well-known/http-message-signatures-directory`. SPEC.md shows that URL in its example but does
   not state it as a rule. Pinning it means a planted key needs control of that well-known path,
   not just any path on the site.
4. **What the signature proves.** The key comes from the same origin as the manifest, so a valid
   signature shows that whoever controls the site's well-known paths published this manifest. It
   does not stop someone who controls those paths. The registry's dated record of manifest hashes
   (and, if added, keys) is what makes a change visible.
5. **Key validity.** The verifier honors `nbf` and `exp` on a key. The Web Bot Auth directory draft
   shows those members in its example but does not say how a verifier should use them.
6. **I-JSON.** JCS assumes I-JSON (RFC 7493): no duplicate member names, well-formed Unicode
   strings, numbers that fit a double. The manifest only uses small integers, but a signer should
   canonicalize the same object it publishes.

## Consequences

- If accepted, SPEC.md needs a "Signature" section describing the above.
- The signing tool (build order step 4) wraps `signManifest` with a local, git-ignored key file.
- If rejected, the change stays inside `verifier/src/signature.ts`, `verifier/src/sign.ts`, the
  schema's `signature` member, and regenerated test vectors.
