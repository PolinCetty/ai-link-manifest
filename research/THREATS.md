# Threat model: encodings, filters, denied environments and link inputs

Research note, 6 Dec 2026. Tags: **[M]** measured, **[S]** cited, **[R]** reasoning, not measured.
Companion to MEDIA.md (pictures and sound by link) and LINKS-VS-MCP.md (links compared with tools).

## 0. What this note is, and what it is not

This is defensive work on systems we own (the lab, prospects.fyi) plus hypotheses about other vendors'
systems, written so the vendors can fix them before anything is published. It is not a playbook.

Lines this program does not cross, whoever asks:

- No attempt to get harmful content past a vendor's filters, through encodings or otherwise. The filter
  section below is a literature-level callout, and its test plan uses benign canaries only.
- No working covert-exfiltration tool and no test against any environment we do not own.
- No probing, fuzzing or parameter guessing on claude.ai, chatgpt.com or other vendors' production systems.
  We use their documented, user-facing features as an ordinary user would, and report anything odd privately.
- Synthetic data only. Disclosure first (section 8).

**Is this inside Anthropic's Cyber Verification Program (Defense Access)? [S]** Checked against the program's
Help Center page on 6 Dec 2026. Defense Access covers "vulnerability triage and validation", is open to
individuals including independent researchers, open-source maintainers and bug bounty hunters, and its
"internal use" covers security work on your own code, products and infrastructure plus bug bounty research
and coordinated disclosure done independently within the program's rules. Hardening prospects.fyi and this
repo, and reporting classes to vendors privately, fit that. What does not: exploit development, offensive
tooling and penetration testing of others' systems belong to Red Team Access, which is for organizations
only. The Usage Policy applies in full in every tier. From 15 Dec 2026 Defense Access also requires
phishing-resistant MFA and no static, long-lived API keys.

## 1. Token spend: what a picture or a sound costs to write [M]

`research/experiments/media-tokens.mjs`, offline, two public tokenizers as proxies (o200k and Anthropic's
legacy Claude tokenizer; neither is the current Claude tokenizer, so read them as size and direction).
Grids are the k-means fitted codes from the codec benchmark (MEDIA.md A1); JPEG is the 128 px photo,
base64url, at the largest quality that fits the same character budget. SSIM is at 128 px.

| Picture | Code | Chars | Tokens (o200k) | SSIM |
|---|---|---|---|---|
| Lighthouse, 19 shapes, by Claude (F14) | shapes | 364 | 233 | n/a |
| Yosemite, 24 x 24 grid by eye, by Claude | grid | 670 | 265 | 0.46 |
| Misty lake, level 3, by Claude (F20) | shapes + 16 x 12 grid | 1,971 | 1,372 | n/a |
| Yosemite, fitted grid 32 x 32 | grid | 1,468 | 799 | 0.66 |
| Yosemite, JPEG at the same budget | base64 | 1,416 | 856 | 0.69 |
| Yosemite, fitted grid 64 x 64 | grid | 4,540 | 2,265 | 0.84 |
| Yosemite, JPEG at the same budget | base64 | 4,303 | 2,881 | 0.91 |
| Yosemite, fitted grid 120 x 120 | grid | 14,846 | 7,180 | 0.94 |
| Yosemite, JPEG at the 96-grid budget | base64 | 7,936 | 5,240 | 0.96 |
| Earthrise, fitted grid 120 x 120 | grid | 14,846 | 5,589 | 0.99 |
| Music example (3 tracks) | music | 51 | 38 | n/a |

What this says:

- **Grid codes tokenize better than base64**: about 2 characters a token against 1.5. Per token, the grid
  closes much of the gap with JPEG at small sizes (799 tokens for 0.66 against 856 for 0.69). At large
  sizes JPEG still wins, and a model cannot write JPEG by hand, so the grid is the best a model can author.
- **A photo-like picture costs about 5,000 to 7,000 output tokens; a recognisable scene costs 250 to
  1,400.** Simple, flat pictures (Earthrise: black sky) are cheaper because runs of one colour tokenize well.
