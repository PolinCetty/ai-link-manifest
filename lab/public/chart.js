// Chart by link: the lab's page for ENCODING.md 6. It reads a link, or an assistant's whole answer, against
// one of three invented column packs and shows what a table reader returns: every row under its columns,
// each with its status, and every repair and problem by code.
//
// Nothing pasted or typed here leaves the page: there is no request in this file. Everything on screen that
// came from a link or a paste is put there as a text node; this file never builds markup from a string.
import { encodePayloadText, extractLinks } from './codec.js';
import { writerInstructions } from './lab.js';
import { DEFAULT_SHAPES, displayOrder, linkParts, readTable, readTableLink, tableQuery, tableShape, urlShape } from './table.js';

// ------------------------------------------------------- the invented site

/** Three packs a visitor can choose, and one that is only ever the second table. All invented. */
export const PACKS = [
  {
    id: 'suppliers-v1',
    columns: ['name', 'city', 'makes', 'contact', 'phone', 'email', 'website', 'note'],
    labels: ['Supplier', 'City', 'What they make', 'Who to ask for', 'Phone', 'Email', 'Website', 'Note'],
    required: ['name'],
    display: ['name', 'website', 'city', 'makes', 'contact', 'phone', 'email', 'note'],
  },
  {
    id: 'venues-v1',
    columns: ['name', 'city', 'capacity', 'contact', 'phone', 'email', 'website'],
    labels: ['Venue', 'City', 'Capacity', 'Who books it', 'Phone', 'Email', 'Website'],
    required: ['name'],
    display: ['name', 'capacity', 'city', 'contact', 'phone', 'email', 'website'],
  },
  {
    id: 'messages-v1',
    columns: ['to', 'subject', 'body'],
    labels: ['To', 'Subject', 'Body'],
    required: ['to'],
    multiline: ['body'],
    shapes: { to: 'email' },
  },
  {
    id: 'people-v1',
    columns: ['person', 'role', 'email', 'phone', 'profile', 'company_page'],
    labels: ['Person', 'Role', 'Email', 'Phone', 'Profile', 'Company page'],
    required: ['person'],
    shapes: { profile: 'profile', company_page: 'company_page' },
  },
];

/** What the pack menu offers. `ask` opens the prompt, and `rows` are the prompt's own example rows. */
export const CHOICES = [
  {
    pack: 'suppliers-v1',
    kind: 'supplier',
    name: 'Suppliers (8 columns)',
    ask: 'Invent three suppliers of steel parts. Use made-up names, and addresses that end in .example.',
    rows: [['Northwind Fabrication', 'Tulsa, OK', 'Steel frames', 'Plant manager', '(918) 555-0100', 'info@northwind.example', 'northwind.example', 'Runs two shifts']],
  },
  {
    pack: 'venues-v1',
    kind: 'venue',
    name: 'Venues (7 columns)',
    ask: 'Invent three venues for a 200-person dinner. Use made-up names, and addresses that end in .example.',
    rows: [['Harbor Hall', 'Galveston, TX', '240', 'Events desk', '(409) 555-0140', 'book@harborhall.example', 'harborhall.example']],
  },
  {
    pack: 'messages-v1',
    kind: 'message',
    name: 'Messages (a body with line breaks)',
    ask: 'Write two short messages to invented people about a late delivery. Use addresses that end in .example.',
    rows: [['avery@northwind.example', 'Dock hours on Friday', 'Hi Avery,\\n\\nCan we move the delivery to 2 pm?\\n\\nThanks,\\nJordan']],
  },
];
/** The prompt's example row for the second table. */
export const PEOPLE_ROWS = [['Avery Cole', 'Plant manager', 'avery@northwind.example', '(918) 555-0103', 'https://social.example/in/avery-cole', 'https://social.example/company/northwind']];

