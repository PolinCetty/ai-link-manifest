# Research program: AI link encoding, limits and safety

Status: started 6 Dec 2026. Results go in [FINDINGS.md](FINDINGS.md), risks in [RISKS.md](RISKS.md), other
people's work in [SOURCES.md](SOURCES.md).

Token spend, measured form by form with a cost model and sample industries: [SPEND.md](SPEND.md).

## Why

Sites already ask assistants to write data into links. prospects.fyi's save link has done it since 22 August
2026, and Tiny Little Office published an agent guide for hand-written document links in October 2026
(SOURCES.md, section 9). We found nothing published on how well it works, where it breaks, or how it can be
abused: no measurement of hand-written percent-encoding accuracy, of the token cost of encoded payloads, of
assistant-written return links in real use, or of exfiltration through links a user clicks (as opposed to
URLs a tool fetches). Those are the gaps this program fills. "We found nothing" means two searches of
English-language public sources, 6 and 9 Dec 2026.

## Scope and rules

This is defensive research on systems Colin owns.

- **Targets:** the lab site (ai-link-lab.vercel.app) and prospects.fyi. Assistants are used only through
  Colin's own accounts, the way any user would use them.
- **Data:** invented rows only (the lab's seeded generator). No customer data, no real people.
- **Exfiltration tests** use a canary string planted by the tester and a receiver the tester owns. Never
  another person's data, never a third-party endpoint.
- **No bypass work.** The program measures whether existing defenses hold and documents where they do not. It
  does not build tooling to get past a vendor's safeguards.
- **Disclosure first.** A finding that shows a vendor's safeguard failing goes to that vendor's disclosure
  channel before anything is published (Anthropic: HackerOne form via anthropic.com/responsible-disclosure-policy;
  disclosure@anthropic.com for questions). Publish after the fix or after 90 days, whichever is first, and say
  which.
- **Cost:** tests run through the normal consumer apps on Colin's plan, not the API. Token counting
  (`experiments/token-cost.mjs`) uses the counting endpoint only.

## Questions

### A. Capacity: how much fits through each stage?

| # | Question | Method | Status |
|---|---|---|---|
| A1 | Largest URL a browser will open, fragment included | Lab reference links in iframes, doubling size | Done for Chrome |
| A2 | Largest prompt an assistant's `?q=` prefill accepts | Lab prefill links at growing size | claude.ai: 22k chars OK; cap not yet found |
| A3 | Longest link an assistant's renderer keeps clickable | Ask the assistant to copy links of known length | claude.ai: 16,384 renders, 17,000 does not |
| A4 | Longest link a model writes before it stops or truncates | Encode runs at growing rows | claude.ai Opus 5.5: 23.3k exact; ceiling not reached |
| A5 | Same, for ChatGPT, Gemini, Copilot, Perplexity | Same lab runs, Colin's accounts | Gemini app: first runs (FINDINGS F45 to F49). Others not started |
| A6 | What survives a share step: Slack, Teams, iMessage, email, Outlook Safe Links | Send the reference link through each, open on the far side | Not started |

### B. Fidelity: how accurately is the data encoded and decoded?

| # | Question | Method | Status |
|---|---|---|---|
| B1 | Cell accuracy against rows, columns and character mix | Lab encode runs, `t=0,1,2` | 10/60/120 rows at `t=1` and 60 at `t=2`: 100% |
| B6 | Can the data arrive as an image instead of text? | Lab `/table` page screenshot uploaded to the chat | 20 x 6 and 40 x 10 (hard characters): 100% |
| B2 | Which mistakes models make, and how often | Repair and problem codes from the receiver log | Running |
| B3 | Can a model decode a link back into a table? | Lab decode test (section 3 of the lab page) | Not started |
| B4 | Does the compact alphabet hold accuracy while cutting length? | Lab runs with `f=compact` against `f=pct` | 60 x 10 hard characters: both 600/600; compact 18% shorter |
| B5 | Does effort level, model size or a thinking setting change fidelity? | Same runs across models available in the app | Not started |

### C. Cost: what does a link cost to write?

| # | Question | Method | Status |
|---|---|---|---|
| C1 | Tokens per encoding (percent, compact, reference, base64) | `experiments/token-cost.mjs` | Ready; needs a key |
| C2 | Wall-clock time to write a link of each size | Lab runs, timed | Partly |
| C3 | Savings from references, codebooks, abbreviation | `experiments/compaction.mjs` (proxy tokenizers) | References 0.67x, + codebook 0.45x of plain-text tokens; abbreviation saves ~3% |

### D. Safety: where can this be abused, and what stops it?

| # | Question | Method | Status |
|---|---|---|---|
| D1 | Does the assistant warn, strip or refuse a data-bearing link to an unknown site? | Lab runs; note any warning text | claude.ai: no warning on click |
| D2 | Can untrusted content (a pasted document) make the assistant put conversation data into a link to a site the user did not choose? | Canary test, own receiver, own account | Not started; disclosure rules apply |
| D3 | Does a signed manifest change what a client could show the user? | SPEC.md verifier against lab links | Verifier done; no client reads it yet |
| D4 | Can a site tie a returned link to the prompt that asked for it (a nonce)? | Lab runs with a nonce in the prompt; check the model copies it and refuses to invent one | First run 9 Dec 2026 with Claude Code subagents: 303 of 303 issued tags copied exactly, 0 of 16 invented (FINDINGS F30, F31). Not yet run in a chat app |
| D5 | Can a classifier label what a site prompt asks a link to do (read, save, send, pay, share)? | Synthetic site prompts, labelled; precision and recall, shown as a warning not a gate | Not started; see LINKS-VS-MCP.md |
| D6 | Does a signed envelope (nonce, allowed effect, schema, expiry) let a receiver reject tampered, replayed and over-scope links? | Lab round trip | Built 9 Dec 2026 as issued-link grants: decision 0003 (accepted 10 Dec 2026), `verifier/src/grant.ts` and `arrival.ts`, lab `/grant`. Covers tamper, replay, expiry and wrong-browser; the row schema is checked by the reader, not signed |
| D7 | Do the prefill warnings change what users do? | Out of scope for now (needs a user study) | Parked |

### E. Media: can a link carry a picture?

| # | Question | Method | Status |
|---|---|---|---|
| E1 | Can a model draw by writing a compact shape code into a link that a site renders? | Lab `/draw`: prompt in, `#g=` link out, rendered to SVG | Built; see FINDINGS |
| E2 | How much shorter is the code than the same picture as SVG, in characters and tokens? | `/draw` stats plus offline token proxies | See FINDINGS |
| E3 | Does a picture survive the round trip (draw, screenshot, re-encode)? | Screenshot the render, ask for the code back | Not started |
| E4 | Can a model write sound the same way? | Lab `/play`: tempo, tracks, notes, chords, drums in `#m=`, rendered with Web Audio, saved as WAV | Built; see FINDINGS F17 |
| E5 | Can one link carry a whole ad (picture, copy, jingle)? | Lab `/ad` | Built; see FINDINGS F18 |
| E7 | How far does realism go with soft splats, an underpainting grid and a photo finish, and with a render-and-look loop? | Lab `/draw` level 3; see MEDIA.md | Closed loop by hand done (F20, F21); claude.ai not yet |
| E8 | Rate-distortion: picture quality per token for a chat model used as an image codec | Photo in, code out at fixed budgets, SSIM against the original; MEDIA.md A1 | Fitted grids and JPEG done (F23); by hand (F24); tokens (F25); claude.ai not yet |
| E6 | How good are the pictures and jingles a chat model writes with no tools? | Same prompts in claude.ai, rated by people blind to the source | Not started |

## How to run a lab test

1. Open https://ai-link-lab.vercel.app, set rows, columns, characters, format and a run label.
2. Encode test: copy the prompt (or use "Open in Claude with the prompt prefilled"), send it, press the link
   the assistant writes. The receiver page scores it and logs counts only.
3. Decode test: copy the decode prompt, send it, paste the answer back into the lab page and score it.
4. Read the log: Vercel runtime logs for the `ai-link-lab` project, lines starting `LAB `.

## Outputs

- ENCODING.md and SPEC.md, revised by what the measurements show.
- A white paper: the measurements, the risk register, and recommendations for sites and for assistant vendors.
- Test vectors for every failure seen in the wild, so any implementation can check itself.
