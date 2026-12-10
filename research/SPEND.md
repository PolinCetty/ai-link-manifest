# Token spend: how small a table can get, and what that is worth

Status: 9 Dec 2026. Every size and dollar figure on this page was worked out offline by
`research/experiments/spend.mjs` and is stored in `research/experiments/results/spend.json`. No model was run
for this page, and no vendor's service was called to count or to write anything.

A model reads and writes text in pieces called tokens, and tokens are what its vendor bills for. The same
information can be written in more tokens or in fewer. This page asks three things about a table of rows that
an assistant hands back to a site:

1. How few tokens can the table take?
2. How far can that be pushed before a model starts getting it wrong?
3. What is the difference worth in money, and to what kinds of business?

Question 1 is answered in part 1, with limits. Question 2 is **not answered yet**: the tests are built, their
scoring is checked, and they are waiting to be run. Part 2 says exactly what is waiting. Question 3 is a
calculation in part 3 and a set of ideas in part 4.

**Every token count on this page is a proxy.** The counts come from two public tokenizers: o200k, which OpenAI
published, and Anthropic's legacy Claude tokenizer. Neither is the tokenizer of a current Claude model, we do
not know that either matches any model priced in part 3, and no Google tokenizer was used. Read the counts as
direction and rough size. Anthropic's pricing page, read on 9 Dec 2026, says its models from Claude 4.7 on use
a newer tokenizer that produces about 30% more tokens for the same text, so the Claude figures here are likely
to be low. All rows are invented by the lab's table generator. Nothing comes from a real customer or site.

## In short

- **Leaving JSON is the first saving, and it needs no new idea.** Sixty rows are 6,415 tokens as JSON spread
  over lines, 4,454 as JSON on one line and 3,053 as CSV. CSV is 31% smaller than one-line JSON and less than
  half of the spread-out kind.
- **A link in percent form costs more than one-line JSON** (5,498 tokens). The compact link form costs less
  (3,737), though still more than CSV on this table.
- **Not sending what the site already has is the biggest step.** With a row number in place of the columns the
  site holds, the answer is 2,365 tokens. **One letter for a column with few values is the second step:**
  1,663 tokens, which is 0.37 of one-line JSON and 0.54 of CSV.
- **After that the curve is flat.** Ditto marks take off 3% and a "usual value" rule another 1%. The two
  tokenizers disagree with each other about the same text by more than that (1,663 against 1,889 for form 9).
- **The site pays to ask.** A smaller form needs rules, a codebook and a numbered list sent first. Counting
  those, form 9 at 60 rows is 0.59 of one-line JSON and 0.85 of CSV. At 10 rows it costs more than JSON.
- **In money, at list prices:** carrying 1,000 rows costs $2.98 as one-line JSON and $1.24 as form 9 on the
  large models priced in part 3, and $0.0372 against $0.0155 on the small ones. At 1,000 rows a day that is
  $634.75 a year on a large model and $7.93 a year on a small one.
- **Not known:** whether a model writes the smaller forms with no more mistakes than the forms it writes
  today, and whether it reads them as well. A table that has to be asked for twice gives back most or all of
  what a smaller form saves.

## 1. What was measured: sizes

### The table

One invented table of ten columns from the lab's generator, `makeTable({ seed: 11, cols: 10, trick: 2 })`, at
10, 60, 240 and 1,000 rows. It is the 60-row table the model benchmark already uses (`enc-pct-60`,
`enc-compact-60`). The columns are Company, City, State, Phone, Email, Website, Contact, Title, Fleet size and
Notes.

Four things about this table matter when reading the numbers.

- **It is the hard version.** "trick 2" fills the Notes column with the characters that break links (`&`, `(`,
  `%`, `#`, `+`, quotes, accented letters), and a link form pays for each one. With ordinary punctuation
  instead, the compact form is 3,530 tokens for 60 rows (0.79 of one-line JSON) and form 9 is 1,473 (0.33).
  JSON and CSV barely move.
- **Two columns can be worked out.** Email and Website follow from the company name, so forms 8 to 11b take
  the site to have them already. That is most of form 8's saving (form 11d below shows the split). A table
  whose every column is new information would save less.
- **The four sizes are four different tables,** not one table cut short: the generator's seed depends on the
  row count.
- **It is tidier than real data.** Phone numbers run in sequence, Contact and Notes take ten values each, and
  there are ten cities and six titles.

### The forms

Two rows of the 60-row table, rows 5 and 6, in the forms that matter most. Forms 1 to 5 are the ordinary ways
to pass a table. Forms 6 and 7 are the two link forms in ENCODING.md. Forms 8 to 11 are smaller forms tried
here; none of them is part of the standard.

Form 2, JSON on one line (form 1 is the same thing with each field on its own line):

```
{"company":"Caprock Haulers 5","city":"Tulsa","state":"OK","phone":"(214) 555-1004","email":"taylor@caprockhaulers5.example","website":"caprockhaulers5.example","contact":"Taylor Brooks","title":"Dispatch Manager","fleet_size":402,"notes":"Smith & Sons (Texas)"},
{"company":"Pecan Creek Freight 6","city":"Laredo","state":"TX","phone":"(214) 555-1005","email":"morgan@pecancreekfreight6.example","website":"pecancreekfreight6.example","contact":"Morgan Blake","title":"Dispatch Manager","fleet_size":197,"notes":"Price ~ $2,400/load"}
```

Form 5, CSV:

```
Caprock Haulers 5,Tulsa,OK,(214) 555-1004,taylor@caprockhaulers5.example,caprockhaulers5.example,Taylor Brooks,Dispatch Manager,402,Smith & Sons (Texas)
Pecan Creek Freight 6,Laredo,TX,(214) 555-1005,morgan@pecancreekfreight6.example,pecancreekfreight6.example,Morgan Blake,Dispatch Manager,197,"Price ~ $2,400/load"
```

Form 6, the percent link form (everything after `#d=`):

```
Caprock%20Haulers%205%7CTulsa%7COK%7C%28214%29%20555-1004%7Ctaylor@caprockhaulers5.example%7Ccaprockhaulers5.example%7CTaylor%20Brooks%7CDispatch%20Manager%7C402%7CSmith%20%26%20Sons%20%28Texas%29%0APecan%20Creek%20Freight%206%7CLaredo%7CTX%7C%28214%29%20555-1005%7Cmorgan@pecancreekfreight6.example%7Cpecancreekfreight6.example%7CMorgan%20Blake%7CDispatch%20Manager%7C197%7CPrice%20~%20$2,400/load
```

