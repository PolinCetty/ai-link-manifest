// Several pictures in one link: an assistant is given a situation and writes a few small pictures of it, each
// one a drawing code (the code of draw.js) with a short caption, all in one link fragment:
//
//   /gallery#s=SITUATION&c1=CAPTION&g1=CODE&c2=CAPTION&g2=CODE&n=2
//
//   s=         the situation, as text
//   c1= c2=    the caption of picture 1, 2, ... (up to 8), as text
//   g1= g2=    the drawing code of picture 1, 2, ...
//   n=         how many pictures the link carries, written last. A link cut short loses its end first, so a
//              missing n says the link is not whole (ENCODING.md 3 and 5.4).
//
// Text uses "_" for a space; anything else that is not a letter, a digit or one of . , ! ? ' - is
// percent-encoded. A drawing code needs no encoding at all.
//
// These are flat cartoon drawings made of shapes, not photos. A bad shape costs one shape and a bad picture
// costs one picture; the rest of the link still draws, and everything that went wrong is reported.
//
// Nothing here makes a request. Nothing from a link reaches the page except parsed numbers, checked colours
// and escaped text: captions and the situation go in as text nodes, and each picture is shown as an image
// whose source is the SVG that draw.js builds. This file never builds page markup from a string.
import { extractLinks } from './codec.js';
import { drawRules, parseDrawing, toSvg } from './draw.js';
import { SAMPLES } from './gallery-samples.js';

export const SITUATION_PARAM = 's';
export const CAPTION_PARAM = 'c';
export const PICTURE_PARAM = 'g';
export const COUNT_PARAM = 'n';

/** Caps. Each one is reported when it is hit. */
export const MAX_PICTURES = 8;
export const MAX_SHAPES_PER_PICTURE = 80;
export const MAX_FRAGMENT = 16000;
export const MAX_CAPTION = 60;
export const MAX_SITUATION = 200;
/** What a prompt asks for. */
export const MIN_PICTURES = 2;
export const DEFAULT_PICTURES = 4;
export const SHAPES_ASKED = [10, 25];
const MAX_PASTE = 200000;

// ----------------------------------------------------------------- text

// Characters that never belong in a caption: controls, the marks that reorder or hide text, the line and
// paragraph separators and the two non-characters. With the "u" flag the second pattern matches only half of
// a surrogate pair, never a whole one.
const NOT_TEXT = /[\u0000-\u001F\u007F-\u009F\u200B\u200E\u200F\u2028\u2029\u202A-\u202E\u2060-\u2069\uFEFF\uFFFE\uFFFF]/g;
const HALF_PAIR = /[\uD800-\uDFFF]/gu;

/** Typed or decoded text made plain: line breaks and tabs become spaces, other controls go, spaces collapse. */
export function plainText(value) {
  return String(value ?? '').replace(/[\t\n\r]+/g, ' ').replace(NOT_TEXT, '').replace(HALF_PAIR, '').replace(/\s+/g, ' ').trim();
}

/** The first `max` characters of a text, never cutting a character in half. */
function cutText(text, max) {
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max).join('').trim() : text;
}

/**
 * Text from a link field: "_" to a space, then percent-decoded one run at a time, so a stray "%" stays a
 * "%" and one bad escape does not lose the rest. Returns plain text of any length; the caller cuts it.
 */
export function decodeText(raw) {
  const spaced = String(raw ?? '').replaceAll('_', ' ');
  const decoded = spaced.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
  return plainText(decoded);
}

