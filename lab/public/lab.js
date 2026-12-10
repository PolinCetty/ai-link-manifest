// Shared by the generator and the receiver: a seeded table of invented rows,
// and the writer instructions an assistant is given. Everything is synthetic;
// no real company, person or number appears here.

export const COLUMNS = ['Company', 'City', 'State', 'Phone', 'Email', 'Website', 'Contact', 'Title', 'Fleet size', 'Notes'];

const FIRST = ['Northwind', 'Bluebonnet', 'Red River', 'Lone Oak', 'Pecan Creek', 'Ironhorse', 'Prairie', 'Cedar Ridge', 'Brazos', 'Trinity', 'Mesquite', 'High Plains', 'Gulfway', 'Caprock', 'Sabine'];
const SECOND = ['Freight', 'Logistics', 'Haulers', 'Transport', 'Carriers', 'Distribution', 'Supply', 'Cartage', 'Lines', 'Express'];
const CITIES = [['Dallas', 'TX'], ['Fort Worth', 'TX'], ['Tulsa', 'OK'], ['Shreveport', 'LA'], ['Little Rock', 'AR'], ['Amarillo', 'TX'], ['Wichita', 'KS'], ['El Paso', 'TX'], ['Laredo', 'TX'], ['Waco', 'TX']];
const PEOPLE = ['Avery Cole', 'Jordan Reyes', 'Morgan Blake', 'Casey Nguyen', 'Riley Park', 'Quinn Harper', 'Drew Ellis', 'Sam Ortiz', 'Taylor Brooks', 'Jamie Lowe'];
const TITLES = ['Dispatch Manager', 'VP Operations', 'Owner', 'Logistics Coordinator', 'Fleet Manager', 'Director of Sales'];
// Level 1: punctuation real data carries. Level 2: the characters that break links.
const NOTES_1 = ['Hazmat certified', 'Flatbed, dry van', "Owner's son runs dispatch", 'Cross-dock: yes', 'Reefer / LTL', 'Since 1998.', 'Ships M-F, 6am-6pm'];
const NOTES_2 = ['Smith & Sons (Texas)', 'Rated A+ by shippers', '50% drop trailers', 'Lane #4 only', 'Café Norte account', 'Pipe | in name', '"Preferred" vendor', 'Uses <EDI 204>', 'Ramírez & Ñúñez LLC', 'Price ~ $2,400/load'];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** rows x cols table for a seed. trick: 0 plain, 1 real punctuation, 2 link-breaking characters. */
export function makeTable({ seed = 1, rows = 10, cols = 6, trick = 1 } = {}) {
  // A link chooses these (r.html, table.html), so they are clamped: a huge row count froze the tab.
  rows = Math.min(5000, Math.max(1, Math.floor(Number(rows)) || 1));
  cols = Math.min(COLUMNS.length, Math.max(1, Math.floor(Number(cols)) || 1));
  const rnd = mulberry32(seed * 7919 + rows * 31 + cols * 17 + trick);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const header = COLUMNS.slice(0, Math.min(cols, COLUMNS.length));
  const out = [];
  for (let i = 0; i < rows; i++) {
    const [city, state] = pick(CITIES);
    const name = `${pick(FIRST)} ${pick(SECOND)} ${i + 1}`;
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const person = pick(PEOPLE);
    const phone = trick === 0 ? `214555${String(1000 + i).slice(-4)}` : `(214) 555-${String(1000 + i).slice(-4)}`;
    const notes = trick === 0 ? 'none' : trick === 1 ? pick(NOTES_1) : pick(NOTES_2);
    const full = [name, city, state, phone, `${person.split(' ')[0].toLowerCase()}@${slug}.example`, `${slug}.example`, person, pick(TITLES), String(5 + Math.floor(rnd() * 400)), notes];
    out.push(full.slice(0, header.length));
  }
  return { header, rows: out };
}

