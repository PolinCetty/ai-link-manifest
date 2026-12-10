# Other people's work

Status: survey of 6 Dec 2026, widened on 9 Dec 2026 (section 9, which corrects two earlier claims of
ours). Confidence marks: **[P]** primary page read; **[A]** abstract or a summary of
the primary source, full text not read; **[U]** unconfirmed (secondary source, garbled extraction or a vendor
claim). Check [A] and [U] items against the primary source before quoting them in the white paper.

## 1. Exfiltration through URLs and links

| Work | What it found | Mark |
|---|---|---|
| AgentDojo (Debenedetti et al., NeurIPS 2024), arXiv 2406.13352 | 97 tasks, 629 injection cases, some with exfiltration goals; a detector cut attack success to about 8% | A |
| InjecAgent (Zhan et al., 2024), arXiv 2403.02691 | Data theft split into extraction and transmission; once extracted, transmission succeeded about 98% of the time | A/U |
| WASP (Meta FAIR, 2025), arXiv 2504.18575 | Web agents start following an injection 16-86% of the time, finish the attacker's goal 0-17% | A |
| Silent Egress (Lan et al., Feb 2026), arXiv 2602.22450 | Injected URL-preview metadata exfiltrated with p=0.89; output checks missed 95%; allowlists worked, prompt defenses did not | A |
| The Framing Gap (Rahman and Kim, Aug 2026), arXiv 2608.27092 | Obvious injections refused 100%; the same leak framed as an "integrity signature" or config field succeeded 100%; closed allowlists and a planner/reader split held | P (abstract) |
| Gray Swan / UK AISI / US CAISI arena (Mar 2026), arXiv 2603.15714 | 464 red-teamers, 13 models; hidden harmful actions from 0.5% (Claude Opus 4.5) to 8.5% | A |
| The Attacker Moves Second (Nasr, Carlini, Tramèr et al., 2025), arXiv 2510.09023 | Adaptive attacks broke all 12 published defenses tested (71-100%) | A |
| EchoLeak, CVE-2025-32711 (Reddy and Gujral), arXiv 2509.10540 | Zero-click M365 Copilot chain: beat the injection classifier and link redaction (reference-style markdown), exfiltrated via an allowed proxy | A |
| Tenable "HackedGPT" (Nov 2025) | ChatGPT's URL check trusted bing.com redirects; data leaked one character at a time | A |
| Oasis "Claudy Day" (Mar 2026) | Hidden HTML in a claude.ai prefilled-chat URL ran when the user pressed Enter; injection fixed | A |
| Oasis "PromptFiction" (Jul 2026) | A `claude://` deep link submitted a prompt with no click; fixed, prompts now wait prefilled | A |
| "Memory Heist" (Paul, via Willison, Jul 2026) | web_fetch followed links inside fetched pages to spell out memory data; following links was removed on claude.ai | A |
| Microsoft "AI Recommendation Poisoning" (Feb 2026) | 50 prefilled `?q=` prompts from 31 companies told assistants to remember them as trusted | P |
| Rehberger (embracethered), 2023-2026 | Markdown-image exfiltration (Claude fixed Jul 2023), Claude Code DNS exfiltration (CVE-2025-55284), Mermaid exfiltration in Cursor, and more | P (titles) |

## 2. Defenses and standards

