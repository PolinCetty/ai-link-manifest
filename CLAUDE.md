# AI Link Manifest

Colin's source-available protocol (code PolyForm Noncommercial, spec CC BY 4.0; commercial licenses via colin@pettybuilds.com): a signed per-site manifest (`/.well-known/ai-links.json`) declaring the
links a site hands to AI assistants, so a client can check a link's shape in code. SPEC.md is the
working spec; the original draft is a private Claude Doc.
When the two differ, ask which one wins before changing either.

## Rules

- This repo is PUBLIC. Never commit secrets, private keys, customer data, real rep briefs, or
  anything from prospects.fyi beyond the save-link shape already in SPEC.md.
- Never write that a vendor (Anthropic, OpenAI, Microsoft, Google) has agreed to, reviewed or
  supports this. Nobody has been asked yet.
- Never call a link "verified" or "safe" in docs or verifier output. Say what it does.
- The check runs in client code, never in the model; nothing in a manifest is addressed to a model.
- Data rides in the URL fragment. Keep that rule in every example.
- v0 is links only. Prompts stay in the spec as a draft section until the open question is settled.
- No em dashes in prose Colin will publish.

## Encoding and research (added 6 Dec 2026)

- ENCODING.md is the data format; `verifier/src/codec.ts` is its reference reader and writer, pinned by
  `test-vectors/encoding.json`. After changing codec.ts, run `npm run build` in `lab/` and redeploy the lab.
- research/ holds the program (README), the measurements (FINDINGS), the risk register (RISKS) and the
  literature (SOURCES). Every number in FINDINGS was measured on claude.ai through Colin's own account with
  synthetic rows. Keep it that way: no API spend, no real data, own systems only, disclosure first.
- Measure a long claude.ai composer with `textContent`, never `innerText` (innerText under-reports).
- The lab (https://ai-link-lab.vercel.app, Vercel project ai-link-lab) logs counts only.

## Build order

1. `schema/ai-links.schema.json` (JSON Schema 2020-12) matching the SPEC.md example.
2. `verifier/`: TypeScript, Node 24, no runtime deps beyond what Ed25519 needs (use `node:crypto`).
   `verify(url, manifest, keys) -> { ok, reason, linkId, effect, payloadBytes }`.
3. `test-vectors/`: JSON cases, must-pass and must-fail, one rule per failing case. The verifier's
   tests run every vector.
4. Signing tool: sign a manifest with a local Ed25519 key (key file git-ignored).
5. CI: GitHub Actions running the tests on every PR.
6. Registry check: a PR to `registry/` fetches the live manifest and verifies the signature.

Reference implementation target is prospects.fyi: the save link is
`/add?k=…#d=<rows>`. Changes there go in that repo, not here.

## Public since 10 Dec 2026

The name is still a working name. The history before the first public commit is kept in a private archive.