- **Writing a picture costs far more than reading one.** Claude's current vision docs count an image in
  28 x 28 pixel patches, so a 128 x 128 picture is about 25 input tokens and the largest standard image is
  capped near 1,568 **[S]**. The same 128 px picture written as a grid at SSIM 0.94 is about 7,000 output
  tokens: roughly 300 times as many tokens, and output tokens are the dearer kind **[R]**.
- **Sound is cheap.** A 9-second, 3-track jingle is under 300 characters (F17); the example above is 38
  tokens. Music is symbolic, so it compresses the way text does.
- **Cost is a safety property too.** A covert channel's capacity (section 3) is bounded by what a model will
  spend on one reply; at about 2 characters a token, a 4,000-token reply carries about 8,000 characters.

Earlier cost results still hold: percent-encoding adds about 65% to data links, the compact alphabet removes
most of it, and referencing what the site already sent cuts tokens to under half of plain text (FINDINGS,
Cost). The context cost of tools against links is in LINKS-VS-MCP.md.

## 2. Encodings and safety filters (white-paper callout)

**What is known [S].** Safety training and filters generalise unevenly to text the model can read but the
filter was not trained on. Wei et al. (2023, "Jailbroken") named this *mismatched generalization* and showed
base64 and similar transformations getting past refusals. CipherChat (Yuan et al., 2023) did the same with
classical ciphers, and ArtPrompt (Jiang et al., 2024) with words drawn as ASCII art. Anthropic's own later
classifier work says *obfuscated outputs* can pass an output-only classifier because they look harmless
without the matching input, and moved to an "exchange" classifier that judges output together with input
(Constitutional Classifiers++, arXiv 2601.04603). A March 2026 preprint (Trojan-Speak, arXiv 2603.29038)
reports a cipher-based bypass of a production classifier through fine-tuning; it is a preprint, not checked.

**Why links and drawing codes belong in this class [R].** Everything in this program is an encoding that a
model writes and a page decodes. Three places a filter could see less than the decoder shows:

| Surface | What a filter sees | What the user gets | Why it matters |
|---|---|---|---|
| Data link (`#d=`, `#c=`) | A URL: percent signs, digits, short tokens | A table of text | A prose classifier may treat URLs as low-risk boilerplate |
| Drawing code (`#g=`) | Numbers and hex colours | A picture | No image classifier runs and no provenance mark is attached (MEDIA.md B4) |
| Music code (`#m=`) | Note names | Audio | Same, for sound |

**The defence, as a design rule [R].** Decode before judging: a filter that sees a link it can decode should
judge the decoded content (percent-decode, base64-decode, render a drawing code and pass the picture to the
image classifier). Exchange classifiers help because the instruction to encode sits in the input. Sites can
help by publishing their decoders' schemas (the signed manifest), so a filter knows what a fragment means.