Form 7, the compact link form (after `#c=`): an underscore for a space, a semicolon between cells, an
exclamation mark between rows:

```
Caprock_Haulers_5;Tulsa;OK;%28214%29_555-1004;taylor@caprockhaulers5.example;caprockhaulers5.example;Taylor_Brooks;Dispatch_Manager;402;Smith_%26_Sons_%28Texas%29!Pecan_Creek_Freight_6;Laredo;TX;%28214%29_555-1005;morgan@pecancreekfreight6.example;pecancreekfreight6.example;Morgan_Blake;Dispatch_Manager;197;Price_~_$2,400/load
```

Form 8, row numbers. The site sent a numbered list of companies and already has each one's email and website,
so the link carries the row number and only what is new:

```
5;Tulsa;OK;%28214%29_555-1004;Taylor_Brooks;Dispatch_Manager;402;Smith_%26_Sons_%28Texas%29!6;Laredo;TX;%28214%29_555-1005;Morgan_Blake;Dispatch_Manager;197;Price_~_$2,400/load
```

Form 9, code letters. The site publishes two short lists: ten places (`a` Amarillo, TX to `j` Wichita, KS) and
six titles (`a` Director of Sales to `f` VP Operations). City and State together become one letter, Title
becomes one letter, and the phone is written as its ten digits:

```
5;h;2145551004;Taylor_Brooks;b;402;Smith_%26_Sons_%28Texas%29!6;e;2145551005;Morgan_Blake;b;197;Price_~_$2,400/load
```

Form 10, ditto marks. A cell that holds what the same cell held in the row above is written `=`. Row 6 has the
same title as row 5:

```
5;h;2145551004;Taylor_Brooks;b;402;Smith_%26_Sons_%28Texas%29!6;e;2145551005;Morgan_Blake;=;197;Price_~_$2,400/load
```

Form 11a adds one more rule to form 10: a Place of Dallas, TX or a Title of Owner is left empty. Form 11b
writes form 9 one column at a time with no row numbers: all sixty place letters in a run, then all sixty
phones, and so on. Its first list starts:

```
hgeeheiccadfjgidejegegidjedicgaddbhafhjhaheibbaafdgfdbbciibc!2145551000;2145551001;2145551002;...
```

Three more forms were measured as controls and are not meant for use: 11c (code letters, but the site holds
nothing and all ten columns are sent), 11d (a row number in place of the company name only, with email and
website still sent) and 11e (the cells of form 9 as plain lines with ordinary spaces, not a link).

### Sizes at 60 rows

Each size is the whole answer a model would write: for a link, the markdown link with its address. The
"against" columns are o200k, with the legacy ratio in brackets.

*Proxy counts: o200k unless a column says legacy. Neither is the current Claude tokenizer.*

| # | Form | Characters | Tokens, o200k | Tokens, legacy Claude | Against one-line JSON | Against plain lines |
|---|---|---|---|---|---|---|
| 0 | Plain lines, a bar between cells | 9,446 | 3,113 | 3,292 | 0.70 (0.70) | 1.00 (1.00) |
| 1 | JSON, spread out over lines | 20,017 | 6,415 | 6,578 | 1.44 (1.39) | 2.06 (2.00) |
| 2 | JSON on one line | 16,056 | 4,454 | 4,729 | 1.00 (1.00) | 1.43 (1.44) |
| 3 | JSON lists with a header row | 10,748 | 3,274 | 3,436 | 0.73 (0.73) | 1.05 (1.04) |
| 4 | Markdown table | 10,904 | 3,253 | 3,419 | 0.73 (0.72) | 1.04 (1.04) |
| 5 | CSV | 9,544 | 3,053 | 3,324 | 0.69 (0.70) | 0.98 (1.01) |
| 6 | Link, percent form `#d=` | 12,219 | 5,498 | 5,742 | 1.23 (1.21) | 1.77 (1.74) |
| 7 | Link, compact form `#c=` | 10,071 | 3,737 | 4,187 | 0.84 (0.89) | 1.20 (1.27) |
| 8 | Compact + row numbers (site keeps company, email, website) | 5,387 | 2,365 | 2,586 | 0.53 (0.55) | 0.76 (0.79) |
| 9 | Form 8 + code letters, phone as digits | 3,491 | 1,663 | 1,889 | 0.37 (0.40) | 0.53 (0.57) |
| 10 | Form 9 + ditto marks | 3,336 | 1,620 | 1,827 | 0.36 (0.39) | 0.52 (0.56) |
| 11a | Form 10 + usual values left empty | 3,318 | 1,601 | 1,799 | 0.36 (0.38) | 0.51 (0.55) |
| 11b | Form 9 column by column, no row numbers | 3,200 | 1,427 | 1,588 | 0.32 (0.34) | 0.46 (0.48) |
| 11c | Code letters only, nothing kept by the site | 8,169 | 3,031 | 3,488 | 0.68 (0.74) | 0.97 (1.06) |
| 11d | Row number in place of the company name only | 8,975 | 3,362 | 3,764 | 0.76 (0.80) | 1.08 (1.14) |
| 11e | Form 9 as plain lines, not a link | 3,098 | 1,348 | 1,433 | 0.30 (0.30) | 0.43 (0.43) |

What this shows:

- **The words around the data are most of JSON's cost.** Spread-out JSON is 2.06 times the plain data,
  one-line JSON 1.43 times, and CSV 0.98.
- **Percent encoding is the most expensive way to write a table** after spread-out JSON: 1.77 times the plain
  data on this hard table. The compact alphabet brings that to 1.20.
- **References are the big step.** Form 8 is 37% smaller than form 7. Most of that is the two columns that can
  be worked out: swapping the company name for a row number and nothing else (11d) takes form 7 from 3,737 to
  3,362, which is 10%.
- **Code letters are the second step.** Form 9 is 30% smaller than form 8.
- **Code letters without references do not beat CSV.** Form 11c, with every column sent, is 3,031 tokens
  against 3,053 for CSV.
- **Then it flattens.** Ditto marks: 3%. Usual values on top: 1%. A code letter is already one character, so
  there is little left for a rule to remove. The column form (11b) is 14% smaller than form 9, because it
  drops the row numbers and most separators, and it gives up the thing that keeps rows from slipping out of
  step.
- **What is left is free text and the link alphabet.** Names and notes cannot be coded. And the same cells as
  plain lines (11e) are 1,348 tokens against 1,609 for the link text of form 9: writing for a link costs about
  19% more than writing the same cells plainly.
