# 0004. Query patterns a verifier matches in linear time

**Status: ACCEPTED** by Colin Petty on 10 Dec 2026, as built. Points listed as open below keep the values chosen here and can be revisited. The code exists so it can be
judged working: `verifier/src/pattern.ts`, its tests in `verifier/test/pattern.test.ts`, and the vectors
in `test-vectors/patterns.json`.

Date: 9 Dec 2026

## Context

A query rule in a manifest may give a `pattern`, a regular expression the value must match. The site
writes the pattern, and the verifier does not trust the site: the whole point of the check is that it
runs in the client's own code on a file somebody else published. Until now the verifier handed that
pattern to the JavaScript engine's own `RegExp`, behind a screen that refused "nested quantifiers and
backreferences".

`RegExp` backtracks. On some patterns it tries every way of splitting the value, and a short pattern
can keep it busy for minutes on a short value. A fuzzing pass on 9 Dec 2026 found two faults in the
screen. All times are from Node 24.22.1 on an Apple Silicon laptop.

**1. The screen was itself slow.** It used two regular expressions that take time quadratic in the
length of the pattern, and nothing limited that length.

| Pattern | Time in the screen |
|---|---|
| `(` and 19,999 `*` | 0.29 s |
| `(` and 39,999 `*` | 1.25 s |
| `(` and 79,999 `*` | 4.8 s |

**2. The screen let slow patterns through.** Each of these passed it and was given to `RegExp`. The
value is a run of the letter `a`, which none of them matches.

| Pattern | 24 | 27 | 30 | 60 | 90 | 121 letters |
|---|---|---|---|---|---|---|
| `((a+))+b` | 0.27 s | 2.2 s | over 15 s | | | |
| `(?:(?:a+))+b` | | 1.2 s | 9.4 s | | | |
| `(a+){6}b` | | | | 0.73 s | 8.4 s | over 15 s |
| `a*a*a*a*a*a*b` | | | | 0.32 s | 3.2 s | over 15 s |

The first two double with every letter. The last two grow with the sixth power of the length, and the
last has no nesting in it at all, so no screen for "nested quantifiers" refuses it. A link's query
value may be 1,024 characters long.

A screen has to recognise every slow shape, and it was wrong twice. The fix proposed here does not
look for slow shapes. It uses a matcher that has none.

(The same pass found a third fault, in the URL check: dot segments after a declared path. That is a
plain bug fix with no choice in it, and it is not part of this decision. See research/THREATS.md.)

## Proposal

### The subset

A `pattern` is a regular expression from this subset of ECMAScript's, and nothing else:

| Written | Means |
|---|---|
| a character | Itself. `^ $ \ . * + ? ( ) [ ] { } \|` are not ordinary characters; write a backslash before one to mean the character. `\/` is `/`. |
| `.` | Any one character except LF, CR, U+2028 and U+2029. |
| `\d` `\w` `\s` | A digit `0-9`; a letter, digit or underscore, ASCII only; white space as ECMAScript lists it. |
| `\D` `\W` `\S` | Any one character the lower-case form does not take. |
| `\n` `\r` `\t` | Line feed, carriage return, tab. |
| `\xHH` `\uXXXX` `\u{...}` | The character with that number, in hex. Never U+D800 to U+DFFF, and at most U+10FFFF. |
| `[...]` `[^...]` | One character that is, or is not, among those listed: characters, ranges such as `a-z`, and the escapes above. In a class `\-` is a hyphen. |
| `(...)` `(?:...)` | A group. The two mean the same here: nothing is captured. |
| `a\|b` | Either side. An empty side is allowed. |
| `x?` `x*` `x+` | Zero or one, zero or more, one or more. |
| `x{n}` `x{n,}` `x{n,m}` | Exactly n, n or more, n to m. |
| `^` first, `$` last | Allowed in those two places only. Neither changes anything, because of the next rule. |

The pattern is matched against the **whole** decoded value, character by Unicode code point. For every
pattern in the subset the answer is the one ECMAScript gives for
`new RegExp('^(?:' + pattern + ')$', 'u').test(value)`. That sentence is the definition. An
implementation may use any matcher that agrees with it.

A pattern outside the subset makes the manifest `bad_manifest`. A verifier never falls back to a
general regex engine for it.

### Where the subset is narrower than ECMAScript on purpose

Each of the first six is valid ECMAScript and is refused.

- **Lazy quantifiers** (`*?` `+?` `??` `{n,m}?`). Lazy and greedy choose different ways to match, and
  accept exactly the same whole values. Here they could only change nothing, and an author who writes
  one expects it to change something.
- **`^` and `$` anywhere but first and last.** In the middle of a pattern they either change nothing
  or make that branch match nothing.