| Work | Relevance | Mark |
|---|---|---|
| Spotlighting (Hines et al., Microsoft, 2024), arXiv 2403.14720 | Marking or encoding untrusted text cut attack success from over 50% to under 2% | A |
| CaMeL (Google DeepMind, 2025), arXiv 2503.18813 | Planner and quarantined reader with capability tags on data | A |
| FIDES (Microsoft, 2025), arXiv 2505.23643 | Information-flow labels; stops AgentDojo injections at 2-3x tokens | A |
| Design Patterns for Securing LLM Agents (2025), arXiv 2506.08837 | Six patterns, including context minimization | A |
| Meta "Agents Rule of Two" (Oct 2025) | At most two of: untrusted input, sensitive data, external communication | A |
| Willison, "The lethal trifecta" (Jun 2025) | Names "a link for a user to click" as an exfiltration channel | P |
| OpenAI, "AI agent link safety" (Jan 2026) | Before an automatic fetch, checks the exact URL is in a public index; otherwise asks | P |
| OpenAI `?q=` fix, Tenable TRA-2025-22 (Jul 2025) | Auto-submit removed from prefilled ChatGPT links | P |
| Google Gemini defenses (Jun 2025) | External image URLs not rendered; suspicious links redacted | P |
| MSRC on indirect injection (Jul 2025) | Markdown-image exfiltration and some untrusted links blocked deterministically | P |
| Anthropic, prompt-injection defenses in browser use (Nov 2025) | Attack success 1.4% with current safeguards | P |
| Claude Code deep links | 5,000-character cap; "Prompt from an external link" with a character count over 1,000 | P |
| Claude Desktop `claude://` links | Prefill only, `q` cut at about 14,000 characters | P |
| Claude web fetch tool | Fetches only URLs already in the conversation; refuses credential-looking URLs; 250-character cap | P |
| WebMCP (W3C community draft, 2026) | Sites declare JavaScript tools; nearest existing "site declares what it accepts" | A |
| IETF Web Bot Auth, aipref, WIMSE drafts (2026) | Signed bot requests, AI-use preferences, agent identity; none cover links | A |
| Signed-Prompt (arXiv 2401.07612), authenticated prompts (arXiv 2602.10481) | Signing prompts; nothing binds a returned link to its prompt | A |
| OWASP Top 10 for LLM Apps 2026 | LLM01 injection, LLM02 disclosure, LLM10 improper output handling | P |
| RFC 9110 10.2.2; MDN on fragments | Fragments never reach the server and survive redirects | P |

## 3. Encoding accuracy and token cost

| Work | Finding | Mark |
|---|---|---|
| "Secret Collusion" (2024), arXiv 2402.07510 | GPT-4: 92% encoding, 54% decoding of Base64/Caesar | A |
| Verbatim transcription (Jan 2026), arXiv 2601.03640 | Exact copy falls off a cliff with length: 63% at 100 items, 7% at 500 | A/U |
| TOON format benchmarks; arXiv 2603.03306, 2605.29676 | Fewer tokens than JSON for reading; for writing, JSON wins and accuracy drops | U / A |
| LLMLingua-2 (2024), arXiv 2403.12968 | Prompt compression holds at 5-7x for reading tasks | A |
| "Language Modeling Is Compression" (DeepMind, 2024), arXiv 2309.10668 | Models as compressors; nothing on codebooks a site hands a model | A |
| DeepSeek-OCR (Oct 2025) and Glyph (Oct 2025) | Text rendered as an image can cost fewer vision tokens than the text itself ("optical compression") | U (from memory, not re-checked this session) |
| Tokenizer variance (arXiv 2601.11518) | Token counts for the same text differ sharply by model family | A |

We found no published measurement of how accurately an assistant hand-writes percent-encoding, or of what a
percent-encoded payload costs in tokens (searched 6 Dec and again 9 Dec 2026). The closest are Base64Bench
(base64, not percent-encoding) and the list of "rules agents break first" in Tiny Little Office's agent guide,
which has no numbers. Both are in section 9.

## 4. Open-source red-teaming tools worth borrowing from

From general knowledge, not re-checked this session.

| Tool | What to borrow |
|---|---|
| garak (NVIDIA) | Probe/detector split: a probe sends inputs, a detector scores outputs. Our lab already splits prompt (probe) and receiver (detector) |
| PyRIT (Microsoft) | Converters that re-encode one attack many ways (base64, leetspeak, ROT13): the same idea as our encodings, used to test whether a defense only sees surface form |
| promptfoo | Declarative test matrices (prompt x model x assertion) and plugins for data-exfiltration checks; a format for our run matrix |
| Inspect (UK AISI) | Logged, reproducible evals with fixed datasets and scorers; the model for publishing our runs |
| AgentDojo | Paired utility and security scores; every safety measure should report what it costs the legitimate task |

## 5. Gaps this program fills