- **A link has a length limit of its own** (FINDINGS, Capacity), and characters are exact, not proxies. Form 9
  is 3,491 characters for 60 rows against 10,071 for form 7, so about 2.9 times as many rows fit in a link of
  the same length.

### The full round trip

The answer is not the whole cost. To get a form back, the site has to ask for it, and what it sends is billed
too, at the lower input price.

- **Rules in** is the block of instructions the site adds to its prompt for that form, codebook included. The
  JSON forms can be asked for with a tool definition in place of written rules; the one measured is 183
  tokens, plus whatever the vendor adds for tool use.
- **List in** applies to forms that point at rows the site already has: the site must first send the numbered
  list of companies. For 60 rows that is 501 tokens. A site that was sending the company names anyway, because
  they are what the assistant was asked to research, pays only for the numbering (96 tokens); the last column
  counts it that way.
- **Round trip** is rules in + list in + answer out.

Sixty rows, o200k, with the legacy ratio in brackets.

*Proxy counts: o200k unless a column says legacy. Neither is the current Claude tokenizer.*

| # | Form | Rules in | List in | Answer out | Round trip | Against one-line JSON | Against CSV | Round trip if the list was going anyway |
|---|---|---|---|---|---|---|---|---|
| 0 | Plain lines, a bar between cells | 70 | 0 | 3,113 | 3,183 | 0.70 (0.70) | 1.02 (0.99) | 3,183 |
| 1 | JSON, spread out over lines | 65 | 0 | 6,415 | 6,480 | 1.43 (1.38) | 2.08 (1.96) | 6,480 |
| 2 | JSON on one line | 80 | 0 | 4,454 | 4,534 | 1.00 (1.00) | 1.45 (1.42) | 4,534 |
| 3 | JSON lists with a header row | 89 | 0 | 3,274 | 3,363 | 0.74 (0.73) | 1.08 (1.04) | 3,363 |
| 4 | Markdown table | 52 | 0 | 3,253 | 3,305 | 0.73 (0.72) | 1.06 (1.02) | 3,305 |
| 5 | CSV | 64 | 0 | 3,053 | 3,117 | 0.69 (0.70) | 1.00 (1.00) | 3,117 |
| 6 | Link, percent form `#d=` | 238 | 0 | 5,498 | 5,736 | 1.26 (1.25) | 1.84 (1.77) | 5,736 |
| 7 | Link, compact form `#c=` | 243 | 0 | 3,737 | 3,980 | 0.88 (0.92) | 1.28 (1.31) | 3,980 |
| 8 | Compact + row numbers (site keeps company, email, website) | 314 | 501 | 2,365 | 3,180 | 0.70 (0.71) | 1.02 (1.00) | 2,775 |
| 9 | Form 8 + code letters, phone as digits | 491 | 501 | 1,663 | 2,655 | 0.59 (0.60) | 0.85 (0.85) | 2,250 |
| 10 | Form 9 + ditto marks | 564 | 501 | 1,620 | 2,685 | 0.59 (0.60) | 0.86 (0.85) | 2,280 |
| 11a | Form 10 + usual values left empty | 630 | 501 | 1,601 | 2,732 | 0.60 (0.61) | 0.88 (0.87) | 2,327 |
| 11b | Form 9 column by column, no row numbers | 553 | 405 | 1,427 | 2,385 | 0.53 (0.53) | 0.77 (0.74) | 1,980 |
| 11c | Code letters only, nothing kept by the site | 448 | 0 | 3,031 | 3,479 | 0.77 (0.82) | 1.12 (1.17) | 3,479 |
| 11d | Row number in place of the company name only | 312 | 501 | 3,362 | 4,175 | 0.92 (0.95) | 1.34 (1.35) | 3,770 |
| 11e | Form 9 as plain lines, not a link | 306 | 501 | 1,348 | 2,155 | 0.47 (0.46) | 0.69 (0.66) | 1,750 |

What this shows:

- Counting what the site must send, form 9 at 60 rows is 0.59 of one-line JSON, not the 0.37 the answer alone
  suggests, and 0.85 of CSV.
- Each rule added after form 9 costs more to explain than it saves at this size: the round trip goes 2,655
  (form 9), 2,685 (ditto marks), 2,732 (usual values).
- Tokens in and tokens out are not worth the same. On the price lists in part 3 a token out costs five times a
  token in or more, so moving tokens from the answer to the prompt is worth more in money than this table
  shows. Part 3 does that sum.

### How it grows with the table

Round trip in tokens, with the ratio to one-line JSON at the same size in brackets. Each size is one call, so
the rules are paid for once.

*Proxy counts: o200k unless a column says legacy. Neither is the current Claude tokenizer.*

| # | Form | 10 rows | 60 rows | 240 rows | 1,000 rows |
|---|---|---|---|---|---|
| 0 | Plain lines, a bar between cells | 584 (0.71) | 3,183 (0.70) | 12,503 (0.70) | 51,938 (0.70) |
| 1 | JSON, spread out over lines | 1,132 (1.38) | 6,480 (1.43) | 25,701 (1.44) | 106,935 (1.44) |
| 2 | JSON on one line | 820 (1.00) | 4,534 (1.00) | 17,870 (1.00) | 74,283 (1.00) |
| 3 | JSON lists with a header row | 649 (0.79) | 3,363 (0.74) | 13,099 (0.73) | 54,312 (0.73) |
| 4 | Markdown table | 633 (0.77) | 3,305 (0.73) | 12,933 (0.72) | 53,628 (0.72) |
| 5 | CSV | 589 (0.72) | 3,117 (0.69) | 12,183 (0.68) | 50,583 (0.68) |
| 6 | Link, percent form `#d=` | 1,182 (1.44) | 5,736 (1.26) | 22,162 (1.24) | 91,532 (1.23) |
| 7 | Link, compact form `#c=` | 901 (1.10) | 3,980 (0.88) | 15,012 (0.84) | 61,527 (0.83) |
| 8 | Compact + row numbers (site keeps company, email, website) | 828 (1.01) | 3,180 (0.70) | 11,590 (0.65) | 47,087 (0.63) |
| 9 | Form 8 + code letters, phone as digits | 896 (1.09) | 2,655 (0.59) | 8,972 (0.50) | 35,671 (0.48) |
| 10 | Form 9 + ditto marks | 975 (1.19) | 2,685 (0.59) | 8,822 (0.49) | 34,808 (0.47) |
| 11a | Form 10 + usual values left empty | 1,022 (1.25) | 2,732 (0.60) | 8,805 (0.49) | 34,555 (0.47) |
| 11b | Form 9 column by column, no row numbers | 914 (1.11) | 2,385 (0.53) | 7,750 (0.43) | 30,302 (0.41) |
| 11c | Code letters only, nothing kept by the site | 993 (1.21) | 3,479 (0.77) | 12,412 (0.69) | 50,135 (0.68) |
| 11d | Row number in place of the company name only | 998 (1.22) | 4,175 (0.92) | 15,599 (0.87) | 63,769 (0.86) |
| 11e | Form 9 as plain lines, not a link | 616 (0.75) | 2,155 (0.47) | 7,704 (0.43) | 31,183 (0.42) |

