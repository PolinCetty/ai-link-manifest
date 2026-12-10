import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalize } from '../src/jcs.ts';

// RFC 8785 section 3.2.2 (input) and section 3.2.3 (expected output).
test('RFC 8785 sample: numbers, string escapes and literals', () => {
  const input = String.raw`{
    "numbers": [333333333.33333329, 1E30, 4.50, 2e-3, 0.000000000000000000000000001],
    "string": "\u20ac$\u000F\u000aA'\u0042\u0022\u005c\\\"\/",
    "literals": [null, true, false]
  }`;
  const expected = String.raw`{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],"string":"€$\u000f\nA'B\"\\\\\"/"}`;
  assert.equal(canonicalize(JSON.parse(input)), expected);
});

// RFC 8785 section 3.2.3: members sort by UTF-16 code units, so the emoji
// (a surrogate pair starting 0xD83D) sorts before U+FB33.
test('RFC 8785 sorting example', () => {
  const input = String.raw`{
    "\u20ac": "Euro Sign",
    "\r": "Carriage Return",
    "\ufb33": "Hebrew Letter Dalet With Dagesh",
    "1": "One",
    "\ud83d\ude00": "Emoji: Grinning Face",
    "\u0080": "Control",
    "\u00f6": "Latin Small Letter O With Diaeresis"
  }`;
  const order = [
    'Carriage Return',
    'One',
    'Control',
    'Latin Small Letter O With Diaeresis',
    'Euro Sign',
    'Emoji: Grinning Face',
    'Hebrew Letter Dalet With Dagesh',
  ];
  const out = canonicalize(JSON.parse(input));
  const positions = order.map((value) => out.indexOf(`"${value}"`));
  assert.ok(positions.every((p) => p > 0), out);
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, out);
  assert.ok(out.startsWith(String.raw`{"\r":"Carriage Return","1":"One",`), out);
});

// RFC 8785 appendix B: IEEE 754 bit patterns and their serializations.
const APPENDIX_B: Array<[string, string | null]> = [
  ['0000000000000000', '0'],
  ['8000000000000000', '0'],
  ['0000000000000001', '5e-324'],
  ['8000000000000001', '-5e-324'],
  ['7fefffffffffffff', '1.7976931348623157e+308'],
  ['ffefffffffffffff', '-1.7976931348623157e+308'],
  ['4340000000000000', '9007199254740992'],
  ['c340000000000000', '-9007199254740992'],
  ['4430000000000000', '295147905179352830000'],
  ['7fffffffffffffff', null],
  ['7ff0000000000000', null],
  ['44b52d02c7e14af5', '9.999999999999997e+22'],
  ['44b52d02c7e14af6', '1e+23'],
  ['44b52d02c7e14af7', '1.0000000000000001e+23'],
  ['444b1ae4d6e2ef4e', '999999999999999700000'],
  ['444b1ae4d6e2ef4f', '999999999999999900000'],
  ['444b1ae4d6e2ef50', '1e+21'],
  ['3eb0c6f7a0b5ed8c', '9.999999999999997e-7'],
  ['3eb0c6f7a0b5ed8d', '0.000001'],
  ['41b3de4355555553', '333333333.3333332'],
  ['41b3de4355555554', '333333333.33333325'],
  ['41b3de4355555555', '333333333.3333333'],
  ['41b3de4355555556', '333333333.3333334'],
  ['41b3de4355555557', '333333333.33333343'],
  ['becbf647612f3696', '-0.0000033333333333333333'],
  ['43143ff3c1cb0959', '1424953923781206.2'],
];

function doubleFromHex(hex: string): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setBigUint64(0, BigInt(`0x${hex}`));
  return view.getFloat64(0);
}

for (const [hex, expected] of APPENDIX_B) {
  test(`RFC 8785 appendix B: ${hex} -> ${expected ?? 'error'}`, () => {
    const value = doubleFromHex(hex);
    if (expected === null) assert.throws(() => canonicalize(value), TypeError);
    else assert.equal(canonicalize(value), expected);
  });
}

test('lone surrogates end canonicalization with an error (RFC 8785 section 3.2.2.2)', () => {
  assert.throws(() => canonicalize('\ud800'), TypeError);
  assert.throws(() => canonicalize(JSON.parse('{"a":"\\udc00"}')), TypeError);
  assert.throws(() => canonicalize(JSON.parse('{"\\ud800":1}')), TypeError);
});

test('values JSON cannot hold are refused', () => {
  for (const value of [undefined, () => 1, 1n, Symbol('s'), new Date(0), new Map(), [1, , 3]]) {
    assert.throws(() => canonicalize(value), TypeError);
  }
});

test('nested values sort at every level, arrays keep their order', () => {
  assert.equal(canonicalize({ b: [3, { d: 2, c: 1 }], a: 'x' }), '{"a":"x","b":[3,{"c":1,"d":2}]}');
});

test('member order and whitespace do not change the canonical form', () => {
  const pretty = '{\n  "z": [1, 2],\n  "a": { "y": true, "b": null }\n}';
  const compact = '{"a":{"b":null,"y":true},"z":[1,2]}';
  assert.equal(canonicalize(JSON.parse(pretty)), compact);
  assert.equal(canonicalize(JSON.parse(compact)), compact);
});

test('DEL and the line and paragraph separators are written as themselves', () => {
  assert.equal(canonicalize('\u007f\u2028\u2029'), '"\u007f\u2028\u2029"');
});