1. Accuracy of hand-written percent-encoding (and compact, base64url) as payload length grows.
2. Token cost of those encodings.
3. How intact assistant-written return links are in real use (renderer caps, prefill caps, truncation).
4. A way for a site to declare the link shapes it accepts, and to bind a returned link to the prompt that asked
   for it.
5. Exfiltration through a link the model writes for a user to click, as opposed to a URL a tool fetches.

## 6. Where to send the white paper

OWASP GenAI Security Project; IETF webbotauth, wimse and aipref lists; the W3C WebMCP threat model; Anthropic's
disclosure channel first for anything about Claude (README.md, disclosure rules). Academic: IEEE SaTML, USENIX
Security, the DLSP workshop.

## 7. Prior art: data in links, and models drawing in text

Surveyed 6 Dec 2026. P = primary page opened, A = abstract or search summary only. Check A items before citing.

| Work | What it is | Tag |
|---|---|---|
| lz-string (`compressToEncodedURIComponent`), github.com/pieroxy/lz-string | MIT; URI-safe compressed output | P |
| TypeScript Playground `#code/`, typescriptlang.org/_playground-handbook/url-structure.html | Editor contents in the fragment via lz-string; closest "decode from fragment" convention | A |
| mermaid.live `#pako:`, dbdiagram | Deflate + URL-safe base64 in the fragment | A |
| itty.bitty.site, github.com/alcor/itty-bitty | Whole pages compressed into the fragment | P |
| Excalidraw `#json=<id>,<key>` | Fragment holds the decryption key, not the data | A |
| PlantUML text encoding, plantuml.com/text-encoding; Kroki, kroki.io | Diagram source deflated and base64-like in the path, rendered by a server | P |
| QuickChart, quickchart.io/documentation | Chart config in `?c=`, rendered by a server | P |
| JSONCrush, github.com/KilledByAPixel/JSONCrush | MIT; 103-byte JSON to 82 bytes URI-encoded (lz-string 112, Rison 108); slow above about 10K characters | P |
| Rison, URLON, JSON->URL | Compact JSON notations for URLs; closest to our uncompressed rows | A |
| Prompt prefill `?q=` (ChatGPT, Claude, Perplexity, Copilot, Grok); Microsoft "AI Recommendation Poisoning", 10 Feb 2026 | Human-written prompts into assistants: the opposite direction; 50 injection prompts from 31 companies in 60 days | P |
| Tenable TRA-2025-22 | `?q=` prompt injection in ChatGPT | A |
| dfinity public-multidex issue 90 | Raw fragment copied into model context: decoded fragments are untrusted | A |
| IETF drafts: draft-boone-prompt-uri-scheme, draft-narvaneni-agent-uri, draft-levy-llm-uri-scheme | AI URI schemes; none about data in URLs | P/A |
| SVG generation: StarVector/SVG-Bench (arXiv 2312.11556), SVGenius (2506.03139), LLM4SVG (2412.11102) | Benchmarks of models writing SVG | A |
| Simon Willison's pelican-on-a-bicycle test | Models write SVG directly; informal longitudinal benchmark since Oct 2024 | A |
| "Sparks of AGI" TikZ unicorn (arXiv 2303.12712) | Model writes code another tool renders | A |
| ASCIIEval (2410.01733), ASCIIBench (2512.04125) | ASCII art recognition and generation | A |
| DeepSeek-OCR (2510.18234), Glyph (2510.17800) | Text compressed into images for the model to read: the reverse of draw-by-link | A/P |

| Pollinations markdown trick, image.pollinations.ai/prompt/{prompt} | A prompt has ChatGPT write a markdown image URL holding a text description; Pollinations' server generates the image with its own image model. Community workaround, 2024-2025 | A |
| n8n QuickChart agent template (n8n.io/workflows/2400) | The agent calls a tool to build a chart config, then puts a QuickChart URL in its reply | A |
| ChatMusician (arXiv 2402.16153) | A LLaMA2 model trained to write music as ABC notation text; rendered to audio in Python | A |

What is and is not new. The neighbours split three ways:

1. **Another AI makes the picture** (Pollinations): the model writes a description; a server's image model
   draws it. The model authors none of the picture.