export const KINDS = CHOICES.map((c) => ({ id: c.kind, pack: c.pack }));
export const MODES = [{ id: 'people', second: 'people-v1' }];
export const KNOWN_EXTRAS = [
  { key: 'x_units', label: 'Units on site' },
  { key: 'x_vendor', label: 'Current vendor' },
];
/** The default shapes plus two of the site's own: two link columns on one host, told apart by path. */
export const SHAPES = new Map([
  ...DEFAULT_SHAPES,
  ['profile', urlShape('social.example', '/in/')],
  ['company_page', urlShape('social.example', '/company/')],
]);

const choiceFor = (packId) => CHOICES.find((c) => c.pack === packId) ?? CHOICES[0];

/** What the reader is given: this site's kinds, modes, labels and shapes. The chosen pack is the default. */
export function readerOptions(chosen) {
  return { kinds: KINDS, defaultKind: choiceFor(chosen.pack).kind, modes: MODES, knownExtras: KNOWN_EXTRAS, shapes: SHAPES };
}

/** The keys typed into the extras box, exactly as typed. The reader judges them, not this page. */
export function typedKeys(text) {
  return String(text ?? '').split(/[\s,]+/).filter(Boolean).slice(0, 40);
}

/** The query a link carries for the page's own choices (ENCODING.md 6.1). Names only, never a cell. */
export function chosenQuery(chosen) {
  const choice = choiceFor(chosen.pack);
  const parts = [`k=${choice.kind}`, `p=${choice.pack}`];
  const keys = typedKeys(chosen.extras);
  if (keys.length > 0) parts.push(`x=${keys.map(encodeURIComponent).join(',')}`);
  if (chosen.mode) parts.push(`mode=${encodeURIComponent(chosen.mode)}`);
  return parts.join('&');
}

// ----------------------------------------------------------------- reading

function isOneLink(text) {
  return /^https?:\/\//i.test(text) && !/\s/.test(text);
}

function linkInAnswer(text, origin) {
  if (!origin) return null;
  try {
    return extractLinks(text, origin).find((l) => l.url.includes('#'))?.url ?? null;
  } catch {
    return null;
  }
}

/**
 * Read whatever was pasted. A link is read by its own address; so is a link to this page found inside an
 * answer. Anything else is read as text, against the columns chosen on the page.
 */
export function readPasted(text, chosen, origin) {
  const pasted = String(text ?? '').trim();
  const options = readerOptions(chosen);
  if (isOneLink(pasted)) return { source: 'link', link: pasted, result: readTableLink(pasted, PACKS, options) };
  const found = linkInAnswer(pasted, origin);
  if (found) return { source: 'answer-link', link: found, result: readTableLink(found, PACKS, options) };
  return { source: 'text', link: null, result: readTable(pasted, tableShape(chosenQuery(chosen), PACKS, options), options) };
}

/** The link a prompt for these choices hands out: this page, with the shape in its query. */
export function linkBase(base, chosen) {
  const shape = tableShape(chosenQuery(chosen), PACKS, readerOptions(chosen));
  return `${base}?${tableQuery({ kind: shape.kind, pack: shape.pack, mode: shape.mode })}`;
}

