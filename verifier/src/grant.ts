/**
 * Issued-link grants (decision 0003, PROPOSED).
 *
 * A grant is a short tag a site adds to the link it asks an assistant to write.
 * The assistant copies the link, tag included, and writes the data into the
 * fragment. When the link arrives, the receiving page recomputes the tag with a
 * key only it holds. A link that carries a good tag was issued by this site,
 * for this browser or account, a short time ago. A link that does not is one
 * anybody could have crafted, and the page asks before it changes anything.
 *
 * What the tag covers: the origin, the path, the expiry and every query
 * parameter except the tag itself, compared after decoding and sorting. So a
 * harmless re-encoding by the assistant does not break it, and a changed,
 * added or dropped parameter does. The fragment is not covered: the assistant
 * writes it, and the page checks it against the table shape the query names.
 *
 * What a grant does not do: it says nothing about whether the rows are right.
 * It bounds who asked and what shape was asked for. Keep effects undoable.
 *
 * This file uses only Web Crypto, URL and TextEncoder, so the same code runs in
 * Node 24 and in a browser.
 */

export const GRANT_PARAM = 'g';
/** Mixed into every tag, so a tag for this format can never be one for another. */
export const GRANT_CONTEXT = 'ailg1';
/** Tag length in bits for HMAC keys. A guess costs one click by the victim, so 80 is ample. */
export const DEFAULT_TAG_BITS = 80;
/** Longest grant value a reader will look at. An Ed25519 tag in hex is 128 characters. */
export const MAX_GRANT_LENGTH = 160;

export type GrantAlphabet = 'base32' | 'hex' | 'base64url';

export type GrantReason =
  | 'ok'
  /** No grant parameter on the link. */
  | 'missing'
  /** The value is not `<expiry>.<tag>` in the expected alphabet and length. */
  | 'malformed'
  /** More than one grant parameter. A link has one or none. */
  | 'repeated'
  /** The expiry has passed. */
  | 'expired'
  /** The tag does not match this key and this link: not issued here, or changed since. */
  | 'mismatch'
  /** A good tag that this receiver has already acted on. */
  | 'used';

export interface GrantCheck {
  ok: boolean;
  reason: GrantReason;
  /** The tag, for the receiver's used list. Present when the tag matched. */
  id?: string;
  /** Expiry in seconds since the epoch. Present when the value parsed. */
  expires?: number;
}

export interface MintOptions {
  /** An HMAC SHA-256 key, or an Ed25519 private key. */
  key: CryptoKey;
  /** The link to issue, without a grant. Any fragment is kept as it is. */
  url: string | URL;
  /** Expiry, in seconds since the epoch. */
  expires: number;
  /** How the tag is written. Default base32: lowercase letters and digits only. */
  alphabet?: GrantAlphabet;
  /** HMAC only: tag length in bits, 64 to 256 in steps of 8. Default 80. */
  bits?: number;
}

export interface CheckOptions {
  /** The HMAC key that minted the grant, or the Ed25519 public key. */
  key: CryptoKey;
  /** The link as it arrived. */
  url: string | URL;
  /** Now, in seconds since the epoch. */
  now: number;
  alphabet?: GrantAlphabet;
  bits?: number;
  /** The receiver's used list. Called only with a tag that matched. */
  isUsed?: (id: string) => boolean;
}

const encoder = new TextEncoder();
const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';
const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const HEX = '0123456789abcdef';
const EXPIRY = /^[0-9a-z]{1,9}$/;

function encodeBits(bytes: Uint8Array, alphabet: string, bitsPerChar: number): string {
  let out = '';
  let acc = 0;
  let have = 0;
  for (const byte of bytes) {
    acc = (acc << 8) | byte;
    have += 8;
    while (have >= bitsPerChar) {
      have -= bitsPerChar;
      out += alphabet[(acc >> have) & ((1 << bitsPerChar) - 1)];
    }
    acc &= (1 << have) - 1;
  }
  if (have > 0) out += alphabet[(acc << (bitsPerChar - have)) & ((1 << bitsPerChar) - 1)];
  return out;
}

function encodeTag(bytes: Uint8Array, alphabet: GrantAlphabet): string {
  if (alphabet === 'hex') return encodeBits(bytes, HEX, 4);
  if (alphabet === 'base64url') return encodeBits(bytes, BASE64URL, 6);
  return encodeBits(bytes, BASE32, 5);
}

function tagLength(byteLength: number, alphabet: GrantAlphabet): number {
  const per = alphabet === 'hex' ? 4 : alphabet === 'base64url' ? 6 : 5;
  return Math.ceil((byteLength * 8) / per);
}

function inAlphabet(text: string, alphabet: GrantAlphabet): boolean {
  const set = alphabet === 'hex' ? HEX : alphabet === 'base64url' ? BASE64URL : BASE32;
  for (const ch of text) if (!set.includes(ch)) return false;
  return true;
}

function isHmac(key: CryptoKey): boolean {
  return key.algorithm.name === 'HMAC';
}

function tagBytes(key: CryptoKey, bits: number | undefined): number {
  if (!isHmac(key)) return 64;
  const b = bits ?? DEFAULT_TAG_BITS;
  if (!Number.isInteger(b) || b < 64 || b > 256 || b % 8 !== 0) {
    throw new RangeError('grant tag bits must be 64 to 256 in steps of 8');
  }
  return b / 8;
}

/**
 * The exact text a tag is computed over. Parameters are compared decoded and
 * sorted by name, then value, so order and percent-encoding do not matter and
 * a repeated name is not lost.
 */