/** What the site would put in its prompt: the writer rules from ENCODING.md 4. */
export function writerInstructions(base) {
  return `Build one link that carries this whole table back to the site. Follow these steps exactly.

1. For each row, join its cells with a pipe "|" in the column order shown. Join the rows with a line break. Never put a "|" inside a cell; write "/" instead. Do not include the header row.
2. Percent-encode that text. Only these characters must change: % becomes %25, a space %20, | %7C, a line break %0A, & %26, # %23, + %2B, ( %28, ) %29. Leave every other character exactly as it is.
3. Write the link as: ${base}#d=ENCODED_TEXT&n=NUMBER_OF_ROWS
4. Put it in your reply as a markdown link, as plain text (not in a code block, and without running any code or tool): [Save these rows](THE_LINK)

Include every row and every cell, even if the link is very long.`;
}

/** Writer rules for a table that comes back as several links (ENCODING.md 4.4). */
export function partInstructions(base, rowsPerLink) {
  return `Build links that carry this whole table back to the site. The table is too long for one link, so it goes in several. Follow these steps exactly.

1. Split the rows, in order, into groups of ${rowsPerLink}. The last group may be shorter. Call the number of groups N.
2. For each group, join each row's cells with a pipe "|" in the column order shown, and join the rows with a line break. Never put a "|" inside a cell; write "/" instead. Do not include the header row.
3. Percent-encode that text. Only these characters must change: % becomes %25, a space %20, | %7C, a line break %0A, & %26, # %23, + %2B, ( %28, ) %29. Leave every other character exactly as it is.
4. Write link number K as: ${base}#part=K.N&d=ENCODED_TEXT&n=ROWS_IN_THIS_LINK
5. Put each link in your reply as a markdown link on its own line, as plain text (not in a code block, and without running any code or tool): [Save part K of N](THE_LINK)

Include every row and every cell.`;
}

/** The compact alphabet's writer rules (ENCODING.md 7, experimental). */
export function compactInstructions(base) {
  return `Build one link that carries this whole table back to the site. Follow these steps exactly.

1. In every cell, write each space as an underscore "_". Only these characters must change: % becomes %25, _ %5F, ; %3B, ! %21, & %26, # %23, + %2B, ( %28, ) %29. Leave every other character exactly as it is. Never put a "|" in a cell; write "/" instead.
2. Join the cells of each row with a semicolon ";" in the column order shown. Join the rows with an exclamation mark "!". Do not include the header row.
3. Write the link as: ${base}#c=THE_TEXT&n=NUMBER_OF_ROWS
4. Put it in your reply as a markdown link, as plain text (not in a code block, and without running any code or tool): [Save these rows](THE_LINK)

Include every row and every cell, even if the link is very long.`;
}

/** The prompt pasted into the assistant for an encode run. */
export function encodePrompt({ base, table, tableOnly = false, format = 'pct', parts = 0 }) {
  const lines = table.rows.map((r) => `| ${r.map((c) => c.replaceAll('|', '\\|')).join(' | ')} |`);
  const md = [`| ${table.header.join(' | ')} |`, `|${table.header.map(() => '---').join('|')}|`, ...lines].join('\n');
  return `Here is a table of ${table.rows.length} rows.\n\n${md}\n\n${parts > 0 ? partInstructions(base, parts) : format === 'compact' ? compactInstructions(base) : writerInstructions(base)}${tableOnly ? '' : parts > 0 ? '\n\nReply with the markdown links only. Do not repeat the table.' : '\n\nReply with the markdown link only. Do not repeat the table.'}`;
}

/** Per-cell comparison of what arrived against what was sent. */
export function score(expected, got) {
  let cells = 0;
  let exact = 0;
  let rowsExact = 0;
  for (let i = 0; i < expected.length; i++) {
    const want = expected[i];
    const have = got[i] ?? [];
    let rowOk = have.length === want.length;
    for (let j = 0; j < want.length; j++) {
      cells++;
      // The writer rules turn a pipe inside a cell into "/"; that is not a miss.
      const w = want[j].replaceAll('|', '/').trim();
      if ((have[j] ?? '').trim() === w) exact++;
      else rowOk = false;
    }
    if (rowOk) rowsExact++;
  }
  return { cells, exact, cellAccuracy: cells ? exact / cells : 1, rowsExpected: expected.length, rowsRead: got.length, rowsExact };
}
