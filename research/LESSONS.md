# Lessons from a live receiver: saving rows, linking to them, catching errors

Research note, 6 Dec 2026. What running prospects.fyi taught us about links that carry data from an AI
assistant into a site and its database. prospects.fyi is the first production receiver of this encoding: reps
ask Claude, ChatGPT, Gemini or Copilot for research, the assistant answers with a link, and the rows land in the
rep's lists. These lessons come from its code and from the problems its reps hit, Sept to Dec 2026. Tags:
**[M]** measured or seen in production, **[R]** reasoning.

## 1. Writing rows into a link

- **Data rides in the fragment (`#d=`), never the query.** The fragment is not sent to the server, so rows stay
  out of request logs, CDNs and analytics. An older query form (`?d=`) still turns up; it is read but never
  saved without a press, and it should be retired. **[M]**
- **Percent-encoding is the expensive part.** About 65% more tokens than the data itself; the compact alphabet
  (`_` for space, `~` between cells, `!` between rows) removes most of it (FINDINGS, Cost). **[M]**
- **Send references, not repeats.** The site already knows what it put in the prompt, so a row can carry a
  row number instead of the company name, and only the fields the assistant added travel. Under half the
  tokens of plain text with a codebook. **[M]**
- **Shortening words does not save tokens.** Abbreviations cut characters 38% and tokens 3%. **[M]**
- **Counts and end markers catch truncation.** Models drop a character or a row now and then; the same slip
  showed up in a hand-written picture code (191 of 192 cells). A declared row count and an end marker turn a
  silent loss into a reported one (decision 0002). **[M]**

## 2. Tables: the link says where every value goes

This is the core of the encoding as prospects.fyi runs it. The link's address carries the shape of the
table and its fragment carries the cells, so the page knows which column each value belongs in without
trusting the assistant to label anything **[M]**:

```
/add?k=shipper&p=<pack>&x=x_units,x_vendor&mode=account#d=<row>%0A<row>
      kind      columns  extra columns     how to file  one row per line, cells split by |
```

- **A pack is a column contract.** It names the columns in wire order, their labels, two example rows and
  the column most likely to be made up, so the prompt, the reader and the link all read one declaration
 . Four columns are in every pack (name, location, why, context), because dedupe, the map and
  the call itself depend on them.
- **Columns are frozen once chosen, and new ones go on the end.** Cells map by position, and links sit in
  chat histories for months, so a column inserted in the middle would move every value after it in every old
  link. Added at the end, an older link just arrives one cell short. Changing a pack means a new id. The
  order a page shows columns in is kept separate from the order they travel in.
- **Adding a column from the receiving side.** A site can grow the table without a new format: up to 8 extra
  columns, keyed `x_` plus a short name, are appended after the pack's own and named in order in the link
  (`&x=x_units,x_vendor`). The link's order wins for reading the cells; the site supplies the labels, and a
  key it has never seen gets a label made from the key. The assistant can also propose columns: the
  profile table has a "Columns worth adding" cell, and what it suggests becomes the next extras.
- **Slashes.** A pipe inside a value is the one character the row cannot carry. A careful assistant escapes
  it as `\|`, which the reader turns into `/`. A careless one leaves it bare and the row arrives a cell too
  long, so the reader tries every possible rejoin and keeps the one whose cells best fit their columns
  (an email that looks like an email, a phone like a phone, a LinkedIn `/in/` link in the person column and
  `/company/` in the company one). It rejoins with `/` too, so both spellings of `A|B Steel` store as
  `A/B Steel` and match each other later.
- **Stars.** Assistants wrap values in markdown. Bold and italic marks (`*`, `_`, backticks) are stripped
  before a value is judged, so `**not found**` reads as not found, and trailing `**` and `)` are trimmed off
  the link itself.
- **Pipes, not JSON.** One stray comma or curly quote in JSON loses the whole block. A short pipe row loses
  only its last cells.
- **Other markers.** `---` on its own line separates a company row from the rows of its people. A literal
  `\n` carries a line break inside an email body, since a real one ends the row. A cell that starts with
  `Stretch:` flags a row the assistant knows falls outside the brief.
- **A table with a header is checked, not repaired.** When the answer includes a markdown table, its header
  is counted against, and a row that disagrees is skipped and reported rather than guessed at.
- **Every prompt must come home.** A round-trip check runs each prompt's example rows through the page's own
  reading code (not a copy of it), so a new column or pack cannot ship unreadable.

## 3. Finding the link in what the assistant actually wrote

Assistants dress links up, and each one differently **[M]**:

- Markdown around the link (`**`, `)`, `.`), trimmed from the end. (A regex doing this backtracked
  exponentially on a run of stars; it is now a plain loop. Security review, 6 Dec.)