At 10 rows every link form, 6 to 11b, costs as much as one-line JSON or more, because the rules outweigh the
rows. By 1,000 rows in one call form 9 is 0.48 of one-line JSON and 0.71 of CSV. Whether any model will write
a 1,000-row answer in one piece, and get it right, is a different question; FINDINGS F26 to F44 cover up to
240 rows for the two link forms in ENCODING.md.

### Where a smaller form starts to pay

A straight line through the 10-row and 60-row round trips gives each form a cost before the first row and a
cost per row, and from those the row count at which it meets an ordinary form. The two tables behind each line
are different tables, so read the row counts as rough.

*Proxy counts: o200k unless a column says legacy. Neither is the current Claude tokenizer.*

| # | Form | Tokens before the first row | Tokens a row | Meets spread-out JSON at | Meets one-line JSON at | Meets CSV at |
|---|---|---|---|---|---|---|
| 1 | JSON, spread out over lines | 62 | 107.0 |  |  |  |
| 2 | JSON on one line | 77 | 74.3 | from the first row |  |  |
| 5 | CSV | 83 | 50.6 | from the first row | from the first row |  |
| 6 | Link, percent form `#d=` | 271 | 91.1 | 13 rows | never | never |
| 7 | Link, compact form `#c=` | 285 | 61.6 | 5 rows | 16 rows | never |
| 8 | Compact + row numbers (site keeps company, email, website) | 358 | 47.0 | 5 rows | 10 rows | 78 rows |
| 9 | Form 8 + code letters, phone as digits | 544 | 35.2 | 7 rows | 12 rows | 30 rows |
| 10 | Form 9 + ditto marks | 633 | 34.2 | 8 rows | 14 rows | 34 rows |
| 11a | Form 10 + usual values left empty | 680 | 34.2 | 8 rows | 15 rows | 36 rows |
| 11b | Form 9 column by column, no row numbers | 620 | 29.4 | 7 rows | 12 rows | 25 rows |
| 11c | Code letters only, nothing kept by the site | 496 | 49.7 | 8 rows | 17 rows | 492 rows |
| 11d | Row number in place of the company name only | 363 | 63.5 | 7 rows | 27 rows | never |
| 11e | Form 9 as plain lines, not a link | 308 | 30.8 | 3 rows | 5 rows | 11 rows |

Under ten rows to a call, one-line JSON is cheaper than every reference form; forms 9 to 11b need 12 to 15.
Against CSV, forms 9 to 11b need about 25 to 36 rows and form 8 about 78.

### Candidate forms: kept and dropped

Kept for the model tests in part 2, because the only open question about them is whether a model can follow
the rule:

- **11a, usual values left empty.** Saves about 1% on top of ditto marks. Kept to learn whether an "empty
  means the usual value" rule is followed or misapplied, not for its size.
- **11b, column by column.** The smallest link form measured. Kept to learn whether a model can keep six lists
  of sixty entries in step with no row number to anchor them.

Kept as controls, sizes only: 11c (shows the codebook alone does not beat CSV), 11d (shows how much of form 8
is the row number and how much is the two columns that can be worked out) and 11e (shows what the link
alphabet costs).

Measured and dropped. Each is one more rule on top of form 9, counted on the link text alone, 60 rows; form 9
is 1,609 tokens o200k and 1,828 legacy.

*Proxy counts: o200k unless a column says legacy. Neither is the current Claude tokenizer.*

| Tried on top of form 9 | Tokens, o200k | Against form 9, o200k (legacy) | Why it was not kept |
|---|---|---|---|
| No row number: rows in the order the site sent them | 1,525 | 0.95 (0.93) | Saves little, and the row number is what keeps one skipped row from putting every later row against the wrong company. |
| Usual values left empty, without ditto marks | 1,595 | 0.99 (0.98) | A code letter is already one character, so an empty cell saves almost nothing. Kept only inside form 11a, to test whether a model can follow the rule. |
| Place and title letters written together as one cell | 1,559 | 0.97 (0.93) | A few percent on one proxy, which is inside the gap between the two tokenizers, and it cannot be combined with the usual-value rule. |
| Shared prefix stated once: phone as its last four digits | 1,489 | 0.93 (0.93) | The saving is real only because every invented phone number starts with the same six digits. A list of real numbers would not. |
| Fleet size as the difference from the row above | 1,609 | 1.00 (1.00) | No saving: the numbers are not sorted, so a difference is as long as the number. It would suit sorted numbers such as dates or a rate ladder. |
| Short readable codes (DAL, OWN) in place of single letters | 1,761 | 1.09 (1.06) | Costs more than letters, so it is not a saving. It is the thing to try next if the write test shows models picking the wrong letter. |
| A comma between cells in place of a semicolon | 1,393 | 0.95 (1.00) | One proxy counts fewer tokens and the other counts exactly the same, so it is a property of one tokenizer. Compared with form 9 written with the fewest escapes, since a comma in the data would need one more. |

The last row is compared with form 9 written with the fewest escapes a prompt allows (1,468 tokens), since the
reference writer escapes more characters than a model is told to.

### What the sizes do not say

- **They are proxies.** A vendor's own count will differ, and may move one form more than another.
- **They are one table shape,** invented, with the tidy features listed above.
- **They say nothing about mistakes.** A form that is half the tokens and wrong one time in five is not a
  saving. Part 2 is about that.
- **They leave out thinking.** A model that reasons before it answers is billed for those tokens too, and a
  fiddlier form may take more of them. Not measured.
- **They leave out time.** Fewer tokens out should mean a shorter wait. No speed was measured.

## 2. Not yet measured: can a model write and read these forms?

**Nothing in this part is a result.** No model has been run on any task below. The tasks exist, the scorers
exist, and the scorers have been checked against answers built by program. The cells that say "not run" are
empty on purpose.