/** A prompt for the chosen pack: its columns in wire order, then the writer rules of ENCODING.md 4.3. */
export function promptFor(base, chosen) {
  const shape = tableShape(chosenQuery(chosen), PACKS, readerOptions(chosen));
  if (!shape.pack) return '';
  const lines = [
    `${choiceFor(chosen.pack).ask} Put them in a table with exactly these columns, in this order:`,
    '',
    shape.labels.join(' | '),
    '',
    'Write "not found" in any cell you cannot fill. Never leave a cell out.',
  ];
  const multiline = new Set(shape.pack.multiline ?? []);
  shape.columns.forEach((key, i) => {
    if (multiline.has(key)) lines.push(`In the ${shape.labels[i]} column, write each line break as the two characters \\n, so that every row stays on one line.`);
  });
  if (shape.second) {
    lines.push(
      '',
      'Under that table write a line holding only three dashes (---), and under it a second table with exactly these columns, in this order:',
      '',
      shape.second.labels.join(' | '),
    );
  }
  lines.push('', writerInstructions(linkBase(base, chosen)));
  if (shape.second) {
    lines.push('', 'Both tables go in the one link. Keep the line of three dashes as a line of its own between them, with no header rows. It counts as one row in NUMBER_OF_ROWS.');
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- examples

/** Things to press. Every link is built here, so each one opens this page. `expect` is checked by the tests. */
export function examples(base) {
  const link = (query, lines, n) => `${base}?${query}#d=${encodePayloadText(lines.join('\n'))}${n === undefined ? '' : `&n=${n}`}`;
  const NW = CHOICES[0].rows[0];
  const BB = ['Bluebonnet Castings', 'Waco, TX', 'Iron castings', 'Purchasing lead', '(254) 555-0101', 'buy@bluebonnet.example', 'bluebonnet.example', 'Ships weekly'];
  const tail = ['Tulsa, OK', 'Beams', 'Buyer', '(918) 555-0102', 'sales@absteel.example', 'absteel.example', 'Family owned'];
  const HH = CHOICES[1].rows[0];
  const JORDAN = ['Jordan Reyes', 'Buyer', 'jordan@northwind.example', 'not found', 'not found', 'not found'];
  const md = (cells) => `| ${cells.join(' | ')} |`;
  const header = PACKS[0].labels;
  return [
    {
      id: 'clean',
      label: 'A clean link',
      chosen: { pack: 'suppliers-v1', extras: 'x_units', mode: '' },
      text: link('k=supplier&p=suppliers-v1&x=x_units', [[...NW, '40'].join('|'), [...BB, '12'].join('|')], 2),
      expect: { status: ['ok', 'ok'], repairs: [], problems: [] },
    },
    {
      id: 'pipes',
      label: 'Pipes inside values',
      chosen: { pack: 'suppliers-v1', extras: '', mode: '' },
      text: link('k=supplier&p=suppliers-v1', [['A|B Steel', ...tail].join('|'), [...NW.slice(0, 7), 'Open Mon|Fri'].join('|'), ['C\\|D Castings', ...BB.slice(1)].join('|')], 3),
      expect: { status: ['repaired', 'repaired', 'ok'], repairs: ['escaped_pipe', 'rejoined_cells', 'rejoined_cells'], problems: [] },
    },
    {
      id: 'lengths',
      label: 'Short and long rows',
      chosen: { pack: 'venues-v1', extras: '', mode: '' },
      text: link('k=venue&p=venues-v1', [HH.slice(0, 5).join('|'), ['Gull|Wing|Pier|Room|No|9', 'Port Aransas, TX', '80', 'not found', 'not found', 'not found', 'gullwing.example'].join('|'), HH.join('|')], 3),
      expect: { status: ['short', 'long', 'ok'], repairs: [], problems: ['short_row', 'long_row'] },
    },
    {
      id: 'answer',
      label: 'A pasted answer',
      chosen: { pack: 'suppliers-v1', extras: '', mode: '' },
      text: [
        'Here are three suppliers. I could not open the link tool, so the table is below.',
        '',
        md(header),
        `|${header.map(() => '---').join('|')}|`,
        md(['**Northwind Fabrication**', 'Tulsa, OK', 'Steel frames', '_Plant manager_', '`(918) 555-0100`', 'info@northwind.example', 'northwind.example', '**not found**']),
        md(['A|B Steel', ...tail]),
        md(['Bluebonnet Castings', 'Waco, TX', 'Iron castings', 'Not found.', 'N/A', 'buy@bluebonnet.example', 'bluebonnet.example', 'not found (no public note)']),
        '',
        'Tell me if you want more.',
      ].join('\n'),
      expect: { status: ['ok', 'ok'], repairs: ['markdown_marks'], problems: ['row_disagrees_with_header'], skipped: 1 },
    },
    {
      id: 'two',
      label: 'Two tables in one link',
      chosen: { pack: 'suppliers-v1', extras: '', mode: 'people' },
      text: link('k=supplier&p=suppliers-v1&mode=people', [NW.join('|'), '---', PEOPLE_ROWS[0].join('|'), JORDAN.join('|')], 4),
      expect: { status: ['ok', 'ok', 'ok'], sections: [0, 1, 1], repairs: [], problems: [] },
    },
    {
      id: 'message',
      label: 'A cell with line breaks',
      chosen: { pack: 'messages-v1', extras: '', mode: '' },
      text: link('k=message&p=messages-v1', [CHOICES[2].rows[0].join('|')], 1),
      expect: { status: ['ok'], repairs: [], problems: [] },
    },
    {
      id: 'lies',
      label: 'A link that lies about its shape',
      chosen: { pack: 'suppliers-v1', extras: '', mode: '' },
      text: link('k=supplier&p=suppliers-v1&x=x_units,__proto__,x_vendor', [[...NW, '40', '<img src=x onerror=alert(1)>'].join('|')], 1),
      expect: { status: ['long'], repairs: [], problems: ['bad_extra', 'long_row'] },
    },
  ];
}

// --------------------------------------------------------------- rendering

const STATUS_WORDS = { ok: 'ok', short: 'short', long: 'held back', repaired: 'repaired' };
const SOURCE_WORDS = { link: 'a link', 'answer-link': 'a link found in the pasted answer', text: 'pasted text, using the choices above' };

/** An element holding text. The text goes in as a text node, whatever it says. */
function el(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

function verdict(read) {
  const { result } = read;
  if (!result.shape.pack || !result.ok) {
    const why = result.problems[0];
    return `Nothing was read${why ? `: ${why.detail}.` : '.'}`;
  }
  const count = { ok: 0, short: 0, long: 0, repaired: 0 };
  for (const row of result.rows) count[row.status] = (count[row.status] ?? 0) + 1;
  if (result.rows.length === 0 && result.skipped.length === 0) return 'No rows were found.';
  const parts = [];
  if (count.ok) parts.push(`${count.ok} as written`);
  if (count.repaired) parts.push(`${count.repaired} repaired`);
  if (count.short) parts.push(`${count.short} short`);
  if (count.long) parts.push(`${count.long} held back as too long`);
  if (result.skipped.length) parts.push(`${result.skipped.length} skipped under a header`);
  return `${plural(result.rows.length, 'row')} read from ${SOURCE_WORDS[read.source] ?? 'the input'}: ${parts.join(', ')}.`;
}

function shapeList(doc, read) {
  const { result, link } = read;
  const shape = result.shape;
  const own = shape.columns.length - shape.extras.length;
  const facts = [
    ['Read from', SOURCE_WORDS[read.source] ?? 'the input'],
    ['Kind', shape.kind ?? 'none'],
    ['Pack', shape.pack ? shape.pack.id : 'none'],
    ['Mode', shape.mode ? `${shape.mode}${shape.second ? ` (second table: ${shape.second.id})` : ''}` : 'none'],
    ['Columns', shape.pack ? `${plural(own, 'column')} of the pack, ${plural(shape.extras.length, 'extra column')}` : 'none'],
    ['Extra columns', shape.extras.length ? shape.extras.map((c) => `${c.key} ("${c.label}")`).join(', ') : 'none'],
    ['End marker', result.declaredCount === null ? 'none' : `n=${result.declaredCount}, ${result.complete ? 'matches the lines read' : 'does not match the lines read'}`],
  ];
  if (link) {
    const parts = linkParts(link);
    facts.push(['Query (a server sees this)', parts.query === '' ? '(empty)' : parts.query.slice(0, 400)]);
    facts.push(['Fragment (stays in the browser)', `${parts.fragment.length.toLocaleString('en-US')} characters`]);
  }
  const dl = el(doc, 'dl', 'stats');
  for (const [name, value] of facts) dl.append(el(doc, 'dt', '', name), el(doc, 'dd', '', value));
  return dl;
}

function rowCells(doc, tr, row, pack, keys, place, multiline) {
  if (row.status === 'long') {
    const td = el(doc, 'td', 'held');
    td.colSpan = keys.length;
    td.append(el(doc, 'span', 'muted', `${row.cells.length} cells for ${plural(pack.columns.length, 'column')}, so none is filed. As they arrived: `));
    for (const cell of row.cells.slice(0, 40)) td.append(el(doc, 'span', 'chip', cell === '' ? '(empty)' : cell), ' ');
    if (row.cells.length > 40) td.append(el(doc, 'span', 'muted', `and ${row.cells.length - 40} more`));
    tr.append(td);
    return;
  }
  for (const key of keys) {
    const value = row.values[key] ?? '';
    const td = el(doc, 'td', multiline.has(key) ? 'pre' : '');
    if (row.repaired.includes(key)) {
      td.className = 'fixed';
      td.append(value, ' ', el(doc, 'span', 'tag', 'rejoined'));
    } else if (row.missing.includes(key)) {
      td.className = 'miss';
      td.append(el(doc, 'span', 'tag', row.notFound.includes(key) ? 'required, not found' : 'required, empty'));
    } else if (row.notFound.includes(key)) {
      td.className = 'nf';
      td.textContent = 'not found';
    } else if ((place.get(key) ?? 0) >= row.cells.length) {
      td.className = 'gap';
      td.textContent = 'no cell';
    } else {
      td.textContent = value;
    }
    tr.append(td);
  }
}

function tableFor(doc, result, section, pack, view) {
  const keys = view.order === 'display' ? displayOrder(pack) : [...pack.columns];
  const place = new Map(pack.columns.map((key, i) => [key, i]));
  const multiline = new Set(pack.multiline ?? []);
  const table = el(doc, 'table', 'chart');
  table.append(el(doc, 'caption', '', `${section === 0 ? 'Main table' : 'Second table'}: pack ${pack.id}`));
  const head = el(doc, 'tr');
  head.append(el(doc, 'th', '', '#'), el(doc, 'th', '', 'Status'));
  for (const key of keys) {
    const th = el(doc, 'th', '', pack.labels[place.get(key) ?? 0] ?? key);
    th.append(el(doc, 'code', '', key));
    head.append(th);
  }
  const thead = el(doc, 'thead');
  thead.append(head);
  const tbody = el(doc, 'tbody');
  result.rows.forEach((row, index) => {
    if (row.section !== section) return;
    const tr = el(doc, 'tr', `is-${STATUS_WORDS[row.status] ? row.status : 'ok'}`);
    const status = el(doc, 'td');
    status.append(el(doc, 'span', `badge ${STATUS_WORDS[row.status] ? row.status : 'ok'}`, STATUS_WORDS[row.status] ?? row.status));
    tr.append(el(doc, 'td', 'num', index + 1), status);
    rowCells(doc, tr, row, pack, keys, place, multiline);
    tbody.append(tr);
  });
  if (tbody.childNodes.length === 0) {
    const tr = el(doc, 'tr');
    const td = el(doc, 'td', 'gap', 'No rows.');
    td.colSpan = keys.length + 2;
    tr.append(td);
    tbody.append(tr);
  }
  table.append(thead, tbody);
  const wrap = el(doc, 'div', 'scroll');
  wrap.append(table);
  return wrap;
}

function notes(doc, title, items) {
  const out = [el(doc, 'h3', '', title)];
  const ul = el(doc, 'ul', 'notes');
  for (const item of items) ul.append(el(doc, 'li', '', item));
  if (items.length === 0) ul.append(el(doc, 'li', 'muted', 'None.'));
  out.push(ul);
  return out;
}

const at = (x) => (x.row === undefined ? '' : ` at row ${x.row + 1}`);

/**
 * Draw what the reader returned into `mount`, replacing what was there. Returns a small summary (codes and
 * counts only) for the page to expose to tests.
 */
export function render(doc, mount, read, view = {}) {
  const { result } = read;
  const shape = result.shape;
  const kids = [el(doc, 'p', 'verdict', verdict(read)), shapeList(doc, read)];
  if (shape.pack && result.ok) {
    kids.push(tableFor(doc, result, 0, shape.pack, view));
    if (shape.second) kids.push(tableFor(doc, result, 1, shape.second, view));
  }
  if (result.skipped.length > 0) {
    kids.push(...notes(doc, 'Rows skipped under a header', result.skipped.slice(0, 50).map((s) => `Line ${s.line}: ${plural(s.cells, 'cell')} under a header of ${s.expected}. It starts: ${s.first}`)));
  }
  kids.push(...notes(doc, 'Repairs', result.repairs.slice(0, 100).map((r) => `${r.code}${at(r)}: ${r.detail}`)));
  kids.push(...notes(doc, 'Problems', result.problems.slice(0, 100).map((p) => `${p.code}${at(p)}: ${p.detail}`)));
  mount.replaceChildren(...kids);
  return {
    source: read.source,
    pack: shape.pack ? shape.pack.id : null,
    columns: [...shape.columns],
    status: result.rows.map((r) => r.status),
    sections: result.rows.map((r) => r.section),
    skipped: result.skipped.length,
    repairs: result.repairs.map((r) => r.code),
    problems: result.problems.map((p) => p.code),
    complete: result.complete,
  };
}

// ------------------------------------------------------------------- page

/** Wire the page up. Runs only in a browser; the functions above are also run by the tests. */
function start(doc, loc) {
  const $ = (id) => doc.getElementById(id);
  const form = $('f');
  const base = `${loc.origin}/chart`;
  const chosen = () => ({ pack: form.elements.pack.value, extras: form.elements.extras.value, mode: form.elements.mode.value });
  const view = () => ({ order: form.elements.order.value });

  for (const choice of CHOICES) {
    const option = el(doc, 'option', '', choice.name);
    option.value = choice.pack;
    form.elements.pack.append(option);
  }

  const showPrompt = () => {
    const prompt = promptFor(base, chosen());
    $('prompt').value = prompt;
    $('promptLen').textContent = `${prompt.length.toLocaleString('en-US')} characters`;
  };
  const read = () => {
    const pasted = $('input').value;
    if (pasted.trim() === '') {
      $('out').replaceChildren(el(doc, 'p', 'muted', 'Nothing to read yet. Paste a link or an answer above, or press an example.'));
      globalThis.__chart = null;
      return;
    }
    globalThis.__chart = render(doc, $('out'), readPasted(pasted, chosen(), loc.origin), view());
  };

  for (const example of examples(base)) {
    const button = el(doc, 'button', 'ghost', example.label);
    button.type = 'button';
    button.addEventListener('click', () => {
      form.elements.pack.value = example.chosen.pack;
      form.elements.extras.value = example.chosen.extras;
      form.elements.mode.value = example.chosen.mode;
      $('input').value = example.text;
      showPrompt();
      read();
    });
    $('examples').append(button);
  }
  form.addEventListener('input', () => {
    showPrompt();
    read();
  });
  form.addEventListener('submit', (event) => event.preventDefault());
  $('read').addEventListener('click', read);
  $('copy').addEventListener('click', async () => {
    await navigator.clipboard.writeText($('prompt').value);
    $('copy').textContent = 'Copied';
    setTimeout(() => {
      $('copy').textContent = 'Copy prompt';
    }, 1500);
  });

  // Opened by a link that carries rows: read the address as the browser holds it (ENCODING.md 5.1).
  if (/^#(d|c)=/.test(loc.hash)) $('input').value = loc.href;
  showPrompt();
  read();
}

if (typeof document !== 'undefined' && typeof location !== 'undefined') start(document, location);
