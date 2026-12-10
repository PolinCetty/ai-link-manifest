# Fuzz harness

Seven properties of the reference code, each checked against generated input. No dependencies: plain
TypeScript run by Node 24.

```
npm run fuzz                                   # every target: 200,000 cases or 60 s each, whichever comes first
npm run fuzz -- --seconds 20                   # a shorter run
npm run fuzz -- --target round-trip            # one target (several: join the names with ",")
npm run fuzz -- --list                         # the targets
```

The exit code is 1 when any target has a failure. Three faults are open as this is written (two in
`src/manifest.ts`, one in `src/verify.ts`); the report marks each with "open" and where it is tracked, and
they keep the exit code at 1 until they are fixed.

## Targets

| Target | What it checks |
|---|---|
| `never-throws` | Every exported reader returns a result for any input. An exception is a failure, and so is a call that does not come back in 500 ms. Each reader first gets every hand-written hostile string and a set of half-million-character ones, then random cases. One documented exception: `canonicalize` and `jwkThumbprint` throw a `TypeError` starting `JCS:` for a value with no canonical JSON form. |
| `bounded-time` | No input of up to 20,000 characters (all arguments together) takes a reader more than 100 ms. A slow reading is timed twice more and the fastest counts. The report lists the slowest call per reader and how its time grows from a quarter to half to full length. `verifyPattern` runs a site's pattern, once `compilePattern` has let it through, on a query value of at most 1,024 characters. |
| `round-trip` | Rows written by `encodeRows`, `encodeCompactRows` and `buildLink` come back the same from `decodePayload`, `decodeCompactPayload` and `decodeFragment`. The expected rows come from a separate statement of the writer rules in ENCODING.md 4.1. Also checked: the writer's output alphabet, the problems the writer reports, that the URL parser leaves the fragment alone, and that `extractLinks` returns the link whole. Three documented behaviours are counted in the report instead of failed: a row with nothing in it is a blank line and is skipped (5.1); with repairs on, a row whose first and last cells are both empty reads as a markdown table row, and a single cell holding the text `%7C` or `%0A` reads as encoded twice (5.2). The last two must be reported as repairs, and all rows are exact with `repair: false`. |
| `caps-hold` | Declared limits are never exceeded: shapes, grid cells, text length, palette, notes, chord size, seconds, tempo, query value length (1,024), payload `max_bytes`, declared row counts, table size, ad copy length, manifest field lengths. A decoded cell never holds a control character, a line break or untrimmed space. |
| `no-injection` | The SVG from `toSvg` and `rollSvg` is tokenized strictly: only the elements and attributes the lab writes, attribute values made of numbers, colours and local `url(#...)` references, text only inside `<text>` and escaped, and nothing XML forbids. The text in the picture must equal the text that was parsed. |
| `no-pollution` | `Object.prototype`, `Array.prototype`, `Function.prototype` and `String.prototype` hold the same members after any call, with `__proto__`, `constructor` and `prototype` placed where keys, field names and cells go. |
| `strict-verify` | A link, manifest, signature or key from `test-vectors/` changed by one character (or one token) passes `verify()` only if a separate, text-level reading of the signed manifest says the link is still declared. An edited manifest must fail unless the edit changed no value; an edited signature or key must never verify. A manifest of the fuzzer's own, signed with the public RFC 8032 test key, adds the shapes the vectors lack (a path ending in `/`, a field named `__proto__`, a pattern that allows any value). |

## Input

Three sources, mixed in `gen.ts`: random strings over several alphabets (ASCII, Unicode edge cases,
whitespace, percent escapes, numbers, prototype names, and one alphabet per grammar); mutations of the
seeds in `test-vectors/` by token (delete, duplicate, swap, splice, repeat a chunk up to 1,000 times); and a
hand-written list of hostile strings. Everything is synthetic.

## Reproducing a failure

Every run prints its seed. A case is a pure function of the seed, the target name and the case number, and
every failure prints the command that rebuilds it:

```
node fuzz/run.ts --target round-trip --seed 1 --case 22
```

That prints the full input (non-ASCII as `\u` escapes), the result, and the smallest input found that fails
the same way. Failures are grouped into buckets, one per distinct fault, so a thousand hits on one bug read
as one line. Every fault found so far has a test in `test/fuzz-regressions.test.ts`, and none is open.

## Files

- `run.ts`: command line, the loop, shrinking, the report.
- `targets.ts`: the seven targets.
- `readers.ts`: every function under test with a generator for its arguments.
- `gen.ts`: seeds, alphabets, hostile strings, mutation.
- `oracle.ts`: the independent checks (writer rules, link reading, SVG tokenizer, prototype snapshot). None of
  them calls the code under test.
- `prng.ts`: the seeded generator.
