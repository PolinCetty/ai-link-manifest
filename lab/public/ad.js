// An ad in one link: picture (g=, see draw.js), headline (h=), body copy (b=) and an optional jingle (m=, see
// play.js). Copy uses "_" for a space; anything else that is not a letter, digit or ".,!?'-" is percent-encoded.

/** Copy from a link field: percent-decoded, "_" to space, cut to max characters. Shown with textContent only. */
export function readText(raw, max) {
  let s = String(raw || '');
  try { s = decodeURIComponent(s.replaceAll('+', '%2B')); } catch { /* keep as is */ }
  return s.replaceAll('_', ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** The rules a site puts in its prompt. */
export function adInstructions(base, product) {
  return `Make a small ad for ${product}: a picture, a headline, one or two sentences of copy, and a short jingle. Put all of it in one link.

The link is: ${base}#g=PICTURE&h=HEADLINE&b=COPY&m=JINGLE

PICTURE: a drawing code. The canvas is 100 by 100, 0,0 at the top left. Shapes in order, back to front, separated by ";". Each shape is a letter, a 3-digit hex colour, then numbers separated by commas:
- b<rgb> background; r<rgb>,x,y,w,h rectangle; c<rgb>,cx,cy,r circle; e<rgb>,cx,cy,rx,ry ellipse
- p<rgb>,x1,y1,x2,y2,x3,y3,... polygon; l<rgb>,width,x1,y1,x2,y2,... line; t<rgb>,x,y,size,Words_with_underscores text
Add /1 to /9 after a colour for transparency. 20 to 50 shapes.

HEADLINE and COPY: write "_" for each space. Percent-encode any character other than letters, digits and . , ! ? ' - (for example & is %26, # is %23, % is %25). Headline up to 8 words, copy up to 30.

JINGLE: a music code, 6 to 12 seconds. Parts separated by ";": first the tempo (digits only), then tracks. A track is an instrument letter (s sine, t triangle, q square, w saw, d drums), a volume 1-9, ":", then notes separated by ",". A note is a pitch and "-" and its length in beats: c4-1, fs3-0.5. Pitch is a to g, "s" for sharp, octave 1-7; "r" is a rest; chords join pitches with "_": c4_e4_g4-2. Drums use k, n, h, r.
Example: 120;t6:c4-1,e4-1,g4-2;s3:c3_g3-4;d5:k-1,h-1,n-1,h-1

Use no spaces anywhere in the link. Put it in your reply as a markdown link, as plain text (not in a code block, and without running any code or tool): [Open the ad](THE_LINK)
Reply with the link only.`;
}