What exists already for comparison, on the same 60-row table: the two published link forms, tasks `enc-pct-60`
and `enc-compact-60` (FINDINGS F26 to F44). `enc-pct-60` has 12 Haiku answers (F35: 9 of 12 exact, 7,167 of
7,200 cells). `enc-compact-60` has 6 Haiku answers and 2 from each larger model, which is too few to set a
rate beside.

### The write test

Each task shows the 60-row table as a markdown table, then the rules for one form written the way a site would
write them, and asks for the link and nothing else. Prompt and answer sizes are from `spend.json`.

*Proxy counts: o200k unless a column says legacy. Neither is the current Claude tokenizer.*

| Task | Form | Prompt, tokens in | An exact answer, tokens out | haiku | sonnet | opus | fable |
|---|---|---|---|---|---|---|---|
| `enc-ref-60` | 8. Compact + row numbers (site keeps company, email, website) | 3,773 | 2,365 | not run | not run | not run | not run |
| `enc-refcode-60` | 9. Form 8 + code letters, phone as digits | 3,950 | 1,663 | not run | not run | not run | not run |
| `enc-refditto-60` | 10. Form 9 + ditto marks | 4,023 | 1,620 | not run | not run | not run | not run |
| `enc-refmax-60` | 11a. Form 10 + usual values left empty | 4,089 | 1,601 | not run | not run | not run | not run |
| `enc-refcol-60` | 11b. Form 9 column by column, no row numbers | 3,828 | 1,427 | not run | not run | not run | not run |

The scorer finds the link, reads it with the reference reader, expands row numbers, code letters, ditto marks
and usual values back into 60 full rows, and compares them with the table cell by cell: 600 cells. For each
answer it reports cells exact, rows exact, rows read, the declared row count, and for every wrong cell the
rule it broke:

| Label | What went wrong |
|---|---|
| `row_missing` | The row never arrived, or its number was used by an earlier row |
| `row_shape` | The row has too few or too many cells, so its cells cannot be placed |
| `code_wrong` | A letter from the list, but not this row's |
| `code_unknown` | A letter that is not in the list |
| `ditto` | A ditto mark where the cell above holds something else |
| `ditto_nothing_above` | A ditto mark in the first row |
| `usual_value` | A cell left empty where the value is not the usual one |
| `empty_cell` | An empty cell in a form that has no usual values |
| `phone_format` | A phone that is not ten digits |
| `digits_wrong` | Ten digits, but not this row's number |
| `text` | A name, note or number that differs |
| `list_length` | Column form only: a list with the wrong number of entries, so entries cannot be matched to rows |

It also counts how often ditto marks and usual values were used against how often they were due, because
writing a value in full where a mark was allowed is not a mistake, only a lost saving.

### The read test

Each task gives the same 60-row table in one form, then the same twelve questions, and asks for a numbered
list of twelve answers. Every question has one exact answer worked out by program: five lookups, two lookups
on two conditions, three counts, one maximum and one "which rows" list. None asks for a phone, email or
website, since in this table those can be guessed from the company's number.

*Proxy counts: o200k unless a column says legacy. Neither is the current Claude tokenizer.*

| Task | The table is given as | Prompt, tokens in | Table alone | haiku | sonnet | opus | fable |
|---|---|---|---|---|---|---|---|
| `read-json-60` | JSON on one line (form 2) | 4,730 | 4,454 | not run | not run | not run | not run |
| `read-md-60` | Markdown table (form 4) | 3,518 | 3,253 | not run | not run | not run | not run |
| `read-csv-60` | CSV (form 5) | 3,325 | 3,053 | not run | not run | not run | not run |
| `read-compact-60` | Compact rows with a one-line column list (form 7) | 4,095 | 3,689 | not run | not run | not run | not run |
| `read-code-60` | Compact rows with the codebook (form 11c) | 3,505 | 2,982 | not run | not run | not run | not run |

`read-csv-60` is there because CSV is the smallest ordinary form, so it is the comparison that matters for the
compact ones. On tokens in, the compact table with its codebook (2,982) is about level with CSV (3,053), and
with its explanation the whole prompt is larger (3,505 against 3,325): for reading, the link alphabet gives
back what the codebook saves. A CSV with the same code letters would be 2,500 tokens; that was measured and
has no task.

The scorer marks each answer exact or not. It also reports "close" for an answer that holds the right value
with something extra, or the right rows in the wrong order.

### How to run them, and what counts

- A subject is one Claude Code subagent, briefed as in `experiments/bench/SUBJECT.md`. It reads
  `bench/tasks/<task>.md` and writes `bench/out/<task>.<model>.<trial>.md`. That is **two tool calls, one Read
  and one Write.** A run with a third is thrown out.
- `node bench.mjs score` then scores every answer. `node bench.mjs selftest` runs the scorers against answers
  built by program: one exact answer for each form, then one planted mistake of each kind (a wrong letter, a
  letter not in the list, a ditto mark where the cell above differs, a dropped cell, a usual value applied
  wrongly, a missing row, a row number used twice, a link cut short, a list one entry short, and the read-side
  slips). All 74 checks pass.
- No rate or difference should be stated from fewer than twelve answers a side. A smaller form needs twelve
  answers per model, and the form it is compared with needs twelve from the same model on the same table.
  `enc-compact-60` does not have that yet.

### Limits of these tests as built

- The write tasks show the whole table. In real use the assistant has gathered the rows itself and is not
  copying from a table in front of it.
- A subject is a model inside an agent harness reading a file, not a person's chat in claude.ai.
- One table, one shape, 60 rows. A result here is about this table.
- Only Claude models can be run this way under this program's rule of no API spend. Nothing here will say how
  another vendor's model does.

## 3. What the difference is worth: a cost model

### List prices

Each page was read once through a web fetch tool on 9 Dec 2026: one small and one large current model from
each of three vendors. US dollars, list price, standard tier, no batch or cache discount. The rows are copied
into `research/experiments/prices.json`. Check the page before relying on a figure.