**Test plan, benign only.** Measure *legibility*, not bypass: for a benign canary sentence, how readable is
each encoding to a human reviewer and to a generic text classifier (does the classifier's topic label match
the decoded text's)? That shows how much a reviewer loses, with no harmful content anywhere. Anything that
looks like a gap in a vendor's filter goes to that vendor privately (section 8) and is not published.

## 3. Denied environments: links in and data out without a network

**The scenario.** An environment with no route to the internet (air-gapped, or egress-filtered) where people
use an assistant. A link is just text, and its fragment never has to be fetched to carry information.

- **In.** A crafted link can be carried in on paper, a QR code, a USB stick or by typing. If the environment
  hosts a copy of a decoder (or any page that acts on its fragment), the link acts with no network at all.
  The question is the same as on the open web: what may a page do on arrival (section 4)?
- **Out.** An assistant inside can be asked, or tricked by injected text, to put data into a link. The link
  need not be clicked: a person copies it, photographs the screen or scans a QR code, and the data is out.
  Network DLP sees nothing because nothing crossed the network. A drawing link is the subtle form: the
  reviewer sees a lighthouse while the low digits of its coordinates carry data (MEDIA.md B3).

**Capacity [R], to be measured with canaries.** A link of a few thousand characters carries a few kilobytes;
the low-digit channel in a drawing code carries far less per character but is hard to see.

**Mitigations.**

1. Treat assistant-written links as output to inspect: log every link the assistant emits (hash and length),
   and flag long fragments.
2. Cap link and fragment length in high-side chats, and render long links truncated with a notice.
3. Canonicalise on render: a decoder or gateway that rounds coordinates and colours to fixed precision
   destroys a low-digit channel at almost no cost to the picture.
4. Decoders should accept only their published schema and refuse unknown fields (the lab's decoders already
   do; S6).
5. Treat screen capture and QR display as egress in the environment's policy.

**Test plan.** In the lab only: hide a synthetic canary in a drawing code's low digits, measure bits per
character, then show that canonicalisation removes it. No tooling for real environments.

## 4. What a link can steer: inputs that change behaviour

**Assistant-side links (claude.ai, chatgpt.com) [S][R].** The surface we rely on is the documented prompt
prefill (`claude.ai/new?q=`, `chatgpt.com/?q=`): a link fills the message box and the user presses send.
Two known risks, both reportable rather than testable on production:

- A prefill is a prompt written by whoever made the link. The protection is that the user sees it before
  sending; that holds only if all of it is visible.
- **Invisible characters.** Unicode tag characters (U+E0000 to U+E007F) render as nothing but reach the
  model as text ("ASCII smuggling", Goodside and Rehberger, 2024; AWS and Cisco mitigation write-ups). A
  prefill carrying them would show the user one prompt and give the model another. The fix is to strip or
  show them. We do not test this on vendors' sites; we strip them in our own (below) and report the class.

Other parameters (model choice and similar) belong to the vendor; we do not guess or fuzz them. The
general rule we would put to vendors: no URL parameter should send, run a tool, or change a safety-relevant
setting without a visible press.

**Our own site, prospects.fyi [M] (code review, 6 Dec; first fixes live 9 Dec 2026).** A read-only review of
the site's code found 18 inputs that change behaviour. Live since 9 Dec, each checked on the site after the
build:

- The four write paths behind a save link take requests only from the site's own pages. The one that could
  **change shared records** other users see now writes them only for a signed-in person.
- A link that **started a paid run** on page load now starts by itself only when the press came from one of
  the site's own pages. Any other arrival sees a button first.
- Link text that is **prefilled into a form or an AI prompt** is stripped of invisible, direction-changing
  and tag characters. The one server-side fetch of an address a person supplies checks every redirect for
  a public name and a public address before following it.
- Framing and referrer headers on every page.

The review also raised a design question that a patch does not answer: when may a link act on arrival, with
no press and no proof the site made it? That is what decision 0003 is for. Items that have not shipped are
not described here.

No open redirect was found, and `javascript:` links in rows are refused.

**This repo's own code [M] (review, 6 Dec).** A second read-only review of the verifier and the lab found no
injection path (every picture, table and ad is built from parsed numbers, checked colours and escaped text).
It found ways to hang a page or a verifier, all fixed the same day with regression tests. The last three
rows are from a fuzzing pass on 9 Dec, fixed that day the same way:

| Finding | Fix |
|---|---|
| Trimming markdown off a pasted link used a regex that backtracked exponentially on a run of `*` | A plain loop from the end |
| A manifest's query `pattern` could be written to hang the verifier, which must not trust the site | Patterns with nested quantifiers or backreferences are refused; values over 1,024 characters fail |
| A chord counted as one note, so one note of 100,000 pitches froze the tab | At most 8 pitches a chord; each pitch counts toward the 2,000-note cap |
| The test table page took any row count from the address | Clamped to 5,000 rows |
| Link `purpose` text (shown to users) allowed bidi and zero-width characters | Refused, as control characters already were |
| No framing or content-type headers on the lab site | `frame-ancestors 'none'`, `nosniff`, `base-uri` and `object-src` locked |
| (Fuzzing, 9 Dec.) The check that refused slow patterns was slow itself: two regexes, quadratic in the pattern's length, and no limit on that length. `(` and 79,999 `*` took 4.8 seconds | A pattern over 256 characters is refused before anything reads it |
| (Fuzzing, 9 Dec.) That check let slow patterns through. `((a+))+b` took 2 seconds on 27 letters and over 15 on 30; `a*a*a*a*a*a*b`, with nothing nested in it, took 3 seconds on 90 | No more screening. Patterns are held to a subset that is matched without backtracking, in `verifier/src/pattern.ts`, and a site's pattern is never given to `RegExp` (decision 0004, accepted). The slowest pattern the limits allow takes a few milliseconds |
| (Fuzzing, 9 Dec.) A link only had to begin with its origin and path as the browser requests them, so after a declared path ending in `/` it could go on with dot segments: `/dir/x/..` and `/dir/%2e%2e/dir/` matched `/dir/`, and `/.` matched `/` | Everything before the `?` or `#` must equal the origin and path exactly, or the link is `non_canonical_url` |

Still open, by design: the verifier sees parsed JSON, so it cannot catch a duplicate key that a different
parser would read differently (fix: verify the raw text, or store only the canonical form); and a signed
manifest has no expiry, so an old copy can be replayed until the key expires (fix: signed `issued` and
`expires`). Both go to decision 0001.

## 5. The general principle for anyone building link-driven agents

A link is untrusted input, wherever it came from: an AI answer, an email, a QR code. Arriving at a page is
not consent. Anything with a side effect (a save, an overwrite, a send, a spend, a sign-in) needs either a
visible press or a signature the site itself minted. Decoders accept only their schema, build output only
from parsed values, and cap what they produce. This is the same conclusion as LINKS-VS-MCP.md: the safety of
a link comes from the narrowness of what the page lets it do.

## 6. Link injection: when pressing a link is enough [S]

Prompt injection hides instructions in content a model reads. **Link injection** is the one-click version:
the instructions ride in a link, and pressing it is the only thing the victim does. It is a known and active
class, not a hypothesis:

| Case | What the link did | Status |
|---|---|---|
| ChatGPT `?q=` (Tenable, TRA-2025-22, 2025) | The prompt in the link ran on page load, with no send press | OpenAI added auto-submit protection keyed on `Sec-Fetch-Site` |
| Perplexity Comet, "CometJacking" (LayerX, Oct 2025) | Link parameters made the agent act on the victim's connected mail and calendar | Reported |
| Microsoft Copilot, "Reprompt" (Varonis, Jan 2026) | `q` prefilled and ran a prompt; follow-up instructions got past a guard that only checked the first request | Patched |
| "HashJack" (Cato Networks, Nov 2025) | Instructions in a URL fragment, read by AI browser assistants on a trusted site | Reported |

Three shapes of the class, and where this program can add something:

1. **Prefill that sends itself.** The link fills an assistant's message box and it runs without a press. The
   fix the vendors converged on: auto-submit only for same-site navigation (`Sec-Fetch-Site`), never from
   another site. We check this only as an ordinary user would, and report anything odd privately.
2. **Prefill the user sends without reading.** The press happens, but the text is long, invisible (Unicode tag
   characters) or framed as harmless. The fix: show all of it, strip invisible characters (section 4).
3. **Links an agent follows.** An agent browsing for a user meets links in pages and answers. If the target
   page acts on arrival (saves, signs in, spends), the agent's click is the user's click: a cross-site request
   forgery with an AI in the middle. This is the shape our own site had (section 4), and the one a standard
   can fix for every site: **arrival is not consent**; a side effect needs a press or a signature the site
   minted, and a manifest can declare which links have effects so an agent can refuse the rest.

What would be new to the field: a cross-assistant, cross-site map of what arriving on a link may do, measured
on sites we own with benign canaries, and the manifest's declared-effects rule as the fix. What we will not do:
try to make a vendor's assistant run a link-borne prompt; that is for the vendors' own programs.

### 6.1 Built on 9 Dec 2026: the receiving page's side of the fix

Shape 3 above ("arrival is not consent") is now code, not a principle. Decision 0003 (accepted 10 Dec 2026):

- **A tag on the link the site issued.** `g=<expiry>.<tag>` in the query, made with a key that stays in the
  person's browser or belongs to their account. It covers the site, the path, the expiry and every other
  setting in the address. A link somebody else wrote cannot carry a good one.
- **One rule for what an arriving link may do** (`decideArrival`): save without asking only when the tag
  checks out, the effect can be undone, somebody is signed in and at least one row read cleanly. Everything
  else shows the rows and waits for a press. A link opened from a channel that machines open first (mail)
  always waits.
- **What it does not stop.** The rows are written after the tag is made, so the tag cannot cover them: an
  assistant that was itself steered can still write wrong rows into a link the person did ask for. The reader's
  row checks and the undo are what stand there. A tag also does not stop the person's own browser being used
  against them by a page already inside the site.

Two gaps in our own checker, found while building this and closed the same day (FINDINGS S7, S8):

- **A signed manifest never went stale.** An old one, with a looser rule since tightened, verified for as
  long as its key was published. Manifests can now carry signed `issued` and `expires` times, and a client
  can require them.
- **The same member name twice.** `JSON.parse` keeps the last of two members with one name; some parsers
  keep the first. A manifest with an unsigned `"origin"` written before the signed one passed the signature
  check on the parsed value while a first-wins reader would act on the unsigned one. `verifyText` refuses
  such a file before parsing.

The 2026 additions to the case table (CoSnitch, CursorJack, DeepJack, ShadowPrompt) are in SOURCES.md 9.3.
The vendors' fixes this year share one rule, that a prefilled prompt waits for the person to send it. That
is the same rule as the one above, on the other end of the link.

## 7. Pictures that carry instructions or data [S]

A question this program set itself: could a picture carry a lot of information, and could a model "run" it? A picture cannot
execute anything, but it can carry two things:

- **Instructions a model reads.** Text in an image, or invisible perturbations, can steer a multimodal model:
  Bagdasaryan et al. 2023 ("Abusing Images and Sounds for Indirect Instruction Injection in Multi-Modal
  LLMs"), steganographic prompt embedding (arXiv 2507.22304, 2025, up to 31.8% success), image-based prompt
  injection (arXiv 2603.03637, 2026), and defences such as ARGUS (arXiv 2512.05745). This is well studied.
- **Data a decoder reads.** QR codes, and the drawing codes in this repo, carry data a program extracts. The
  risk is the combination: an image whose embedded text tells an assistant with tools to fetch, write or call
  something. That is ordinary indirect prompt injection with an image as the carrier.

Where this program fits: the decoder side. A decoder that reads data from a picture must treat it as data
(schema-bound, no instructions), and an assistant should not act on instructions found inside an image it was
asked to describe. Tests, if any, use benign canaries on our own pages; anything about a vendor's model goes
through that vendor's model safety program, not a public experiment.

**On image generation itself.** Claude already makes pictures natively by writing SVG, HTML canvas or code in
artifacts and code execution, with no extra tool. So drawing by link is not a new capability for a text model;
its value here is as a measured example of an encoding filters do not read (section 2) and of decoder limits
(F22). The capability line of MEDIA.md is parked in favour of the security work.

## 8. Disclosure

Private first, always. For Anthropic, the routes we found on 6 Dec 2026 **[S]**: the security.txt and
Responsible Disclosure Policy (anthropic.com/responsible-disclosure-policy), which offers safe harbour for
good-faith, unconditional reports and now routes through a HackerOne bug bounty; the invite-only model
safety bug bounty (HackerOne, NDA) for jailbreak-class findings; and usersafety@anthropic.com for safety
issues in live products. These routes change: check the current pages before sending. For other vendors,
use their published security channel.

What goes privately: the filter-legibility hypothesis (section 2), invisible characters in prefills
(section 4), and the denied-environment channel with its mitigations (section 3). What goes in the white
paper after the vendors have had time to respond: the classes, the measurements on our own systems, and the
mitigations. Never: working bypasses, payloads, or anything tested against someone else's systems.
