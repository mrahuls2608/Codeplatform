import { parseType, type BaseType } from './types.js';

/**
 * Reads a value written in the wrapper's output format back into JSON. Returns null when the text
 * isn't a valid value of the type. The judge has its own copy; this one is for tests and checks.
 */
export function decodeValue(type: string, text: Buffer): unknown {
  const { base, depth } = parseType(type);
  const state = { at: 0 };
  try {
    const value = read(base, depth, text, state);
    return state.at === text.length ? value : null;
  } catch {
    return null;
  }
}

function line(text: Buffer, state: { at: number }): string {
  const end = text.indexOf(10, state.at);
  if (end < 0) throw new Error('missing newline');
  const value = text.toString('utf8', state.at, end);
  state.at = end + 1;
  return value;
}

function read(base: BaseType, depth: number, text: Buffer, state: { at: number }): unknown {
  if (depth > 0) {
    const size = line(text, state);
    if (!/^(0|[1-9]\d{0,8})$/.test(size)) throw new Error('bad size');
    return Array.from({ length: Number(size) }, () => read(base, depth - 1, text, state));
  }
  const token = base === 'string' ? '' : line(text, state);
  switch (base) {
    case 'int':
    case 'long':
      if (!/^-?(0|[1-9]\d*)$/.test(token)) throw new Error('bad integer');
      return base === 'int' ? Number(token) : BigInt(token).toString();
    case 'double': {
      const lower = token.toLowerCase();
      if (lower === 'nan' || lower === '-nan') return Number.NaN;
      if (lower === 'inf' || lower === 'infinity') return Number.POSITIVE_INFINITY;
      if (lower === '-inf' || lower === '-infinity') return Number.NEGATIVE_INFINITY;
      if (!/^-?\d+(\.\d*)?([eE][+-]?\d+)?$/.test(token)) throw new Error('bad double');
      return Number(token);
    }
    case 'bool':
      if (token !== '0' && token !== '1') throw new Error('bad bool');
      return token === '1';
    case 'string': {
      const size = line(text, state);
      if (!/^(0|[1-9]\d{0,8})$/.test(size)) throw new Error('bad size');
      const end = state.at + Number(size);
      if (text[end] !== 10) throw new Error('bad string');
      const value = text.toString('utf8', state.at, end);
      state.at = end + 1;
      return value;
    }
  }
}
