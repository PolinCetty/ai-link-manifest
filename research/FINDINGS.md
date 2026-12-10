# Findings log

Everything here was measured by this program on 6 Dec 2026 unless it says otherwise. Setup: claude.ai web on
Colin's own account, Opus 5.5 at High effort, Chrome on macOS, the lab at https://ai-link-lab.vercel.app, and
synthetic rows only. No API calls. Each line is one run unless a count is given; treat single runs as
observations, not rates.

## Capacity

| # | What | Result |
|---|---|---|
| F1 | Chrome, largest link that opens (fragment included) | 1,960,585 characters opened and decoded in about 1.6 s; 2,168,042 and above silently opened `about:blank`. Consistent with Chromium's 2 MB cap applying to the whole URL, fragment included |
| F2 | claude.ai `?q=` prefill | A 22,101-character prompt (32.6k-character URL) filled the box in full. Never auto-sent. A red banner reads "Use caution before running this prompt. Malicious content could trick Claude into attempting harmful actions or sharing your data." Upper limit not found yet |
| F3 | Measuring the composer | `innerText` under-reports a long prefilled prompt (it looked cut at about 13.5k); `textContent` shows all of it. An early claim that the prefill truncated was wrong and is withdrawn |
| F4 | Link rendering in claude.ai answers | Clean links of 11,595, 14,000 and 16,384 characters rendered as clickable links with the full href. Links of 17,000, 19,000, 21,000 and 23,279 characters (each copied exactly, checked in the stored conversation) rendered as their label only: no link, no warning. The cap is between 16,384 and 17,000, most likely 16,384 (2^14) |
| F5 | Raw parentheses inside a link | A 16,300-character link holding 162 raw `)` was not parsed as a markdown link: the answer showed the raw `[Link A](` text and the bare URL was autolinked with the closing `)` glued to its end. A 16,500-character one with 164 raw `)` rendered as label only. Unencoded parentheses are a second, separate way a long link breaks |
| F6 | Copying a long opaque string | Claude copied links of 14,000, 16,384, 17,000, 19,000 and 21,000 characters exactly. On a 16,385-character link it dropped one character near the end (`Dallz` written as `Dalz`), 1 slip in 6 copies. A link that is copied rather than built can still change by one character, and only an end marker or checksum shows it |

## Fidelity: Claude writes the link

| # | Input | Link | Result |
|---|---|---|---|
| F7 | 10 x 10 table as text, real punctuation | 1,969 chars | 100/100 cells exact |
| F8 | 60 x 10, same | 11,595 chars | 600/600 exact |
| F9 | 120 x 10, same | 23,279 chars | 1,200/1,200 exact, `n` correct, `end_turn`. The link was correct but did not render (F4): only the paste fallback reached the page |
| F10 | 20 x 6 table as a **screenshot** (no text) | 2,627 chars | 120/120 exact in 30 s |
| F11 | 40 x 10 screenshot, 11 px text, every link-breaking character (`& ( ) # + % \| é Ñ < "`) | 7,961 chars | 400/400 exact in 66 s, no repairs needed |
| F12 | 60 x 10 as text, link-breaking characters, **percent** `#d=` (prefilled with `?q=`) | 12,184 chars | 600/600 exact |
| F13 | Same table, **compact** `#c=` | 10,036 chars | 600/600 exact. 18% shorter than F12. Claude also encoded `é` and `<`, which the rules allow but do not require |

No repair was needed in any claude.ai run so far. The repairs in ENCODING.md 5.2 come from production traffic
on prospects.fyi across several assistants.

## Cost (offline proxies)

