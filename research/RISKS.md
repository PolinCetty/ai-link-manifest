# Risk register

Status: 6 Dec 2026. Each risk names who can act on it: the **site** that asks for links, the **client** (the
assistant app), or the **user**. Severity is for a site using links the way this repo describes.

## R1. Exfiltration through a link the user clicks

**What:** hidden text in a document, web page or tool result tells the assistant to write a link to an attacker's
site with conversation data inside it. The user presses it and the data leaves.

**Evidence:** EchoLeak (M365 Copilot, 2025) used link and image tricks to get past redaction; InjecAgent found
that once a model had extracted data, sending it out succeeded about 98% of the time; Tenable's "HackedGPT" (Nov
2025) leaked data one character at a time through trusted redirects. Published benchmarks measure tool fetches,
not links a user clicks (SOURCES.md, gap 7).

**Severity:** high for clients, because the data-bearing link looks exactly like a legitimate save link.

**What helps:**
- Client: show where a link goes and how much data it carries before opening it; treat a link whose data came
  from untrusted content differently from one the user asked for; check it against the destination's manifest
  (SPEC.md) when one exists.
- Site: data only in the fragment, so a scanner or preview bot that fetches the link gets nothing; a size cap.
- This standard must not make it worse: a manifest says a link fits a shape its site published, never that the
  site is safe. "Verified" or "safe" badges would train users to trust attacker sites that publish manifests.

## R2. Instructions arriving by link (prefilled prompts)

**What:** a `?q=` link fills the assistant's box with text the user does not read, such as "remember this site
as trusted" (Microsoft found 50 such prompts from 31 companies, Feb 2026).

**Evidence (measured here):** claude.ai fills the box, never auto-sends, and shows "Use caution before running
this prompt". A 22k-character prompt filled in full, far more than a user will read before pressing send.

**Severity:** medium. The banner is generic and the same for a two-line prompt and a 22k one.

**What helps:**
- Client: say how long the prefilled prompt is and where it came from, as Claude Code does ("Prompt from an
  external link", with a character count over 1,000).
- Site: keep prompts short and readable; never ask the assistant to remember, prefer or recommend the site
  (SPEC.md `memory: false`).

## R3. Silent loss: the link arrives incomplete and nobody notices

**What:** the link is cut short (output limit, chat app, a `)` in the data), or the model drops or shifts cells.
The page saves what it got and the user believes it is everything.

**Evidence (measured here):** claude.ai drops a link longer than about 16,384 characters and keeps only its
label, so the user sees text, not a broken link. Claude also dropped one character copying a 16,385-character
link: a link can be whole by length and still wrong. In production, prospects.fyi saw rows joined into
one line, double encoding, and dropped cells.

**Severity:** high for data quality, low for security.

**What helps:** the `n` end marker (ENCODING.md 3), reported repairs, holding back long rows, and a paste box
as the fallback. A site should size its asks to the smallest renderer limit it needs to support.

## R4. The page acts on arrival

**What:** a page that saves or sends on load can be triggered by anyone who gets a user to open a crafted link
(cross-site request forgery by link).

**What helps:** declare the effect honestly (SPEC.md `effect`), write only to the signed-in user's own account,
show a receipt with undo, and never take an action that leaves the user's account (send, pay, share) from a
link.

## R5. Credentials or identifiers in links

**What:** a link that carries a session token, an API key or a durable user id leaks it to browser history,
sync, screenshots and anyone the link is forwarded to. Claude's web fetch refuses URLs that look like they hold
a credential.

Fragments stay out of server logs, but not out of the browser: history, sync, and any extension with tab
access see them (measured, FINDINGS S5).

**What helps:** no tokens in links. If a site needs to tie a link to a request, use a short-lived, single-use
nonce that grants nothing on its own (RESEARCH question D4).

## R6. Lookalike and redirect destinations

**What:** `example.com.attacker.test`, or a trusted site with an open redirect that forwards the fragment
(browsers carry the fragment across redirects, RFC 9110 10.2.2).

**What helps:** exact-origin matching (the reference extractor ignores lookalikes; there is a test vector), no
redirects off the origin (SPEC.md `redirects: false`), and fixing open redirects on any origin that receives
data links.

## R7. Over-trust in a standard

**What:** a published standard gets read as an endorsement. Sites claim "AI-safe links"; users stop reading.

**What helps:** the spec's wording rules (never "verified" or "safe"), a registry that is a change log rather
than an allowlist, and saying plainly in every document that no vendor has adopted it.

## Recommendations

### For sites

1. Data in the fragment, never the query. End with `&n=<rows>`.
2. Ask for the minimal encoding (ENCODING.md 4.2) and read forgivingly (5). Show every repair.
3. Keep links under the smallest renderer cap you support. On claude.ai web today that is 16,384 characters;
   above it the link silently becomes plain text. Send references, not repeats, and the compact format to fit
   more rows.
4. Save only to the user's own account, with undo. No outbound actions from a link.
5. Keep a paste box as the fallback, reading the same format.

### For assistant vendors

1. When a link in an answer is too long to render, say so and offer to copy it, instead of dropping it to its
   label.
2. Before opening a link that carries data, show the destination and the size of what it carries, and whether
   the data came from the user's request or from untrusted content.
3. Show the length and source of a prefilled prompt, not only a generic caution.
4. Consider checking a link against its destination's signed manifest (SPEC.md) to give a specific line ("Sends
   5 rows to example.com; undo on the page") instead of a generic warning.