- **An empty class.** ECMAScript reads `[]` as "no character" and `[^]` as "any character". Most other
  engines read a `]` in first place as a character, so the same text would mean two things.
- **In a class, a bare `[`, and a bare `-` anywhere but first or last.** A `-` between two characters
  makes a range, and neither end of a range may be a bare `-`. Write `\[` and `\-`. ECMAScript
  accepts `[[]`, `[a-b-c]` and `[--a]`; engines with nested classes or set operations read them
  differently.
- **An escape that names half of a surrogate pair.** ECMAScript joins two such escapes into one
  character. Write the character itself or `\u{...}`. A pattern that holds half a pair as a
  character is refused as well.
- **A count of zero**, `x{0}` or `x{0,0}`. A piece repeated zero times is not there.
- **Everything else is refused too:** lookahead and lookbehind, backreferences, named groups, flags
  such as `(?i:`, `\b` and `\B`, `\p{...}`, `\c`, `\0`, `\f`, `\v`, and whatever ECMAScript itself
  refuses under the `u` flag.

### The limits

| Limit | Value | Notes |
|---|---|---|
| Pattern length | 256 | UTF-16 code units. Checked before anything reads the pattern. |
| Pattern size | 2,048 | Counted as below. |
| A repeat count | 2,048 | Any number in `{n}`, `{n,}` or `{n,m}`. |
| Value length | 1,024 | UTF-16 code units. A longer value does not match. This limit already existed. |

A pattern over a limit is refused like one outside the subset.

The size is counted from the pattern's text, so that every implementation refuses the same patterns
whatever it builds inside:

| Piece | Size |
|---|---|
| one character, `.`, a class, or an escape | 1 |
| pieces in a row, or a group | the sum of the pieces |
| alternatives | the sum, plus 1 for each `\|` |
| `x?` `x*` `x+` | `size(x) + 1` |
| `x{n}` | `n * size(x)` |
| `x{n,}` | `n * size(x) + 1`, or `size(x) + 1` when n is 0 |
| `x{n,m}` | `n * size(x) + (m - n) * (size(x) + 1)` |

`^[a-z0-9-]{1,24}$` has size 47. `(a+)+b` has size 4. `[a-z]{1,1024}` has size 2,047, and
`a{2049}` is refused.

### How the reference verifier does it

One pass over the pattern, by recursive descent, with no regular expression applied to it. Every size
is worked out by arithmetic as each piece is read and checked against the limit at once, so a count is
never looped over before the size is known to be small. The automaton (a Thompson construction, at most
one state per unit of size plus a final state) is built the first time a value is matched. Matching moves
a set of states along the value once. One value costs at most size times length steps, which the two
limits cap at about two million.

### What another implementation must get right

A linear-time regex library is a reasonable matcher, if the pattern is checked against the subset
first and the library is set to agree with ECMAScript on these points. `test-vectors/patterns.json`
has cases for each.

- `\d` and `\w` are ASCII only. An Arabic-Indic digit is not `\d`.
- `\s` is tab, LF, VT, FF, CR, space, U+00A0, U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F,
  U+205F, U+3000 and U+FEFF. It is not U+0085, U+180E or U+200B.
- `.` stops at four characters, not one: LF, CR, U+2028, U+2029.
- `$` is the end of the value. It never matches before a final line break.
- Matching is by code point. A character above U+FFFF is one character to `.`, to a class and to a
  count.
- There is no case folding, and `&&` in a class is two ampersands.

## Why this shape

- **Whole-value matching makes this possible without changing what a pattern means.** Everything in
  the subset describes a regular language, and "does the whole value belong to it" has one answer
  however it is computed. What was left out is what an automaton cannot do (backreferences), cannot
  do cheaply (lookaround), or what cannot change a whole-value answer (lazy quantifiers, group names).
- **The limits are checked before the work they limit.** Length before parsing, size before building.
  The old screen was a slow check placed in front of a slow thing.
- **Size comes from the text, not from the automaton.** Two honest implementations must not disagree
  about whether a manifest is valid, so the number that is capped has to be one they all compute the
  same way.
- **2,048 is twice the value limit.** The largest thing a site can usefully say about one field is
  "1 to 1,024 characters of this class", and that has size 2,047.
- **256 characters is roomy.** The longest pattern in this repo, a JSON Schema pattern for an origin,
  is 87 characters. The query patterns in SPEC.md and decision 0003 are 17 and 29.

## What it costs

- **Features.** No lookaround, so "anything but this word" has to be written out or left to `enum`.
  No `\p{...}`, so "a letter in any script" has to be ranges or a negated class. No backreferences,
  no case-insensitive match.
