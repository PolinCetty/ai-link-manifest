/**
 * Writes the signed manifests and the key sets under test-vectors/.
 *
 *   npm run vectors          write them
 *   npm run vectors:check    exit 1 if any file differs from what this writes
 *
 * Every signature comes from the RFC 8032 TEST 1 key, a published test key
 * (see test/support/rfc8032.ts). Ed25519 signatures are deterministic and the
 * JWS header is fixed, so each run writes the same bytes. The cases themselves,
 * must-pass.json and must-fail.json, are written by hand.
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { signJws, signManifest } from '../src/sign.ts';
import { signingPayload } from '../src/signature.ts';
import { TEST1, TEST2, test1PrivateKey } from '../test/support/rfc8032.ts';

export const VECTORS_DIR = fileURLToPath(new URL('../../test-vectors/', import.meta.url));

/** Stands in for SPEC.md's "<hash of the prompt text>". It is not a real prompt. */
export const ILLUSTRATIVE_PROMPT = 'Illustrative prompt text for the test vectors. Not a real prompt.\n';

const YEAR_2000 = 946684800; // 2000-01-01T00:00:00Z
const YEAR_2100 = 4102444800; // 2100-01-01T00:00:00Z

interface DraftLink {
  id: string;
  purpose: string;
  template: string;
  query?: Record<string, { enum?: string[]; pattern?: string }>;
  payload?: { in: string; param: string; format: string; max_bytes: number; data: string[] };
  effect: string;
  redirects: boolean;
}

interface Draft {
  [member: string]: unknown;
  version: string;
  origin: string;
  keys: string;
  links: DraftLink[];
  contact: string;
}

/** SPEC.md's example manifest ("The manifest"), with a real hash in place of the placeholder. */
export function prospectsExample(): Draft {
  return {
    version: '0.1',
    origin: 'https://prospects.fyi',
    keys: 'https://prospects.fyi/.well-known/http-message-signatures-directory',
    links: [
      {
        id: 'save-list',
        purpose: "Save companies the assistant found to the user's account",
        template: 'https://prospects.fyi/add{?k,v,mode}',
        query: {
          k: { enum: ['shipper', 'carrier', 'general'] },
          v: { pattern: '^[a-z0-9-]{1,24}$' },
          mode: { enum: ['people'] },
        },
        payload: { in: 'fragment', param: 'd', format: 'pipe-rows', max_bytes: 60000, data: ['business-contact'] },
        effect: 'write-with-undo',
        redirects: false,
      },
    ],
    prompts: [
      {
        id: 'find',
        url: 'https://prospects.fyi/prompts/find.txt',
        sha256: createHash('sha256').update(ILLUSTRATIVE_PROMPT, 'utf8').digest('hex'),
        returns: ['save-list'],
        memory: false,
      },
    ],
    contact: 'security@prospects.fyi',
  };
}

/** A second origin: a confirm link with a tiny cap and a read-only link with no payload. */
export function exampleComManifest(): Draft {
  return {
    version: '0.1',
    origin: 'https://example.com',
    keys: 'https://example.com/.well-known/http-message-signatures-directory',
    links: [
      {
        id: 'save-short-list',
        purpose: 'Save a short list of companies once the user confirms on the page',
        template: 'https://example.com/save{?list}',
        query: { list: { pattern: '^[a-z]{1,8}$' } },
        payload: { in: 'fragment', param: 'rows', format: 'pipe-rows', max_bytes: 16, data: ['business-contact'] },
        effect: 'confirm',
        redirects: false,
      },
      {
        id: 'open-lists',
        purpose: "Open the user's saved lists",
        template: 'https://example.com/lists',
        effect: 'none',
        redirects: false,
      },
    ],
    contact: 'https://example.com/security',
  };
}

/**
 * A third origin, invented: two read-only links whose paths end in a slash, and a query pattern
 * with a repeat inside a repeat (decision 0004). A path that ends in a slash is where a link
 * that goes on with dot segments used to get through.
 */