/** Text for a link field: the writer's side of decodeText, and what the prompt asks an assistant to do. */
export function encodeText(text) {
  let out = '';
  for (const ch of plainText(text)) {
    if (/^[A-Za-z0-9.,!?'-]$/.test(ch)) out += ch;
    else if (ch === ' ') out += '_';
    else out += [...new TextEncoder().encode(ch)].map((b) => `%${b.toString(16).toUpperCase().padStart(2, '0')}`).join('');
  }
  return out;
}

// ---------------------------------------------------------------- writing

/**
 * The reference writer: one link for a situation and its pictures, each `{ caption, code }`. The count goes
 * last. Used by the tests, the samples and the cost measurements; an assistant does the same by hand.
 */
export function buildGalleryLink(base, { situation = '', pictures = [] } = {}) {
  const parts = [`${SITUATION_PARAM}=${encodeText(situation)}`];
  pictures.forEach((picture, i) => {
    parts.push(`${CAPTION_PARAM}${i + 1}=${encodeText(picture.caption)}`, `${PICTURE_PARAM}${i + 1}=${String(picture.code ?? '')}`);
  });
  parts.push(`${COUNT_PARAM}=${pictures.length}`);
  return `${base}#${parts.join('&')}`;
}

// ---------------------------------------------------------------- reading

// A field of the link: the situation, the count, or the caption or code of picture 1 to 99.
const FIELD = /^(s|n|[cg][1-9]\d?)=/;
const TEXT_FIELD = /^(s|c\d+)$/;

/** True when a fragment holds a gallery: a situation, a caption or a picture. */
export function hasGalleryFields(fragment) {
  return /(?:^|&)(?:s|[cg][1-9]\d?)=/.test(String(fragment ?? '').replace(/^#/, ''));
}

function readPicture(k, codeRaw, captionRaw) {
  const problems = [];
  const picture = { k, caption: '', captionLength: 0, status: 'missing', shapes: [], finish: {}, badShapes: 0, codeLength: 0, problems };
  const caption = captionRaw === undefined ? '' : decodeText(captionRaw);
  picture.captionLength = Array.from(caption).length;
  picture.caption = cutText(caption, MAX_CAPTION);
  if (caption === '') problems.push({ code: 'no_caption', detail: 'this picture has no caption' });
  else if (picture.captionLength > MAX_CAPTION) problems.push({ code: 'long_caption', detail: `the caption is ${picture.captionLength} characters; the first ${MAX_CAPTION} are shown` });
  if (codeRaw === undefined) {
    problems.push({ code: 'missing_picture', detail: 'the link has a caption for this picture and no drawing code' });
    return picture;
  }
  picture.status = 'bad';
  try {
    let code = codeRaw;
    try {
      code = decodeURIComponent(codeRaw);
    } catch {
      // keep as is
    }
    picture.codeLength = code.length;
    const parsed = parseDrawing(code);
    let shapes = parsed.shapes;
    if (shapes.some((s) => s.kind === 'm')) {
      shapes = shapes.filter((s) => s.kind !== 'm');
      problems.push({ code: 'grid_not_drawn', detail: 'a gallery picture is made of shapes; its colour grid was left out' });
    }
    if (shapes.length > MAX_SHAPES_PER_PICTURE) {
      problems.push({ code: 'too_many_shapes', detail: `${shapes.length} shapes; the first ${MAX_SHAPES_PER_PICTURE} are drawn` });
      shapes = shapes.slice(0, MAX_SHAPES_PER_PICTURE);
    }
    const bad = parsed.problems.filter((p) => p.startsWith('shape '));
    picture.badShapes = bad.length;
    // draw.js quotes the start of a shape it cannot read; that is text from the link, so it is made plain.
    for (const p of bad.slice(0, 12)) problems.push({ code: 'bad_shape', detail: plainText(p) });
    if (bad.length > 12) problems.push({ code: 'bad_shape', detail: `and ${bad.length - 12} more shapes that could not be read` });
    picture.shapes = shapes;
    picture.finish = parsed.finish;
    if (shapes.length === 0) problems.push({ code: 'bad_picture', detail: 'no shape in this drawing code could be read, so nothing is drawn' });
    else picture.status = 'ok';
  } catch {
    picture.shapes = [];
    problems.push({ code: 'bad_picture', detail: 'this drawing code could not be read' });
  }
  return picture;
}

/**
 * Read a gallery from a link fragment, as the browser holds it (with or without the leading "#"). Never throws.
 * Returns the situation, the pictures in order (each `ok`, `bad` or `missing`, with its own problems), the
 * count the link declared, the count that arrived, and whether the two agree.
 */
export function readGallery(fragment) {
  const problems = [];
  const repairs = [];
  let raw = String(fragment ?? '').replace(/^#/, '');
  const length = raw.length;
  const cut = length > MAX_FRAGMENT;
  if (cut) {
    problems.push({ code: 'too_long', detail: `the link carries ${length} characters; only the first ${MAX_FRAGMENT} were read, so its end is lost` });
    raw = raw.slice(0, MAX_FRAGMENT);
  }

  // Fields are split at "&". Text may hold a "&" a writer forgot to encode: a piece that is not a field goes
  // back onto the text before it, and that is reported. A drawing code never holds one. Each kind of slip is
  // reported once, however often a link repeats it.
  const fields = [];
  const ampersands = new Set();
  let htmlAmpersand = false;
  let unknown = 0;
  let firstUnknown = '';
  for (let piece of raw.split('&')) {
    if (/^amp;(?:s|n|[cg][1-9]\d?)=/.test(piece)) {
      piece = piece.slice(4);
      htmlAmpersand = true;
    }
    const m = FIELD.exec(piece);
    const last = fields[fields.length - 1];
    if (m) fields.push({ name: m[1], value: piece.slice(m[0].length) });
    else if (last && TEXT_FIELD.test(last.name)) {
      last.value += `&${piece}`;
      ampersands.add(last.name);
    } else if (piece !== '' && unknown++ === 0) {
      firstUnknown = cutText(plainText(piece), 16);
    }
  }
  if (htmlAmpersand) repairs.push({ code: 'html_ampersand', detail: 'an "&amp;" before a field was read as "&"' });
  for (const name of ampersands) repairs.push({ code: 'raw_ampersand', detail: `an "&" inside ${name === 's' ? 'the situation' : `caption ${name.slice(1)}`} was kept as text` });
  if (unknown > 0) problems.push({ code: 'unknown_field', detail: `${unknown} part${unknown === 1 ? ' of the link is not a gallery field and was' : 's of the link are not gallery fields and were'} left out; the first starts "${firstUnknown}"` });

  const byName = new Map();
  const twice = new Set();
  for (const field of fields) {
    if (byName.has(field.name)) twice.add(`${field.name}=`);
    else byName.set(field.name, field.value);
  }
  if (twice.size > 0) problems.push({ code: 'duplicate_field', detail: `${[...twice].slice(0, 5).join(', ')}${twice.size > 5 ? ' and others are' : twice.size > 1 ? ' are' : ' is'} in the link more than once; the first of each was used` });

  const situationFull = decodeText(byName.get('s'));
  const situation = cutText(situationFull, MAX_SITUATION);
  if (Array.from(situationFull).length > MAX_SITUATION) problems.push({ code: 'long_situation', detail: `the situation is ${Array.from(situationFull).length} characters; the first ${MAX_SITUATION} are shown` });

  // Picture numbers, from the captions and the codes.
  const codes = new Map();
  const captions = new Map();
  let highest = 0;
  for (const [name, value] of byName) {
    if (name === 's' || name === 'n') continue;
    const k = Number(name.slice(1));
    (name[0] === 'g' ? codes : captions).set(k, value);
    highest = Math.max(highest, k);
  }
  const arrived = codes.size;
  if (highest > MAX_PICTURES) problems.push({ code: 'too_many_pictures', detail: `the link numbers its pictures up to ${highest}; only 1 to ${MAX_PICTURES} are drawn` });

  const pictures = [];
  for (let k = 1; k <= Math.min(highest, MAX_PICTURES); k++) pictures.push(readPicture(k, codes.get(k), captions.get(k)));
  if (pictures.length === 0) problems.push({ code: 'no_pictures', detail: 'the link carries no picture' });

  // The end marker (ENCODING.md 5.4).
  let declared = null;
  const count = byName.get('n') ?? '';
  if (/^\d{1,3}$/.test(count)) declared = Number(count);
  else if (count !== '') problems.push({ code: 'bad_count', detail: 'the count at the end of the link is not a number' });
  let marker = 'right';
  if (declared === null) {
    marker = 'missing';
    if (!cut && count === '') problems.push({ code: 'count_missing', detail: 'the link does not end with its count of pictures, so it was probably cut short: pictures may be missing and the last one may be incomplete' });
  } else if (declared !== arrived) {
    marker = 'wrong';
    problems.push({ code: 'count_mismatch', detail: `the link says it carries ${declared} picture${declared === 1 ? '' : 's'}; ${arrived} arrived` });
  }

  return { situation, pictures, declared, arrived, marker, complete: marker === 'right' && !cut, problems, repairs, length };
}

/** Read a gallery from a whole link. */
export function readGalleryLink(link) {
  const text = String(link ?? '');
  const at = text.indexOf('#');
  return readGallery(at < 0 ? '' : text.slice(at + 1));
}

/** Codes and counts only: what the page exposes to tests and what a benchmark records. No text from the link. */
export function summarize(gallery) {
  return {
    pictures: gallery.pictures.length,
    readable: gallery.pictures.filter((p) => p.status === 'ok').length,
    status: gallery.pictures.map((p) => p.status),
    shapes: gallery.pictures.map((p) => p.shapes.length),
    badShapes: gallery.pictures.map((p) => p.badShapes),
    captionLengths: gallery.pictures.map((p) => p.captionLength),
    declared: gallery.declared,
    arrived: gallery.arrived,
    marker: gallery.marker,
    complete: gallery.complete,
    problems: gallery.problems.map((p) => p.code),
    pictureProblems: gallery.pictures.map((p) => p.problems.map((x) => x.code)),
    repairs: gallery.repairs.map((r) => r.code),
    length: gallery.length,
  };
}

// ------------------------------------------------- finding the link in a paste

const TRAILING = new Set([...')]}>.,;:!?\'"`*_~']);
const FRAGMENT_RUN = /#(?:s|[cg][1-9]\d?)=[^\s<>"`]*/g;

/**
 * Find the gallery link in whatever was pasted: one link, or an assistant's whole answer. Links to this
 * origin are found by the codec's finder (ENCODING.md 5.5). If there is none, any run of text that starts
 * with "#" and a gallery field is taken, so a link written for another host still reads. An answer often
 * holds the link twice; the copy that reads best wins (whole before cut short, then the most pictures).
 * Returns null when nothing is found.
 */
export function findGalleryLink(text, origin) {
  const pasted = String(text ?? '').slice(0, MAX_PASTE);
  const found = [];
  if (origin) {
    try {
      for (const link of extractLinks(pasted, origin)) {
        const at = link.url.indexOf('#');
        if (at >= 0 && hasGalleryFields(link.url.slice(at + 1))) found.push({ link: link.url, fragment: link.url.slice(at + 1), how: 'link' });
      }
    } catch {
      // fall through to the plain search
    }
  }
  if (found.length === 0) {
    for (const m of pasted.matchAll(FRAGMENT_RUN)) {
      let end = m[0].length;
      while (end > 1 && TRAILING.has(m[0][end - 1])) end--;
      found.push({ link: null, fragment: m[0].slice(1, end), how: 'fragment' });
      if (found.length >= 16) break;
    }
  }
  if (found.length === 0) return null;
  const distinct = [...new Map(found.map((f) => [f.fragment, f])).values()].slice(0, 8);
  let best = null;
  for (const candidate of distinct) {
    const gallery = readGallery(candidate.fragment);
    const rank = (gallery.complete ? 1000 : 0) + gallery.pictures.filter((p) => p.status === 'ok').length;
    if (!best || rank > best.rank) best = { ...candidate, gallery, rank };
  }
  return { link: best.link, fragment: best.fragment, how: best.how, gallery: best.gallery, copies: found.length, distinct: distinct.length };
}

// ----------------------------------------------------------------- prompt

/** The choices of the prompt maker, cleaned: a situation, and either a number of pictures or a list of twists. */
export function promptChoices({ situation = '', count = DEFAULT_PICTURES, twists = [] } = {}) {
  const lines = (Array.isArray(twists) ? twists : String(twists ?? '').split(/\r?\n/)).map(plainText).filter(Boolean);
  const kept = lines.slice(0, MAX_PICTURES);
  const n = kept.length > 0 ? kept.length : Math.min(MAX_PICTURES, Math.max(MIN_PICTURES, Math.floor(Number(count)) || DEFAULT_PICTURES));
  return { situation: cutText(plainText(situation), MAX_SITUATION), count: n, twists: kept, twistsDropped: lines.length - kept.length };
}

/**
 * The prompt a person pastes into an assistant. With twists it asks for one picture per twist, and the twist
 * is the caption (a party round). The drawing-code rules are the ones `/draw` gives, word for word.
 */
export function galleryPrompt(base, choices = {}) {
  const { situation, count, twists } = promptChoices(choices);
  if (situation === '') return '';
  const party = twists.length > 0;
  const template = `${base}#${SITUATION_PARAM}=SITUATION${Array.from({ length: count }, (_, i) => `&${CAPTION_PARAM}${i + 1}=CAPTION&${PICTURE_PARAM}${i + 1}=PICTURE`).join('')}&${COUNT_PARAM}=${count}`;
  const ask = party
    ? `${count} player${count === 1 ? '' : 's'} each added a twist to it:
${twists.map((t, i) => `${i + 1}. ${t}`).join('\n')}

Draw one picture for each twist, in the order above: ${count} clearly different picture${count === 1 ? '' : 's'} in all. Each picture is a flat cartoon made of simple shapes, written as a drawing code. Its caption is its twist, shortened to ${MAX_CAPTION} characters if it is longer. Put all ${count} in one link.`
    : `Draw ${count} clearly different pictures of it: different moments, places or points of view, not one scene ${count} times. Each picture is a flat cartoon made of simple shapes, written as a drawing code, and has a caption of at most ${MAX_CAPTION} characters. Put all ${count} in one link.`;
  return `Here is a situation: ${situation}

${ask}

The link is: ${template}

PICTURE: a drawing code. ${drawRules(1)}
Use ${SHAPES_ASKED[0]} to ${SHAPES_ASKED[1]} shapes in each picture.

SITUATION and CAPTION: SITUATION is the situation above. ${party ? 'Each CAPTION is the twist of its picture.' : `Each CAPTION says what its picture shows, in at most ${MAX_CAPTION} characters.`} In both, write "_" for each space, and percent-encode any character other than letters, digits and . , ! ? ' - (for example & is %26, # is %23, % is %25).

The link ends with &${COUNT_PARAM}=${count}, the number of pictures. It tells the page that the whole link arrived, so do not leave it off.

Use no spaces anywhere in the link. Put it in your reply as a markdown link, as plain text (not in a code block, and without running any code or tool): [Open the pictures](THE_LINK)
Under that, write the same link once more, character for character, as plain text inside a code block, so it can be copied if the first one cannot be pressed.
Reply with those two things only.`;
}

// ---------------------------------------------------------------- pictures

/** One picture as SVG: the markup draw.js builds from parsed numbers, checked colours and escaped text. */
export function pictureSvg(picture, size = 600) {
  return toSvg(picture.shapes, size, picture.finish);
}

/** An SVG as the source of an image. In an image the SVG cannot run script or load anything. */
export function svgDataUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// What XML 1.0 does not allow in a document (the same rule as draw.js).
const NOT_XML = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;
const xml = (s) => String(s).replace(NOT_XML, '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

/** Words wrapped to lines of at most `perLine` characters; a longer word is split, and extra lines end in "...". */
function wrapText(text, perLine, maxLines) {
  const words = [];
  for (const word of String(text).split(' ')) {
    const chars = Array.from(word);
    for (let i = 0; i < chars.length; i += perLine) words.push(chars.slice(i, i + perLine).join(''));
  }
  const lines = [];
  let line = '';
  for (const word of words) {
    if (line !== '' && Array.from(line).length + 1 + Array.from(word).length > perLine) {
      lines.push(line);
      line = word;
    } else {
      line = line === '' ? word : `${line} ${word}`;
    }
  }
  if (line !== '') lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = `${Array.from(lines[maxLines - 1]).slice(0, Math.max(1, perLine - 3)).join('')}...`;
  }
  return lines;
}

/**
 * A contact sheet: the situation, then every picture with its caption, side by side (four to a row), as one
 * SVG. Captions and the situation are escaped text; a picture that could not be drawn is a grey tile.
 */
export function sheetSvg(gallery, { label = '' } = {}) {
  const TILE = 300;
  const GAP = 16;
  const PAD = 20;
  const CAPTION_H = 50;
  const n = Math.max(1, gallery.pictures.length);
  const cols = Math.min(4, n);
  const rows = Math.ceil(n / cols);
  const width = PAD * 2 + cols * TILE + (cols - 1) * GAP;
  const title = wrapText(gallery.situation || 'No situation in the link', Math.floor((width - PAD * 2) / 10), 4);
  const top = PAD + title.length * 24 + 10;
  const height = top + rows * (TILE + CAPTION_H) + (rows - 1) * GAP + 34;
  const font = 'font-family="system-ui, sans-serif"';
  const out = [`<rect width="${width}" height="${height}" fill="#faf9f6"/>`];
  title.forEach((line, i) => out.push(`<text x="${PAD}" y="${PAD + 18 + i * 24}" font-size="18" font-weight="600" fill="#1d1d1b" ${font}>${xml(line)}</text>`));
  let drawn = 0;
  gallery.pictures.forEach((picture, i) => {
    const x = PAD + (i % cols) * (TILE + GAP);
    const y = top + Math.floor(i / cols) * (TILE + CAPTION_H + GAP);
    let tile = '';
    if (picture.status === 'ok') {
      try {
        tile = pictureSvg(picture, TILE).replace('<svg ', `<svg x="${x}" y="${y}" `);
        drawn++;
      } catch {
        tile = '';
      }
    }
    if (tile === '') tile = `<rect x="${x}" y="${y}" width="${TILE}" height="${TILE}" fill="#eceae4"/><text x="${x + TILE / 2}" y="${y + TILE / 2}" text-anchor="middle" font-size="14" fill="#6b6a66" ${font}>Picture ${picture.k}: not drawn</text>`;
    const caption = wrapText(picture.caption || `Picture ${picture.k}`, 40, 2).map((line, j) => `<text x="0" y="${18 + j * 18}" font-size="14" fill="#1d1d1b" ${font}>${xml(line)}</text>`).join('');
    out.push(tile, `<svg x="${x}" y="${y + TILE}" width="${TILE}" height="${CAPTION_H}">${caption}</svg>`);
  });
  const marker = gallery.marker === 'right' ? `count marker n=${gallery.declared} matches` : gallery.marker === 'wrong' ? `count marker says ${gallery.declared}, ${gallery.arrived} arrived` : 'no count marker';
  const foot = `${label ? `${label}: ` : ''}${drawn} of ${gallery.pictures.length} drawn, ${marker}. Flat cartoon drawings made of shapes, not photos.`;
  out.push(`<svg x="${PAD}" y="${height - 28}" width="${width - PAD * 2}" height="20"><text x="0" y="14" font-size="12" fill="#6b6a66" ${font}>${xml(foot)}</text></svg>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${out.join('')}</svg>`;
}

// --------------------------------------------------------------- rendering

/** An element holding text. The text goes in as a text node, whatever it says. */
function el(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function verdict(gallery, drawn) {
  const of = `${drawn} of ${gallery.pictures.length} picture${gallery.pictures.length === 1 ? '' : 's'} drawn.`;
  if (gallery.marker === 'right') return `${of} The link ends with its count (n=${gallery.declared}) and that many arrived${gallery.complete ? '' : ', but the link was too long to read to its end'}.`;
  if (gallery.marker === 'wrong') return `${of} The link says it carries ${gallery.declared} and ${gallery.arrived} arrived.`;
  return `${of} The link does not end with its count of pictures, so it was probably cut short.`;
}

function notes(doc, items) {
  const ul = el(doc, 'ul', 'notes');
  for (const item of items) ul.append(el(doc, 'li', '', item));
  return ul;
}

/**
 * Draw a gallery into `mount`, replacing what was there. Returns the summary (codes and counts only) with the
 * number of pictures that were drawn.
 */
export function render(doc, mount, gallery) {
  let drawn = 0;
  const shots = el(doc, 'div', 'shots');
  for (const picture of gallery.pictures) {
    const figure = el(doc, 'figure');
    let shown = false;
    if (picture.status === 'ok') {
      // One picture that fails to draw is lost; the page is not.
      try {
        const img = doc.createElement('img');
        img.alt = picture.caption || `Picture ${picture.k}`;
        img.width = 600;
        img.height = 600;
        img.src = svgDataUrl(pictureSvg(picture, 600));
        figure.append(img);
        shown = true;
        drawn++;
      } catch {
        shown = false;
      }
    }
    if (!shown) figure.append(el(doc, 'div', 'hole', picture.status === 'missing' ? `Picture ${picture.k} is not in the link` : `Picture ${picture.k} could not be drawn`));
    figure.append(el(doc, 'figcaption', '', picture.caption || `Picture ${picture.k}`));
    figure.append(el(doc, 'p', 'muted meta', `Picture ${picture.k}, ${picture.shapes.length} shape${picture.shapes.length === 1 ? '' : 's'}`));
    if (picture.problems.length > 0) figure.append(notes(doc, picture.problems.map((p) => `${p.code}: ${p.detail}`)));
    shots.append(figure);
  }
  const stats = el(doc, 'dl', 'stats');
  const inPictures = gallery.pictures.reduce((sum, p) => sum + p.problems.length, 0);
  const facts = [
    ['Pictures drawn', `${drawn} of ${gallery.pictures.length}`],
    ['Count marker', gallery.marker === 'right' ? `n=${gallery.declared}, matches the pictures that arrived` : gallery.marker === 'wrong' ? `n=${gallery.declared}, but ${gallery.arrived} arrived` : 'missing'],
    ['Shapes in each picture', gallery.pictures.map((p) => p.shapes.length).join(', ') || 'none'],
    ['Problems with the link', gallery.problems.length ? gallery.problems.map((p) => `${p.code}: ${p.detail}`).join('; ') : 'none'],
    ['Problems in pictures', inPictures === 0 ? 'none' : `${inPictures}, listed under each picture`],
    ['Repairs', gallery.repairs.length ? gallery.repairs.map((r) => `${r.code}: ${r.detail}`).join('; ') : 'none'],
    ['Link data', `${gallery.length.toLocaleString('en-US')} characters after the "#"`],
  ];
  for (const [name, value] of facts) stats.append(el(doc, 'dt', '', name), el(doc, 'dd', '', value));
  mount.replaceChildren(
    el(doc, 'p', 'situation', gallery.situation || 'The link names no situation.'),
    el(doc, 'p', 'muted', verdict(gallery, drawn)),
    shots,
    stats,
  );
  return { ...summarize(gallery), drawn };
}

// ------------------------------------------------------------------- page

/** Wire the page up. Runs only in a browser; the functions above are also run by the tests. */
function start(doc, loc) {
  const $ = (id) => doc.getElementById(id);
  const base = `${loc.origin}/gallery`;
  let current = null;

  const choices = () => ({ situation: $('situation').value, count: $('count').value, twists: $('twists').value });
  const showPrompt = () => {
    const chosen = promptChoices(choices());
    const prompt = galleryPrompt(base, chosen);
    $('prompt').value = prompt || 'Type a situation above.';
    $('count').disabled = chosen.twists.length > 0;
    const twistNote = chosen.twists.length > 0 ? `, one picture for each of ${chosen.twists.length} twist${chosen.twists.length === 1 ? '' : 's'}${chosen.twistsDropped > 0 ? ` (the first ${MAX_PICTURES}; ${chosen.twistsDropped} left out)` : ''}` : '';
    $('promptLen').textContent = prompt ? `${prompt.length.toLocaleString('en-US')} characters${twistNote}` : '';
  };
  const show = () => {
    const fragment = loc.hash.slice(1);
    const has = hasGalleryFields(fragment);
    $('result').hidden = !has;
    $('howto').hidden = has;
    current = has ? readGallery(fragment) : null;
    globalThis.__gallery = has ? { ...render(doc, $('out'), current), urlLength: loc.href.length } : null;
  };

  for (const id of ['situation', 'count', 'twists']) $(id).addEventListener('input', showPrompt);
  $('f').addEventListener('submit', (event) => event.preventDefault());
  $('copy').addEventListener('click', async () => {
    await navigator.clipboard.writeText($('prompt').value);
    $('copy').textContent = 'Copied';
    setTimeout(() => {
      $('copy').textContent = 'Copy prompt';
    }, 1500);
  });
  $('show').addEventListener('click', () => {
    const found = findGalleryLink($('answer').value, loc.origin);
    if (!found) {
      $('pasteNote').textContent = $('answer').value.trim() === '' ? 'Paste the answer first.' : 'No gallery link was found in that text. Paste the whole answer, with the link in it.';
      return;
    }
    $('pasteNote').textContent = '';
    // The address now holds the link, so it can be copied or reloaded; the hashchange listener draws it.
    loc.hash = found.fragment;
  });
  $('png').addEventListener('click', () => {
    if (!current) return;
    const svg = sheetSvg(current);
    const size = /width="(\d+)" height="(\d+)"/.exec(svg);
    const img = new Image();
    img.addEventListener('load', () => {
      const canvas = doc.createElement('canvas');
      canvas.width = Number(size[1]) * 2;
      canvas.height = Number(size[2]) * 2;
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const a = doc.createElement('a');
      a.download = 'gallery.png';
      a.href = canvas.toDataURL('image/png');
      a.click();
    });
    img.src = svgDataUrl(svg);
  });

  // Samples: hand-written galleries to look at without an assistant.
  for (const sample of SAMPLES) {
    const a = el(doc, 'a', '', sample.label);
    a.href = buildGalleryLink('/gallery', sample);
    $('samples').append(a, ' ');
  }

  globalThis.addEventListener('hashchange', show);
  showPrompt();
  show();
}

if (typeof document !== 'undefined' && typeof location !== 'undefined') start(document, location);
