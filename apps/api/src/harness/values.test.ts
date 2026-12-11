import { describe, expect, it } from 'vitest';

import { decodeValue } from './decode.js';
import {
  argsProblem,
  encodeArgs,
  encodeValue,
  signatureSchema,
  starterCode,
  valueProblem,
} from './index.js';

describe('valueProblem', () => {
  it.each([
    ['int', 2147483647],
    ['int', -2147483648],
    ['long', '-9223372036854775808'],
    ['double', -0.5],
    ['bool', false],
    ['string', 'héllo\nthere'],
    ['int[]', []],
    ['string[][]', [['a'], []]],
  ])('accepts %s %j', (type, value) => {
    expect(valueProblem(type, value)).toBeNull();
  });

  it.each([
    ['int', 2147483648],
    ['int', 1.5],
    ['long', 5],
    ['long', '9223372036854775808'],
    ['long', '007'],
    ['double', Number.NaN],
    ['bool', 1],
    ['string', 'a\0b'],
    ['int[]', 3],
    ['int[][]', [1]],
  ])('refuses %s %j', (type, value) => {
    expect(valueProblem(type, value)).not.toBeNull();
  });

  it('names the place inside a list', () => {
    expect(valueProblem('int[][]', [[1], [2, 'x']], 'grid')).toMatch(/^grid\[1\]\[1\]/);
  });
});

describe('argsProblem', () => {
  const signature = signatureSchema.parse({
    name: 'f',
    params: [
      { name: 'a', type: 'int' },
      { name: 'b', type: 'string' },
    ],
    returns: 'int',
  });
  it('needs one argument per parameter', () => {
    expect(argsProblem(signature, [1])).toMatch(/exactly 2/);
    expect(argsProblem(signature, [1, 'x'])).toBeNull();
  });
});

describe('signatureSchema', () => {
  const base = { name: 'twoSum', params: [{ name: 'nums', type: 'int[]' }], returns: 'int' };
  it('accepts a normal signature', () => {
    expect(signatureSchema.safeParse(base).success).toBe(true);
  });
  it.each([
    { ...base, name: 'TwoSum' },
    { ...base, name: 'class' },
    { ...base, name: 'cpMain' },
    { ...base, returns: 'int[][][]' },
    { ...base, params: [] },
    {
      ...base,
      params: [
        { name: 'a', type: 'int' },
        { name: 'a', type: 'int' },
      ],
    },
  ])('refuses %j', (signature) => {
    expect(signatureSchema.safeParse(signature).success).toBe(false);
  });
});

describe('encoding', () => {
  it('writes one token per line, list sizes first, text as bytes', () => {
    expect(encodeValue('int[][]', [[1, 2], []])).toBe('2\n2\n1\n2\n0\n');
    expect(encodeValue('string', 'é\n')).toBe('3\né\n\n');
    expect(encodeValue('bool[]', [true, false])).toBe('2\n1\n0\n');
    expect(encodeValue('double', 3)).toBe('3.0\n');
  });

  it('reads back what it writes', () => {
    const cases: [string, unknown][] = [
      ['string[]', ['a\nb', '', '🙂']],
      ['long[][]', [['-1', '9223372036854775807'], []]],
      ['double', 0.1],
    ];
    for (const [type, value] of cases)
      expect(decodeValue(type, Buffer.from(encodeValue(type, value)))).toEqual(value);
  });

  it('refuses output that is cut short or has extra lines', () => {
    expect(decodeValue('int[]', Buffer.from('3\n1\n2\n'))).toBeNull();
    expect(decodeValue('int', Buffer.from('1\n2\n'))).toBeNull();
    expect(decodeValue('int', Buffer.from('01\n'))).toBeNull();
    expect(decodeValue('string', Buffer.from('5\nab\n'))).toBeNull();
  });

  it('puts the arguments one after another', () => {
    const signature = signatureSchema.parse({
      name: 'f',
      params: [
        { name: 'a', type: 'int' },
        { name: 'b', type: 'string' },
      ],
      returns: 'int',
    });
    expect(encodeArgs(signature, [7, 'hi'])).toBe('7\n2\nhi\n');
  });
});

describe('starter code', () => {
  const signature = signatureSchema.parse({
    name: 'mergeRanges',
    params: [
      { name: 'ranges', type: 'int[][]' },
      { name: 'label', type: 'string' },
    ],
    returns: 'long[]',
  });
  it('uses each language’s own names and types', () => {
    expect(starterCode(signature, 'PYTHON')).toContain(
      'def merge_ranges(ranges: list[list[int]], label: str) -> list[int]:',
    );
    expect(starterCode(signature, 'TYPESCRIPT')).toContain(
      'function mergeRanges(ranges: number[][], label: string): bigint[]',
    );
    expect(starterCode(signature, 'JAVA')).toContain(
      'public long[] mergeRanges(int[][] ranges, String label)',
    );
    expect(starterCode(signature, 'CPP')).toContain(
      'vector<long long> mergeRanges(vector<vector<int>>& ranges, string label)',
    );
    expect(starterCode(signature, 'C')).toContain(
      'long long* mergeRanges(int** ranges, int rangesSize, int* rangesColSize, char* label, int* returnSize)',
    );
  });
});
