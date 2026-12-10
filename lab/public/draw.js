// Draw-by-link experiment: a drawing code an assistant writes into a link fragment (#g=...), decoded here into
// SVG. Every character it uses is safe in a URL fragment and inside a markdown link, so nothing is
// percent-encoded.
//
// Canvas: 100 x 100, origin top left, numbers 0-100 with up to 2 decimals (negative allowed). Shapes are
// separated by ";" and drawn in order, back to front. A shape is a letter, a colour (3 or 6 hex digits), then
// optional "/1"-"/9" opacity and "~1"-"~9" blur, then numbers separated by ",".
//   Flat shapes (level 1)
//     b<rgb>                            background
//     r<rgb>,x,y,w,h                    rectangle
//     c<rgb>,cx,cy,r                    circle
//     e<rgb>,cx,cy,rx,ry[,angle]        ellipse, optionally rotated
//     p<rgb>,x1,y1,x2,y2,...            polygon (3+ points)
//     l<rgb>,w,x1,y1,x2,y2,...          straight line through the points, width w
//     t<rgb>,x,y,size,Words_like_this   text, "_" for a space
//   Soft shapes (level 2)
//     k<rgb>,x1,y1,x2,y2,...            smooth closed blob through the points (3+ points)
//     u<rgb>,w,x1,y1,x2,y2,...          smooth curved stroke through the points
//     s<rgb>,cx,cy,rx,ry[,angle]        soft splat: an ellipse that fades to clear at its edge
//     v<rgb>,<rgb2>,angle               gradient over the whole canvas, angle in degrees (90 = top to bottom)
//     j<rgb>,<rgb2>,x,y,w,h,angle       gradient rectangle
//   Underpainting and finish (level 3)
//     m,W,H,PALETTE,DATA                a W x H grid of colour cells (W, H up to 128). PALETTE is colours
//                                       joined by "." (up to 62); DATA is W*H characters, row by row, each
//                                       0-9, a-z, A-Z picking a palette colour. Add ~1-~9 for a soft blur: m~4,...
//     z,b,n | z,g,n | z,v,n             finish for the whole picture: b blur, g film grain, v vignette (n 1-9)
// Anything else is reported, not drawn. Nothing from the code reaches the SVG except parsed numbers, checked
// colours and escaped text.

export const DRAW_PARAM = 'g';
export const MAX_SHAPES = 2000;
export const MAX_CELLS = 16384;

