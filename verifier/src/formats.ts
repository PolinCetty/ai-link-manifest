/**
 * Payload formats. v0 defines one, "pipe-rows", and defines it minimally.
 *
 * Assumptions, to be confirmed in SPEC.md:
 *
 * - The payload is UTF-8 text (checked before this runs).
 * - Rows are separated by a line feed. A carriage return directly before a
 *   line feed is part of the line break, so CRLF also works.
 * - Fields within a row are separated by "|". There is no escape for a "|"
 *   inside a field.
 * - Rows may have different numbers of fields, and fields may be empty. Real
 *   rows arrive short when an assistant leaves out trailing fields, and the
 *   page reading them copes with that, so the format does not require a width.
 * - Blank lines are skipped. They carry nothing and are not rows.
 * - No control characters (Unicode category Cc, which includes tab, NUL, a lone
 *   carriage return, DEL and the C1 range) anywhere except the line breaks.
 * - An empty payload is valid and holds zero rows.
 */

export type FormatResult = { ok: true; rows: string[][] } | { ok: false; message: string };

const CONTROL = /\p{Cc}/u;

export function parsePipeRows(text: string): FormatResult {
  const rows: string[][] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (CONTROL.test(line)) return { ok: false, message: `line ${i + 1} holds a control character` };
    if (line !== '') rows.push(line.split('|'));
  }
  return { ok: true, rows };
}

/** Format name to parser. A manifest may only name a format listed here. */
export const FORMATS: Record<string, (text: string) => FormatResult> = {
  'pipe-rows': parsePipeRows,
};