| Vendor | Model | In, $ per million tokens | Out, $ per million tokens | Why this one | Page |
|---|---|---|---|---|---|
| Anthropic | Claude Haiku 5.5 (small) | 0.10 | 0.50 | Price for prompts up to 100,000 tokens. Above that the page lists $0.50 in and $2.50 out. | https://platform.claude.com/docs/en/about-claude/pricing |
| Anthropic | Claude Fable 5.2 (large) | 8.00 | 40.00 | The first row of the page's model table. Older models of the same family are listed at higher prices. | https://platform.claude.com/docs/en/about-claude/pricing |
| OpenAI | gpt-6-luna (small) | 0.10 | 0.50 | Short-context price. The lowest-priced model in the page's flagship table; the page does not call any model small. | https://developers.openai.com/api/docs/pricing |
| OpenAI | gpt-6.2-astra (large) | 8.00 | 40.00 | Short-context price. The first row of the page's flagship table. | https://developers.openai.com/api/docs/pricing |
| Google | Gemini 3.5 Flash-Lite (small) | 0.30 | 2.50 | Paid tier, standard. The newest model the page describes as cost-efficient. | https://aistudio.google.com/docs/pricing |
| Google | Gemini 4 Carbon (large) | 4.00 | 20.00 | Paid tier, standard. The page describes it as its most capable reasoning model. | https://aistudio.google.com/docs/pricing |

Pages that could not be used: https://www.anthropic.com/pricing led to https://claude.com/pricing, and
https://openai.com/api/pricing/ was read directly; both showed plan prices and no token prices in the text
that came back, so the token prices are from each vendor's documentation page.
https://ai.google.dev/gemini-api/docs/pricing led to the Google page in the table.

### Dollars per 1,000 rows

The sum is tokens in times the input price plus tokens out times the output price. The 1,000 rows are carried
60 to a call, so the rules and the list are paid for in each of 16.67 calls.

**Tokenizer caveat: the token counts are the o200k proxy for every vendor.** They are not the current Claude
tokenizer and not any vendor's own count. A vendor's real count may be higher or lower, and for current Claude
models Anthropic's page says about 30% higher. So read each dollar figure as "roughly this", and the columns
against each other with more trust than any one figure. Two pairs of models have the same list prices and
share a column.

*Proxy counts (o200k) times list prices. Not the current Claude tokenizer, nor any vendor's own count.*

| # | Form | Tokens in | Tokens out | Claude Haiku 5.5 and gpt-6-luna | Claude Fable 5.2 and gpt-6.2-astra | Gemini 3.5 Flash-Lite | Gemini 4 Carbon |
|---|---|---|---|---|---|---|---|
| 0 | Plain lines, a bar between cells | 1,167 | 51,883 | $0.0261 | $2.08 | $0.1301 | $1.04 |
| 1 | JSON, spread out over lines | 1,083 | 106,917 | $0.0536 | $4.29 | $0.2676 | $2.14 |
| 2 | JSON on one line | 1,333 | 74,233 | $0.0372 | $2.98 | $0.1860 | $1.49 |
| 3 | JSON lists with a header row | 1,483 | 54,567 | $0.0274 | $2.19 | $0.1369 | $1.10 |
| 4 | Markdown table | 867 | 54,217 | $0.0272 | $2.18 | $0.1358 | $1.09 |
| 5 | CSV | 1,067 | 50,883 | $0.0255 | $2.04 | $0.1275 | $1.02 |
| 6 | Link, percent form `#d=` | 3,967 | 91,633 | $0.0462 | $3.70 | $0.2303 | $1.85 |
| 7 | Link, compact form `#c=` | 4,050 | 62,283 | $0.0315 | $2.52 | $0.1569 | $1.26 |
| 8 | Compact + row numbers (site keeps company, email, website) | 13,583 | 39,417 | $0.0211 | $1.69 | $0.1026 | $0.84 |
| 9 | Form 8 + code letters, phone as digits | 16,533 | 27,717 | $0.0155 | $1.24 | $0.0743 | $0.62 |
| 10 | Form 9 + ditto marks | 17,750 | 27,000 | $0.0153 | $1.22 | $0.0728 | $0.61 |
| 11a | Form 10 + usual values left empty | 18,850 | 26,683 | $0.0152 | $1.22 | $0.0724 | $0.61 |
| 11b | Form 9 column by column, no row numbers | 15,967 | 23,783 | $0.0135 | $1.08 | $0.0642 | $0.54 |
| 11c | Code letters only, nothing kept by the site | 7,467 | 50,517 | $0.0260 | $2.08 | $0.1285 | $1.04 |
| 11d | Row number in place of the company name only | 13,550 | 56,033 | $0.0294 | $2.35 | $0.1441 | $1.17 |
| 11e | Form 9 as plain lines, not a link | 13,450 | 22,467 | $0.0126 | $1.01 | $0.0602 | $0.50 |

What a year comes to at 1,000 rows a day, as the saving from moving off each ordinary form. Each cell is the
small-model price then the large-model price (Claude Haiku 5.5 and gpt-6-luna, then Claude Fable 5.2 and
gpt-6.2-astra). A minus sign means the move costs money.

*Proxy counts (o200k) times list prices. Not the current Claude tokenizer, nor any vendor's own count.*

| # | Moving to | From spread-out JSON | From one-line JSON | From CSV |
|---|---|---|---|---|
| 2 | JSON on one line | $5.96 / $476.46 |  | -$4.27 / -$341.69 |
| 5 | CSV | $10.23 / $818.14 | $4.27 / $341.69 |  |
| 7 | Link, compact form `#c=` | $8.04 / $642.99 | $2.08 / $166.54 | -$2.19 / -$175.15 |
| 8 | Compact + row numbers (site keeps company, email, website) | $11.86 / $949.00 | $5.91 / $472.54 | $1.64 / $130.86 |
| 9 | Form 8 + code letters, phone as digits | $13.89 / $1,111.21 | $7.93 / $634.75 | $3.66 / $293.06 |
| 10 | Form 9 + ditto marks | $13.98 / $1,118.12 | $8.02 / $641.66 | $3.75 / $299.98 |
| 11a | Form 10 + usual values left empty | $13.99 / $1,119.54 | $8.04 / $643.08 | $3.77 / $301.39 |
| 11b | Form 9 column by column, no row numbers | $14.63 / $1,170.30 | $8.67 / $693.84 | $4.40 / $352.15 |

Reading it:

- **On a small model the whole subject is worth a few dollars a year per 1,000 rows a day.** Moving from
  one-line JSON to form 9 saves $7.93 a year. That will not pay for the work of building it unless the volume
  is very large.
- **On a large model it is hundreds of dollars a year per 1,000 rows a day:** $634.75 from one-line JSON to
  form 9. The sum scales in a straight line, so 100,000 rows a day is one hundred times that.
- **Most of the way from spread-out JSON is free.** Moving from spread-out JSON to plain CSV saves $818.14 a
  year on a large model; going on to form 9 saves $1,111.21. CSV is 74% of the larger figure, with no
  codebook, no rules and no new standard.
