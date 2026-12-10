// The issued-links demo: mint a grant with a key this browser keeps, then show
// what the arrival rule does with the link that comes back.
import { mintGrant, checkGrant, generateDeviceKey, GRANT_PARAM } from '/grant.js';
import { decideArrival } from '/arrival.js';
import { decodeFragment, encodeRows } from '/codec.js';
import { makeTable, writerInstructions } from '/lab.js';

const $ = (id) => document.getElementById(id);
const TABLE = makeTable({ seed: 7, rows: 3, cols: 4, trick: 1 });
const USED_KEY = 'grant-demo-used';
const SAVED_KEY = 'grant-demo-saved';

// ---- storage: the key lives in IndexedDB as a CryptoKey, never as bytes.

function db() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('grant-demo', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function kv(mode, run) {
  const handle = await db();
  return new Promise((resolve, reject) => {
    const tx = handle.transaction('kv', mode);
    const request = run(tx.objectStore('kv'));
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = () => reject(tx.error);
  });
}

async function deviceKey() {
  const existing = await kv('readonly', (s) => s.get('key'));
  if (existing) return existing;
  const key = await generateDeviceKey();
  await kv('readwrite', (s) => s.put(key, 'key'));
  return key;
}

const readList = (name) => {
  try {
    const v = JSON.parse(localStorage.getItem(name) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const writeList = (name, list) => localStorage.setItem(name, JSON.stringify(list.slice(-50)));

// ---- step 1: issue

let issuedBase = '';

async function issue() {
  const seconds = Number($('life').value);
  const base = `${location.origin}/grant?k=shipper&p=general`;
  issuedBase = await mintGrant({ key: await deviceKey(), url: base, expires: Math.floor(Date.now() / 1000) + seconds });
  $('issued').textContent = issuedBase;
  const md = [`| ${TABLE.header.join(' | ')} |`, `|${TABLE.header.map(() => '---').join('|')}|`, ...TABLE.rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
  $('prompt').value = `Here is a table of ${TABLE.rows.length} rows.\n\n${md}\n\n${writerInstructions(issuedBase)}`;
  $('link').value = '';
  show({ verdict: 'Issued. Now bring it back.', why: 'Use the buttons in step 2, or paste the prompt into an assistant and press the link it writes.' });
}

// ---- step 2: stand in for the assistant, or tamper

const asWritten = () => `${issuedBase}#d=${encodeRows(TABLE.rows)}&n=${TABLE.rows.length}`;

function edit(change) {
  if (!issuedBase) return;
  const current = $('link').value.trim() || asWritten();
  const at = current.indexOf('#');
  const head = at < 0 ? current : current.slice(0, at);
  const tail = at < 0 ? '' : current.slice(at);
  $('link').value = change(head) + tail;
}

// ---- step 3: the receiver

let pending = null;

async function open() {
  const text = $('link').value.trim();
  if (!text) return;
  let url;
  try {
    url = new URL(text);
  } catch {
    return show({ verdict: 'That is not a link.', why: 'Nothing was read.' });
  }
  const key = $('otherBrowser').checked ? await generateDeviceKey() : await deviceKey();
  const used = readList(USED_KEY);
  const now = Math.floor(Date.now() / 1000) + ($('later').checked ? 100 * 365 * 86400 : 0);
  const grant = await checkGrant({ key, url, now, isUsed: (id) => used.includes(id) });
  const read = decodeFragment(url.hash, { columns: TABLE.header.length, expectCount: true });
  const clean = read.rows.filter((_, i) => (read.status?.[i] ?? 'ok') === 'ok');
  const decision = decideArrival({
    effect: 'write-with-undo',
    grant,
    hasOwner: true,
    cleanRows: clean.length,
    machineOpenedChannel: $('fromEmail').checked,
    alreadySaved: grant.reason === 'used',
  });
  pending = { rows: clean, id: grant.id ?? null, kind: url.searchParams.get('k') ?? '' };
  const saved = decision.mode === 'auto' && decision.why === 'granted';
  if (saved) save();
  show({
    verdict: saved ? `Saved ${clean.length} rows, without asking.` : decision.mode === 'gate' ? 'Nothing happens until you press.' : 'It asks first.',
    why: WHY[decision.why]?.(grant) ?? decision.why,
    facts: {
      'Tag check': TAG[grant.reason] ?? grant.reason,
      'Rule that decided': decision.why,
      'Table the address names': pending.kind || '(none)',
      'Rows read cleanly': `${clean.length} of ${read.rows.length}`,
      'End marker': read.complete === true ? 'present and matching' : read.complete === false ? 'missing or wrong' : 'not judged',
      'Reader notes': [...read.repairs.map((r) => r.code), ...read.problems.map((p) => p.code)].join(', ') || 'none',
    },
    rows: clean,
    canSave: !saved && clean.length > 0,
    canUndo: saved,
  });
}

const TAG = {
  ok: 'Matches. This browser issued this exact link and has not used it.',
  missing: 'No tag on the link.',
  malformed: 'The tag is not in the form this site issues.',
  repeated: 'The link carries two tags.',
  mismatch: 'Does not match this link and this browser.',
  expired: 'Issued here, but its time has run out.',
  used: 'Issued here, and already used once.',
};

const WHY = {
  granted: () => 'The tag checks out, so this browser asked for this exact link a short time ago. The save can still be undone.',
  'no-grant': (g) =>
    g.reason === 'missing'
      ? 'Anybody could have written a link like this one, so the rows are shown and nothing is saved until you press.'
      : g.reason === 'expired'
        ? 'The link is real but old. An old link can come out of a chat history or a forwarded message, so it asks.'
        : 'The tag does not match. The link was changed after it was issued, or it was issued somewhere else. It asks.',
  'already-saved': () => 'This exact link saved once already. Opening it again does not save twice.',
  'machine-opened-channel': () => 'Mail scanners open links before people do. A link reached that way waits for a real press.',
  'nothing-clean': () => 'No row in the link read cleanly, so there is nothing to save without a look.',
  'no-owner': () => 'Nobody is known on this browser, so there is nowhere agreed to save.',
};

function save() {
  if (!pending) return;
  const receipt = { id: pending.id ?? `manual-${Date.now()}`, at: new Date().toISOString(), kind: pending.kind, rows: pending.rows };
  writeList(SAVED_KEY, [...readList(SAVED_KEY), receipt]);
  if (pending.id) writeList(USED_KEY, [...readList(USED_KEY), pending.id]);
  pending = { ...pending, receipt: receipt.id };
  listSaved();
}

function undo() {
  if (!pending?.receipt) return;
  writeList(SAVED_KEY, readList(SAVED_KEY).filter((r) => r.id !== pending.receipt));
  listSaved();
  show({ verdict: 'Undone.', why: 'The rows are gone from this browser. The tag stays on the used list, so the same link will ask next time.' });
}

// ---- drawing the result. Text nodes only: link content is never parsed as markup.

function show({ verdict, why = '', facts = {}, rows = [], canSave = false, canUndo = false }) {
  $('verdict').textContent = verdict;
  $('why').textContent = why;
  const dl = $('facts');
  dl.replaceChildren();
  for (const [k, v] of Object.entries(facts)) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = String(v);
    dl.append(dt, dd);
  }
  const head = $('rows').tHead;
  const body = $('rows').tBodies[0];
  head.replaceChildren();
  body.replaceChildren();
  if (rows.length) {
    const tr = head.insertRow();
    for (const name of TABLE.header) {
      const th = document.createElement('th');
      th.textContent = name;
      tr.append(th);
    }
    for (const row of rows.slice(0, 20)) {
      const r = body.insertRow();
      for (const cell of row) r.insertCell().textContent = cell;
    }
  }
  $('save').hidden = !canSave;
  $('undo').hidden = !canUndo;
}

function listSaved() {
  const ul = $('saved');
  ul.replaceChildren();
  const saved = readList(SAVED_KEY);
  if (!saved.length) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = 'Nothing saved.';
    ul.append(li);
    return;
  }
  for (const r of saved) {
    const li = document.createElement('li');
    li.textContent = `${Array.isArray(r.rows) ? r.rows.length : 0} rows, table "${String(r.kind)}", ${String(r.at).slice(0, 19).replace('T', ' ')} UTC`;
    ul.append(li);
  }
}

async function forget() {
  localStorage.removeItem(USED_KEY);
  localStorage.removeItem(SAVED_KEY);
  await kv('readwrite', (s) => s.delete('key'));
  issuedBase = '';
  $('issued').textContent = 'Nothing issued yet.';
  $('prompt').value = '';
  $('link').value = '';
  listSaved();
  show({ verdict: 'Forgotten.', why: 'This browser has a new key now. Every link the old key issued stops matching.' });
}

$('issue').addEventListener('click', issue);
$('asWritten').addEventListener('click', () => issuedBase && ($('link').value = asWritten()));
$('changeKind').addEventListener('click', () => edit((h) => h.replace('k=shipper', 'k=carrier')));
$('addParam').addEventListener('click', () => edit((h) => (h.includes('mode=replace') ? h : `${h}&mode=replace`)));
$('stripTag').addEventListener('click', () => edit((h) => h.replace(new RegExp(`[?&]${GRANT_PARAM}=[^&#]*`), '')));
$('open').addEventListener('click', open);
$('save').addEventListener('click', () => {
  save();
  show({ verdict: `Saved ${pending.rows.length} rows, after you pressed.`, why: 'You saw the rows first. That press is what an unasked-for link can never supply on its own.', rows: pending.rows, canUndo: true });
});
$('undo').addEventListener('click', undo);
$('forget').addEventListener('click', forget);

listSaved();
// A link an assistant wrote lands here with the tag in the address and rows after the "#".
if (location.hash.length > 1 || new URLSearchParams(location.search).has(GRANT_PARAM)) {
  $('link').value = location.href;
  open().then(() => $('verdict').scrollIntoView({ block: 'center' }));
}
