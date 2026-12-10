# AI Link Manifest (working name)

A site declares, in a signed file at `/.well-known/ai-links.json`, exactly which links it hands to AI
assistants and what each one carries. An AI client checks a link against that declaration in its own
code, so it can tell the user what the link does instead of showing a generic warning.

It makes one claim: this link came from this domain and matches a shape that domain published. It
does not claim the site is safe.

**Status:** v0 draft. Nothing here is endorsed by, or speaks for, any AI vendor.

- [SPEC.md](SPEC.md): the v0 spec draft (which links a site accepts, and how a client checks one)
- [ENCODING.md](ENCODING.md): how the data inside a link is written and read, with measured limits
- [research/](research/README.md): the research program on limits and safety: findings, risk register, sources
- [research/MEDIA.md](research/MEDIA.md): pictures and sound a text model writes into a link; the realism ladder and lines of inquiry
- [research/LINKS-VS-MCP.md](research/LINKS-VS-MCP.md): when a link beats an installed MCP server, and how a site can bound what a returned link may do
- [research/THREATS.md](research/THREATS.md): the security program: link injection, encodings and safety filters, denied environments, link inputs that steer behaviour, pictures that carry instructions, our own code's review, and disclosure
- [research/LESSONS.md](research/LESSONS.md): lessons from a live receiver: writing rows, the table encoding (columns, extra columns, slashes and stars), saving them to a database, linking to single rows, catching errors, and how to adopt the kit
- `skill/ai-link-encoding/`: the writer and receiver rules as a Claude skill
- `lab/`: a test bench site (synthetic data only) that makes prompts, receives links and scores them; `/draw`, `/play`, `/ad` and `/gallery` turn pictures, music, whole ads and sets of pictures a model writes into a link into images and sound
- `schema/`: JSON Schema for the manifest
- `verifier/`: reference verifier in TypeScript, URL in, pass or fail with a reason
- `test-vectors/`: links that must pass and links that must fail
- `docs/decisions/`: design decisions, all four accepted on 10 Dec 2026 (SPEC.md points to them; their text is the rule until it is folded in): 0001 (where the signature rides), 0002 (end marker, compact format, several links for one table), 0003 (a tag on links a site issued, and what a page does when a link arrives), 0004 (query patterns a checker can always match in one pass)
- `registry/`: one file per participating domain, with dated manifest hashes and status (to do)

## Contributing

Issues and security reports are welcome (report security issues privately to colin@pettybuilds.com first).
Pull requests are held until the project picks a contributor agreement that fits its dual license; see
research/LESSONS.md section 8.

## License

Source-available, not OSI open source:

- **Code** (verifier, lab, experiments, skill): [PolyForm Noncommercial 1.0.0](LICENSE.md). Free for
  personal use, research and noncommercial organizations. Commercial use needs a license: see
  [COMMERCIAL.md](COMMERCIAL.md).
- **Spec and research text**: [CC BY 4.0](LICENSE-docs.txt), so anyone can implement the standard.

The authors make no patent claims on the protocol. See [NOTICE](NOTICE).
