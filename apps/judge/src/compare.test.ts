import { describe, expect, it } from 'vitest';
import { decodeResult, matches, splitAtMarker } from './compare.js';

const buf = (s: string) => Buffer.from(s);

describe('decodeResult', () => {
  it('reads every kind of value', () => {
    expect(decodeResult('int', buf('-5\n'))).toEqual({ value: -5 });
    expect(decodeResult('long', buf('9223372036854775807\n'))).toEqual({
      value: '9223372036854775807',
    });
    expect(decodeResult('double', buf('0.10000000000000001\n'))).toEqual({ value: 0.1 });
    expect(decodeResult('bool[]', buf('2\n1\n0\n'))).toEqual({ value: [true, false] });
    expect(decodeResult('string[][]', buf('1\n2\n3\na\nb\n0\n\n'))).toEqual({
      value: [['a\nb', '']],
    });
  });

  it('refuses cut-short, extra or malformed output', () => {
    expect(decodeResult('int[]', buf('2\n1\n'))).toBeUndefined();
    expect(decodeResult('int', buf('1\n1\n'))).toBeUndefined();
    expect(decodeResult('int', buf('1.0\n'))).toBeUndefined();
    expect(decodeResult('bool', buf('true\n'))).toBeUndefined();
    expect(decodeResult('string', buf('4\nab\n'))).toBeUndefined();
  });
});

describe('matches', () => {
  it('compares in order by default', () => {
    expect(matches([1, 2], [1, 2], 'EXACT')).toBe(true);
    expect(matches([2, 1], [1, 2], 'EXACT')).toBe(false);
    expect(matches('9', '9', 'EXACT')).toBe(true);
  });

  it('allows a small error in doubles, never in integers', () => {
    expect(matches(0.30000000000000004, 0.3, 'EXACT')).toBe(true);
    expect(matches(1.5, 1.4, 'EXACT')).toBe(false);
    expect(matches(3, 4, 'EXACT')).toBe(false);
    expect(matches(Number.NaN, 1.5, 'EXACT')).toBe(false);
  });

  it('ignores the order of the outer list when asked', () => {
    expect(
      matches(
        [
          [3, 4],
          [1, 2],
        ],
        [
          [1, 2],
          [3, 4],
        ],
        'UNORDERED',
      ),
    ).toBe(true);
    expect(
      matches(
        [
          [4, 3],
          [1, 2],
        ],
        [
          [1, 2],
          [3, 4],
        ],
        'UNORDERED',
      ),
    ).toBe(false);
    expect(matches([1, 1, 2], [1, 2, 2], 'UNORDERED')).toBe(false);
  });
});

describe('splitAtMarker', () => {
  it("separates the person's own output from the result", () => {
    expect(splitAtMarker(buf('hi\n\n@@M@@\n5\n'), '@@M@@')).toEqual({
      printed: 'hi\n',
      result: buf('5\n'),
    });
    expect(splitAtMarker(buf('@@M@@\n5\n'), '@@M@@')).toBeUndefined();
  });
});