export function grantInput(url: URL, expiry: string): string {
  const pairs: Array<[string, string]> = [];
  for (const [name, value] of url.searchParams) {
    if (name !== GRANT_PARAM) pairs.push([name, value]);
  }
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const query = pairs.map(([n, v]) => `${encodeURIComponent(n)}=${encodeURIComponent(v)}`).join('&');
  return [GRANT_CONTEXT, url.origin, url.pathname, expiry, query].join('\n');
}

async function computeTag(key: CryptoKey, input: string, byteLength: number): Promise<Uint8Array> {
  const data = encoder.encode(input);
  const algorithm = isHmac(key) ? 'HMAC' : 'Ed25519';
  const full = new Uint8Array(await crypto.subtle.sign(algorithm, key, data));
  return full.slice(0, byteLength);
}

/** Add a grant to a link. Returns the link as text, fragment untouched. */
export async function mintGrant(opts: MintOptions): Promise<string> {
  const url = new URL(opts.url);
  if (!Number.isInteger(opts.expires) || opts.expires <= 0) throw new RangeError('expires must be whole seconds since the epoch');
  if (url.searchParams.has(GRANT_PARAM)) throw new Error('the link already carries a grant');
  const alphabet = opts.alphabet ?? 'base32';
  const expiry = opts.expires.toString(36);
  const tag = encodeTag(await computeTag(opts.key, grantInput(url, expiry), tagBytes(opts.key, opts.bits)), alphabet);
  // Appended by hand, so the rest of the link stays exactly as the URL parser spells it.
  const text = url.href;
  const hashAt = text.indexOf('#');
  const head = hashAt < 0 ? text : text.slice(0, hashAt);
  const tail = hashAt < 0 ? '' : text.slice(hashAt);
  return `${head}${url.search ? '&' : '?'}${GRANT_PARAM}=${expiry}.${tag}${tail}`;
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Check the grant on a link that arrived. Never throws on a hostile link; a
 * wrong key type or tag length is a caller error and does throw.
 */
export async function checkGrant(opts: CheckOptions): Promise<GrantCheck> {
  const alphabet = opts.alphabet ?? 'base32';
  const bytes = tagBytes(opts.key, opts.bits);
  let url: URL;
  try {
    url = new URL(opts.url);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  const values = url.searchParams.getAll(GRANT_PARAM);
  if (values.length === 0) return { ok: false, reason: 'missing' };
  if (values.length > 1) return { ok: false, reason: 'repeated' };
  let value = values[0];
  if (value.length > MAX_GRANT_LENGTH) return { ok: false, reason: 'malformed' };
  // Base32 and hex have one case. An assistant that shouts the tag still matches.
  if (alphabet !== 'base64url') value = value.toLowerCase();
  const dot = value.indexOf('.');
  if (dot < 1) return { ok: false, reason: 'malformed' };
  const expiry = value.slice(0, dot);
  const tag = value.slice(dot + 1);
  if (!EXPIRY.test(expiry) || tag.length !== tagLength(bytes, alphabet) || !inAlphabet(tag, alphabet)) {
    return { ok: false, reason: 'malformed' };
  }
  const expires = Number.parseInt(expiry, 36);
  if (isHmac(opts.key)) {
    const want = encodeTag(await computeTag(opts.key, grantInput(url, expiry), bytes), alphabet);
    if (!sameText(tag, want)) return { ok: false, reason: 'mismatch', expires };
  } else {
    const signature = decodeTag(tag, alphabet, bytes);
    const good = signature !== null &&
      (await crypto.subtle.verify('Ed25519', opts.key, signature, encoder.encode(grantInput(url, expiry))));
    if (!good) return { ok: false, reason: 'mismatch', expires };
  }
  // Expiry is checked after the tag, so "expired" is only ever said about a link this site issued.
  if (opts.now >= expires) return { ok: false, reason: 'expired', id: tag, expires };
  if (opts.isUsed?.(tag)) return { ok: false, reason: 'used', id: tag, expires };
  return { ok: true, reason: 'ok', id: tag, expires };
}

function decodeTag(tag: string, alphabet: GrantAlphabet, byteLength: number): Uint8Array | null {
  const set = alphabet === 'hex' ? HEX : alphabet === 'base64url' ? BASE64URL : BASE32;
  const per = alphabet === 'hex' ? 4 : alphabet === 'base64url' ? 6 : 5;
  const out = new Uint8Array(byteLength);
  let acc = 0;
  let have = 0;
  let at = 0;
  for (const ch of tag) {
    const v = set.indexOf(ch);
    if (v < 0) return null;
    acc = (acc << per) | v;
    have += per;
    if (have >= 8) {
      have -= 8;
      if (at >= byteLength) return null;
      out[at++] = (acc >> have) & 0xff;
    }
    acc &= (1 << have) - 1;
  }
  // Leftover bits must be zero, so a tag has one spelling.
  return at === byteLength && acc === 0 ? out : null;
}

/**
 * A key that lives in one browser and cannot be read out of it. A grant minted
 * with it only checks out in that same browser, which is the binding a link
 * that saves on arrival needs. Store the CryptoKey itself (IndexedDB keeps it
 * non-extractable); never export it.
 */
export function generateDeviceKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign']) as Promise<CryptoKey>;
}

/** An HMAC key from raw bytes, for a server that holds one secret. At least 32 bytes. */
export function importGrantKey(raw: Uint8Array): Promise<CryptoKey> {
  if (raw.length < 32) throw new RangeError('a grant key needs at least 32 bytes');
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

/**
 * One key per account from one server secret, so a grant minted for one
 * account does not check out for another. The account id never leaves the
 * server and is not in the link.
 */
export async function deriveAccountKey(serverKey: CryptoKey, accountId: string): Promise<CryptoKey> {
  const material = await crypto.subtle.sign('HMAC', serverKey, encoder.encode(`${GRANT_CONTEXT}\naccount\n${accountId}`));
  return crypto.subtle.importKey('raw', material, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}