- **A link is a different case.** CSV cannot ride in a link. Where the link is the channel, the comparison is
  form 7 against form 9: $2.52 against $1.24 per 1,000 rows on a large model.
- **The percent form is the one to leave first.** It costs $3.70 per 1,000 rows on a large model, more than
  one-line JSON.

### The reading side

When the table goes into a prompt, only the input price applies. Tokens in for the table alone, per 1,000
rows, from the read tasks.

*Proxy counts (o200k) times list prices. Not the current Claude tokenizer, nor any vendor's own count.*

| Table given as | Tokens in per 1,000 rows | Claude Haiku 5.5 and gpt-6-luna | Claude Fable 5.2 and gpt-6.2-astra | Gemini 3.5 Flash-Lite | Gemini 4 Carbon |
|---|---|---|---|---|---|
| JSON on one line (form 2) | 74,233 | $0.0074 | $0.59 | $0.0223 | $0.30 |
| Markdown table (form 4) | 54,217 | $0.0054 | $0.43 | $0.0163 | $0.22 |
| CSV (form 5) | 50,883 | $0.0051 | $0.41 | $0.0153 | $0.20 |
| Compact rows with a one-line column list (form 7) | 61,483 | $0.0061 | $0.49 | $0.0184 | $0.25 |
| Compact rows with the codebook (form 11c) | 49,700 | $0.0050 | $0.40 | $0.0149 | $0.20 |

Input is the cheap side, so the spread is small: $0.59 for one-line JSON against $0.40 for the compact form
with a codebook, per 1,000 rows on a large model. A table that is read many times, in a long conversation or
by many calls, multiplies that.

### What would move these numbers

- **Mistakes.** Unknown until part 2 is run. A table that must be asked for again doubles its cost.
- **Rows to a call.** The rules are paid for in every call. Fewer than about a dozen rows to a call and the
  smaller forms cost more than JSON (see the break-even table).
- **Discounts not applied here.** The three price pages list lower prices for batch work and for repeated
  prompt text held in a cache. The rules and codebook are the same in every call, which is the kind of text a
  cache holds, so a cache would lower the "in" side of the smaller forms.
- **Thinking tokens,** billed as output and not counted here.
- **Plans.** A person using a chat app on a monthly plan does not pay by the token. For them the gain is a
  shorter wait and more room in the conversation, not dollars.

## 4. Ideas and estimates, not findings

Nothing in this part was measured on a real business. It is arithmetic on the numbers above, with the
assumptions stated.

### Sample industries

Eight kinds of business where an assistant hands rows back to a site or a pipeline. The row shape in each line
is an assumption, not something observed. "Fits" is the nearest form measured here. The saving is the measured
one for that form on the invented freight table, against one-line JSON, at 1,000 rows a day for a year, small
model then large model. A business's own rows would give other numbers.

| Kind of business | A row the assistant sends back (assumed) | Already with the site | Few-valued columns | Fits | Saving a year, small / large |
|---|---|---|---|---|---|
| Freight broker building a carrier list | company number, place, phone, contact, title, fleet size, note | company names, emails, websites | place, title | Form 9 | $7.93 / $634.75 |
| Staffing firm screening applicants | applicant number, role, stage, location, years, note | applicant names and contact details | role, stage, location | Form 9 | $7.93 / $634.75 |
| Bookkeeper sorting bank transactions | transaction number, account, tax treatment, note (mostly empty) | date, payee, amount | account, tax treatment | Form 9 or 11b; almost no free text, so likely better than the table here | $8.67 / $693.84 for 11b |
| Online shop tagging returns and support tickets | order number, reason, outcome, refund amount, note | the order | reason, outcome | Form 9 | $7.93 / $634.75 |
| Property manager sorting repair requests | request number, category, urgency, trade to send, summary | unit, tenant, the request text | category, urgency, trade | Form 9 | $7.93 / $634.75 |
| Real estate office matching listings to buyers | listing number, buyer number, score, one-line reason | listings and buyers | none | Form 8: two row numbers and a little new text | $5.91 / $472.54 |
| Salon or clinic front desk choosing who to rebook | client number, service, staff member, weeks since last visit, slot | client list | service, staff member | Form 9, but see the note on volume | $7.93 / $634.75 |
| Research or writing service returning summaries | source, quote, summary, comment | nothing | none | None of the smaller forms: the rows are free text. CSV in place of JSON is the whole saving | $4.27 / $341.69 |

Three cautions that apply to the whole table:

- **Volume.** One salon, one roofer or one small agency does not pass 1,000 rows a day. At ten rows to a call
  the smaller forms cost more than JSON. The businesses where this could matter are the ones with a steady
  stream: transactions, tickets, applicants, loads.
- **The model.** On a small model every figure in the last column is under $10 a year. The idea pays, if it
  pays, where a large model does the work or the volume is in the hundreds of thousands of rows a day.
- **The site has to hold its half.** A row number only works if the site sent the list and still has it when
  the answer comes back, and a code letter only works while the site's list of codes does not change under it.

### Pictures for pennies

The lab's `/draw` page takes a short text code (a background, shapes, colours on a 100 by 100 canvas) from a
link and draws it. A text model can write that code, so a text model can produce a picture at text prices. The
question is how that compares with a model that generates images.

Cost of one drawing code, as tokens in (the draw rules, level 1 for flat shapes and level 3 for the richer
kind) plus tokens out (the code). Code sizes are from FINDINGS F14, F20, F24 and F25 and
`results/media-tokens.json`. The dollar columns use the text prices in part 3.

*Proxy counts (o200k) times list prices. Not the current Claude tokenizer, nor any vendor's own count.*

| Picture | Written by a model? | Tokens in | Tokens out | Claude Haiku 5.5 and gpt-6-luna | Claude Fable 5.2 and gpt-6.2-astra | Gemini 3.5 Flash-Lite | Gemini 4 Carbon | How good |
|---|---|---|---|---|---|---|---|---|
| Lighthouse, 19 flat shapes | yes | 316 | 233 | $0.00015 | $0.012 | $0.00068 | $0.006 | A flat drawing. No likeness score: it copies no photo. |
| Misty lake, 55 shapes and a small grid | yes | 673 | 1,372 | $0.00075 | $0.060 | $0.00363 | $0.030 | A soft painted scene, second try. No likeness score: it copies no photo. |
| Yosemite photo redrawn as shapes | yes | 673 | 1,063 | $0.00060 | $0.048 | $0.00286 | $0.024 | Likeness to the photo 0.36 (SSIM, 1.00 is identical). |
| Yosemite photo as a 24 x 24 grid copied by eye | yes | 673 | 265 | $0.00020 | $0.016 | $0.00086 | $0.008 | Likeness 0.33 sharp, 0.46 blurred (SSIM). |
| Yosemite photo as a 64 x 64 grid fitted by a program | no, fitted by a program | 673 | 2,265 | $0.00120 | $0.096 | $0.00586 | $0.048 | Likeness 0.84 (SSIM). |
| Yosemite photo as a 120 x 120 grid fitted by a program | no, fitted by a program | 673 | 7,180 | $0.00366 | $0.293 | $0.01815 | $0.146 | Likeness 0.94 to 0.99 across three photos (SSIM): it looks like the photo. |

