// Research helper for the image-codec benchmark (research/MEDIA.md, A1).
// - score(code, img): render a drawing code and compare it with a reference image (PSNR, SSIM).
// - fitGrid(img, w, h, blur): the format's ceiling for the underpainting grid, fitted by k-means. This is a
//   program writing the code, not a model; it answers "can this encoding carry the picture at all?".
import { parseDrawing, toSvg } from './draw.js';

const IDX = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const SIDE = 128;

export function loadImage(src) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => res(im);
    im.onerror = () => rej(new Error(`could not load ${src}`));
    im.src = src;
  });
}

/** Pixels of an image drawn into a w x h square, centre-cropped. */
export function pixels(img, w = SIDE, h = SIDE) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const s = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const sx = ((img.naturalWidth || img.width) - s) / 2;
  const sy = ((img.naturalHeight || img.height) - s) / 2;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, sx, sy, s, s, 0, 0, w, h);
  return g.getImageData(0, 0, w, h).data;
}

export async function renderCode(code, side = SIDE) {
  const p = parseDrawing(code);
  const svg = toSvg(p.shapes, side, p.finish);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const im = await loadImage(url);
    return { data: pixels(im, side, side), problems: p.problems };
  } finally { URL.revokeObjectURL(url); }
}

const luma = (d) => { const y = new Float64Array(d.length / 4); for (let i = 0; i < y.length; i++) y[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; return y; };

export function psnr(a, b) {
  let se = 0; let n = 0;
  for (let i = 0; i < a.length; i += 4) for (let k = 0; k < 3; k++) { const e = a[i + k] - b[i + k]; se += e * e; n++; }
  return 10 * Math.log10((255 * 255) / (se / n));
}

/** Mean SSIM over 8 x 8 windows on luma (Wang et al. 2004 constants). 1 is identical. */
export function ssim(a, b, side = SIDE) {
  const x = luma(a); const y = luma(b);
  const C1 = (0.01 * 255) ** 2; const C2 = (0.03 * 255) ** 2;
  let total = 0; let count = 0;
  for (let by = 0; by + 8 <= side; by += 4) for (let bx = 0; bx + 8 <= side; bx += 4) {
    let mx = 0; let my = 0;
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const k = (by + j) * side + bx + i; mx += x[k]; my += y[k]; }
    mx /= 64; my /= 64;
    let vx = 0; let vy = 0; let cv = 0;
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const k = (by + j) * side + bx + i; vx += (x[k] - mx) ** 2; vy += (y[k] - my) ** 2; cv += (x[k] - mx) * (y[k] - my); }
    vx /= 63; vy /= 63; cv /= 63;
    total += ((2 * mx * my + C1) * (2 * cv + C2)) / ((mx * mx + my * my + C1) * (vx + vy + C2));
    count++;
  }
  return total / count;
}

export async function score(code, img) {
  const ref = pixels(img);
  const { data, problems } = await renderCode(code);
  return { psnr: Math.round(psnr(ref, data) * 100) / 100, ssim: Math.round(ssim(ref, data) * 1000) / 1000, problems: problems.length };
}

const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

/** k-means palette (up to 62) and a W x H grid code for an image. */
export function fitGrid(img, w, h, blur = 0, k = 62, iters = 12) {
  const d = pixels(img, w, h);
  const n = w * h;
  const px = [];
  for (let i = 0; i < n; i++) px.push([d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]);
  k = Math.min(k, n);
  let cent = Array.from({ length: k }, (_, j) => px[Math.floor((j + 0.5) * n / k)].slice());
  const lab = new Int32Array(n);
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < n; i++) {
      let best = 0; let bd = Infinity;
      for (let j = 0; j < k; j++) { const c = cent[j]; const e = (px[i][0] - c[0]) ** 2 + (px[i][1] - c[1]) ** 2 + (px[i][2] - c[2]) ** 2; if (e < bd) { bd = e; best = j; } }
      lab[i] = best;
    }
    const sum = Array.from({ length: k }, () => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) { const s = sum[lab[i]]; s[0] += px[i][0]; s[1] += px[i][1]; s[2] += px[i][2]; s[3]++; }
    cent = sum.map((s, j) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : cent[j]));
  }
  const palette = cent.map((c) => c.map(hex2).join('')).join('.');
  const data = Array.from(lab, (j) => IDX[j]).join('');
  return `m${blur ? `~${blur}` : ''},${w},${h},${palette},${data}`;
}
