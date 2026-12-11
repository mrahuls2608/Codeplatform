import { parseType, type BaseType, type Signature } from './types.js';

const INT_MIN = -(2 ** 31);
const INT_MAX = 2 ** 31 - 1;
const LONG_MIN = -(2n ** 63n);
const LONG_MAX = 2n ** 63n - 1n;
const MAX_STRING_BYTES = 1_000_000;

/** Says what's wrong with a value for a type, or null when it fits. */
export function valueProblem(type: string, value: unknown, path = 'value'): string | null {
  const { base, depth } = parseType(type);
  return check(base, depth, value, path);
}

function check(base: BaseType, depth: number, value: unknown, path: string): string | null {
  if (depth > 0) {
    if (!Array.isArray(value)) return `${path} must be a list`;
    for (const [i, item] of value.entries()) {
      const problem = check(base, depth - 1, item, `${path}[${i}]`);
      if (problem) return problem;
    }
    return null;
  }
  switch (base) {
    case 'int':
      return Number.isInteger(value) && (value as number) >= INT_MIN && (value as number) <= INT_MAX
        ? null
        : `${path} must be a whole number from ${INT_MIN} to ${INT_MAX}`;
    case 'long': {
      if (typeof value !== 'string' || !/^-?(0|[1-9]\d{0,18})$/.test(value))
        return `${path} must be a whole number written as a string, like "-12"`;
      const n = BigInt(value);
      return n >= LONG_MIN && n <= LONG_MAX ? null : `${path} is outside the 64-bit range`;
    }
    case 'double':
      return typeof value === 'number' && Number.isFinite(value)
        ? null
        : `${path} must be a number`;
    case 'bool':
      return typeof value === 'boolean' ? null : `${path} must be true or false`;
    case 'string':
      if (typeof value !== 'string') return `${path} must be text`;
      if (value.includes('\0')) return `${path} cannot contain a NUL character`;
      return Buffer.byteLength(value) <= MAX_STRING_BYTES ? null : `${path} is too long`;
  }
}

/** Checks a test's arguments against the signature. */
export function argsProblem(signature: Signature, args: unknown): string | null {
  if (!Array.isArray(args) || args.length !== signature.params.length)
    return `Give exactly ${signature.params.length} arguments`;
  for (const [i, param] of signature.params.entries()) {
    const problem = valueProblem(param.type, args[i], param.name);
    if (problem) return problem;
  }
  return null;
}

/**
 * Writes values in the format every wrapper reads: one token per line, a list's length before its
 * items, and text as its byte length on one line followed by the bytes and a newline.
 */
export function encodeValue(type: string, value: unknown): string {
  const { base, depth } = parseType(type);
  const out: string[] = [];
  write(base, depth, value, out);
  return out.join('');
}

function write(base: BaseType, depth: number, value: unknown, out: string[]): void {
  if (depth > 0) {
    const list = value as unknown[];
    out.push(`${list.length}\n`);
    for (const item of list) write(base, depth - 1, item, out);
    return;
  }
  switch (base) {
    case 'int':
    case 'long':
      out.push(`${String(value)}\n`);
      return;
    case 'double':
      out.push(`${formatDouble(value as number)}\n`);
      return;
    case 'bool':
      out.push(value ? '1\n' : '0\n');
      return;
    case 'string':
      out.push(`${Buffer.byteLength(value as string)}\n${value as string}\n`);
      return;
  }
}

/** Shortest text that reads back as the same double, always with a dot or exponent. */
function formatDouble(value: number): string {
  const text = String(value);
  return /[.e]/.test(text) ? text : `${text}.0`;
}

/** The whole standard input for one test. */
export function encodeArgs(signature: Signature, args: unknown[]): string {
  return signature.params.map((param, i) => encodeValue(param.type, args[i])).join('');
}