- **A pattern that works in a browser console can be refused here.** It is never accepted with a
  different meaning: the tests compare the matcher with `RegExp` on 3,000 generated patterns and
  36,000 values, and on the patterns in the vectors.
- **Speed on ordinary patterns.** The engine compiles `RegExp` to machine code and this matcher is a
  loop. `^[a-z0-9-]{1,24}$` takes about 0.002 ms here. The slowest patterns the limits allow, such as
  `(?:a*){1024}` on 1,024 characters, take about 6 ms. The four patterns in the table above take
  0.1 ms or less on 1,024 characters.
- **Code.** About 690 lines in `verifier/src/pattern.ts`, and the same again in any other language,
  or a library plus the subset check.
- **Existing manifests.** Every pattern in this repo's vectors, schema and documents is in the
  subset. Four patterns the old screen refused, such as `(a+)+b`, are now accepted, because nothing is
  slow about them here.

## What it does not stop

- A site can still write a pattern that accepts anything. `.*` is in the subset. A pattern narrows
  what a value may be only as far as the site chose to narrow it.
- Time is linear in the link, with a large constant. `verify()` has no limit on the length of a link
  or on how many query fields a manifest declares, so a very long link with many pattern-checked
  fields costs up to about 6 ms for each 1,024 characters. A limit on link length would cap that. It
  is outside this decision.
- A refused pattern refuses the whole manifest. One bad rule takes every link on the origin down to
  today's treatment until the site fixes it. That is the same as for any other `bad_manifest`.

## Alternatives considered and rejected

- **A length cap alone.** `((a+))+b` is eight characters. The time is exponential in the value, and
  the value may be 1,024 characters. Rejected.
- **A better screen.** That is what failed. Deciding whether a pattern can backtrack badly in one
  engine is a research problem, the answer changes when the engine does, and `a*a*a*a*a*a*b` shows
  the easy rules miss cases. Rejected.
- **RE2 or another linear-time engine as a dependency.** The verifier has no dependencies, by choice,
  and a client in a browser cannot load a native library. More important, those engines have their own
  syntax, which differs from ECMAScript's in the details listed above and from each other. The format
  would mean "whatever that library accepts" and two clients would disagree. A subset would still
  have to be written down and checked. Rejected as the definition, and fine as the matcher behind the
  subset check.
- **The engine's own linear mode.** V8 has an experimental non-backtracking mode behind a
  command-line flag. At the time of writing it is off by default, and other engines do not have it.
  Rejected.
- **A timeout.** JavaScript cannot interrupt a running `RegExp` on its own thread, so this needs a
  worker or a child process, and `verify()` stops being a plain synchronous function. The answer
  would depend on the machine: the same link would match on a fast laptop and fail on a slow phone.
  And a site could still make every check cost the whole budget. Rejected.
- **No patterns, `enum` only.** The simplest fix. But ids, dates and tags cannot be listed, and
  decision 0003's grant needs a pattern. Rejected.
- **Accept lazy quantifiers and ignore them.** Harmless, and one more thing for every implementation
  to parse for no effect. Rejected, weakly; see the open points.

## Open points for Colin

1. The three numbers: 256, 2,048, and 1,024 for the value. Cheap to change now, costly later.
2. The unit of length. UTF-16 code units are what JavaScript's `length` counts, and what the value
   limit already used. Code points or UTF-8 bytes would be easier in most other languages. JSON
   Schema's `maxLength` counts code points, so the schema's check is looser than the verifier's for a
   pattern with characters above U+FFFF.
3. Lazy quantifiers: refuse (as built) or accept and ignore.
4. Whether SPEC.md should carry the subset itself once this is agreed, or keep pointing here.
5. A limit on the length of a link, which would bound the total time for one check. Not proposed
   here.

## Consequences

- `compilePattern` keeps its name and is still exported from `manifest.ts` and `index.ts`. It returns
  `null` for a refused pattern and otherwise an object with `test(value)`. `parsePattern` is new and
  says why a pattern was refused. No site text reaches `RegExp` through a query rule any more.
- `checkManifest` refuses a pattern outside the subset or over a limit, with `bad_manifest`. There is
  no new reason code.
- `test-vectors/patterns.json` is new: 123 patterns to accept with 571 values, 122 to refuse, and the
  limits. Six of the accepted patterns are marked as ones a backtracking engine is slow on.
  `must-pass.json` and `must-fail.json` gain cases on a third invented origin.
- The schema's `pattern` gains `maxLength: 256`.
- The README's advice to run patterns "with a time budget" is replaced by this.
- One existing test changed meaning and was rewritten: it asserted that `(a|a)*b`, `(a+)+b`,
  `(?:x*)*` and `([a-z]+){1,}` are refused, and they are now accepted.
