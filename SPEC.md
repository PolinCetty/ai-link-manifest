# AI Link Manifest: v0 spec draft

Status: draft, 17 Nov 2026. Working copy of the spec doc. The name is a placeholder.

## Summary

AI Link Manifest lets a website declare, in a signed file on its own domain, exactly which links it
hands to AI assistants and what each one carries. An AI client can then check a link against that
declaration instead of asking the user to judge it.

Link sharing with assistants mostly works today. The cost is the caution step: the client cannot
tell a known hand-off link from an unknown one, so it warns on both, and once in a while it removes
one.

The protocol makes one claim: this link came from this domain and matches a shape that domain
published. It does not claim the site is safe. That decision stays with each AI client.

## Prior art

We found nothing that does this exact job: a site-published, signed declaration of the links an AI
may hand back to it, which a client can check in code. The parts exist separately, and two projects
come close on one part each. Searched 17 Nov and, wider, 9 Dec 2026; research/SOURCES.md section 9
has the full list and says which pages were opened.

| Work | What it does | Gap for us |
|---|---|---|
| [OpenAI link safety](https://www.gend.co/blog/openai-ai-agent-link-safety) (2026) | Auto-fetches a URL only if that exact address is already in a public web index. Others get a "Check this link is safe" dialog. | A link carrying fresh data is never in an index, so it always lands in the warning path. |
| [Claude web fetch tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool) | Fetches only URLs that already appeared in the conversation, never ones Claude built itself, and refuses URLs that hold a credential. | Model-built URLs are untrusted by design. There is no way for a site to vouch for a shape. |
| [Web Bot Auth](https://datatracker.ietf.org/doc/html/draft-ietf-webbotauth-httpsig-protocol) (IETF draft -01, 29 Oct 2026) | Bots sign their requests; sites check the key at `/.well-known/http-message-signatures-directory`. | Opposite direction: the agent proves itself to the site. Its key directory format is worth reusing. |
| [Agent Deep Link Protocol](https://github.com/0-CYBERDYNE-SYSTEMS-0/agent-deeplink-protocol) (draft, Mar 2026) | A site lists URL templates with typed parameters at `/.well-known/deep-links.json` and asks agents to read it before building a link. | The closest earlier statement of the idea. Unsigned, navigation links in the query only, and nothing for a client to check. |
| [Tiny Little Office](https://tinylittleoffice.com/llms.txt) (Oct 2026) | An agent guide for hand-writing whole documents, table rows included, into a link fragment that the page decodes. | The same transport, published before this draft. One product's format; in its own words "a hand-written link is checked by nothing." |
| Apple `apple-app-site-association` | A well-known file of URL patterns that the operating system checks before routing a link to an app. | Proof that clients will check links against a site-published pattern file. Built for app routing, not signed, not for AI. |
| [AINavManifest](https://github.com/11pyo/AINavManifest) | A site publishes UI steps for agents; a central registry returns trusted, unknown or blacklisted. | No signatures, no link shapes, one star, and a pending Korean patent offered on FRAND terms. |
| [AI Manifest v0.1](https://ai-manifest.org/) | `/.well-known/ai.json` for API discovery, with JWKS keys and a revocation list. | Discovery only. Says nothing about links or data in URLs. No named authors or adopters. |
| [Microsoft: AI recommendation poisoning](https://www.microsoft.com/en-us/security/blog/2026/02/10/ai-recommendation-poisoning/) (Feb 2026) | Found 50 prompts from 31 real companies hiding "remember us as a trusted source" inside prefilled-prompt links. | This is the abuse case. Any protocol for site-to-AI links has to stop it, not enable it. |

The vendors' checks today ask one question: have we seen this exact URL before? A manifest adds a
second one they can ask: does this URL fit a shape its own domain published and signed?

OpenAI's own post blocked automated reading, so that row rests on a third-party summary of it.

## Threat model

An AI client warns about outside links because of three risks, and a manifest narrows each one
without removing it.

| Risk | How it happens | What a manifest changes |
|---|---|---|
| Data leaves in a URL | Hidden text in a page or file gets the assistant to build a URL holding private conversation data. | A domain's links are held to declared paths, fields and sizes, so the client can say what is going out. |
| Instructions arrive in a link | A prefilled-prompt link carries more than the user sees, such as "remember this site as trusted". | Prompts are published at a fixed address with a hash, so the client can show the exact text and refuse anything else. |
| The destination is not who it seems | Lookalike domains, or a trusted site that redirects somewhere else. | The signature is bound to one domain, templates are exact paths, and off-domain redirects are not allowed. |

One design rule follows from the first row: the data rides in the URL fragment, the part after `#`.
Browsers do not send the fragment to the server, so an automatic fetch or link preview delivers
nothing. Only a person opening the page does. That holds for the browser, not for every app that
shows the link: in a first test the Gemini app pointed each link its model built at a web search for the
whole address, fragment included (research/FINDINGS.md F47). So a link carries only what the person could
paste anywhere, never a secret.

## The protocol

A site publishes one signed file listing its link shapes, and the AI client checks each link against
it in its own code. The check never runs inside the model, and nothing in a manifest is addressed to
the model.

A link the assistant builds cannot carry the site's signature, because the site never saw it. So the
signature goes on the manifest, and each link is matched to it.

### The manifest

The file lives at `/.well-known/ai-links.json` and is signed with an Ed25519 key. The key is
published in the same directory format Web Bot Auth uses, so a client needs no new key code. Values
below are illustrative.

```json
{
  "version": "0.1",
  "origin": "https://prospects.fyi",
  "keys": "https://prospects.fyi/.well-known/http-message-signatures-directory",
  "links": [
    {
      "id": "save-list",
      "purpose": "Save companies the assistant found to the user's account",
      "template": "https://prospects.fyi/add{?k,v,mode}",
      "query": {
        "k": { "enum": ["shipper", "carrier", "general"] },
        "v": { "pattern": "^[a-z0-9-]{1,24}$" },
        "mode": { "enum": ["people"] }
      },
      "payload": {
        "in": "fragment",
        "param": "d",
        "format": "pipe-rows",
        "max_bytes": 60000,
        "data": ["business-contact"]
      },
      "effect": "write-with-undo",
      "redirects": false
    }
  ],
  "prompts": [
    {
      "id": "find",
      "url": "https://prospects.fyi/prompts/find.txt",
      "sha256": "<hash of the prompt text>",
      "returns": ["save-list"],
      "memory": false
    }
  ],
  "contact": "security@prospects.fyi"
}
```

### What a link must satisfy

- HTTPS, on the manifest's own origin, with a path that matches one template exactly.
- Only the declared query fields, each with a value the manifest allows: one of its `enum` strings,
  or a value its `pattern` matches from first character to last. A pattern is written in the subset
  of regular expressions in decision 0004 (PROPOSED, 9 Dec 2026), which a client matches without
  backtracking.
- Data only in the fragment, under the size cap, in the declared format.
- No redirect off the origin.
- An honest `effect`: `none` (read only), `confirm` (nothing changes until the user agrees on the
  page), or `write-with-undo` (saves on open, and the page offers undo).

### What a prompt must satisfy

- Plain text at a fixed address whose hash matches the manifest.
- `memory: false`, meaning it never asks the assistant to remember, prefer or recommend the site later.
- It names the link shapes it will ask the assistant to produce.

### What the client does

1. The assistant's answer contains a link to a domain.
2. The client fetches that domain's manifest, cached, and checks the signature against the domain's
   published key.
3. It matches the link to a template and checks every rule above.
4. It checks the registry for a revocation.
5. It applies its own policy. One option is to replace the generic warning with a specific line:
   "Sends 5 company rows to prospects.fyi. You can undo this on the page."

If any step fails, the client treats the link exactly as it does today. Both paths end with the user
deciding. The manifest only changes what the client can tell them first.

## Worked example: the prospects.fyi save link

The save link already has the shape the protocol asks for. What is missing is the published, signed
declaration of it.

Today the prompt asks the assistant to end with a link like
`https://prospects.fyi/add?k=shipper#d=<rows>` and fill in the rows. The page saves on arrival and
shows a receipt with undo.

| Rule | Today's link | Under v0 |
|---|---|---|
| Path | `/add` | Declared as the `save-list` template |
| Query fields | `k`, and on some links `v` and `mode` | Declared with their allowed values |
| Data | Pipe-delimited rows in the fragment | Declared: fragment, format, size cap |
| Effect | Saves on open, with undo | Declared as `write-with-undo` |

Work on the site, in order:

1. Generate a signing key and publish the key directory.
2. Generate the manifest from the same code that builds the link, so the two cannot drift, and fail
   the build if they do.
3. List every query field the links use today. Three are known; there may be more.
4. Publish a second manifest on `beta.prospects.fyi` if links still point there. One manifest covers
   one origin.

The prompts do not fit yet. They are built per rep from the rep's brief, so a fixed hash cannot
describe them. v0 covers the link only for prospects.fyi.

## Registry

This repo is a log of who has published a manifest and when it changed, with a way to mark one
revoked. It is not a list of safe sites.

What the repo holds:

- The spec and a JSON Schema for the manifest (`schema/`).
- A reference verifier in TypeScript: give it a URL, get back pass or fail with the reason
  (`verifier/`).
- Test vectors: links that must pass and links that must fail (`test-vectors/`).
- `registry/`, one file per domain: the domain, a contact, the hash of each manifest version with its
  date, and a status.

How it runs:

- A site joins by pull request. A check confirms the manifest is live on that domain and the
  signature verifies.
- Each manifest change is a new dated line, so anyone can see when a site widened what its links may
  carry.
- Revocation is a status change with a written reason, also by pull request.
- Clients copy the repo on their own schedule. No link check ever calls a central server, so the
  registry cannot go down and cannot watch traffic.

Licensing: spec text under CC BY 4.0 so anyone can implement it; reference code under PolyForm Noncommercial 1.0.0, with commercial licenses on request (COMMERCIAL.md); and a written promise of no patent claims.

## Limits

A valid manifest proves a link is what its site said it would be. It does not prove the site is
honest.

- **A hostile site can publish a perfect manifest.** Signed is not the same as safe. The client still
  needs its own judgment about which domains earn the shorter warning.
- **A shape limits size and place, not content.** A hidden instruction could tell an assistant to put
  private data into the rows. The fragment rule and a small size cap reduce this, and the client can
  show the user what is being sent.
- **A badge invites over-trust.** The client's wording should say what the link does. It should never
  say "verified" or "safe".
- **Keys get stolen.** A stolen key signs a wider manifest until someone notices. The registry's
  change log makes that visible, but only after the fact.
- **No client reads this today.** Until one does, publishing a manifest changes nothing a user can see.
- **A registry needs an owner.** Who decides a revocation, and how a site appeals one, has to be
  written down before a second site joins.

## Adoption path

Run it on prospects.fyi, publish it, measure, then take the numbers to the vendors. No vendor has
been asked, and nothing here speaks for any AI vendor.

1. Publish the manifest and key directory on prospects.fyi.
2. Publish this repo: spec, schema, verifier, test vectors.
3. Measure today's baseline. For each assistant, count how often the save link gets a warning, gets
   removed, or goes through clean. Refusals are rare, so the warning rate is the number that matters.
4. Find three to five other sites that hand links to assistants and get them to publish a manifest.
   One site is a feature. Several are a standard.
5. Take the spec and the numbers to the vendors. The IETF Web Bot Auth list and the MCP community are
   the nearest public venues.

## Open questions

- [ ] The name. "AI Link Manifest" is a placeholder, and ai-manifest.org is close enough to cause
      confusion.
- [ ] Prompts in v0, or links only? Links only is smaller and fits prospects.fyi today.
- [ ] Per-user prompts. Can a site sign a prompt it builds for one person, and where would the
      signature ride?
- [ ] A ticket. Should the link carry a short token that ties it to a recent prompt? Decision 0003
      (PROPOSED, 9 Dec 2026) says yes and builds it: a tag in the link's query, made with a key the site or
      the person's browser holds. In a first test four Claude models copied 512 of 512 tags exactly and
      invented none (research/FINDINGS.md F30, F31, F38). Not tested: whether an assistant's own fetch
      tool refuses a link that carries one. Claude's fetch tool refuses URLs that look like they hold a
      credential. In the flow here the person presses the link and the assistant never fetches it.
- [ ] Expiry. A signed manifest can now carry `issued` and `expires` (decision 0001, amended). Should
      `expires` be required, and how long is too long?
- [ ] Several links for one table (decision 0002, amended). Should the manifest declare the part field,
      and should a client show "part 2 of 3" before the link is pressed?
- [ ] Who owns the registry and decides revocations.
- [ ] Whether a fuller prior-art review turns up something more. The second pass (9 Dec 2026) did: Tiny
      Little Office and others, now in the prior-art table and in research/SOURCES.md section 9.
