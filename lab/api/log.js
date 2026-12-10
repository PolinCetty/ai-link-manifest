// Records one line per arrival or decode score in the Vercel runtime log.
// Only counts and codes are kept: no cell values and no fragment ever reach
// this endpoint, and anything not on the list below is dropped.
const NUM = ['seed', 'rows', 'cols', 'trick', 'urlLength', 'fragmentLength', 'cells', 'exact', 'cellAccuracy', 'rowsExpected', 'rowsRead', 'rowsExact', 'decodeMs'];

export default function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const b = typeof req.body === 'object' && req.body ? req.body : {};
  const line = { at: new Date().toISOString(), kind: ['arrival', 'decode'].includes(b.kind) ? b.kind : 'other', run: String(b.run ?? '').slice(0, 60) };
  for (const k of NUM) if (Number.isFinite(Number(b[k]))) line[k] = Number(b[k]);
  for (const k of ['repairs', 'problems']) if (Array.isArray(b[k])) line[k] = b[k].slice(0, 20).map((x) => String(x).replace(/[^a-z_]/g, '').slice(0, 40));
  if (b.complete === true || b.complete === false) line.complete = b.complete;
  line.referrer = String(b.referrer ?? '').replace(/[?#].*$/, '').slice(0, 120);
  line.refererHeader = String(req.headers.referer ?? '').replace(/[?#].*$/, '').slice(0, 120);
  console.log(`LAB ${JSON.stringify(line)}`);
  res.status(204).end();
}