export function filesExample(): Draft {
  return {
    version: '0.1',
    origin: 'https://files.example',
    keys: 'https://files.example/.well-known/http-message-signatures-directory',
    links: [
      {
        id: 'open-home',
        purpose: 'Open the home page',
        template: 'https://files.example/',
        effect: 'none',
        redirects: false,
      },
      {
        id: 'open-folder',
        purpose: 'Open the shared folder on one of its tabs',
        template: 'https://files.example/dir/{?tab}',
        query: { tab: { pattern: '(?:[a-z]+-)*[a-z]+' } },
        effect: 'none',
        redirects: false,
      },
    ],
    contact: 'https://files.example/security',
  };
}

function firstLink(draft: Draft): DraftLink {
  const link = draft.links[0];
  if (link === undefined) throw new Error('the example has no link');
  return link;
}

/** Published path under test-vectors/ to file text. */
export function buildVectorFiles(): Map<string, string> {
  const key = test1PrivateKey();
  const sign = (draft: Draft): Draft => signManifest(draft, key);
  const ed25519 = (x: string, extra: Record<string, unknown> = {}) => ({ kty: 'OKP', crv: 'Ed25519', x, ...extra });
  const files = new Map<string, unknown>();

  // Key sets.
  files.set('key-sets/rfc8032-test1.json', { keys: [ed25519(TEST1.x)] });
  files.set('key-sets/rfc8032-test1-directory.json', {
    keys: [
      // RFC 7517 appendix A.1's example EC key: another key type, which is skipped.
      {
        kty: 'EC',
        crv: 'P-256',
        x: 'MKBCTNIcKUSDii11ySs3526iDZ8AiTo7Tu6KPAqv7D4',
        y: '4Etl6SRW2YiLUrN5vfvVHuhp7x8PxltmWWlbbM4IFyM',
        use: 'enc',
        kid: '1',
      },
      // Shaped like the Ed25519 example in the Web Bot Auth directory draft.
      { kty: 'OKP', crv: 'Ed25519', kid: TEST1.thumbprint, x: TEST1.x, use: 'sig', nbf: YEAR_2000, exp: YEAR_2100 },
    ],
  });
  files.set('key-sets/rfc8032-test2.json', { keys: [ed25519(TEST2.x)] });
  files.set('key-sets/rfc8032-test1-expired.json', { keys: [ed25519(TEST1.x, { exp: YEAR_2000 })] });
  files.set('key-sets/rfc8032-test1-not-yet-valid.json', { keys: [ed25519(TEST1.x, { nbf: YEAR_2100 })] });
  files.set('key-sets/not-a-jwks.json', { keys: ed25519(TEST1.x) });

  // Manifests that pass.
  files.set('manifests/prospects-fyi.json', sign(prospectsExample()));
  files.set('manifests/example-com.json', sign(exampleComManifest()));
  files.set('manifests/files-example.json', sign(filesExample()));

  // Manifests that fail, each on one rule.
  files.set('manifests/not-an-object.json', ['a manifest must be a JSON object']);
  files.set('manifests/prospects-fyi-unsigned.json', prospectsExample());

  const widened = sign(prospectsExample());
  const widenedPayload = firstLink(widened).payload;
  if (widenedPayload === undefined) throw new Error('the example has no payload');
  widenedPayload.max_bytes = 600000; // changed after signing
  files.set('manifests/prospects-fyi-widened-after-signing.json', widened);

  // "alg": "none" with a real 64-byte Ed25519 signature, so the header is the only broken rule.
  const algNone = prospectsExample();
  const jws = signJws({ alg: 'none', kid: TEST1.thumbprint }, signingPayload(algNone), key);
  files.set('manifests/prospects-fyi-alg-none.json', { ...algNone, signature: `${jws.protectedB64}..${jws.signatureB64}` });

  files.set('manifests/prospects-fyi-version-0.2.json', sign({ ...prospectsExample(), version: '0.2' }));

  const andOperator = prospectsExample();
  firstLink(andOperator).template = 'https://prospects.fyi/add{&k,v,mode}';
  files.set('manifests/prospects-fyi-and-operator-template.json', sign(andOperator));

  const redirects = prospectsExample();
  firstLink(redirects).redirects = true;
  files.set('manifests/prospects-fyi-redirects-true.json', sign(redirects));

  files.set(
    'manifests/prospects-fyi-keys-elsewhere.json',
    sign({ ...prospectsExample(), keys: 'https://keys.example/.well-known/http-message-signatures-directory' }),
  );

  // A pattern outside the subset a verifier matches (decision 0004): a lookahead.
  const lookahead = filesExample();
  const folder = lookahead.links[1];
  if (folder === undefined) throw new Error('the example has no second link');
  folder.query = { tab: { pattern: '^(?=[a-z])[a-z-]{1,24}$' } };
  files.set('manifests/files-example-lookahead-pattern.json', sign(lookahead));

  // The manifest's own times (decision 0001, amended): signed, so they cannot be stretched.
  const YEAR_1999 = YEAR_2000 - 365 * 86400;
  files.set('manifests/prospects-fyi-window-2000-2100.json', sign({ ...prospectsExample(), issued: YEAR_2000, expires: YEAR_2100 }));
  files.set('manifests/prospects-fyi-expired.json', sign({ ...prospectsExample(), issued: YEAR_1999, expires: YEAR_2000 }));
  files.set('manifests/prospects-fyi-not-yet-issued.json', sign({ ...prospectsExample(), issued: YEAR_2100, expires: YEAR_2100 + 86400 }));

  const out = new Map<string, string>();
  for (const [path, value] of files) out.set(path, `${JSON.stringify(value, null, 2)}\n`);

  // Text cases: files that only fail when read as text, because JSON.parse keeps the last
  // of two members with the same name and so hands verify() the signed value.
  const insertBefore = (path: string, member: string, extra: string, indent = '  '): string => {
    const text = out.get(path);
    if (text === undefined || !text.includes(member)) throw new Error(`${path} has no ${member}`);
    return text.replace(member, `${extra}\n${indent}${member}`);
  };
  out.set(
    'manifests/prospects-fyi-duplicate-origin.json',
    insertBefore('manifests/prospects-fyi.json', '"origin":', '"origin": "https://evil.example",'),
  );
  out.set(
    'key-sets/rfc8032-test1-duplicate-kty.json',
    insertBefore('key-sets/rfc8032-test1.json', '"kty":', '"kty": "EC",', '      '),
  );
  return out;
}

