/**
 * Reads the wrapper's result and compares it with the expected value. The judge keeps its
 * own copy of the reader (D-19); the API's harness tests check the format from the other side.
 */

type Base = 'int' | 'long' | 'double' | 'bool' | 'string';

function parseType(type: string): { base: Base; depth: number } {
  const match = /^(int|long|double|bool|string)((?:\[\]){0,2})$/.exec(type);
  if (!match) throw new Error(`Unknown type: ${type}`);
  return { base: match[1] as Base, depth: match[2]!.length / 2 };
}

type State = { at: number };

function line(text: Buffer, state: State): string {
  const end = text.indexOf(10, state.at);
  if (end < 0) throw new Error('missing newline');
  const value = text.toString('utf8', state.at, end);
  state.at = end + 1;
  return value;
}

function size(text: Buffer, state: State): number {
  const token = line(text, state);
  if (!/^(0|[1-9]\d{0,8})$/.test(token)) throw new Error('bad size');
  return Number(token);
}

function read(base: Base, depth: number, text: Buffer, state: State): unknown {
  if (depth > 0)
    return Array.from({ length: size(text, state) }, () => read(base, depth - 1, text, state));
  if (base === 'string') {
    const n = size(text, state);
    if (text[state.at + n] !== 10) throw new Error('bad string');
    const value = text.toString('utf8', state.at, state.at + n);
    state.at += n + 1;
    return value;
  }
  const token = line(text, state);
  if (base === 'int' || base === 'long') {
    if (!/^-?(0|[1-9]\d*)$/.test(token)) throw new Error('bad integer');
    return base === 'int' ? Number(token) : BigInt(token).toString();
  }
  if (base === 'bool') {
    if (token !== '0' && token !== '1') throw new Error('bad bool');
    return token === '1';
  }
  const lower = token.toLowerCase();
  if (lower === 'nan' || lower === '-nan') return Number.NaN;
  if (lower === 'inf' || lower === 'infinity') return Number.POSITIVE_INFINITY;
  if (lower === '-inf' || lower === '-infinity') return Number.NEGATIVE_INFINITY;
  if (!/^-?\d+(\.\d*)?([eE][+-]?\d+)?$/.test(token)) throw new Error('bad double');
  return Number(token);
}

/** The returned value as JSON, or undefined when the output isn't a valid value of the type. */
export function decodeResult(type: string, text: Buffer): { value: unknown } | undefined {
  const { base, depth } = parseType(type);
  const state = { at: 0 };
  try {
    const value = read(base, depth, text, state);
    return state.at === text.length ? { value } : undefined;
  } catch {
    return undefined;
  }
}

/** Doubles match when they're within 1e-6, absolute or relative. */
const DOUBLE_TOLERANCE = 1e-6;

function equal(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    if (Number.isInteger(a) && Number.isInteger(b)) return a === b;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return a === b;
    return Math.abs(a - b) <= DOUBLE_TOLERANCE * Math.max(1, Math.abs(b));
  }
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((item, i) => equal(item, b[i]));
  return a === b;
}

/** A stable key for sorting, so UNORDERED can compare lists as multisets. */
const sortKey = (value: unknown) => JSON.stringify(value);

/**
 * EXACT compares in order. UNORDERED ignores the order of the outer list only, which is
 * what "return all pairs in any order" questions need.
 */
export function matches(
  returned: unknown,
  expected: unknown,
  compare: 'EXACT' | 'UNORDERED',
): boolean {
  if (compare === 'UNORDERED' && Array.isArray(returned) && Array.isArray(expected)) {
    if (returned.length !== expected.length) return false;
    const a = [...(returned as unknown[])].sort((x, y) => sortKey(x).localeCompare(sortKey(y)));
    const b = [...(expected as unknown[])].sort((x, y) => sortKey(x).localeCompare(sortKey(y)));
    return a.every((item, i) => equal(item, b[i]));
  }
  return equal(returned, expected);
}

/** Splits standard output at the marker line: the person's own output, then the result. */
export function splitAtMarker(
  stdout: Buffer,
  marker: string,
): { printed: string; result: Buffer } | undefined {
  const tag = Buffer.from(`\n${marker}\n`);
  const at = stdout.indexOf(tag);
  if (at < 0) return undefined;
  return {
    printed: stdout.subarray(0, at).toString('utf8'),
    result: stdout.subarray(at + tag.length),
  };
}
