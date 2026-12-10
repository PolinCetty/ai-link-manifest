/**
 * Multi-part links (decision 0002, amended 9 Dec 2026, PROPOSED).
 *
 * A chat app shows a link only up to some length, and a writer makes fewer
 * mistakes in a short link than a long one. So a long table can come back as
 * several links, each a whole table on its own with its own row count, and
 * each saying which part it is:
 *
 *   https://example.com/add?k=shipper#part=2.3&d=<rows>&n=20
 *
 * The marker is written first in the fragment, so a link that is cut short
 * still says which part it was. The reader takes the marker off and hands the
 * rest to decodeFragment unchanged.
 *
 * Zero dependencies beyond the codec. Pure functions.
 */
import { COMPACT_PARAM, DEFAULT_COUNT_PARAM, DEFAULT_PAYLOAD_PARAM, encodeCompactRows, encodeRows } from './codec.ts';

export const PART_PARAM = 'part';
/** Most links one answer may be split into. A reader refuses a larger total. */
export const MAX_PARTS = 99;

export interface PartMarker {
  /** Which part this is, counting from 1. */
  index: number;
  /** How many parts the writer said there are. */
  total: number;
}

export interface PartRead {
  /** The fragment without the marker, ready for decodeFragment. Starts with "#" if the input did. */
  fragment: string;
  /** The marker, or null when the link is not one of several. */
  part: PartMarker | null;
  /** Set when a marker is there but cannot be used. The link is then read as a single link. */
  problem: null | 'bad_part';
}

const MARKER = new RegExp(`^${PART_PARAM}=([^&]*)(?:&|$)`);

/** Take a leading part marker off a fragment. Never throws. */
export function readPart(fragment: string): PartRead {
  const text = typeof fragment === 'string' ? fragment : '';
  const hash = text.startsWith('#') ? '#' : '';
  const raw = hash ? text.slice(1) : text;
  const m = MARKER.exec(raw);
  if (!m) return { fragment: text, part: null, problem: null };
  const rest = hash + raw.slice(m[0].length);
  const value = /^([1-9]\d?)\.([1-9]\d?)$/.exec(m[1] ?? '');
  if (!value) return { fragment: rest, part: null, problem: 'bad_part' };
  const index = Number(value[1]);
  const total = Number(value[2]);
  if (index > total || total > MAX_PARTS) return { fragment: rest, part: null, problem: 'bad_part' };
  return { fragment: rest, part: { index, total }, problem: null };
}

/** Split rows into runs of at most maxRows, in order. An empty table is one empty part. */
export function planParts<T>(rows: readonly T[], maxRows: number): T[][] {
  if (!Number.isInteger(maxRows) || maxRows < 1) throw new RangeError('maxRows must be a whole number of at least 1');
  const parts: T[][] = [];
  for (let i = 0; i < rows.length; i += maxRows) parts.push(rows.slice(i, i + maxRows));
  if (parts.length === 0) parts.push([]);
  if (parts.length > MAX_PARTS) throw new RangeError(`more than ${MAX_PARTS} parts: raise maxRows`);
  return parts;
}

/** The links a careful writer would produce: one per part, marker first, count last. */
export function buildPartLinks(base: string, rows: readonly string[][], opts: { maxRows: number; format?: 'pct' | 'compact' }): string[] {
  const parts = planParts(rows, opts.maxRows);
  const compact = opts.format === 'compact';
  return parts.map((part, i) => {
    const marker = parts.length > 1 ? `${PART_PARAM}=${i + 1}.${parts.length}&` : '';
    const payload = compact ? `${COMPACT_PARAM}=${encodeCompactRows(part)}` : `${DEFAULT_PAYLOAD_PARAM}=${encodeRows(part)}`;
    return `${base}#${marker}${payload}&${DEFAULT_COUNT_PARAM}=${part.length}`;
  });
}

export interface PartsStatus {
  /** Every part from 1 to total has arrived. */
  complete: boolean;
  /** Parts not seen yet, in order. */
  missing: number[];
  /** Markers that named a different total from the first one seen. A sign of a mixed-up or tampered set. */
  totalsDisagree: boolean;
  total: number | null;
}

/** What a receiver knows after some parts of one answer have arrived. */
export function partsStatus(seen: Iterable<PartMarker>): PartsStatus {
  let total: number | null = null;
  let totalsDisagree = false;
  const have = new Set<number>();
  for (const p of seen) {
    if (total === null) total = p.total;
    else if (p.total !== total) totalsDisagree = true;
    have.add(p.index);
  }
  if (total === null) return { complete: false, missing: [], totalsDisagree: false, total: null };
  const missing: number[] = [];
  for (let i = 1; i <= total; i++) if (!have.has(i)) missing.push(i);
  return { complete: missing.length === 0 && !totalsDisagree, missing, totalsDisagree, total };
}

export interface PartCount {
  /** Rows the reader got from this part. */
  rowsRead: number;
  /** The part's own end marker, or null when it had none. */
  declared: number | null;
}

export interface SetCount {
  /** Every part carried an end marker. */
  allDeclared: boolean;
  declared: number;
  rowsRead: number;
  /** Every part had a marker and the totals match. */
  agrees: boolean;
  /** Parts whose own marker is off, counting from 0 in the order given. */
  offParts: number[];
}

/**
 * The row count judged across the whole set. A writer asked for groups of 20
 * sometimes cuts a row early or late and still writes 20 on both links: each
 * part's own count is then off while no row is missing. Once every part is in,
 * the total is the better test. A part that was cut short still lowers it.
 */
export function countAcrossParts(parts: readonly PartCount[]): SetCount {
  let declared = 0;
  let rowsRead = 0;
  let allDeclared = parts.length > 0;
  const offParts: number[] = [];
  parts.forEach((p, i) => {
    rowsRead += p.rowsRead;
    if (p.declared === null) allDeclared = false;
    else {
      declared += p.declared;
      if (p.declared !== p.rowsRead) offParts.push(i);
    }
  });
  return { allDeclared, declared, rowsRead, agrees: allDeclared && declared === rowsRead, offParts };
}

/** The used-list key for one part of a granted link: the grant is spent once per part, not once in all. */
export function partUseId(grantId: string, part: PartMarker | null): string {
  return part === null ? grantId : `${grantId}.${part.index}`;
}