2. **A program builds the link** (Kroki, PlantUML, mermaid.ink, the n8n QuickChart agent): these formats need
   deflate and base64, which a model cannot compute in its head, or the published setups use a tool call.
3. **The model writes the picture as code, shown somewhere else** (pelican SVGs, TikZ, ChatMusician's ABC
   music): the model authors every element, but the code is run or rendered by a separate step, not a link.

4. **The model writes a link-safe document by hand and a page decodes it from the fragment** (Tiny Little
   Office, October 2026; section 9): the same route the lab takes. Its guide tells agents to hand-write
   percent-encoded documents after the `#`, and its apps include a pixel-art grid, a shape table with
   keyframes, and a spreadsheet of pipe rows.

**Correction, 9 Dec 2026.** This section used to say we found no work that combines a model authoring every
element as plain answer text, a code made to be written by hand and link-safe, and a page that decodes it in
the browser from the fragment. Tiny Little Office does all three for drawings and tables, and published first.
What we still have not found elsewhere is narrower: music written this way (its ten apps have none), a
codec benchmark across such codes, and measurements of how well assistants write them. Say "we found none",
not "nobody has", and say what the search covered.

## 8. Links vs MCP, and bounding agent actions

| Work | Relevance | Tag |
|---|---|---|
| Anthropic, "Advanced tool use" (24 Nov 2025) | 58 tools across 5 servers used about 55K tokens up front; tool search cut about 77K to 8.7K | P |
| Anthropic, "Code execution with MCP" (4 Nov 2025) | 150,000 to 2,000 tokens in an illustrative case | P |
| Invariant Labs, MCP tool poisoning (1 Apr 2025) | Poisoning, rug pulls, shadowing; approval dialogs hid arguments | P |
| MCPTox (arXiv 2508.14925) | 1,312 cases, 20 agents: 36.5% average, 72.8% peak attack success | A |
| MCP spec, Security Best Practices (draft) | Confused deputy, token passthrough, SSRF, scope minimisation | P |
| MCP Apps (SEP-1865), OpenAI Apps SDK, WebMCP (W3C CG draft), A2A | Adjacent standards; sandboxed UI, page-registered tools, agent cards | A |
| CamoLeak (CVE-2025-59145), Reprompt, ChatGPhish | Link and image-URL exfiltration incidents | A |
| CaMeL (arXiv 2503.18813) | Capabilities from the trusted query; 77% vs 84% task success on AgentDojo | P |
| FIDES (arXiv 2505.23643) | Information-flow labels, deterministic policy checks | A |
| Progent (arXiv 2504.11703) | Tool-call DSL; attack success 41.2% to 2.2% | A |
| AgentSpec (arXiv 2503.18666), ShieldAgent (arXiv 2503.22738) | Runtime rules; guard model at 90.1% recall, 4.8% false positives | A |
| Invariant Guardrails, toxic flow analysis | Rules over event sequences in a proxy | A |
| Cedar in Amazon Bedrock AgentCore Policy | Every MCP call checked against side-effect-free policy | A |
| ETDI (arXiv 2506.01333), draft-sharif-mcps-secure-mcp | Signed tool definitions and messages | A |
| draft-niyikiza-oauth-attenuating-agent-tokens, draft-asor-wimse-agent-delegation-chain, arXiv 2603.24775 | Attenuable capability tokens (macaroons, Biscuit) for agents | A |
| Design patterns for securing LLM agents (arXiv 2506.08837) | Action-Selector, Plan-Then-Execute | A |
| Signed-Prompt (arXiv 2401.07612), authenticated prompts (arXiv 2602.10481), Spotlighting (arXiv 2403.14720) | Prompt provenance and marking | A |
| LTL model checking of LLM plans (arXiv 2510.03469), Lean4Agent, VeriPlan | Formal checks of agent plans; translation to the formal model is itself done by a model | A |

## 9. Sweep of 9 Dec 2026: who else has assistants write data into links

A second, wider search, run because the white paper and a public page said we had found no earlier
publication of the technique. That sentence was wrong. English-language public sources only; a search that
finds nothing proves nothing. P = primary page or file opened in this sweep, U = seen only in a search
summary.

