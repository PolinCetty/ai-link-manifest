# 0002. End marker and compact format in the fragment

**Status: ACCEPTED** by Colin Petty on 10 Dec 2026, as built. Points listed as open below keep the values chosen here and can be revisited. ENCODING.md and the
codec (`verifier/src/codec.ts`) already implement both, so they can be judged on working code.

Date: 6 Dec 2026

## Context

SPEC.md allows exactly one fragment field, the payload (`payload.param`, `d` by default). The verifier fails
any other field with `undeclared_fragment_field`, and fails a raw `&` inside the payload with
`malformed_fragment`.

The research program (research/FINDINGS.md) found two reasons to allow more:

1. **Links arrive incomplete without anyone noticing.** claude.ai shows a link above its renderer cap as its
   label only, a raw `)` ends a markdown link early, and a model can drop a character while copying. A
   payload alone cannot say whether it is whole. A row count written last can.
2. **Percent-encoding costs about 65% more tokens than the data** and puts over a thousand escapes in a
   60-row link. A compact alphabet (`_` for space, `;` between cells, `!` between rows) costs about 11% more
   than the data and needs about a tenth of the escapes.

## Proposal

1. A link entry's `payload` gains two optional members:
   - `"count_param"`: the name of the end-marker field (`"n"` in ENCODING.md). When set, the fragment may end
     with `&<count_param>=<digits>`, and only there. A reader reports `count_missing` when it is absent and
     `count_mismatch` when it disagrees with the rows read.
   - `"formats"`: a list of accepted payload formats, each with its own param, for example
     `[{"format": "pipe-rows", "param": "d"}, {"format": "compact-rows", "param": "c"}]`. The single `param`
     and `format` stay valid as the one-format case.
2. The verifier accepts a fragment of exactly one declared payload field, optionally followed by the count
   field, and nothing else.
3. A raw `&` inside the payload stays a verifier failure (`malformed_fragment`). The codec's
   `raw_ampersand` repair is for the site's own reader, which knows what it asked for; the verifier, which
   speaks for the client, stays strict.

## Consequences

- One more field for a client to ignore or display ("20 rows").
- The count is not a checksum: a link that loses a character inside a cell still counts right (F6). A
  per-link checksum is a separate question, left open; it would need the model to compute it, which is the
  thing models do worst.
- Sites that do not set `count_param` or `formats` see no change.

## Amendment, 9 Dec 2026: several links for one table

**Status: ACCEPTED** on 10 Dec 2026, with the rest of this decision.

A link entry's `payload` gains one more optional member, `"part_param"` (`"part"` in ENCODING.md 4.4). When
set, the fragment may begin with `<part_param>=K.N&`, and only there, before the payload field.

- The codec side is built and tested: `verifier/src/parts.ts` (`readPart`, `planParts`, `buildPartLinks`,
  `partsStatus`, `partUseId`), with the writer's prompt in the lab.
- The verifier is unchanged. Until this is decided, `verify()` fails a link with a part marker as
  `undeclared_fragment_field`, the same as any other field the manifest does not declare.
- Why first and not last: the end of a link is what gets lost. The count has to be last to do its job; the
  marker has to be first to survive.
- Why `K.N` and not two fields: one field is one thing for a model to get wrong, and `.` needs no encoding.
- What it does not do: parts are not tied to each other. Nothing in part 2 says it belongs with a given
  part 1 beyond the base link they share. Where that matters the site issues the base with a grant
  (decision 0003), which every part then carries.