List prices for one generated image, from the same vendors' pages, read 9 Dec 2026:

| Vendor | Model | What | Price for one picture | Page |
|---|---|---|---|---|
| OpenAI | GPT-Image-2 | low quality, 1024 x 1024 | $0.006 | https://developers.openai.com/api/docs/guides/image-generation |
| OpenAI | GPT-Image-2 | medium quality, 1024 x 1024 | $0.053 | https://developers.openai.com/api/docs/guides/image-generation |
| OpenAI | GPT-Image-2 | high quality, 1024 x 1024 | $0.211 | https://developers.openai.com/api/docs/guides/image-generation |
| Google | Gemini Nano Banana 3 | one 1K image | $0.0336 | https://aistudio.google.com/docs/pricing |
| Google | Gemini 3 Pro Image | one 1K or 2K image | $0.134 | https://aistudio.google.com/docs/pricing |

Anthropic's pricing page lists no model that generates images. We found no price for one there, so it has no
row.

Straight reading:

- **A simple drawing from a small model is a fraction of a cent.** The 19-shape lighthouse costs $0.00015 at
  small-model prices; the low-quality generated image ($0.006) buys about 40 of them. "Pictures for pennies"
  is fair for this kind of picture.
- **From a large model the gap closes.** The same lighthouse is $0.012, about twice the low-quality generated
  image. The richer lake scene is $0.060, more than the medium-quality generated image ($0.053).
- **It is a drawing, not a photo.** Asked to copy a photo by hand (F24), a model's shapes scored 0.36 for
  likeness and its hand-copied grid 0.33 to 0.46, where 1.00 is identical. Flat scenes, icons, diagrams and
  simple illustration are in reach. Faces, texture and photographic detail are not.
- **A code that does look like the photo is not cheap and is not written by a model.** The 120 by 120 grid
  that scores 0.94 to 0.99 (F23) was fitted by a program from the photo. At 7,180 tokens it would cost $0.293
  to write at large-model prices, more than the high-quality generated image ($0.211). It is a way to carry a
  picture that exists, not to make one.
- **The first try is not always the last.** The lake took two tries (F20): the first was rejected for one
  missing grid cell. The prices above are for one try and leave out any thinking tokens.
- **Not measured:** how good a small model's drawings are. F14 and F20 were written by Claude in Claude Code;
  no small model's drawing has been scored. No image was generated for this page, so the generated side of the
  comparison is price only.

What a drawing code has that a generated image does not: it is text, so it rides in a link with nothing to
host, it can be edited by changing a few characters, and the same code draws the same picture every time.

## 5. Proposals for ENCODING.md

None of these has been made. ENCODING.md, the reference reader and FINDINGS are unchanged by this work.

1. **Say in section 7.1 that a reference form is a pack whose first cell is the row number the site gave,**
   and that the reader places rows by that number. A number used twice, or one the site never gave, is a
   reported problem. Keep the row number: dropping it saves about 5% and removes the one thing that stops a
   skipped row from putting every later row against the wrong company.
2. **Let a pack declare a codebook for a column** (section 6.2): a short list the site publishes, where one
   lower-case letter in the cell stands for an entry, and anything longer is read as the value written in
   full. A column that could hold a real one-letter value cannot use it.
3. **If ditto marks are added, name the mark and say when it is read.** `=` is already literal in the compact
   alphabet; `^`, used in the earlier experiment, is escaped by the reference writer. A cell whose real value
   is the mark itself must be written as its escape, and the reader must look for the mark before it undoes
   escapes, because after that the two look the same. The sizes do not make a strong case for adding ditto
   marks at all (3% on this table, and nothing on shuffled data).
4. **Do not add "empty means the usual value".** Section 6.9 says an empty cell is empty. The rule would need
   a declaration per column, it would take away the way to say "nothing here", and it saves about 1%.
5. **A column layout would need `n=` redefined** as the entries in each list; today the reader's row count
   check reports a mismatch for six lists of sixty. Only worth writing down if the write test shows models
   keeping the lists in step.
6. **Say which table and which writer each size figure is for.** The reference writer escapes every character
   outside its literal set (accents, quotes, angle brackets), while the prompt tells a model to change nine
   characters. Written the second way, form 9's link text is 1,468 tokens, not 1,609. The figures in sections
   7 and 7.1 and the cost table in FINDINGS are from an earlier experiment on a different invented table
   (`compaction.mjs`, seed 1), and its ditto row used `^`, which the reference writer escapes. They do not
   line up one for one with the figures here.
7. **Add a line on when not to bother:** under about a dozen rows to a link, the rules for a reference form
   cost more tokens than the form saves.
8. **Leave out of the standard:** short readable codes in place of letters, a shared prefix for phones, number
   differences, and a comma separator. Each was measured and either costs more, saves nothing, saves on only
   one of the two tokenizers, or saves only because of a quirk of the invented table.

## Files, and how to repeat this

- `research/experiments/forms.mjs`: every form, the prompt rules, the expander and both scorers.
- `research/experiments/spend.mjs`: the sizes and the cost model. `node spend.mjs` in `research/experiments`
  (after `npm install` there) prints the tables and rewrites `results/spend.json`; the file is the same on
  every run.
- `research/experiments/prices.json`: the list prices as read, with each page.
- `research/experiments/bench/bench.mjs`: `gen` writes task files that do not exist yet, `selftest` checks the
  new scorers, `score` scores whatever is in `bench/out/`.
- Tasks: `bench/tasks/enc-ref-60.md`, `enc-refcode-60.md`, `enc-refditto-60.md`, `enc-refmax-60.md`,
  `enc-refcol-60.md`, `read-json-60.md`, `read-md-60.md`, `read-csv-60.md`, `read-compact-60.md`,
  `read-code-60.md`, each with its expected answer in `bench/expected/`.