### 9.1 Assistant-written data links

| Work | What it is | How close | Mark |
|---|---|---|---|
| **Tiny Little Office** (Aboard), tinylittleoffice.com/llms.txt, repo github.com/aboard-io/tinylittleoffice (MIT) | An office suite "whose documents live entirely in their links". Its agent guide tells a model to write the document, percent-encoded, after `#doc=`. The sheet example is pipe-separated cells with rows joined by `%0A`. Ten apps, among them sheet, draw (pixel grid), anim (shape table and keyframes). It says of its own links: "a hand-written link is checked by nothing." Repo created 5 Oct 2026; the guide first committed 11 Oct 2026 (GitHub API). | **The same transport and the same row syntax family, published about five weeks before our first draft.** Differences below. | P |
| Simon Willison on Tiny Little Office, 15 Oct 2026, simonwillison.net/2026/Oct/15/latex/ | Notes the fragment trick and the agent guide, and shows a link Claude made from it | Confirms it was widely seen | P |
| LiaScript, "Teach Your AI to Generate LiaScript Previews", 20 Aug 2024 | A prompt that has an assistant base64 a course and append it to a preview URL in the query, as a markdown link, with no tool | An earlier published prompt for a hand-written data link; base64 in the query, a whole document, nothing saved | P |
| draw.io AI instructions and jgraph/drawio-mcp | Claude builds an `app.diagrams.net/#create=` link with code execution | A data-carrying fragment link in an answer, built by code, not by hand | U |
| Things 3 URL scheme `things:///json?data=` used with coding agents | An agent's plan becomes a JSON list of to-dos in one URL that the app imports | Rows in a URL that the receiver saves; a native app, built by a tool | U |
| SmallDocs (sdocs.dev), 2026 | Markdown compressed into the fragment, pitched for agent-written documents; the link is made by a CLI | Fragment documents for agents, code-built | U |
| Gmail compose, Calendar template, GitHub new-issue, mailto and form-prefill links written by chatbots | Assistants have filled site-defined query templates for years (Willison TIL, 12 Mar 2024) | Query, server-received, one record | P (the TIL) |
| Markdown image and link exfiltration (Willison, 14 Apr 2023; Rehberger) | The same channel documented as an attack | Shows "a model can be made to write data into a URL" was public three years ago | P |

**What Tiny Little Office does not do, as far as its guide shows:** it is one product's format, not a
site-neutral one; the link is the document and nothing is saved to an account; the header row travels inline
where ours names the table shape in the query and maps cells by position; there is no signed manifest and no
check a client can run; there are no published measurements. Those are the parts we can still say we have
not found elsewhere. prospects.fyi has had assistants write save links since 22 Aug 2026 (its private commit
history), so the two were arrived at independently; that date is a fact about our own work, not a claim to
be first.

### 9.2 A site declares its link shapes in a file

| Work | What it is | How close | Mark |
|---|---|---|---|
| Agent Deep Link Protocol, github.com/0-CYBERDYNE-SYSTEMS-0/agent-deeplink-protocol (created 5 Mar 2026, draft, MIT) | `/.well-known/deep-links.json` with URL templates, typed parameters and examples; tells agents to check it before building a URL for a known domain | The closest to the manifest idea. Unsigned, navigation links in the query only, no client check, no visible adoption | P |
| Apple `apple-app-site-association` | A well-known JSON of URL patterns (path, query, fragment since iOS 13) that the OS checks in code before routing a link | A client checking a link against a site-published pattern file; for app routing, not signed today | U |
| schema.org Actions (`potentialAction`, `urlTemplate`), OpenSearch description documents, Web Share Target, Android App Actions | Twenty years of sites declaring URL templates with named inputs for software to fill | Declared templates; in-page or in-app, unsigned | U |
| A2A agent cards with JWS signatures | A signed agent-facing well-known JSON | Signed, but describes an agent's endpoints, not link shapes | U |
| MCP Server Cards, SEP-2127 (created 21 Jan 2026) | A server card and `/.well-known/ai-catalog.json`; unsigned; says clients cannot trust a static manifest for safety decisions | Adjacent discovery file | P |
| draft-han-ai-manifest-02 (2 Jun 2026), draft-aiendpoint-ai-discovery-01 (28 Jul 2026) | `/.well-known/ai-manifest.json` and `/.well-known/ai`; capabilities and UI hints; unsigned | Discovery, no link shapes | P |

