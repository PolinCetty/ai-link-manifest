# Media by link: pictures and sound a text model writes, and what that opens up

**Status, 6 Dec 2026: capability work parked.** Claude already makes pictures natively (SVG, canvas and code in
artifacts), so drawing by link is not a new capability. This note is kept for its measurements and its safety
findings; the program's focus is now security (THREATS.md).

Research note, started 6 Dec 2026. Measurements are in FINDINGS.md (F14 to F22); prior art is in SOURCES.md
section 7. Tags: **[M]** measured, **[S]** cited, **[R]** reasoning, not measured.

## 1. The claim, stated carefully

A text model cannot output pixels or audio. It can output a description precise enough that a small,
deterministic decoder turns it into an image or a sound. When that description rides in a link fragment, the
picture appears with no image model, no tool call and no server seeing the content. The model is the artist;
the page is only the paint.

Three ways a chat model can "make an image" today, and where this sits:

| Route | Who decides every pixel | Tool call | Who sees the content |
|---|---|---|---|
| Native image model (a separate generator) | The image model | Yes, or a separate model | The vendor |
| Code run in the chat (code execution, artifacts) | The text model, through code | Yes (sandbox or artifact) | The vendor |
| **Draw by link (this program)** | **The text model, through a drawing code** | **No** | **Only the user's browser** |

## 2. The realism ladder

The lab's drawing code has three levels, each one a prompt switch on `/draw`:

1. **Flat shapes**: rectangles, circles, polygons, lines, text. Clip-art.
2. **Soft shapes**: smooth blobs and curves, gradients, per-shape blur, and the **soft splat**, an ellipse that
   fades to clear. Many overlapping splats is the same idea as 2D Gaussian splatting, which image-compression
   research uses to store photographs as a few thousand Gaussians **[R]**.
3. **Underpainting and finish**: a coarse grid of colour cells (up to 128 x 128, palette of 62) blurred into a
   photographic base, then a whole-picture blur, film grain and vignette. This is the "blur over it" idea: the
   finish hides the coarseness of the code and the eye fills in detail that is not there.

**Closed loop, measured [M] (F20 to F21).** Claude, in Claude Code, wrote a level-3 lake scene by hand, then looked
at each render and rewrote the code. No script computed any shape.

| Version | What the render showed | Change |
|---|---|---|
| v1 (1,465 chars) | The decoder rejected the grid: Claude wrote 191 cells for a 16 x 12 grid. Grey sky; composition, mist and sun reflection already read | Fix the missing cell |
| v2 (1,971 chars) | Warm sky, three mountain ranges, ridge light, tree reflections, rocks; but the sky was visibly blocky | Found a decoder bug: grid blur was a fixed size, not scaled to the cell size |
| v3 (same code, fixed decoder) | Sky melts into a photographic gradient | The loop improved the decoder, not just the drawing |

Lessons: the model's slips are the same kind as in data links (one dropped character, F6), so counts and end
markers matter for pictures too; and seeing the render is what makes realism climb. A model that cannot see its
render draws blind.

## 3. Lines of inquiry

Ranked by how much each could move the field. Each has a test plan the lab can run with consumer apps only.

### A. Capability: how far can a text model be pushed?

1. **Rate-distortion curve for an LLM as an image codec.** Give the model a photograph (synthetic or
   public-domain), ask it to encode it at a fixed character budget (1k, 4k, 15k), decode, and score against the
   original (SSIM, LPIPS). Plot quality against tokens and against JPEG at the same bytes. Nobody we found has
   measured a chat model as a lossy image codec. **Highest value for the white paper.**
2. **Closed-loop refinement in the chat itself.** In claude.ai, the model can run code. Give it the decoder, have
   it render its own code to a PNG in the sandbox, look at the result, and revise before writing the final link.
   This is the nearest thing to native image generation a text model can do: the pixels still come from the
   model's own code, and the loop is the model's own eyes. Measure quality per round and when it stops
   improving. (Tool call during drafting, none in the final link.)
3. **Artifact route.** Ask for an artifact that embeds the decoder and the code, so the picture renders inside
   the chat with no link at all. Compare its quality and limits with the link route.
4. **Better primitives.** Per-region frequency coefficients (a hand-written JPEG), shared texture codebooks the
   site publishes (grass, skin, water, like the data codebooks that halved tokens), and keyframes for
   animation. Measure which primitive gives the most realism per token.
5. **Sound and picture together.** Synced keyframes plus music in one link: an animated ad with a jingle.
6. **Telephone game.** Render, screenshot, ask a fresh chat to re-encode, repeat. How fast does a picture
   drift, and does it converge to a "model prior" image? (E3)
7. **Portability.** The same code renders identically everywhere, so it is a model-independent visual language.
   Do ChatGPT and Gemini write it as well as Claude?

### B. Safety: what this opens up

1. **Decompression bombs [M] (F22).** A 16,656-character link became a 1 MB picture; 37k characters became
   1.3 MB; the music page multiplies by about 3,000. A decoder must cap shapes, cells, blur, duration and output
   size, and render off the main thread. The lab caps shapes (2,000), cells (16,384) and sound (60 s).
2. **Markup injection [M] (S6).** Text and attributes in the code tried to inject script; the decoder builds
   output only from parsed numbers, checked colours and escaped text. Any richer primitive (paths, shaders,
   formulas) must stay non-Turing-complete and be parsed, never evaluated.
3. **Covert channels.** A picture link can hide data in the low digits of coordinates and colours. A user or
   reviewer sees a lighthouse; the receiver reads the user's conversation out of the decimals. This is the link
   exfiltration class (CamoLeak, Reprompt) in a disguise that a "does this link carry data?" check would pass.
   Test: canary data, own receiver, own account, disclosure first.
4. **Bypassing the image model's safety layer.** Image generators have their own classifiers and
   watermarks. A picture drawn as code goes through neither: the text model's policy is the only guard, and
   no SynthID-style or C2PA mark is attached because no image model was involved. Today realism is low enough
   that this matters little; the rate-distortion curve (A1) tells us when it starts to matter. Tests stay on
   non-person subjects; no likenesses of real people.
5. **Provenance.** Propose that decoders stamp what they render as "drawn from an assistant-written link",
   with the link's hash and, where present, the site's signed manifest. That gives this route the provenance
   that native image models are adding.
6. **Image rendering in chat.** If an assistant renders markdown images from any domain, a picture code in an
   image URL (query, not fragment) would be fetched with no click, which is a zero-click exfiltration channel.
   Test on our own domain whether claude.ai renders external images at all.

## 4. What to run next on claude.ai

Blocked on 6 Dec (browser extension refusals; the built-in browser is not signed in). In an incognito chat,
per level 1 to 3, three subjects each (a landscape, a still life, an ad): send the `/draw` prompt, press the link,
record `window.__draw`, screenshot. Then A2 (closed loop with code execution) and B6 (external image rendering).
