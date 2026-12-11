/**
 * Splitting standard output and comparing results, for the hosted backup
 * runner. The judge keeps its own copy (apps/judge/src/compare.ts, D-19).
 */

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

const sortKey = (value: unknown) => JSON.stringify(value);

/** EXACT compares in order; UNORDERED ignores the order of the outer list only. */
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

/** The person's own output, then the result after the marker line. */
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