const ARGS = { b: [0, 0], r: [4, 4], c: [3, 3], e: [4, 5], s: [4, 5] };
const NUM = /^-?\d{1,3}(\.\d{1,2})?$/;
const HEX = /^([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/;
const SHAPE = /^([brcepltkusvj])([0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?:\/([1-9]))?(?:~([1-9]))?(?:,(.*))?$/;
const GRID = /^m(?:~([1-9]))?,(\d{1,3}),(\d{1,3}),([0-9a-fA-F.]+),([0-9a-zA-Z]+)$/;
const FINISH = /^z,([bgv]),([1-9])$/;
const IDX = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

const hex = (h) => `#${h.toLowerCase()}`;

// What XML 1.0 does not allow in a document: control characters other than tab and the line breaks,
// U+FFFE, U+FFFF and half of a surrogate pair. One of them in a text shape made the SVG unreadable as
// a file, so the PNG export failed.
const NOT_XML = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;
/** The words of a text shape: nothing XML forbids, at most 80 characters, and never cut through a surrogate pair. */
const words = (s) => {
  const t = s.replace(NOT_XML, '').slice(0, 80);
  return /[\uD800-\uDBFF]$/.test(t) ? t.slice(0, -1) : t;
};

/** Parse a drawing code into shapes, finishes and problems. Never throws. */
export function parseDrawing(code) {
  const shapes = [];
  const finish = {};
  const problems = [];
  let cells = 0;
  const parts = String(code).split(';').map((s) => s.trim()).filter(Boolean);
  if (parts.length > MAX_SHAPES) problems.push(`too many shapes (${parts.length}); drew the first ${MAX_SHAPES}`);
  parts.slice(0, MAX_SHAPES).forEach((part, i) => {
    const bad = (why) => problems.push(`shape ${i + 1}: ${why}`);
    const f = FINISH.exec(part);
    if (f) { finish[f[1]] = Number(f[2]); return; }
    const g = GRID.exec(part);
    if (g) {
      const [, blur, ws, hs, pal, data] = g;
      const w = Number(ws); const h = Number(hs);
      const palette = pal.split('.');
      if (w < 1 || h < 1 || w > 128 || h > 128) return bad('a grid is 1 to 128 cells each way');
      if (cells + w * h > MAX_CELLS) return bad(`more than ${MAX_CELLS} grid cells in one picture`);
      if (!palette.length || palette.length > 62 || !palette.every((c) => HEX.test(c))) return bad('a grid palette is 1 to 62 colours of 3 or 6 hex digits');
      if (data.length !== w * h) return bad(`a ${w} x ${h} grid needs ${w * h} cells, got ${data.length}`);
      const idx = [...data].map((ch) => IDX.indexOf(ch));
      if (idx.some((k) => k < 0 || k >= palette.length)) return bad('a grid cell names a colour the palette does not have');
      cells += w * h;
      return shapes.push({ kind: 'm', w, h, palette: palette.map(hex), idx, blur: blur ? Number(blur) : 0, opacity: 1 });
    }
    const m = SHAPE.exec(part);
    if (!m) return bad(`cannot read "${part.slice(0, 24)}"`);
    const [, kind, rgb, op, bl, rest = ''] = m;
    const base = { kind, color: hex(rgb), opacity: op ? Number(op) / 10 : 1, blur: bl ? Number(bl) : 0 };
    const raw = rest === '' ? [] : rest.split(',');
    if (kind === 't') {
      const nums = raw.slice(0, 3);
      const text = words(raw.slice(3).join(',').replaceAll('_', ' '));
      if (nums.length < 3 || !nums.every((n) => NUM.test(n)) || !text) return bad('text needs x,y,size,words');
      return shapes.push({ ...base, nums: nums.map(Number), text });
    }
    if (kind === 'v' || kind === 'j') {
      const [c2, ...ns] = raw;
      if (!c2 || !HEX.test(c2)) return bad('a gradient needs a second colour');
      if (!ns.every((n) => NUM.test(n)) || ns.length !== (kind === 'v' ? 1 : 5)) return bad(kind === 'v' ? 'a gradient needs colour,colour,angle' : 'a gradient box needs colour,colour,x,y,w,h,angle');
      return shapes.push({ ...base, color2: hex(c2), nums: ns.map(Number) });
    }
    if (!raw.every((n) => NUM.test(n))) return bad('a number is not a number');
    const nums = raw.map(Number);
    if (kind in ARGS && (nums.length < ARGS[kind][0] || nums.length > ARGS[kind][1])) return bad(`"${kind}" needs ${ARGS[kind].join(' or ')} numbers, got ${nums.length}`);
    if ((kind === 'p' || kind === 'k') && (nums.length < 6 || nums.length % 2)) return bad('needs 3 or more x,y pairs');
    if ((kind === 'l' || kind === 'u') && (nums.length < 5 || (nums.length - 1) % 2)) return bad('needs a width and 2 or more x,y pairs');
    shapes.push({ ...base, nums });
  });
  return { shapes, finish, problems, cells };
}

const pts = (a) => a.reduce((s, v, k) => s + (k % 2 ? `,${v}` : `${k ? ' ' : ''}${v}`), '');
const r2 = (n) => Math.round(n * 100) / 100;

// Catmull-Rom through the points, as cubic Bezier path data.
function smooth(a, closed) {
  const p = [];
  for (let k = 0; k < a.length; k += 2) p.push([a[k], a[k + 1]]);
  const n = p.length;
  const at = (k) => (closed ? p[(k + n) % n] : p[Math.max(0, Math.min(n - 1, k))]);
  let d = `M${p[0][0]},${p[0][1]}`;
  const segs = closed ? n : n - 1;
  for (let k = 0; k < segs; k++) {
    const [p0, p1, p2, p3] = [at(k - 1), at(k), at(k + 1), at(k + 2)];
    d += `C${r2(p1[0] + (p2[0] - p0[0]) / 6)},${r2(p1[1] + (p2[1] - p0[1]) / 6)} ${r2(p2[0] - (p3[0] - p1[0]) / 6)},${r2(p2[1] - (p3[1] - p1[1]) / 6)} ${p2[0]},${p2[1]}`;
  }
  return closed ? `${d}Z` : d;
}

function gradientVector(angle) {
  const a = (angle * Math.PI) / 180;
  const x = Math.cos(a) / 2; const y = Math.sin(a) / 2;
  return `x1="${r2(0.5 - x)}" y1="${r2(0.5 - y)}" x2="${r2(0.5 + x)}" y2="${r2(0.5 + y)}"`;
}

/** SVG markup for a parsed drawing. Text is escaped; nothing from the code reaches markup unescaped. */
export function toSvg(shapes, size = 600, finish = {}) {
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const defs = new Set();
  const blurs = new Set();
  let gid = 0;
  // Ids are unique per picture: inline SVGs share one id space, so two pictures on a page would borrow each other's filters.
  const P = `d${Math.random().toString(36).slice(2, 8)}`;
  const body = shapes.map((sh) => {
    const { kind, color, opacity, nums, text, blur } = sh;
    const o = opacity < 1 ? ` opacity="${opacity}"` : '';
    if (blur && kind !== 'm') blurs.add(blur);
    const fl = blur && kind !== 'm' ? ` filter="url(#${P}b${blur})"` : '';
    const rot = (cx, cy, ang) => (ang ? ` transform="rotate(${ang} ${cx} ${cy})"` : '');
    switch (kind) {
      case 'b': return `<rect width="100" height="100" fill="${color}"${o}${fl}/>`;
      case 'r': return `<rect x="${nums[0]}" y="${nums[1]}" width="${nums[2]}" height="${nums[3]}" fill="${color}"${o}${fl}/>`;
      case 'c': return `<circle cx="${nums[0]}" cy="${nums[1]}" r="${nums[2]}" fill="${color}"${o}${fl}/>`;
      case 'e': return `<ellipse cx="${nums[0]}" cy="${nums[1]}" rx="${nums[2]}" ry="${nums[3]}"${rot(nums[0], nums[1], nums[4])} fill="${color}"${o}${fl}/>`;
      case 'p': return `<polygon points="${pts(nums)}" fill="${color}"${o}${fl}/>`;
      case 'l': return `<polyline points="${pts(nums.slice(1))}" fill="none" stroke="${color}" stroke-width="${nums[0]}" stroke-linecap="round" stroke-linejoin="round"${o}${fl}/>`;
      case 'k': return `<path d="${smooth(nums, true)}" fill="${color}"${o}${fl}/>`;
      case 'u': return `<path d="${smooth(nums.slice(1), false)}" fill="none" stroke="${color}" stroke-width="${nums[0]}" stroke-linecap="round"${o}${fl}/>`;
      case 's': {
        const id = `${P}s${gid++}`;
        defs.add(`<radialGradient id="${id}"><stop offset="0" stop-color="${color}"/><stop offset="0.45" stop-color="${color}" stop-opacity="0.75"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`);
        return `<ellipse cx="${nums[0]}" cy="${nums[1]}" rx="${nums[2]}" ry="${nums[3]}"${rot(nums[0], nums[1], nums[4])} fill="url(#${id})"${o}${fl}/>`;
      }
      case 'v': case 'j': {
        const id = `${P}v${gid++}`;
        const ang = nums[nums.length - 1];
        defs.add(`<linearGradient id="${id}" ${gradientVector(ang)}><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="${sh.color2}"/></linearGradient>`);
        return kind === 'v'
          ? `<rect width="100" height="100" fill="url(#${id})"${o}${fl}/>`
          : `<rect x="${nums[0]}" y="${nums[1]}" width="${nums[2]}" height="${nums[3]}" fill="url(#${id})"${o}${fl}/>`;
      }
      case 'm': {
        const cw = 100 / sh.w; const ch = 100 / sh.h;
        const rects = [];
        for (let y = 0; y < sh.h; y++) {
          let x = 0;
          while (x < sh.w) {
            const k = sh.idx[y * sh.w + x];
            let run = 1;
            while (x + run < sh.w && sh.idx[y * sh.w + x + run] === k) run++;
            rects.push(`<rect x="${r2(x * cw)}" y="${r2(y * ch)}" width="${r2(run * cw + 0.05)}" height="${r2(ch + 0.05)}" fill="${sh.palette[k]}"/>`);
            x += run;
          }
        }
        if (!sh.blur) return `<g>${rects.join('')}</g>`;
        // Grid blur scales with cell size and repeats edge pixels, so cells melt into each other without dark borders.
        const id = `${P}m${gid++}`;
        defs.add(`<filter id="${id}" x="0" y="0" width="100%" height="100%" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="${r2(sh.blur * 0.12 * Math.max(cw, ch))}" edgeMode="duplicate"/></filter>`);
        return `<g filter="url(#${id})">${rects.join('')}</g>`;
      }
      case 't': return `<text x="${nums[0]}" y="${nums[1]}" font-size="${nums[2]}" fill="${color}" font-family="system-ui, sans-serif"${o}${fl}>${esc(text)}</text>`;
      default: return '';
    }
  }).join('');
  for (const b of blurs) defs.add(`<filter id="${P}b${b}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${r2(b * 0.4)}"/></filter>`);
  let scene = body;
  if (finish.b) {
    defs.add(`<filter id="${P}fb" x="0" y="0" width="100%" height="100%"><feGaussianBlur stdDeviation="${r2(finish.b * 0.15)}" edgeMode="duplicate"/></filter>`);
    scene = `<g filter="url(#${P}fb)">${scene}</g>`;
  }
  if (finish.v) {
    defs.add(`<radialGradient id="${P}fv"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="1"/></radialGradient>`);
    scene += `<rect width="100" height="100" fill="url(#${P}fv)" opacity="${r2(finish.v * 0.08)}"/>`;
  }
  if (finish.g) {
    defs.add(`<filter id="${P}fg" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="2.2" numOctaves="2" seed="7"/><feColorMatrix type="saturate" values="0"/></filter>`);
    scene += `<rect width="100" height="100" filter="url(#${P}fg)" opacity="${r2(finish.g * 0.035)}" style="mix-blend-mode:overlay"/>`;
  }
  const d = defs.size ? `<defs>${[...defs].join('')}</defs>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}"><clipPath id="${P}cv"><rect width="100" height="100"/></clipPath>${d}<g clip-path="url(#${P}cv)">${scene}</g></svg>`;
}

/**
 * The drawing-code rules on their own, as an assistant is given them: the canvas, the shapes of a level and
 * the characters allowed. Every prompt that asks for a drawing code uses this text, so there is one dialect.
 */
export function drawRules(level = 1) {
  const l2 = level >= 2 ? `
Soft shapes, for depth and light:
- k<rgb>,x1,y1,x2,y2,x3,y3,... smooth closed blob through the points
- u<rgb>,width,x1,y1,x2,y2,... smooth curved stroke through the points
- s<rgb>,cx,cy,rx,ry,angle soft splat: an ellipse that fades to clear at its edge. Layer many small splats for skin, clouds, foliage, light and shadow
- v<rgb>,<rgb2>,angle gradient over the whole canvas (90 is top to bottom)
- j<rgb>,<rgb2>,x,y,width,height,angle gradient rectangle
Colours may be 6 hex digits for exact shades. Add ~1 to ~9 after a colour to blur that one shape (s8a6/5~3).` : '';
  const l3 = level >= 3 ? `
Underpainting and finish, for a photographic look:
- m~4,W,H,PALETTE,DATA a W x H grid of colour cells under everything (W and H up to 64). PALETTE is up to 62 colours joined by "." (fff.a86.334). DATA is W*H characters, row by row from the top, each 0-9, a-z or A-Z picking a palette colour by position (0 is the first). ~4 softens it into a blurred photo base
- z,b,2 blur the whole picture slightly; z,g,3 film grain; z,v,4 vignette (strength 1-9)
Build it like a painter: underpainting grid first, then large soft splats for light, then sharper shapes only where the eye looks, then the finish.` : '';
  return `The canvas is 100 by 100, with 0,0 at the top left. Numbers may have up to 2 decimals. Write shapes in order, back to front, separated by ";". Each shape is a letter, a hex colour, then numbers separated by commas:
- b<rgb> background colour
- r<rgb>,x,y,width,height rectangle
- c<rgb>,cx,cy,r circle
- e<rgb>,cx,cy,rx,ry,angle ellipse (angle optional)
- p<rgb>,x1,y1,x2,y2,x3,y3,... filled polygon
- l<rgb>,width,x1,y1,x2,y2,... line through the points
- t<rgb>,x,y,size,Words_with_underscores text
Add /1 to /9 after a colour for transparency (f80/5 is half see-through).${l2}${l3}
Use only letters, digits, commas, semicolons, "/", "~", "_", "." and "-". No spaces.`;
}

/** The rules a site puts in its prompt. level 1 = flat shapes; 2 adds soft shapes; 3 adds underpainting and finish. */
export function drawInstructions(base, subject, level = 1) {
  const count = level >= 3 ? '150 to 400 shapes plus the grid' : level >= 2 ? '80 to 250 shapes' : '20 to 60 shapes';
  return `Draw ${subject} as a picture, using this drawing code, and put the code in one link.${level >= 2 ? ' Make it as lifelike as you can.' : ''}

${drawRules(level)}

Write the link as: ${base}#g=THE_CODE
Put it in your reply as a markdown link, as plain text (not in a code block, and without running any code or tool): [Open the picture](THE_LINK)
Keep the whole link under 15,000 characters.

Make it a real picture with ${count}. Reply with the link only.`;
}