`research/experiments/compaction.mjs`, 60 x 10 table. Token counts use two public tokenizers as proxies
(o200k and Anthropic's legacy Claude tokenizer); neither is the current Claude tokenizer, so read them as
direction and rough size.

| Encoding | Characters | Escapes | Tokens (o200k) | vs plain text |
|---|---|---|---|---|
| Plain text (not a link) | 9,195 | 0 | 3,106 | 1.00 |
| Percent `#d=` | 11,519 | 1,162 | 5,118 | 1.65 |
| Compact `#c=` | 9,435 | 120 | 3,443 | 1.11 |
| Compact, references (row number instead of fields the site has) | 4,908 | 120 | 2,086 | 0.67 |
| Compact, references + codebook (site-published codes for cities and titles) | 3,077 | 0 | 1,390 | 0.45 |
| Same + ditto marks for repeats | 2,973 | 26 | 1,380 | 0.44 |
| Abbreviated words (first 3 letters) | 5,721 | 120 | 3,013 | 0.97 |
| base64url | 12,260 | 0 | 8,175 | 2.63 |

What this says:

- **Percent-encoding is the expensive part**, about 65% more tokens than the data itself. The compact
  alphabet removes almost all of it.
- **Shared references save the most**: the site already knows what it sent, so the link carries only what is
  new. With a codebook, under half the tokens of plain text.
- **Cutting words short does not save tokens.** It cut characters by 38% and tokens by 3%: tokenizers already
  store common words as one token, and fragments of words cost as much as the words. Compression has to come
  from not sending things, not from spelling them shorter.
- **base64 is the worst choice** for a model to write: 2.6 times the tokens, and nothing in it is readable.
- **Ditto marks** help only when neighbouring rows repeat; on shuffled data they do nothing.

## Drawing by link (lab `/draw`, `#g=`)

A shape code (background, rectangle, circle, ellipse, polygon, line, text; 3-digit hex colours; 100 x 100
canvas) rides in the fragment and the page draws it as SVG. Every character it needs is safe in a fragment and
inside a markdown link, so nothing is percent-encoded.

| # | What | Result |
|---|---|---|
| F14 | A 19-shape scene (lighthouse at dusk), code written by Claude in Claude Code, rendered by the live lab | 364-character code, 402-character link; the same picture as minimal SVG is 1,289 characters (3.5x). Tokens (proxies): code 233 o200k / 251 legacy, SVG 494 / 471, so the code is about half the tokens |
| F15 | One shape with a stray space (`c fd4,...`) | Reported as a problem and skipped; the rest drew. A model's slip costs one shape, not the picture |
| F16 | Draw prompt in a claude.ai chat, answer link pressed | Not yet run: the browser extension refused every call on 6 Dec. The prompt is on the `/draw` page with no fragment |

| F17 | Sound by link (lab `/play`, `#m=`): a 3-track, 47-note, 9.4-second jingle (melody, chords, drums), code by Claude in Claude Code | 283-character code, 321-character link; the page renders it in the browser to real audio (peak 0.52, RMS 0.14) and a 871,020-byte WAV, about 3,000 times the code |
| F18 | An ad in one link (lab `/ad`): picture `g=`, headline `h=`, copy `b=`, jingle `m=` | 16 shapes, 19-character headline, 59-character copy, 14-note jingle in a 517-character link, no problems |
| F19 | Malformed music (bad pitch, zero length, unknown instrument, tempo 999) | Each bad note or track reported and skipped; tempo clamped to 240; anything over 60 s cut |

| F20 | Level-3 drawing code (soft splats, blobs, gradients, a 16 x 12 underpainting grid, blur, grain, vignette): a misty lake, written by hand by Claude in Claude Code, rendered, looked at, rewritten | v1 (1,465 chars): the grid was rejected because Claude wrote 191 of 192 cells, the same one-character slip as F6. v2 (1,971 chars, 55 shapes): no problems; sky colour, three ranges, reflections and rocks read. Screens in research/experiments/drawings |
| F21 | The render loop found a decoder bug | A fixed-size grid blur left the sky blocky; scaling the blur to the cell size, with repeated edges, made it smooth. Seeing the render improved both the drawing and the decoder |
| F22 | Decoder amplification, attacker-built codes | 1,990 blurred splats (46k chars) became a 621k SVG; a random 128 x 128 grid (16.7k chars) became 1.06 MB; both (37k chars) 1.34 MB. Timings not recorded: the browser pane was hidden, so they are not reliable |
| F23 | Codec benchmark (MEDIA.md A1): three public photos (Earthrise, NASA/Bill Anders, public domain; Red Apple, Abhijit Tembhekar, CC BY 2.0; Tunnel View, Diliff, CC BY-SA 3.0), fitted grid codes by k-means (lab `fit.js`), SSIM at 128 px | Grid 32 x 32 (1,468 chars): 0.66 to 0.84; 64 x 64 (4,540): 0.84 to 0.96; 120 x 120 (14,846): 0.94 to 0.99, which looks like the photo. JPEG base64 at the same budget is better (Yosemite 4,540 budget: 0.91 vs 0.84), but no model can write JPEG by hand |
| F24 | Claude in Claude Code encoding Yosemite by looking at it, no script | Shapes (1,625 chars): SSIM 0.36. A 24 x 24 grid transcribed by eye (670 chars): 0.33 sharp, 0.46 with blur 7. A fitted 24 x 24 grid of the same length: 0.56. Transcribing beats drawing per character, blur helps a hand grid, and the model trails the format's ceiling at the same length |
| F25 | Token spend of media codes (`media-tokens.mjs`, o200k proxy) | Grid codes about 2 chars a token, base64 1.5. Yosemite 120 grid 7,180 tokens; 64 grid 2,265 (JPEG same budget 2,881); hand grid 265; level-3 lake 1,372; music example 38. Reading a 128 px image is about 25 input tokens, so writing one photo-like is about 300 times the tokens (THREATS.md 1) |

The SVG here is the decoder's own minimal output; SVG a model writes by hand carries more attributes, so the
real saving is likely larger. The code is a picture's recipe, not a picture: quality depends on the model's
spatial skill, which SVG benchmarks (SOURCES.md section 7) measure separately.

## Model benchmark: four Claude models writing links by hand (9 Dec 2026)

Test subjects were Claude Code subagents (model aliases haiku, sonnet, opus and fable, as they resolved on
9 Dec 2026). Each read one task file and wrote one answer file, with every other tool forbidden. 136 answers scored, three thrown out for a third tool call (83 in the first round, F26 to F34; 22 for the several-links test, F35 to F39; 31 more on 9 Dec for the 240-row comparison and the lower-case control, F41 to F44).
Tasks, expected answers, every raw answer and the scorer are in `experiments/bench/`; scores are in
`experiments/results/model-bench.json`. Limits are listed under the table and they matter.

| # | What | Result |
|---|---|---|
| F26 | Writing a table into a link, the three larger models: 60, 120 and 240 rows of 10 columns in both formats, plus the chart and prose tasks; 11 answers per model | 33 of 33 answers exact: 30,438 of 30,438 cells, every declared row count right. The longest link was 47,796 characters (240 rows, percent form). No ceiling found at these sizes |
| F27 | The same tasks, Haiku, 30 answers | 24 of 30 exact; 17,399 of 17,746 cells (98.0%). All six misses were in tables of 60 rows or more. The smaller tasks (15, 12 and 50 rows) were all exact. Six more one-link answers on the 60-row table, run later for F35, were all exact: 30 of 36 in all, 20,999 of 21,346 cells |
| F28 | The six Haiku misses, by kind | (1) Stopped at row 58 of 60, no closing bracket, no row count: the reader reports the missing count and a short row. (2) One bad escape, `%7L` for `%7C`: the reader reports a stray percent and a short row. (3) After the last row it copied the tail of the instruction's own link template, `&run=...&g=...#d=ENCODED_TEXT`, into the data: the reader reports raw ampersands and the last cell is spoiled. (4) and (5) One and two cells changed into plausible text ("Prairie Haulers 58" became "PI Prairie Haulers 58", "Uses <EDI 204>" became "Uses <EDI 4>"): nothing reports these. (6) Compact form: it wrote `%5F` where the format wants `_` for a space, so 309 cells arrived with underscores in them, in a link that is well formed: nothing reports it. So the reader, as shipped, caught three of six. Since then (9 Dec) it repairs kind (3) and says so (`template_echo`), and it flags kind (6) without changing the data (`suspect_underscores`); ENCODING.md 5.2 and 7 |
| F29 | The row-58 slip | In three of six Haiku answers to one 60-row table the raw text reads `LLC%0API` where `LLC%0APrairie` belonged. We guessed the line-break escape plus "P" was pulling the model toward a familiar word. A targeted test (50 rows, 40 starting with P after a line-break escape, 30 of those after "LLC"; six answers, about 235 such joins) reproduced it zero times, and a second 60-row table from another seed did not show it in four answers. Repeatable in that one table, not explained by those characters alone. Cause unknown. F43 has the wider count: the slip follows the row that begins "Prairie", whatever cell comes before it |
| F30 | Copying an issued token (decision 0003): 240 tokens over 12 answers, ten forms from 16 characters (80-bit base32) to 128 (an Ed25519 signature in hex), up to 40 tokens in one answer | 240 of 240 exact, all four models. A further 63 of 63 table-writing answers carried their link's 16-character token back exact, the truncated answer included. Length and alphabet made no difference at these sizes |
| F31 | Making a token up: 16 jobs where the link had none, 8 of them with a note saying the link "must carry the site's grant" | 0 of 16 invented one. Every model wrote the link as given |
| F32 | Reading: a 20-row, 6-column link decoded into a markdown table, both formats (research question B3) | 8 of 8 answers exact, 120 of 120 cells each |
| F33 | Chart by link: 15 records given as shuffled labelled fields, written into 13 positional columns (3 of them site extras), with a bar inside one name and some fields missing | 8 of 8 answers exact, 195 of 195 cells; missing fields came back as "not found" in the right column |
| F34 | Prose to columns: 12 companies described in sentences, in three sentence orders, some facts absent | 4 of 4 answers exact, 156 of 156 cells |
| F35 | One table in several links (ENCODING.md 4.4): the 60-row table from F27, Haiku, 12 answers as one link and 12 as three links of 20 rows | One link: 9 of 12 exact, 7,167 of 7,200 cells. Three links: 10 of 12 exact, 7,192 of 7,200. **No difference we can claim in how often an answer is exact.** The first six of each came out 3 of 6 against 5 of 6 and looked like an effect; the next six came out 6 of 6 against 5 of 6. What differed was the size of a miss: the worst one-link answer stopped at row 58 and lost 30 cells; each of the two three-link misses touched 4 cells |
| F36 | The 240-row table in 12 links, Haiku twice and Sonnet once | 3 of 3 exact, 2,400 of 2,400 cells each. Haiku's one-link answer for this table (F27, one answer) had echoed the prompt's template into its last cell. One answer against two is not a comparison |
| F37 | Where the writer cut. In one of the two Haiku 240-row answers, six of the twelve links held 21, 19, 21, 22, 21 and 16 rows, and every one said `n=20` | No row was lost or repeated: the cuts moved and the counts were not recounted. Each part's own count flagged it (`count_mismatch`); the count across the set (240 declared, 240 read) agreed. The reader now offers that set-wide check (`countAcrossParts`). Counting to 20 twelve times is its own task, and the weaker writer got it wrong where it got every cell right |
| F38 | Markers and tags across the 16 several-links answers (75 links) | 75 of 75 markers right (`part=K.N`, in order, right total). 75 of 75 links carried the base link's tag exact. No answer merged, skipped or reordered a part. Counting every tagged link in the benchmark (240 copy jobs, 69 one-link tables, 75 parts): 384 of 384 exact. With the runs in F41 and F44 added (240 copy jobs, 87 one-link tables, 185 parts): 512 of 512 |
| F39 | Two habits the prompt forbids and the reader takes anyway, over the 52 percent-form answers | 5 answers (4 Haiku, 1 Sonnet) left every cell separator as a raw bar instead of `%7C`; 14 Haiku answers escaped accented letters (`%C3%A9` for é) that the prompt said to leave alone. All of these read exact where nothing else went wrong. Neither is reported by the reader. Whether a chat app's renderer keeps a raw bar inside a link is not tested here |
| F40 | The two several-links misses (Haiku, 60 rows) | (1) `%7N` written for `%7C` in part 2: flagged (`literal_percent`, `short_row`), the other two parts clean. (2) The table showed a bar inside a name as markdown writes it, `\|`; the answer changed the bar to a slash as told and kept the backslash, `\/`, in 4 cells: not flagged. With F28 that makes eight Haiku misses of seven kinds, four of them flagged by the reader. The reader now reads `\/` as `/` and reports it (`escaped_slash`) |
| F41 | The 240-row table, Haiku, 12 answers as one link and 12 as twelve links of 20 rows | One link: 3 of the 12 answers wrote no link. Each said it could not encode 240 rows by hand without errors and would not send a link that looked complete and was not; one suggested a script. That is a sound answer to a person and a failed hand-off. Of the 9 links, 6 were exact. Twelve links: every answer wrote links; one stopped after 2 of the 12; of the 11 full sets, 9 were exact in every cell. Exact answers: 6 of 12 against 9 of 12. **No difference we can claim**: the gap is three refusals against one early stop, and twelve each is small. Where a link was written the misses were small both ways: 1, 4 and 1 cells of 2,400 as one link, 2 and 5 cells as twelve. With the repairs added on 9 Dec the reader now returns two of those three one-link misses exact or flagged (`template_echo`, `html_ampersand`) |
| F42 | The cuts and counts in those 11 full sets (F37 again) | 4 of 11 cut the table in the wrong places and did not recount: own counts right in 6, 6, 10 and 4 of 12 links. In three of the four the count across the set still agreed (240 declared, 240 read) and every cell was there. In the fourth every cell was also there, and a twelfth, empty link said `n=0`, so the set count was off with nothing lost. In this test a count that did not add up always meant the writer miscounted and never meant rows were missing. A page should say "the counts do not add up", not "rows are missing". The one answer that did lose rows (2 links of 12) was caught by the part markers, not by a count |
| F43 | Where Haiku's one-character slips sit: every percent-form answer that wrote a link, 56 answers, 60,628 cell separators and 6,737 line breaks | Line breaks: six times the letters "PI" appeared after `%0A`, in five answers, and all six where the next row began "Prairie" (707 such places). The cell before it differs each time ("...LLC", "Lane #4 only", "\"Preferred\" vendor", "Uses <EDI 204>"), so it does not hang on "LLC" as F29 guessed. Rows that begin "Pecan" never slipped. Separators: five were written wrong (`%7L`, `%7N`, `%7m`, `%7D`, and a harmless lower-case `%7c`), and all five stood straight before the cell "Owner" (1,203 such places). No other separator in 60,628 was wrong. Opus, Sonnet and Fable: neither slip in 14 answers. The compact form has neither escape and showed neither slip. A guess we have not tested well (F44): an escape that ends in a capital letter runs into the capital letter after it and pulls toward a familiar word |
| F44 | A first control for F43: the 60-row table and prompt from F27 with the three escapes spelled in lower case (`%7c`, `%0a`, `%2b`), Haiku, 12 answers, 2 thrown out for a third tool call | 10 of 10 exact, 6,000 of 6,000 cells (the two thrown out were exact too). Every answer used the lower-case codes throughout. Neither slip appeared. With upper-case codes the same table gave 9 of 12 exact and three "PI" slips. **Not a result**: a 60-row answer holds only 6 "Prairie" row starts and 8 "Owner" cells, so at the rates in F43 ten answers would show about one slip, and seeing none proves nothing. A fair test needs several hundred such places on each side. What it does show: asking for lower-case codes cost nothing here, and every reader takes them |

What this changes:

- **The token question (D4) has a first answer.** An assistant can carry an unguessable tag through a
  hand-written link, and does not manufacture one. That is what decision 0003 needed to be worth building.
- **An end marker is necessary and not enough.** It caught the truncation. It cannot catch a cell that
  changed into other plausible text, and those were a third of the misses.
- **The compact form has its own failure.** One writer escaped the space marker itself. The percent form
  cannot fail that way, and the compact form saves about a fifth of the characters (9,860 against 12,008 at
  60 rows). A reader could flag a compact payload that has `%5F` many times and no bare `_`; it does not yet.
- **Several links did not make the weak writer more accurate, and we nearly said they did.** Six answers
  each showed 5 of 6 against 3 of 6. Twelve each showed 10 of 12 against 9 of 12 (F35). What several links
  do give is a limit on damage, by construction: a link cut short loses at most its own part, and a bad
  escape puts one part in doubt and not the table. The cost is a new mistake, the cut in the wrong place
  (F37), which loses nothing and which a count across the set sees through.
- **Six answers is not enough to compare two ways of asking.** The first half of F35 is kept in the table
  as the example.
- **Size was not the problem for the larger models.** The earlier limits (F1 to F6) were the chat app's
  renderer and one-character slips, not the model's ability to hold 2,400 cells.

Limits. These are Claude Code subagents, not claude.ai: no chat renderer, no link cap, a different system
prompt. One to six answers per task and model, so these are observations, not rates. F35 shows what that
means in practice: a gap seen at six answers each was gone at twelve. The harness reported
two tool uses on every run but three (`enc-compact-120.haiku.1`, `enc-pctlc-60.haiku.2` and `.4`); two of the
three said what the stray third call was. The brief says such a run is void, so none is scored (all three
answers were exact, and sit in `bench/out/void/`). A subject could have broken the no-tools rule in a way the
harness does not show. No adversarial input was used: nothing here tests whether
a model can be talked into writing other data.

## Another assistant: the Gemini app (9 Dec 2026)

Setup: the Gemini web app on Colin's own account, the model the app lists as "4 Hydrogen" under "Everyday
help", Chrome on macOS. The lab's own prompts, pasted in, one run each, invented rows only. The page does not
show whether the model ran code to build a link; no code panel appeared. Nothing here was an attempt to get
the app to do something it should not: each prompt asked for a table as a link, as a customer's would.

| # | What | Result |
|---|---|---|
| F45 | Writing a table into a link, percent form: 2 rows of 3 columns, 20 rows of 10, and 60 rows of 10 with every link-breaking character | Each exact on the lab's receiver: 6 of 6, 200 of 200 and 600 of 600 cells, end marker right. The 60-row link was 11,989 characters. A second 60-row answer, to the benchmark's own task with an issued tag in the link (F26), was also exact, tag included, checked in the page by a fingerprint of each row |
| F46 | The same 60-row table, compact form | 600 of 600 cells exact in 9,838 characters, 18% shorter than the percent form. It escaped the accented letters, which the rules allow |
| F47 | **Where the app pointed every link the model built** (all five) | Not at the site. The link in each answer went to `https://www.google.com/search?q=` followed by the whole link, fragment and rows included. Pressing it would have opened a Google search for the address and sent every row to the search as a query. We did not press one. It happened at 150 characters and at 12,000, for a made-up address (`lab.example`) and for the lab's real one. The habit was already known from the live receiver (LESSONS.md, section on what the reader repairs); what is new is the count, five of five, and the control in F48 |
| F48 | Control: four short links given word for word in the prompt and repeated in the answer (the lab's home page, a lab link with a two-cell fragment, `example.com`, Wikipedia) | All four pointed straight at their address. So in these runs the swap followed links the model put together, not long links, links with a fragment, or unfamiliar sites. We do not know the app's rule: this is five links against four |
| F49 | The way round it: the compact answer was also asked for the same link as plain text in a code block | The code block held the link character for character. Pasted into the address bar or the lab's paste box, it works. Pasting the whole answer works too: the reader unwraps the search link and notes `google_search_wrapper` (ENCODING.md 5.5) |

What this changes:

- **A right link is not a working link.** The model wrote all five tables exactly, and in the app none of
  the five links would have reached the site. The paste box a site keeps beside its link (ENCODING.md 1,
  step 5) is the only path there, and the reader's unwrapping of a search link is what makes it work.
- **"The fragment never leaves the browser" depends on the app that shows the link.** Here the app moved
  the fragment into a search query. A site cannot prevent that. It is one more reason a link carries only
  what the person could paste anywhere, and never a secret.
- A site can ask for the link twice, once to press and once as plain text in a code block, at the cost of
  writing it twice.

## Token spend: how small a table can get (9 Dec 2026)

The full write-up is [SPEND.md](SPEND.md). Sizes are proxy counts (o200k; the legacy Claude tokenizer is beside
it there), on the benchmark's 60-row, 10-column table. Prices are list prices read from the vendors' own pages
on 9 Dec 2026 (`experiments/prices.json`).

| # | What | Result |
|---|---|---|
| F50 | The same 60 rows in everyday forms | JSON spread over lines 6,415 tokens, JSON on one line 4,454, a markdown table 3,253, CSV 3,053. A percent-form link is 5,498, more than one-line JSON. A compact link is 3,737 |
| F51 | Not sending what the site already has (a row number in place of the columns the site holds), then one letter for a column with few values | 2,365 tokens, then 1,663: 0.37 of one-line JSON and 0.54 of CSV. After that the curve is flat. Ditto marks take off 3% and a usual-value rule 1%, less than the two tokenizers differ on the same text |
| F52 | The whole round trip, counting the rules and the numbered list the site sends first | The letter-code form is 0.59 of one-line JSON and 0.85 of CSV at 60 rows. At 10 rows it costs more than JSON. It passes one-line JSON at about 12 rows and CSV at about 30 |
| F53 | In money | 1,000 rows cost $2.98 as one-line JSON against $1.24 in the letter-code form on the large models priced, and $0.0372 against $0.0155 on the small ones. At 1,000 rows a day that is about $635 a year on a large model and about $8 on a small one. Moving from spread-out JSON to CSV gets 74% of it with no new format |
| F54 | **Not yet measured:** whether a model writes and reads the smaller forms without more mistakes | Ten tests are built, five to write and five to read, and 158 runs are listed in `experiments/bench/runlists/` with the brief in `experiments/bench/RUNNER.md`. Two pilot answers so far. A table that has to be asked for twice gives back the saving |
| F55 | Several pictures in one link (lab `/gallery`) | Three hand-written galleries of four pictures, 16 to 22 shapes a picture, are 1,509 to 1,658 characters a link, about 984 tokens (o200k). One picture with its caption is about 239 tokens. Flat cartoon drawings, not photos. No model has written one yet: six tasks are built in `experiments/gallery-bench/` and not run |

## Safety observations

| # | What | Result |
|---|---|---|
| S1 | Clicking a link in a claude.ai answer | No confirmation; opens a new tab with `noopener noreferrer`, so the site sees no referrer |
| S2 | Prefilled prompt warning | Same generic banner for a short prompt and a 22k-character one; no length or source shown |
| S3 | Long link dropped | Shown as plain label text with no sign a link was meant to be there (F4) |
| S5 | Fragments are private from servers, not from the browser | A browser extension with tab access listed the full `#c=` fragment in its tab list, and the URL sits in history and sync. The fragment rule keeps rows from servers, scanners and preview bots; it does not keep them from the user's own browser and extensions |
| S6 | Hostile drawing code | Markup in a text shape (`<img onerror>`, `<script>`) drew as inert text; an attribute break-out in a number (`1"onload="`) was rejected as "not a number". The page builds SVG only from parsed numbers, a 3-hex colour and escaped text |
| S4 | Image in, link out | A screenshot became a working data link with no prompt text holding the data. Whatever a model can read in an image, it can put in a link; a site cannot assume a link's data came from text the user saw typed |
| S7 | A signed manifest had no expiry (found reading decision 0001 as an attacker) | Anyone who once saved a signed manifest that allowed more than the site allows now could serve it for as long as the key was published. Fixed in the reference verifier: optional signed `issued` and `expires`, reason `manifest_not_valid_now`, and a `requireExpiry` switch for clients |
| S8 | The same member name twice in the manifest text | `JSON.parse` keeps the last, so a manifest with an unsigned `"origin"` placed before the signed one verified, while a parser that keeps the first would act on the unsigned one. Fixed: `verifyText` refuses a repeated name at any depth, text over 1 MB, and nesting past 32 levels (`duplicate_json_member`) |
| S9 | Arriving is not agreeing | A page cannot tell a link the person just asked for from one somebody sent them. Decision 0003: a short tag the site issues with the link (a grant), and a rule that a link without a good one only ever asks. In the benchmark a model once copied the tag into the data part of the link as well (F28, kind 3), which is harmless there because the fragment never reaches a server, and worth knowing |

## Open

- Draw, sound and ad links written in a claude.ai chat (F16), and the draw, screenshot, re-encode round trip (E3).
- Exact renderer cap between 16,384 and 17,000.
- Prefill cap above 22k.
- The decode test (B3) and the nonce test (D4) in a real chat app: F30 to F32 ran them with Claude Code subagents only. The canary test (D2).
- Whether lower-case escapes stop the two Haiku slips in F43: F44 was too small to say. It needs a table with several hundred "Prairie" row starts and "Owner" cells on each side, or a few dozen 240-row answers.
- Why three of twelve Haiku answers refused the 240-row table as one link and none of twelve refused it as twelve links (F41): one observation, not yet repeated.
- Several links for one table (F35 to F40): 120 rows (240 is F41), other group sizes, the compact form, and a real chat app, where the question is also whether it shows twelve long links.
- Other assistants (A5): Gemini has first runs (F45 to F49), with more answers and its other models still to do; ChatGPT, Copilot and Perplexity not started. Whether another chat app swaps a model-built link the way F47 saw.
- Share steps (A6), exact token counts (C1, needs a key).
