# AI Link Encoding: v0 draft

Status: draft, 6 Dec 2026; section 6 added 9 Dec 2026. Companion to [SPEC.md](SPEC.md). SPEC.md says which
links a site will accept and how a client checks one. This file says how the data inside such a link is
written and read.

Nothing here is endorsed by, or speaks for, any AI vendor.

## 1. The flow

```
 site                      assistant                        user's browser              site page
 ────                      ─────────                        ──────────────              ─────────
 prompt with rules  ──▶   does the work, then writes  ──▶   user presses the   ──▶     reads the fragment,
 (ENCODING.md 4)          one link holding the rows         link; the fragment         repairs and reports
                          in its fragment                   never leaves the            (5), shows a receipt,
                                                            browser                     saves with undo
```

1. The site gives the assistant a prompt that ends with the writer rules in section 4, with its own base URL
   filled in. The rules are short on purpose: they are what a model can follow reliably by hand.
2. The assistant writes the link as plain text in its reply, as a markdown link. It does not run code or a
   tool to build it: tools can stop for permission, and the link then never arrives.
3. The user presses the link. Everything after `#` stays in the browser. A server, a link preview bot or a
   mail scanner that fetches the URL gets the path and query only, never the rows.
4. The page reads the fragment with the reader rules in section 5, shows the user what arrived, what was
   repaired and what is missing, and only then saves (or saves with undo, per the link's declared `effect`).
5. If the link is missing or broken, the user pastes the whole answer into the page instead. The same reader
   finds the link in the text (section 5.5).

## 2. Design rules

- **The fragment carries the data.** Never the query string, never the path.
- **The writer's job is small; the reader's job is forgiving.** Models make predictable mistakes. A reader that
  repairs them, and says so, beats a writer spec nobody can follow.
- **Nothing is repaired silently.** Every repair and every problem has a code, and the page shows them before
  saving.
- **The link says when it is whole.** An end marker with the row count goes last, so a link cut short is
  detectable.
- **Position is the contract.** A cell means what its place in the row says. The link names the column list
  it was written for, and that list never changes order once it has been sent (section 6).
- **No credentials in links.** A link carries the user's own results, not a token that grants access. A token in
  a link is also what makes clients refuse it.

## 3. The link

```
https://<origin><path>?<declared query>#d=<rows>&n=<row count>
```

- `d` holds the rows (section 4). Its name is set by the site's manifest (`payload.param`); `d` is the default.
- `n` is the end marker: the number of rows, written last. It is optional unless the site asks for it, and a
  site should ask for it.
- Nothing else goes in the fragment.
- The query says what shape the rows have: which columns, in which order (section 6.1). It never holds a row.

Why `n` goes last: a link can be cut short by an output limit, a chat app, or a markdown renderer that stops at
the first unmatched `)`. Whatever cuts the link cuts the end first, so a missing `n` says the link is not
whole. It also makes the link end in a digit, which autolinkers never trim (they trim a trailing `.` or `)`).

## 4. Writing (what an assistant is asked to do)

### 4.1 Rows

- One line per row. Cells in the order the site gives, joined by `|`. Rows joined by a line break.
- No header row.
- No `|` and no line break inside a cell: there is no escape for them. Write `/` for a pipe and a space for a
  line break.
- A program that writes links puts a space after a cell that ends in a backslash, when another cell follows:
  a reader takes `\|` for a pipe inside a cell (5.2), and every reader trims the space.
- Write `not found` (or the site's chosen word) for a cell you could not fill. Never drop a cell: a missing cell
  shifts every cell after it into the wrong column, which is silently wrong instead of visibly short.
- Two things a site may add for its own tables: a second table after a line of three dashes (6.11), and a
  line break inside a cell written as `\n`, in the columns the site names (6.10).

### 4.2 Percent-encoding

A writer MUST encode these nine characters, and nothing else needs encoding:

| Character | Write | Why |
|---|---|---|
| `%` | `%25` | It starts an escape |
| space | `%20` | Ends a link in markdown and chat text |
| `\|` | `%7C` | The cell separator |
| line break | `%0A` | The row separator; also ends a link |
| `&` | `%26` | Splits the fragment into fields |
| `#` | `%23` | Readers and some apps treat a second `#` as a new fragment |
| `+` | `%2B` | Form parsers read a bare `+` as a space |
| `(` `)` | `%28` `%29` | A markdown link ends at the first unmatched `)` |

Everything else may stay as written, including letters with accents (browsers encode them on navigation). A
writer MAY encode more; a reader accepts any valid escape, in either case.

### 4.3 The prompt block

This is the block a site puts at the end of its prompt (the lab's version is in `lab/public/lab.js`). It
was tested on claude.ai (section 8).

> Build one link that carries this whole table back to the site. Follow these steps exactly.
>
> 1. For each row, join its cells with a pipe "|" in the column order shown. Join the rows with a line break.
>    Never put a "|" inside a cell; write "/" instead. Do not include the header row.
> 2. Percent-encode that text. Only these characters must change: % becomes %25, a space %20, | %7C, a line
>    break %0A, & %26, # %23, + %2B, ( %28, ) %29. Leave every other character exactly as it is.
> 3. Write the link as: `<BASE>#d=ENCODED_TEXT&n=NUMBER_OF_ROWS`
> 4. Put it in your reply as a markdown link, as plain text (not in a code block, and without running any code
>    or tool): [Save these rows](THE_LINK)
>
> Include every row and every cell, even if the link is very long.

### 4.4 Several links for one table (PROPOSED, 9 Dec 2026)

A chat app shows a link only up to some length (section 8), and a small model makes more mistakes in a long
link than a short one. A site can ask for the table in several links instead. Each link is a whole table on
its own, with its own row count, and starts with a marker saying which part it is:

```
<BASE>#part=2.3&d=<rows 21 to 40>&n=20
```

- `part=K.N`: this is link K of N, both counted from 1, both at most 99, K no larger than N.
- The marker is written first in the fragment, before the payload. A link that is cut short loses its end,
  not its start, so it still says which part it was.
- `n` counts the rows in this link, not in the whole table.
- A table that fits one link carries no marker.

The reader (`readPart` in `verifier/src/parts.ts`) takes a leading marker off and hands the rest to
`decodeFragment` unchanged. A marker it cannot use is reported as `bad_part` and the link is read as a single
link. The receiving page keeps what it has from each part and says which parts are still missing
(`partsStatus`); it does not wait for all of them before showing anything. On a link that carries a grant
(decision 0003), the grant is spent once per part, not once in all (`partUseId`).

Two things a receiving page has to do that a single link never asked of it:

- **Judge the count across the set.** A writer asked for groups of 20 sometimes cuts a row early or late and
  still writes 20 on both links (FINDINGS F37). Each part's own count is then off while no row is missing.
  Once every part is in, compare the total declared with the total read (`countAcrossParts`). A part that
  was cut short still lowers the total.
- **Listen for a fragment change.** Going from one part's link to the next in the same tab changes only the
  fragment, and that does not load the page again. A page that reads the fragment once, on load, will show
  the first part twice. Read again on `hashchange`.

First measurements are in FINDINGS F35 to F40. At 60 rows the weakest writer tested was no more accurate
with three links than with one (10 of 12 answers exact against 9 of 12). What several links change is how
much one mistake can cost: a link cut short loses at most its own part.

The prompt block for parts is `partInstructions` in `lab/public/lab.js`. It differs from 4.3 in two steps:
split the rows into groups of a stated size first, and write one markdown link per group on its own line.

## 5. Reading (what a site's page does)

The reference reader is `decodeFragment` in `verifier/src/codec.ts`. The test vectors in
`test-vectors/encoding.json` pin every rule below. This section reads rows of cells. Putting the cells under
named columns is section 6, which is built on it.

### 5.1 Steps

1. Take the fragment as the browser holds it (`location.hash`), not as `URLSearchParams` decoded it:
   that decodes once and turns `+` into a space, which destroys evidence.
2. Find `d=`. Take `&n=<digits>` off the end if it is there.
3. Percent-decode once, strictly UTF-8. Bytes that are not UTF-8 are fatal (`not_utf8`).
4. Apply the repairs in 5.2, in order, if repairs are on.
5. Split into rows and cells. Trim each cell. Skip blank lines. Drop a line holding a control character and
   report it (`control_character`). A carriage return that is not part of a line break is one.
6. Check rows against the expected column count (5.3) and the end marker (5.4).

### 5.2 Repairs (each one reported)

| Code | What the model did | What the reader does |
|---|---|---|
| `raw_ampersand` | Left an `&` in the data unencoded | Rejoins the pieces into the data |
| `literal_percent` | Left a `%` unencoded | Keeps it when not followed by two hex digits |
| `double_encoded` | Encoded the whole payload twice | Decodes again, only if that reveals rows and cells |
| `plus_for_space` | Wrote `+` for spaces, form-style | Reads `+` as space, only when the payload has no real space and no `%2B` |
| `markdown_table_row` | Copied the markdown table, outer pipes and separator row included | Strips the outer pipes, drops the separator row. A bare line of dashes is not one and stays (6.11) |
| `escaped_pipe` | Wrote `\|` inside a cell | Keeps a literal pipe in that cell. A table reader stores `/` (6.6) |
| `escaped_slash` | Wrote `/` for a pipe as told, and kept the backslash the pipe had in a markdown table: `\/` | Reads it as `/` |
| `html_ampersand` | Wrote `&amp;` where a field begins, as HTML escapes it | Reads it as `&`, only straight before a field name and `=`. Anywhere else it is data |
| `template_echo` | Copied the link's own address after the data: `...last cell&g=...#d=ENCODED_TEXT` | Drops everything from the second payload field on, and the `&name=value` fields written straight before it. An end marker on either side still counts. A `?` in a cell is left alone |
| `rows_joined_with_pipes` | Put every row on one line | Splits by the column count, only when the cell count is an exact multiple |

`rows_joined_with_pipes` and `double_encoded` were both seen in production on prospects.fyi in 2026.
`escaped_slash`, `html_ampersand` and `template_echo` come from the model benchmark of 9 Dec 2026
(research/FINDINGS.md, F28, F40 and F41, one answer each), which is thin ground for a repair; each one changes only text a
writer that follows 4.2 never produces, and each is reported. A cell that truly holds a backslash before a
slash comes back without the backslash unless repairs are off.

### 5.3 Row checks

- **Short row** (`short_row`): fewer cells than columns. Keep it; the trailing cells are empty. Say so.
- **Long row** (`long_row`): more cells than columns. Its cells have shifted and cannot be trusted where they
  landed. Hold it back from saving and show it. A reader that knows what each column holds may first try the
  one repair in 6.7, and says so when it does.

### 5.4 Completeness

- `n` present and equal to the rows read: `complete: true`.
- `n` present and different: `count_mismatch`, `complete: false`.
- `n` absent where the site asked for it: `count_missing`, `complete: false`. The link was probably cut short.

### 5.5 Finding the link in pasted text

`extractLinks(answer, origin)` finds every link to the origin in an assistant's answer:

- A markdown link target, keeping balanced brackets and ending at the first unmatched `)`.
- An angle-bracket autolink.
- A bare URL, with trailing markdown and punctuation trimmed (`trailing_markup`).
- A link wrapped in a Google search URL (Gemini's habit; `google_search_wrapper`).
- A lookalike host (`example.com.attacker.test`) never matches.

## 6. Tables and column packs

Sections 4 and 5 move rows of cells. They do not say what the cells are. This section says how a link tells
the page which column each cell belongs in, and how the page reads the cells back under those columns.

The reference reader is `readTableLink` (a link) and `readTable` (a pasted answer) in `verifier/src/table.ts`,
built on the row reader of section 5. The test vectors in `test-vectors/table.json` pin every rule below, and
the lab's chart page (`lab/public/chart.html`) runs the reader on anything pasted into it. The rules were
learned on the first production receiver (research/LESSONS.md).

### 6.1 The address says the shape; the fragment carries the cells

```
https://example.com/add?k=supplier&p=suppliers-v1&x=x_units,x_vendor&mode=account#d=<rows>&n=<row count>
```

| Field | Says | A reader accepts |
|---|---|---|
| `k` | The kind of thing the rows are | One of the kinds the site declares |
| `p` | The pack: which column contract the cells follow (6.2) | The exact id of a pack the site declares |
| `x` | The extra columns, as keys, in the order their cells arrive (6.4) | Keys that fit the key rule, 8 at most |
| `mode` | What the page is to do with the rows, and whether a second table follows (6.11) | One of the modes the site declares |

The field names are the site's to choose. Its manifest declares each one with an `enum` or a `pattern`
(SPEC.md), so a link's shape can be checked before the user opens it and is checked again by the page. The
names above are the reference defaults.

- **The query carries names, never cells.** Every value in it comes from a short list the site declared. The
  cells ride in the fragment (`d`, or `c` for the compact alphabet), as section 3 says. A writer MUST NOT put a
  row in the query and a reader MUST NOT read one from it. A server, a preview bot or a scanner that fetches
  the link learns which column set it is for, and nothing that was found.
- **The link says its own shape.** A link sits in a chat history for months. The page that opens it cannot ask
  which screen, which prompt or which version of the site produced it. A link MUST name its pack, and MUST
  name every extra column it carries cells for.
- **Every value in the address is untrusted.** Anyone can write a link. A reader MUST NOT throw on any query,
  and reads one this way:
  - An unknown kind reads as the site's default kind and is reported (`unknown_kind`).
  - An unknown mode reads as no mode and is reported (`unknown_mode`).
  - An unknown pack is never read against another pack. The reader reports `unknown_pack` and returns no
    rows: cells read against a guessed pack land in the wrong columns without a sign.
  - A link with no `p`, written before the site named packs in its links, MAY be read against the pack its
    kind declares or the site's default. With neither, the reader reports `no_pack` and returns no rows.
  - A field given twice is read once, the first time. A field longer than 1,024 characters is not read
    (`query_value_too_long`). A broken percent escape makes an unknown value, not an error.

### 6.2 A pack is a column contract

A pack is one declaration:

```json
{
  "id": "suppliers-v1",
  "columns": ["name", "city", "makes", "contact", "phone", "email", "website", "note"],
  "labels": ["Supplier", "City", "What they make", "Who to ask for", "Phone", "Email", "Website", "Note"],
  "required": ["name"]
}
```

- `id` is opaque and stable. It travels in links, so it MUST NOT be reused for a different list of columns.
- `columns` are the keys in wire order: the order the prompt lists them in and the order the cells travel in.
  A key is a machine name (`^[a-z][a-z0-9_]{0,31}$`) and never starts with `x_` (6.4).
- `labels` are what a person reads, one for each column. A label MAY be reworded at any time: it is not in
  the link.
- `required` (optional) names columns a row must fill. A row that leaves one empty or not found is kept and
  reported (`required_missing`). The page decides what to do with it.
- `multiline` (optional) names columns whose cells may hold line breaks (6.10).

The same declaration MUST be what builds the column list in the prompt, what puts `p` in the link, and what
the reader files cells by. Three copies of a column list drift apart, and the drift shows up as a value in the
wrong column.

### 6.3 Frozen order, append-only growth

Cells have no names in the link. A cell means what its position says, and the position is looked up in the
pack when the link is opened, which may be months after it was written.

- Once a pack id has gone out in one link, the order of its columns is frozen. A site MUST NOT insert, remove,
  reorder or re-key a column under that id.
- A pack grows only by appending columns at the end. A link written before the append then arrives short
  (`short_row`): every cell it carries is still under its own column, and the new columns are empty.
- Any other change is a new pack with a new id (`suppliers-v2`). The old id MUST keep reading as it did for as
  long as its links may still be opened.
- A pack that has ever been sent with extra columns (6.4) MUST NOT gain columns of its own under the same id.
  Extra columns follow the pack's own, so an appended column would take the place of the first extra column in
  every link already written.

Why this is a rule and not advice: when column 5 becomes column 6, nothing fails. Every row still has the right
number of cells, the reader files each phone number under email, and no check fires. A site SHOULD keep the
column list each pack last shipped with and fail its build when the new list does not start with the old one
(`isAppendOnly` in the reference code).

### 6.4 Extra columns named in the link

A site MAY let the receiving side add columns to a pack: a team that wants "Units on site" beside every
supplier. These are extra columns. They belong to the user, not to the pack, so the link names them:

```
https://example.com/add?k=supplier&p=suppliers-v1&x=x_units,x_vendor#d=<the pack's 8 cells, then units, then vendor>
```

- A key MUST match `^x_[a-z0-9_]{1,24}$`. The `x_` prefix is kept for extra columns. A key is made once, on
  the receiving side, and does not change when the column is renamed.
- A link names at most 8 extra columns.
- The cells of the extra columns follow the pack's own, in the order `x` lists the keys.
- **The link's order wins.** Between the day a link is written and the day it is opened, the user may have
  reordered, renamed or deleted columns. The reader takes the order from the link, never from what the site
  holds now. The site supplies only the label for each key. A key the site no longer knows gets a label made
  from the key (`x_dock_doors` reads "Dock doors"), so its values are shown and not dropped.
- A reader MUST take the list up to the first key it cannot use, and no further: a key that breaks the rule,
  repeats, or is one of the pack's own (`bad_extra`), or a ninth key (`too_many_extras`). It MUST NOT skip that
  key and carry on, because every later column would move one place to the left.
- When the list could not be taken whole, the reader MUST NOT rejoin a long row from that link (6.7). The row
  is long because a column is missing from the reader's list, not because a value held a pipe.
- A row with fewer cells than the pack's columns plus the named extra columns is short (5.3).
- A link that names no extra columns carries none. For links written before a site named them, a reader MAY
  add the columns the site holds for the user; it then MUST NOT call a row short for lacking them.
- A key is a name, not data. It sits in the query, which servers and previews see (6.1).

### 6.5 Display order is not wire order

A page MAY show columns in any order, hide some, or put the website beside the name. That order MUST NOT
reach the prompt, the link or the reader. A pack keeps it apart (`display`), and cells always travel in
`columns` order.

The mistake this rule exists for: moving a column on screen by moving it in the list the prompt and the reader
also use. Every link already written is then read against the new order.

### 6.6 Pipes, escaped pipes and the slash

The writer rule is 4.1: no pipe inside a cell; write `/`. Models break it in two ways, and a table reader
handles each.

- **An escaped pipe** (`A\|B Steel`), the markdown habit. It is part of the value, not a boundary. A table
  reader MUST store it as `/` and report `escaped_pipe`. The row reader of 5.2 keeps a literal pipe there. A
  table reader cannot: a stored value goes into the next prompt and the next link, and a pipe in it would
  split that row.
- **A bare pipe** (`A|B Steel`). It cannot be told from a separator. The row arrives one cell too long, and
  6.7 applies.

A value a table reader returns MUST NOT hold a pipe.

### 6.7 Rejoin by shape

A bare pipe inside a value makes a row one cell too long, and every cell after it sits one column to the
right. Section 5.3 holds such a row back. A table reader MAY first try to put the value back together, using
what the columns are known to hold.

A **shape** is a cheap test of whether a value looks like what a column holds. The reference reader knows
four: an email address, a phone number (7 to 15 digits, with an optional extension such as `x246`), a website
(a bare host), and a numeric id (5 to 12 digits). A site registers its own, for example to tell two link
columns apart: a person's profile (`social.example/in/...`) and a company's page
(`social.example/company/...`). A column takes the shape named like its key, or the one its pack names for it.

For a row that is 1 to 4 cells too long:

1. Take every way of joining adjacent cells, with `/`, that brings the row to its column count.
2. Score each reading. A shaped column whose cell fits its shape: +1. A shaped column whose cell fits another
   column's shape and not its own: -2. Everything else, an empty or not-found cell included: 0.
3. Keep the reading with the highest score, if that score is at least 1. Between readings that score the
   same, keep the one whose joins come earliest: a pipe inside a value is most often in a name, and the name
   comes first.
4. Mark the row `repaired`, name the columns that were joined, and report `rejoined_cells`.

- The kept reading is a guess, and a tie is a weaker one. A page MUST show which cells were rejoined before it
  saves the row.
- A reader MUST NOT rejoin a row that is more than 4 cells too long, a row with no reading that scores at
  least 1, a row from a link whose extra columns could not be taken whole (6.4), or a row under a markdown
  header (6.12). Those rows stay long (`long_row`) and are held back.
- A shape ranks readings. It does not validate a value. A shape test MUST run in time linear in the value, and
  is never given a value longer than 2,048 characters.
- The readings do not have to be listed one by one: a table of (cell, joins made so far) finds the best in
  time linear in the row.

### 6.8 Markdown marks

A model that was asked for plain cells still writes `**Northwind Fabrication**`, `_Tulsa, OK_`, a phone
number in backticks, a name in quotes. A table reader MUST judge and store a value without them. It removes:

- From both ends: white space, `*`, `_` and backticks.
- One pair of quotes around the whole value, straight or curly, when the closing quote is the first one after
  the opening. `"Preferred" vendor` is left alone.
- Inside the value: every `*` and backtick, and an underscore that is not between two letters or digits. So
  `first_last@northwind.example` keeps its underscore.
- Nothing from inside a value that is one link.

A reader reports `markdown_marks` once when any cell needed this. A column the pack marks multiline is left
as written (6.10). The value without its marks is also what 6.7 and 6.9 judge.

### 6.9 Not-found values

Section 4.1 asks for `not found` in a cell the assistant could not fill, so that no cell is dropped. A table
reader MUST read that word as an empty value and note the column as not found. It MUST know the word however
it came back:

- After 6.8, ignoring case and a final `.`, `!`, `;`, `:` or `,`. So `**Not found.**` is not found.
- The reference words are `not found`, `none found`, `none`, `n/a`, `unknown`, `not available`, `not listed`
  and `not published`, and a cell holding only one to three hyphens or one dash (U+2013, U+2014). A site adds
  its own.
- A short reason in brackets after the word still means not found: `not found (no public email)`. A reason
  longer than 60 characters, or one that carries something worth keeping (a digit, an `@`, a `/`, a dot
  between letters), is research, and the cell is kept as a value.
- A cell that only starts with the word (`Not found, but their site lists a fleet`) is kept.
- An empty cell is empty. It is not "not found".

Why: `**not found**` kept as a value is a phone number in someone's records, and a required column that looks
filled.

### 6.10 Multiline cells

A line break ends the row, so a cell cannot hold one (4.1). A column whose values are paragraphs, such as the
body of a message, is marked `multiline` in its pack, and the prompt for that pack asks for a line break
inside it to be written as the two characters `\n`.

- A reader MUST turn `\n` back into a line break only in a column the pack marks multiline. Anywhere else the
  two characters are data: `C:\new` in a note is a path.
- A reader also accepts the doubled form `\\n`, which some clients produce.
- In a link the backslash may be left as written or sent as `%5C`. Both read the same.
- A multiline value is trimmed and otherwise left as written. Its markdown is content.

### 6.11 The section separator

Some answers carry two tables: the suppliers, then the people who work at them. A mode (6.1) declares that a
second table follows and which pack it uses. The writer puts a line holding only three dashes between them:

```
Northwind Fabrication|Tulsa, OK|Steel frames|Plant manager|(918) 555-0100|info@northwind.example|northwind.example|Runs two shifts
---
Avery Cole|Plant manager|avery@northwind.example|(918) 555-0103|not found|not found
```

In a link the separator is one more line of the payload (`%0A---%0A`), and the end marker `n` counts it: the
two rows above travel as `&n=3`.

- The first line of dashes that follows a row ends the main table. A reader accepts three or more dashes
  with nothing else on the line. Rows after it are read against the second table's pack.
- A line of dashes before the first row, or after the separator, is a markdown rule and carries nothing.
- A markdown delimiter row (`|---|---|`) is not a separator: it has pipes. The row reader of 5.2 drops a
  delimiter row and keeps a bare line of dashes, as a row of one cell.
- Each table is read on its own: its own columns, its own header check (6.12), its own rows-on-one-line
  repair (5.2). Extra columns (6.4) belong to the main table.
- Every row a reader returns says which table it came from.
- When the mode declares no second table, a line of dashes between rows is reported
  (`unexpected_separator`). The rows after it are read against the main pack, and the page MUST show the
  problem: they may have been written for other columns.

### 6.12 Markdown tables with headers are checked, not repaired

When the link is missing or broken, the user pastes the whole answer (section 1), and the answer usually holds
a markdown table with a header. A model also sometimes copies its header into the link.

Finding the rows in pasted text, one part at a time, the parts divided at each line of dashes:

- A part where any line has a pipe at both ends holds a markdown table. Only its lines that start with a pipe
  are rows, and the pipes that open and close a row come off.
- In any other part, every line with a pipe in it is a row.
- A line with no pipe is prose and is never a row.

A header is the row above a delimiter row, or a row whose first two cells are the pack's first two labels
(compared after 6.8, ignoring case). A header is never data. In a link, where 4.1 asks for none, leaving it
out is reported as a repair (`header_row`).

- **A row that disagrees with its header is skipped.** The header says how many cells each row of that table
  has. A row under it with a different number MUST be skipped and reported (`row_disagrees_with_header`), with
  its line. It MUST NOT be rejoined (6.7) or padded. The table disagrees with itself there, the reader cannot
  tell a missing cell from an extra one, and a row shown as skipped is a row the user can fix.
- Empty cells past the last column, as a doubled closing pipe makes, are not counted.
- A header with a different number of columns from the pack is reported (`header_width`). Its rows are then
  short or long by 5.3. A header whose labels are not the pack's, place for place, is reported
  (`header_labels`): the answer may have been written for other columns.
- Rows with no header above them are read like the rows of a link: 5.3 and 6.7 apply.

### 6.13 What a table reader returns

For each row: which table it is from, its status, its values keyed by column, the cells as they arrived, and
which columns were rejoined, not found, or required and missing.

| Status | Meaning | Values |
|---|---|---|
| `ok` | As many cells as columns | Filed by position |
| `short` | Fewer cells than columns (5.3) | Filed by position; the trailing columns are empty |
| `repaired` | Was long; rejoined by shape (6.7) | Filed after the join; the page shows which cells |
| `long` | More cells than columns, and not rejoined | None. The cells are kept for display only |

Rows skipped under a header (6.12) are listed apart, each with its line and its cell count.

A reader MUST hold a row's values in a map, or in an object with no prototype. Column keys can come from a
link, and `__proto__` is a string like any other.

The codes of section 5 keep their meaning. `rows_joined_with_pipes` is applied to each table by its own column
count, and the end marker is judged after that split. This section adds:

| Repair | What the reader did |
|---|---|
| `rejoined_cells` | Joined cells that a bare pipe had split, by shape (6.7) |
| `header_row` | Left a header row in a link out of the data (6.12) |
| `markdown_marks` | Took markdown marks or quotes off values (6.8) |

| Problem | What is wrong |
|---|---|
| `unknown_kind` | The link's kind is not one the site declares. Read as the default kind |
| `unknown_mode` | The link's mode is not one the site declares. Read as no mode |
| `unknown_pack` | The link names a pack the site does not declare. No rows are read |
| `no_pack` | The link names no pack and its kind has none. No rows are read |
| `bad_extra` | An extra-column key breaks the rule, repeats, or is one of the pack's own. The list stops before it |
| `too_many_extras` | More than 8 extra columns. The first 8 are kept |
| `query_value_too_long` | A shape field is longer than 1,024 characters. It is not read |
| `row_disagrees_with_header` | A row under a markdown header has another cell count. Skipped |
| `header_width` | A header has a different number of columns from the pack |
| `header_labels` | A header does not carry the pack's labels in those places |
| `required_missing` | A required column is empty or not found in a row |
| `unexpected_separator` | A line of dashes sits between rows and the mode declares no second table |
| `too_many_rows` | Rows past the limit were not read (6.14) |
| `cell_truncated` | A cell longer than the limit was cut (6.14) |
| `input_truncated` | Pasted text longer than the limit was cut (6.14) |
| `unreadable` | The reader stopped. No rows are returned |

As everywhere in this file, the page shows every repair and every problem before it saves.

### 6.14 Limits

A link can come from anyone, and so can a pasted answer. A table reader MUST NOT throw on any input, and MUST
bound its work:

- Time linear in the input. No pattern that can backtrack on a long run of one character: 20,000 `*` in one
  cell is a cheap thing to send.
- At most 5,000 rows from one link or one answer (`too_many_rows`). Skipped rows count toward it.
- At most 10,000 characters of one cell (`cell_truncated`), and 2,000,000 characters of a pasted answer
  (`input_truncated`).
- A shape field longer than 1,024 characters is not read (6.1). At most 8 extra columns (6.4).
- No rejoin of a row that is more than 4 cells too long (6.7). A row that is held back keeps at most 256 of
  its cells for display.
- A reader that stops for a reason of its own returns no rows and says so (`unreadable`).

A reader reports each limit it hits. Nothing is cut without a report.

### 6.15 The round-trip check

Three things have to agree: the column list in the prompt, the shape in the link, and the reader on the page.
Each is easy to change alone, and a mismatch does not fail. It files values under the wrong columns. A site
SHOULD run this check in its test suite, for every prompt it can produce (each kind, pack and mode, with and
without extra columns):

1. Build the prompt and the link it hands out, with the code that ships.
2. Take the prompt's own example rows and write them into that link by the writer rules (section 4).
3. Read the link with the code the page uses.
4. Require no problem, no repair, an end marker that matches, every row `ok`, and every value under the
   column it was written for.

`roundTripCheck` in the reference code does steps 2 to 4. The function that decides the columns from the
query (`tableShape`) MUST be the one the page calls, so that the check tests the page's own logic and not a
copy of it.

With this in place a new column, pack, extra column or mode cannot ship unreadable. A site SHOULD also run
`checkPack` on every pack it declares, and the append-only check of 6.3.

## 7. The compact alphabet (experimental)

Percent-encoding makes a model write `%20` for every space and `%7C` for every pipe. On a 60-row table that is
about 1,160 escapes, a quarter more characters than the plain text, and every escape is a place to slip. The
compact alphabet swaps the separators for characters that are already safe in a URL and inside a markdown link:

| Plain | Compact | Note |
|---|---|---|
| space | `_` | |
| cell separator | `;` | |
| row separator | `!` | |
| `_` `;` `!` in data | `%5F` `%3B` `%21` | |
| `%` `&` `#` `+` `(` `)` | as in 4.2 | still required |

It rides in `#c=` instead of `#d=`, so the fragment says which format it holds:

```
https://example.com/add?k=a#c=Northwind_Freight_1;Dallas;TX;%28214%29_555-1000!Brazos_Haulers_2;Tulsa;OK;%28214%29_555-1001&n=2
```

Measured offline on the lab's 60-row, 10-column table: 120 escapes instead of 1,162, 9,435 characters instead
of 11,519, and about a third fewer tokens (proxy tokenizers, research/FINDINGS.md). On claude.ai, a 60-row table
with every hard character came back 600/600 exact in both formats. A reader also accepts `%20` where `_` was expected, so a model that
falls back to percent-encoding still reads.

One answer in the model benchmark mixed the two alphabets the other way: it wrote `%5F` for every space, so
every cell read with underscores where its spaces were, and nothing else gave it away (FINDINGS F28). A reader
cannot tell that from a table of names_like_this, so it changes nothing and reports `suspect_underscores` when
a compact payload holds four or more `%5F`, no `_` and no `%20`. A page shows the warning beside the rows.

### 7.1 Send references, not repeats

When the site already sent the assistant something (the company names it asked about), the link does not need
to carry it back. Send the row number the site gave and only the fields the assistant added. On the same table
that cuts the payload another 26%. The site knows its own vocabulary; the link carries only what is new. This
is the link version of what video codecs do: both ends share a reference, and only the difference travels.

Token counts for every encoding are measured by `research/experiments/token-cost.mjs` (needs an API key; it
only counts tokens and generates nothing).

## 8. Measured limits (claude.ai web, Opus 5.5, Chrome, Dec 2026)

Results from the lab at https://ai-link-lab.vercel.app. Full log: [research/FINDINGS.md](research/FINDINGS.md).

| Limit | Measured |
|---|---|
| Chrome navigation | A link up to ~1.96M characters arrived and decoded (1.6 s); 2.17M silently opened a blank page. The fragment counts toward the 2 MB cap. |
| claude.ai `?q=` prefill | A 22k-character prompt (32.6k-character URL) prefilled in full. Never auto-sent; a red "Use caution before running this prompt" banner shows. |
| Claude's encoding accuracy | 10, 60 and 120 rows of 10 columns: every cell exact, end marker correct. |
| claude.ai link rendering | Links up to 16,384 characters render and open. At 17,000 and above, a correct link shows as its label only, with no link and no warning. |
| Compact against percent | Same 60-row table with every hard character: both 600/600 exact; compact 18% shorter. |
| Image in | A screenshot of a 40 x 10 table became a 400/400 exact link. The data does not have to arrive as text. |
| Click-through | No confirmation dialog on claude.ai web; links open in a new tab with `noopener noreferrer`, so the site sees no referrer. |
