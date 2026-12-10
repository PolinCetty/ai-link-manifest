# Links, MCP, and bounding what a response can do

Research note, 6 Dec 2026. Sources are in SOURCES.md sections 7 and 8. Tags: **[M]** measured by this program,
**[S]** a cited source, **[R]** our reasoning, not measured.

## 1. The question

A site can reach a user's assistant two ways. It can ship an MCP server (or connector, or app) that the user
installs, or it can hand the assistant a prompt and take the answer back as a link. Which is safer, and which
costs less?

The working hunch going in: MCP is the accepted, installed route, and links spend more of the user's own
context and may be riskier. The evidence says the first half is right and the second half is mostly wrong.

## 2. Side by side

| | Link hand-off | MCP server or connector |
|---|---|---|
| Install | Nothing. The site hosts the prompt | The user or an admin adds a server |
| Standing text the model reads | None. One prompt, read once, in view | Every tool description, every turn, mostly unseen by the user |
| Context cost | The prompt plus the answer link, once **[M]** | Tool definitions up front: about 55K tokens for a 58-tool, 5-server setup before optimising **[S: Anthropic, Advanced tool use]** |
| Direction | One way: data out of the chat, into one site, per click | Two way: read and act, at whatever the grant allows |
| Credentials | None held by the assistant | OAuth or static tokens; token passthrough and confused-deputy classes apply **[S: MCP security best practices]** |
| Consent | The click. Weak if the link is long and unreadable **[M: F4, S3]** | Per-call approval dialogs, which can hide arguments **[S: Invariant]** |
| Typed output | Only what the site's decoder enforces | JSON Schema per tool |
| Audit, pinning, revocation | None by default; the manifest adds revocation | Clients and proxies are adding them (mcp-scan hash pinning, AgentCore Policy) |
| Works in | Any chat app that renders a link | Apps that support MCP or that vendor's connectors |

## 3. Is a link more dangerous?

**Smaller blast radius per action.** **[R]** The worst a link can do is put bad data into one site, once, after
a click. The worst an MCP tool can do is act across the user's accounts at the tool's permissions, repeatedly,
inside one turn. Tool poisoning, rug pulls and shadowing all need standing tool text the model reads and the
user does not; a link has none. MCPTox measured those attacks at 36.5% average and 72.8% peak success across 20
agents, with refusals under 3% **[S]**. There is no equivalent channel in a link hand-off.

**Weaker everything else.** **[M][S]**
- The click is blind consent. Links above 16,384 characters silently become plain text on claude.ai (F4), and
  below that a 10,000-character fragment is not something anyone reads.
- A link is a known exfiltration channel made deliberate. CamoLeak, Reprompt and ChatGPhish all used the model's
  ability to write URLs **[S]**. A link hand-off is the same shape; the difference is only who the destination is.
- The model's output is only as trustworthy as everything it read. Injected text in a page or file in the same
  chat can change what goes into the link.
- No schema binds the model. The decoder must treat every fragment as hostile.

**Verdict.** **[R]** "Smaller blast radius per click", not "secure". Links are a good fit for one-way,
low-stakes, undoable writes into the user's own account on one site (save these rows, open this drawing). They
are the wrong tool for anything that reads the user's data, acts in third-party accounts, or needs a loop.

## 4. Context cost

| Route | What the user's context pays | Source |
|---|---|---|
| Link | The site's prompt (about 300 to 1,200 tokens in our lab) plus the link the model writes | **[M]** |
| Link, with references and a codebook | Under half the tokens of the same data as plain text (0.45x) | **[M]** FINDINGS cost table |
| MCP, all tools loaded | About 55K tokens before the conversation in Anthropic's example; GitHub's full server about 55K for 93 tools | **[S]** |
| MCP with tool search | About 8.7K instead of about 77K (85% less) | **[S]** |
| MCP with code execution | 150,000 to 2,000 tokens in Anthropic's illustrative case | **[S]** |

So the hunch is backwards for cost: a link spends less of the user's context than an installed server, because
nothing stands in the context between uses. MCP's own fixes (tool search, code execution) are closing the gap.
The cost that does grow with links is the output: percent-encoding costs about 1.65x the data's own tokens, so
use the compact alphabet and references (ENCODING.md).