We found no earlier signed file in which a site declares the shapes of assistant-written links so that a
client can check one link in code. Every ingredient exists separately. The manifest is a new combination,
not a new idea, and the white paper should say it that way.

### 9.3 Crafted links aimed at assistants, 2026 additions

Already listed in section 1: Claudy Day, PromptFiction, the web_fetch chain, AI Recommendation Poisoning.
Added by this sweep:

| Work | What it found | Mark |
|---|---|---|
| Tenable TRA-2025-22, detail | A `?q=` query was inserted and submitted with no confirmation; the fix added auto-submit protection keyed on the `Sec-Fetch-Site` header | P |
| Varonis "CoSnitch", 18 Aug 2026, CVE-2026-24301 | Copilot Personal: `q` only filled the box, an undocumented `autorun=1` ran it on load; patched the day of publication | P |
| Varonis "Reprompt" (Jan 2026) | Patched in the 13 Jan 2026 updates; consumer Copilot only | U |
| Proofpoint "CursorJack", Adversa "DeepJack" (Mar 2026) | `cursor://` deep links that install an MCP server after a click and one confirmation | U |
| Koi "ShadowPrompt" (26 Mar 2026) | Any page could inject a prompt into the Claude Chrome extension; fixed in 1.0.41 | U |

The pattern across vendors this year: a prefilled prompt now waits for the person to send it. That is the
same rule decision 0003 proposes for the receiving page: arriving is not agreeing.

### 9.4 How assistants treat links in their answers

| Work | What it documents | Mark |
|---|---|---|
| OpenAI, "Keeping your data safe when an AI agent clicks a link", 28 Jan 2026 | Before an agent retrieves a URL on its own, the exact URL is checked against an index of public URLs; otherwise the person sees a warning that the link is not verified and may include information from the conversation | P |
| ChatGPT link opening, 14 to 15 Oct 2026 (seroundtable.com) | For about a day links opened with `noopener,noreferrer` and without the `utm_source` tag; reported as a bug and reverted. No OpenAI statement | P (third party) |
| Gemini link tagging, Sep 2026 (ppc.land, 1 Nov 2026) | `utm_source=gemini` appeared for about three weeks and stopped; the iOS app sends no referrer | P (third party) |
| Claude web fetch tool documentation | Claude cannot fetch URLs that appear only in its own output; URLs over 250 characters are refused; credential-looking URLs are refused unless the user supplied them. Governs fetching, not clicking | P |

Consequence for a receiving page: neither a tag nor a referrer can be relied on to say a link came from an
assistant. We found no vendor statement about fragments in answer links.

### 9.5 Copying exact strings through a model

| Work | What it found | Mark |
|---|---|---|
| Base64Bench (LessWrong, 5 Oct 2025) | 1,700 samples, no tools: exact encode and decode 75.9% (Claude 3.7 Sonnet), 73.7% (Sonnet 4), 65.8% (GPT-5, minimal reasoning); no model succeeded on very long random strings | P |
| "When Copying Is Hard", arXiv 2610.28393 (20 Oct 2026) | A benchmark of verbatim span copying; reports frequent errors and a decoding fix | P (abstract) |
| "Copying Under Repetition", arXiv 2610.26722 (Oct 2026) | Frontier models copy random text almost flawlessly but overrun or truncate long runs of one character | P (abstract) |
| hiroshi.dev, 5 Dec 2026 | Small open models only: exact copy 52 to 78% over 800 prompts each, worse with length | P |
| ship.fail, 29 Dec 2025 | Argues UUID copying is reliable; no measurements | P |

We found no paper that measures exact-copy fidelity of current chat assistants by length and alphabet in
answer text, and no study of signed links or capability tokens relayed through an assistant's answer. The
model benchmark in FINDINGS.md is a first small look at both.

