import { Buffer } from 'node:buffer';

const BASE64URL = /^[A-Za-z0-9_-]*$/;
const HEX_PAIR = /^[0-9A-Fa-f]{2}$/;
const utf8Encoder = new TextEncoder();
const strictUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** Base64url (RFC 4648 section 5) without padding. */
export function base64urlEncode(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

/**
 * Strict base64url decoding: only the base64url alphabet, no padding, and only
 * the canonical spelling of the bytes (unused trailing bits are zero). Anything
 * else returns null, so a value has exactly one accepted spelling.
 */
export function base64urlDecode(text: string): Uint8Array | null {
  if (!BASE64URL.test(text) || text.length % 4 === 1) return null;
  const bytes = Buffer.from(text, 'base64url');
  return bytes.toString('base64url') === text ? new Uint8Array(bytes) : null;
}

/**
 * Percent-decoding as RFC 3986 defines it. Each "%XX" becomes one byte and
 * every other character stands for its own UTF-8 bytes. A "%" that is not
 * followed by two hex digits returns null. A "+" stays a "+" (it is not a space).
 */
export function percentDecode(text: string): Uint8Array | null {
  const out: number[] = [];
  let i = 0;
  while (i < text.length) {
    const unit = text.charCodeAt(i);
    if (unit === 0x25) {
      const pair = text.slice(i + 1, i + 3);
      if (!HEX_PAIR.test(pair)) return null;
      out.push(Number.parseInt(pair, 16));
      i += 3;
    } else if (unit < 0x80) {
      out.push(unit);
      i += 1;
    } else {
      // The WHATWG parser leaves only ASCII in a query or fragment, so this
      // branch is for callers who pass raw text.
      const char = String.fromCodePoint(text.codePointAt(i) ?? unit);
      for (const byte of utf8Encoder.encode(char)) out.push(byte);
      i += char.length;
    }
  }
  return Uint8Array.from(out);
}

/** UTF-8 bytes to text, or null when the bytes are not well-formed UTF-8. */
export function utf8Decode(bytes: Uint8Array): string | null {
  try {
    return strictUtf8.decode(bytes);
  } catch {
    return null;
  }
}

/** Text to UTF-8 bytes. */
export function utf8Encode(text: string): Uint8Array {
  return utf8Encoder.encode(text);
}