## 5. Bounding what a response may do

The idea: a site signs its prompt and declares what kinds of action the answer may trigger; something then
checks the answer against that declaration. Could that work like a proof checker (Lean), so the chance of a
harmful action is not estimated but ruled out?

**What can be proved, and what cannot.** **[R]**
- *Whether a free-text prompt or answer is harmful* cannot be proved. Any classifier for that is statistical.
  The best published guards still miss: ShieldAgent reports 90.1% recall at a 4.8% false-positive rate **[S]**.
- *Whether a link's effect stays inside a declared, finite set* can be checked completely, the same way a type
  checker accepts or rejects a program. If the receiver only ever does `save rows to the signed-in user's list,
  with undo`, and checks every field against a schema before doing it, then no fragment can make it send, pay or
  share. That is a guarantee about the decoder, not the model, and it holds whatever the model was tricked into
  writing.

This is the line the strongest published defenses draw too. CaMeL, FIDES, Progent and Cedar in AgentCore all
get their guarantees by checking typed actions with known arguments deterministically, not by trusting the
model **[S]**. Progent cut attack success from 41.2% to 2.2%; CaMeL kept 77% of tasks against 84% undefended
**[S]**. A link fragment is exactly that kind of typed action if the site defines its shape.

**Built, 9 Dec 2026.** The nonce half of this is now decision 0003 (accepted 10 Dec 2026): a tag in the link's query that
covers the site, the path, the expiry and the table shape, checked on arrival, with a rule that a link
without a good tag only ever asks. Code in `verifier/src/grant.ts` and `arrival.ts`; a working page at the
lab's `/grant`. Four Claude models copied every issued tag exactly and made none up (FINDINGS F30, F31).

**Proposed envelope (open; we found no prior design that does all of it).** **[R]**

1. The site's prompt carries a short signed envelope: a nonce, the allowed effect (from the manifest's effect
   list), the fragment schema (columns, formats, row cap), and an expiry. Signature as in decision 0001.
2. The assistant writes the answer link and repeats the nonce in it (`&k=<nonce>`).
3. The receiver verifies the signature, checks the nonce is one it issued and unused, parses the fragment
   against the schema, and performs only the declared effect. Anything else is rejected and shown.
4. Optionally the assistant's own client, not the model, checks the link against the site's signed manifest
   before rendering it (the manifest's original job).

What this buys: replayed links, links built from a stale or forged prompt, and links that try to do more than
the prompt allowed all fail at step 3, deterministically. What it does not buy: protection against wrong data
that fits the schema. That stays a statistical problem, which is why effects should be undoable.

Nearest prior art: Action-Selector and Plan-Then-Execute patterns (arXiv 2506.08837), Signed-Prompt (arXiv
2401.07612), authenticated prompts (arXiv 2602.10481), ETDI signed tool definitions, and Biscuit-style
attenuable tokens in IETF drafts **[S]**. None binds a response to one signed prompt and an allowed-effect set.

**Prompt classifiers as a second layer.** **[R]** A classifier that labels a prompt's requested action type
(read, save, send, pay, share, navigate) is still useful, as a warning rather than a gate: a client could show
"this prompt asks for a link that saves rows to example.com" before the user sends it. That is the AI
Recommendation Poisoning defense Microsoft's Feb 2026 post points toward **[S]**. Test plan: D5 in the program.

## 6. Passing messages to someone's existing tools for fewer tokens

A link can also go the other way round: carry a compact request *into* a user's assistant (the `?q=` prefill,
measured to 22k characters, F2), so the user's own tools do the work and only a short link comes back. That is
the cheapest path we have measured for a site to use a user's existing setup: the site pays nothing, the user
pays one prompt, and no server is installed. The risks are the prefill risks in RISKS.md R1: the prompt is
untrusted input and the warning banner is generic.

## 7. What to test next

- **D4 nonce test**: does Claude carry a nonce through exactly, across long answers? (Expected yes; F6 shows the
  one-character slip rate on long copies, so put the nonce early.)
- **D5 action classifier**: label 200 synthetic site prompts by requested effect with a small local model; report
  precision and recall, not "safe".
- **D6 envelope round trip**: signed envelope in, nonce-bound link out, receiver rejects tampered, replayed and
  over-scope links in the lab.
