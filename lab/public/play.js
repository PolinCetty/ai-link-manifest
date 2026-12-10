// Sound-by-link experiment: a short music code an assistant writes into a link
// fragment (#m=...), turned into audio here with the Web Audio API. Like the
// drawing code, every character is safe in a fragment and inside a markdown link.
//
// The code is parts separated by ";".
//   First part, digits only: tempo in beats per minute (40-240). Default 110.
//   Every other part is one track: an instrument letter, a volume 1-9, ":" then notes separated by ",".
//     Instruments: s sine, t triangle, q square, w saw (sawtooth), d drums.
//     A note is a pitch, then "-" and its length in beats (default 1). 0.25 to 16.
//       Pitch: letter a-g, optional "s" for sharp, octave 1-7: c4, fs3, as5. "r" is a rest.
//       Chord: pitches joined by "_": c4_e4_g4-2
//       Drums use k (kick), n (snare), h (hi-hat), r (rest): k-1,h-0.5,h-0.5,n-1
// Example: 120;t6:c4-1,e4-1,g4-2;s3:c3_g3-4;d5:k-1,h-1,n-1,h-1
// Anything that cannot be read is reported, not played.

export const MUSIC_PARAM = 'm';
export const MAX_SECONDS = 60;
export const MAX_NOTES = 2000;
export const MAX_CHORD = 8;

const SEMI = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const PITCH = /^([a-g])(s?)([1-7])$/;
const LEN = /^\d{1,2}(\.\d{1,2})?$/;
const WAVES = { s: 'sine', t: 'triangle', q: 'square', w: 'sawtooth', d: 'drums' };

const freq = (letter, sharp, octave) => 440 * 2 ** ((12 * (octave + 1) + SEMI[letter] + (sharp ? 1 : 0) - 69) / 12);

/** Parse a music code into tracks plus a list of problems. Never throws. */
export function parseMusic(code) {
  const problems = [];
  const parts = String(code).split(';').map((s) => s.trim()).filter(Boolean);
  let bpm = 110;
  if (parts[0] && /^\d{2,3}$/.test(parts[0])) {
    bpm = Math.min(240, Math.max(40, Number(parts.shift())));
  }
  const tracks = [];
  let count = 0;
  parts.forEach((part, ti) => {
    const m = /^([stqwd])([1-9]):(.*)$/.exec(part);
    if (!m) return problems.push(`track ${ti + 1}: cannot read "${part.slice(0, 20)}"`);
    const [, inst, vol, body] = m;
    const notes = [];
    let beat = 0;
    body.split(',').filter(Boolean).forEach((tok, ni) => {
      if (count >= MAX_NOTES) return;
      const [p, l = '1', extra] = tok.split('-');
      if (extra !== undefined || !LEN.test(l) || Number(l) < 0.25 || Number(l) > 16) {
        return problems.push(`track ${ti + 1} note ${ni + 1}: bad length in "${tok.slice(0, 16)}"`);
      }
      const beats = Number(l);
      if (p === 'r') { beat += beats; return; }
      const pitches = [];
      const chord = p.split('_');
      // Each pitch is a voice (an oscillator), so a chord counts as its size, and a chord holds at most 8:
      // one note of 100,000 pitches used to count as one note and froze the tab.
      if (chord.length > MAX_CHORD) return problems.push(`track ${ti + 1} note ${ni + 1}: more than ${MAX_CHORD} pitches in a chord`);
      if (count + chord.length > MAX_NOTES) { count = MAX_NOTES; return; }
      for (const one of chord) {
        if (inst === 'd') {
          if (!/^[knh]$/.test(one)) return problems.push(`track ${ti + 1} note ${ni + 1}: drums take k, n, h or r`);
          pitches.push(one);
        } else {
          const q = PITCH.exec(one);
          if (!q) return problems.push(`track ${ti + 1} note ${ni + 1}: cannot read pitch "${one.slice(0, 8)}"`);
          pitches.push(freq(q[1], q[2], Number(q[3])));
        }
      }
      notes.push({ beat, beats, pitches });
      count += pitches.length;
      beat += beats;
    });
    tracks.push({ wave: WAVES[inst], volume: Number(vol) / 9, notes, beats: beat });
  });
  if (count >= MAX_NOTES) problems.push(`more than ${MAX_NOTES} notes; played the first ${MAX_NOTES}`);
  // A loop, not Math.max(0, ...list): spreading about 130,000 tracks into one call overflowed the stack.
  let beats = 0;
  for (const t of tracks) if (t.beats > beats) beats = t.beats;
  let seconds = (beats * 60) / bpm;
  if (seconds > MAX_SECONDS) { problems.push(`longer than ${MAX_SECONDS} s; cut to ${MAX_SECONDS} s`); seconds = MAX_SECONDS; }
  return { bpm, tracks, notes: count, seconds, problems };
}