/** Files in the generated folders that this script does not write. */
function strayFiles(expected: Map<string, string>): string[] {
  const stray: string[] = [];
  for (const folder of ['key-sets', 'manifests']) {
    for (const name of readdirSync(join(VECTORS_DIR, folder))) {
      if (!expected.has(`${folder}/${name}`)) stray.push(`${folder}/${name}`);
    }
  }
  return stray;
}

// import.meta.main is Node 24; the cast keeps older @types/node happy.
if ((import.meta as ImportMeta & { main?: boolean }).main) {
  const files = buildVectorFiles();
  if (process.argv.includes('--check')) {
    const problems: string[] = [];
    for (const [path, text] of files) {
      let current: string | null = null;
      try {
        current = readFileSync(join(VECTORS_DIR, path), 'utf8');
      } catch {
        current = null;
      }
      if (current !== text) problems.push(`out of date: test-vectors/${path}`);
    }
    for (const path of strayFiles(files)) problems.push(`not written by the generator: test-vectors/${path}`);
    if (problems.length > 0) {
      console.error(`${problems.join('\n')}\nRun "npm run vectors" in verifier/ and review the diff.`);
      process.exit(1);
    }
    console.log(`test-vectors: ${files.size} generated files are up to date`);
  } else {
    for (const [path, text] of files) {
      const file = join(VECTORS_DIR, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    console.log(`test-vectors: wrote ${files.size} files`);
  }
}
