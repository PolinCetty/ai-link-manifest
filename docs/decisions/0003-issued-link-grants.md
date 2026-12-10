# 0003. Issued-link grants and the arrival rule

**Status: ACCEPTED** by Colin Petty on 10 Dec 2026, as built. Points listed as open below keep the values chosen here and can be revisited. The code exists so it can be judged
working: `verifier/src/grant.ts`, `verifier/src/arrival.ts`, their tests, and the vectors in
`test-vectors/grants.json`.

Date: 9 Dec 2026

## Context

A link with rows in its fragment is something anybody can write. The signed manifest (decision 0001)
lets a client check that a link has a shape the site declared. It cannot tell the receiving page the
one thing the page most needs to know: did the person in front of this browser just ask for this, or
did someone send them a link?

A page that saves on arrival and cannot tell those apart is a cross-site write. research/THREATS.md
lists it first, and research/SOURCES.md lists this year's public reports of crafted links aimed at
people who use assistants.

Two things were unknown before this decision:

1. Whether a site can put something unguessable in the link it asks for, and have an assistant carry
   it through a hand-written link without damaging it. Measured on 9 Dec 2026 (research/FINDINGS.md,
   "Model benchmark"): in that setup every issued tag came back exact, in every alphabet and length
   tried, and no writer made one up when none was issued.
2. What the page should do with a link that has no tag, or a bad one. Refusing it breaks every link a
   person pastes by hand. Saving it is the hole.

## Proposal

### The grant

A site that asks an assistant for a link adds one query parameter to the link it hands out:

```
https://example.com/add?k=shipper&p=general&g=trobo0.ptggwsumnls4kaq3
                                              |      |
                                              |      tag
                                              expiry, seconds since the epoch, base 36
```

1. **Name and form.** `g=<expiry>.<tag>`. The expiry is 1 to 9 characters of `0-9a-z`. The whole value
   is at most 160 characters. A link has one grant or none; two is a failure.
2. **The tag** is one of:
   - HMAC-SHA-256 over the input below, cut to 80 bits by default (64 to 256 allowed, in steps of 8),
     written in lowercase base32 without padding: 16 characters for 80 bits.
   - An Ed25519 signature over the same input, for sites where the page that checks must not hold the
     secret that mints. 86 characters in base64url.
   Hex and base64url are allowed for HMAC too. Base32 is the default because it has one letter case
   and no punctuation, and a reader lowercases base32 and hex before it compares.
3. **What the tag covers.** Five lines joined by line feeds: the context string `ailg1`, the origin,
   the path, the expiry as written, and the query. The query is every parameter except `g`, decoded,
   sorted by name then value, and written back as `name=value` pairs joined by `&` with each part
   percent-encoded the way `encodeURIComponent` does. So the order of parameters and a harmless
   re-encoding do not break a grant, and a changed, added, dropped or repeated parameter does.
4. **What it does not cover.** The fragment. The assistant writes the fragment, so the site cannot
   sign it ahead of time. The page checks the fragment against the table shape the signed query names.
5. **Whose key.** One of:
   - a key the browser makes and keeps, marked non-extractable (`generateDeviceKey`). The grant then
     binds to this browser, and the server never sees a secret.
   - a key the server derives per account from one server secret (`deriveAccountKey`). A grant minted
     for one account does not check out for another. The account id is not in the link.
6. **Order of checks** (`checkGrant`): missing, repeated, malformed, mismatch, expired, used. Expiry is
   checked after the tag, so "expired" is only ever said about a link this site issued.
7. **Single use.** The receiver keeps the tags it has acted on until they expire and treats a repeat as
   `used`. Without this a link that leaked from a chat transcript replays until it expires.

Recommended lifetime: minutes to a few hours. The prompt is used right away. A grant is not a login.

### The arrival rule

`decideArrival` turns what the page knows into one of three answers: `auto` (do it now, with undo),
`confirm` (show what would happen and wait for a press), `gate` (do nothing until a real press, and
say so). The first rule that applies wins:

| When | Answer |
|---|---|
| The link's declared effect is `none` | auto |
| The link was reached from email or another channel that machines open | gate |
| This browser already acted on this exact link | confirm |
| The declared effect is `confirm` | confirm |
| The link would replace something the person wrote | confirm |
| Nobody is signed in or known on this browser | confirm |
| No row read cleanly | confirm |
| The grant checked out | auto |
| The site has chosen not to require grants | auto |
| Anything else: no grant, or a bad one | confirm |

So a link without a grant still works. It costs the person one press, on a screen that shows the
rows. That is the answer to the second unknown: a missing grant lowers trust; it does not refuse.

## Why this shape

- **The query, not the fragment.** The site writes the query and the assistant copies it. The
  assistant writes the fragment. Putting the grant in the part the site wrote keeps "what was issued"
  and "what was filled in" apart, and lets the tag cover the table shape.
- **A tag, not a stored nonce.** A page with no server can mint and check with a key in the browser.
  A site with a server needs no table of outstanding links, only the short used list.
- **80 bits.** A guess costs an attacker one click by the victim on a link that then only asks. There
  is no offline check without the key. 80 bits keeps the tag at 16 characters, and shorter things are
  copied with fewer mistakes. The measured copy rate was the same for 80, 128 and 256 bits, so a site
  that wants more can have it.
- **Undo stays.** A grant says who asked and for what shape. It says nothing about whether the rows
  are right, so every saving effect stays undoable.

## What it does not stop

- **A person tricked into pasting a hostile prompt on the site's own page.** The grant would be real.
  The rows would be the attacker's. Undo and the receipt are the defense there.
- **An assistant that was told, by text it read, to write other rows into a real issued link.** Same
  answer: the grant bounds the shape, not the content.
- **A link forwarded to another person.** It fails the device or account binding and falls to
  `confirm`, which is the intended result, though it surprises people who share links.
- **A stolen browser profile.** The key lives there.

## Alternatives considered and rejected

- **Sign the whole link, fragment included.** The site does not know the fragment when it issues the
  link. Rejected.
- **A cookie or session check only.** That says the person is signed in, which is true during a
  cross-site write as well. It is the classic CSRF mistake. Rejected as sufficient; still required.
- **Always confirm.** Safe, and it removes the one-press flow that makes the pattern worth having.
  Kept as the fallback, rejected as the only mode.
- **Referrer or `Sec-Fetch-Site` checks.** Assistants and their apps strip or vary these, and a
  missing header cannot be told from a hidden one. Useful as a hint, rejected as the rule.
- **Put the grant in the manifest.** The manifest is public and the same for everyone. A grant is
  per person and short-lived. Rejected.

## Open points for Colin

1. The parameter name `g` and the context string `ailg1`. Both are cheap to change now and costly
   later.
2. Whether the manifest should let a link entry say `"grant": "required"`, so a client can tell the
   person "this link was not issued to you" before they click. Not in this proposal.
3. Whether prospects.fyi adopts it. That is a product change on a live site and needs its own OK.

## Consequences

- One more query parameter in every issued link: 24 characters at the default size.
- A receiving page needs a key and a short used list.
- The manifest's `query` for a link must declare `g`, or the verifier fails the link with
  `undeclared_query_field`. A pattern that fits the default form: `^[0-9a-z]{1,9}\.[a-z2-7]{16}$`.
- Sites that adopt nothing are no worse off: the arrival rule's last row is what they do today, with
  a confirm screen in place of a silent save.