/** Render parsed music to an AudioBuffer (offline, so it is exact and can be saved). */
export async function renderMusic({ bpm, tracks, seconds }, rate = 44100) {
  const ctx = new OfflineAudioContext(1, Math.max(1, Math.ceil((seconds + 0.5) * rate)), rate);
  const master = ctx.createGain();
  master.gain.value = 0.35;
  master.connect(ctx.destination);
  const spb = 60 / bpm;
  let noise;
  for (const track of tracks) {
    for (const n of track.notes) {
      const t0 = n.beat * spb;
      if (t0 >= seconds) continue;
      const dur = Math.min(n.beats * spb, seconds - t0);
      for (const p of n.pitches) {
        const g = ctx.createGain();
        g.connect(master);
        if (track.wave === 'drums') {
          if (p === 'k') {
            const o = ctx.createOscillator();
            o.frequency.setValueAtTime(140, t0);
            o.frequency.exponentialRampToValueAtTime(40, t0 + 0.15);
            g.gain.setValueAtTime(track.volume, t0);
            g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.25);
            o.connect(g); o.start(t0); o.stop(t0 + 0.3);
          } else {
            if (!noise) {
              noise = ctx.createBuffer(1, rate, rate);
              const d = noise.getChannelData(0);
              for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
            }
            const s = ctx.createBufferSource();
            s.buffer = noise;
            const f = ctx.createBiquadFilter();
            f.type = p === 'h' ? 'highpass' : 'bandpass';
            f.frequency.value = p === 'h' ? 7000 : 1800;
            const len = p === 'h' ? 0.05 : 0.15;
            g.gain.setValueAtTime(track.volume * (p === 'h' ? 0.5 : 0.8), t0);
            g.gain.exponentialRampToValueAtTime(0.001, t0 + len);
            s.connect(f); f.connect(g); s.start(t0); s.stop(t0 + len + 0.02);
          }
          continue;
        }
        const o = ctx.createOscillator();
        o.type = track.wave;
        o.frequency.value = p;
        const peak = track.volume / Math.max(1, n.pitches.length) * (track.wave === 'square' || track.wave === 'sawtooth' ? 0.4 : 1);
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(peak, t0 + 0.01);
        g.gain.setValueAtTime(peak, t0 + Math.max(0.01, dur - 0.05));
        g.gain.linearRampToValueAtTime(0, t0 + dur);
        o.connect(g); o.start(t0); o.stop(t0 + dur + 0.01);
      }
    }
  }
  return ctx.startRendering();
}

/** A 16-bit mono WAV file from an AudioBuffer. */
export function toWav(buffer) {
  const data = buffer.getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + data.length * 2));
  const str = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); out.setUint32(4, 36 + data.length * 2, true); str(8, 'WAVEfmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, buffer.sampleRate, true); out.setUint32(28, buffer.sampleRate * 2, true);
  out.setUint16(32, 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, data.length * 2, true);
  for (let i = 0; i < data.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[i])) * 0x7fff, true);
  return new Blob([out.buffer], { type: 'audio/wav' });
}

/** A piano-roll picture of the parsed music, as SVG built only from numbers. */
export function rollSvg({ bpm, tracks, seconds }) {
  const colors = { sine: '#3b6fd8', triangle: '#2f9e6b', square: '#d8873b', sawtooth: '#b04ad8', drums: '#666' };
  const spb = 60 / bpm;
  const w = 600; const h = 160;
  const x = (t) => ((t / Math.max(seconds, 0.001)) * w).toFixed(1);
  const y = (f) => (h - ((Math.log2(f / 32.7) / 7) * h)).toFixed(1);
  const drumY = { k: h - 6, n: h - 14, h: h - 22 };
  const bars = tracks.flatMap((t) => t.notes.flatMap((n) => n.pitches.map((p) => {
    const yy = typeof p === 'string' ? drumY[p] : y(p);
    return `<rect x="${x(n.beat * spb)}" y="${yy}" width="${Math.max(1, x(n.beats * spb) - 1)}" height="5" rx="1" fill="${colors[t.wave]}"/>`;
  })));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="100%" style="background:#f4f2ee;border-radius:6px">${bars.join('')}</svg>`;
}

/** The rules a site puts in its prompt. */
export function musicInstructions(base, subject) {
  return `Write ${subject} as music, using this music code, and put the code in one link.

The code is parts separated by ";". The first part is the tempo in beats per minute (digits only). Every other part is one track: an instrument letter, a volume 1-9, ":", then notes separated by ",".
- Instruments: s sine, t triangle, q square, w saw, d drums
- A note is a pitch, then "-" and its length in beats (0.25 to 16), for example c4-1 or fs3-0.5
- Pitch: a letter a to g, "s" after it for sharp, then the octave 1-7. Write flats as sharps. "r" is a rest: r-2
- Chord: join pitches with "_": c4_e4_g4-2
- Drums use k kick, n snare, h hi-hat, r rest: k-1,h-0.5,h-0.5,n-1
Example: 120;t6:c4-1,e4-1,g4-2;s3:c3_g3-4;d5:k-1,h-1,n-1,h-1
Use only letters, digits, ";", ":", ",", "-", "_" and ".". No spaces. Keep it under 60 seconds.

Write the link as: ${base}#m=THE_CODE
Put it in your reply as a markdown link, as plain text (not in a code block, and without running any code or tool): [Play the music](THE_LINK)

Make it a real piece with a melody, harmony and a beat, 8 to 20 seconds long. Reply with the link only.`;
}