- **Gemini sends links it writes through Google search** (`google.com/search?q=<our link>`) for its malware
  check, so pressing one lands on a results page. The data is intact in `q`, so a pasted Gemini answer is
  unwrapped and read.
- A phone number's brackets inside a row, so the link is read to the end of its line, not to the first `)`.
- Copy-paste as a fallback: every assistant's answer can be pasted into the page, which finds and reads the
  link the same way.

## 4. Saving into a database on arrival

The page decides, per link, one of three modes **[M]**:

| Mode | When | Why |
|---|---|---|
| auto | Rows in the fragment, an owner on this browser, at least one row reads cleanly | The rep asked for this a minute ago; a press would only add friction |
| confirm | Demo, old query links, names only, a profile (it replaces what the rep typed), a visitor with no account, nothing read cleanly | Saving would create or replace something the rep did not clearly ask for |
| gate | Links from the morning email | Mail scanners open links, so nothing saves until a real person presses |

Other rules that held up:

- **A reload is not a second save.** A receipt in the browser, keyed by the link's hash, marks it seen.
- **Undo that never wipes later work.** Each save keeps what it changed. Undo removes only
  what that save inserted and puts back a field only while it still holds what the save wrote; if the rep
  changed it since, their change stands.
- **Bad rows are kept, not shown.** Every link that arrives is stored as it came, good or broken, for the rep
  only, for 180 days. Rows that did not read cleanly are never saved to lists or shown
  as rows; a "didn't read cleanly" notice says so, and a script can refile them after a fix.
- **Shared data needs more than a link.** One write path fed a record every rep sees. The 6 Dec review found a
  crafted link or a made-up device id could change it. The fix, a signed-in session for shared
  writes, went live on 9 Dec 2026 (THREATS.md 4).

## 5. Linking to individual rows

- **Address a row by what the site already has**: a row number from the prompt, or `for=` naming a saved lead,
  so an enrichment lands on the right company even when the assistant spells it differently
  (`plausiblyFor`).
- **Groups by parameter** (`c=`) file rows into a named lead group.
- **Deep links into one row** from email (`/e/<token>?to=...`, `row=`, `focus=`) open the page at that company.
- Lesson from the review: every parameter that picks a row or a group is also a way to pick *someone else's*
  row. Honour it only when it matches something the rep already has, and show it on the page.

## 6. Errors: report, never throw

- **Decoders never throw.** Every reader returns what it read plus a list of problems. A bad shape, note or
  row costs that piece, not the whole link; the lab's picture and music decoders follow the same rule (F15,
  F19). **[M]**
- **Stable reason codes.** The verifier's codes (`verifier/src/reasons.ts`) are never renamed or reused, so
  logs and dashboards stay comparable across versions.
- **Every repair is reported.** When the reader fixes a known model mistake (ENCODING.md 5.2), it says which.
- **See failures without seeing data.** Save-link events carry a stage, a count, a kind
  and a fixed reason code, never a company, person or row. The owner's morning report counts links that
  arrived and did not save. **[M]**
- **Caps on everything a link controls**: rows (60 on /add, 5,000 in the lab), shapes, grid cells, notes,
  chord size, duration, query value length. Each one was added after finding what an uncapped one does.

## 7. What someone gets, and how they use it

The deliverable is a small kit a site adds to what it already has:

| Piece | What it is | Use it by |
|---|---|---|
| ENCODING.md | How an assistant writes rows into a link and how a page reads them, with measured limits | Reading it; it is CC BY 4.0, so anyone may implement it in their own code |
| SPEC.md + `schema/` | The signed manifest a site publishes at `/.well-known/ai-links.json` | Publishing one for your own links |
| `verifier/` | Reference reader and checker in TypeScript, with 326 tests | Importing it, or copying `lab/public/codec.js` (a browser build of the reader) into a page |
| `test-vectors/` | Links that must pass and must fail | Testing your own implementation against them |
| `skill/ai-link-encoding/` | The writer and receiver rules as a Claude skill | Installing it where you build prompts |
| `lab/` | A test bench: prompts, a receiver, scoring | Running it to measure an assistant before you rely on it |

A typical integration: the site adds the prompt block (ENCODING.md 4.3) to the prompt it already builds,
adds a receiving page that runs the reader on `location.hash`, decides auto, confirm or gate as in section 4,
and logs reason codes. The code is source-available under PolyForm Noncommercial: free for personal,
research and noncommercial use; a company using it commercially needs a license (COMMERCIAL.md). The spec
text is CC BY, so a company can always write its own implementation from the spec.

## 8. Contributors

Outside contributions are welcome in principle. One decision comes first: because the code is dual-licensed
(noncommercial free, commercial by license), contributions need an inbound agreement that lets the project
keep offering both. Until that is chosen, issues and reports are welcome, pull requests are held.
