import { parseType, type Signature } from '../types.js';

const tsTypes = {
  int: 'number',
  long: 'bigint',
  double: 'number',
  bool: 'boolean',
  string: 'string',
} as const;
const jsDocTypes = {
  int: 'number',
  long: 'bigint',
  double: 'number',
  bool: 'boolean',
  string: 'string',
} as const;

function tsType(type: string): string {
  const { base, depth } = parseType(type);
  return tsTypes[base] + '[]'.repeat(depth);
}

export function javascriptStarter(signature: Signature): string {
  const docs = signature.params.map((p) => {
    const { base, depth } = parseType(p.type);
    return ` * @param {${jsDocTypes[base]}${'[]'.repeat(depth)}} ${p.name}`;
  });
  const { base, depth } = parseType(signature.returns);
  const params = signature.params.map((p) => p.name).join(', ');
  return `/**\n${docs.join('\n')}\n * @return {${jsDocTypes[base]}${'[]'.repeat(depth)}}\n */\nfunction ${signature.name}(${params}) {\n  // Write your code here\n}\n`;
}

export function typescriptStarter(signature: Signature): string {
  const params = signature.params.map((p) => `${p.name}: ${tsType(p.type)}`).join(', ');
  return `function ${signature.name}(${params}): ${tsType(signature.returns)} {\n  // Write your code here\n}\n`;
}

function reader(type: string): string {
  const { base, depth } = parseType(type);
  let fn = `cpR.${base}`;
  for (let i = 0; i < depth; i++) fn = `cpList(${fn})`;
  return fn;
}

/** The same wrapper runs JavaScript and, once esbuild has removed the types, TypeScript. */
export function javascriptProgram(signature: Signature, code: string, marker: string): string {
  const { base, depth } = parseType(signature.returns);
  const args = signature.params.map((p) => `${reader(p.type)}()`).join(', ');
  return `${code}

;(function cpMain() {
  const cpFs = require('fs');
  const cpIn = cpFs.readFileSync(0);
  let cpAt = 0;
  const cpLine = () => {
    let end = cpIn.indexOf(10, cpAt);
    if (end < 0) end = cpIn.length;
    const text = cpIn.toString('utf8', cpAt, end);
    cpAt = end + 1;
    return text;
  };
  const cpR = {
    int: () => Number(cpLine()),
    long: () => BigInt(cpLine()),
    double: () => Number(cpLine()),
    bool: () => cpLine() === '1',
    string: () => {
      const n = Number(cpLine());
      const text = cpIn.toString('utf8', cpAt, cpAt + n);
      cpAt += n + 1;
      return text;
    },
  };
  const cpList = (item) => () => {
    const n = Number(cpLine());
    const list = new Array(n);
    for (let i = 0; i < n; i++) list[i] = item();
    return list;
  };
  const cpKind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
  const cpW = (v, base, depth, out) => {
    if (depth > 0) {
      if (!Array.isArray(v)) throw new TypeError('expected an array, got ' + cpKind(v));
      out.push(v.length + '\\n');
      for (const item of v) cpW(item, base, depth - 1, out);
    } else if (base === 'int') {
      if (!Number.isInteger(v)) throw new TypeError('expected an integer, got ' + cpKind(v));
      out.push(v + '\\n');
    } else if (base === 'long') {
      if (typeof v === 'bigint') out.push(v.toString() + '\\n');
      else if (Number.isSafeInteger(v)) out.push(v + '\\n');
      else throw new TypeError('expected a bigint, got ' + cpKind(v));
    } else if (base === 'double') {
      if (typeof v !== 'number') throw new TypeError('expected a number, got ' + cpKind(v));
      out.push(String(v) + '\\n');
    } else if (base === 'bool') {
      if (typeof v !== 'boolean') throw new TypeError('expected a boolean, got ' + cpKind(v));
      out.push(v ? '1\\n' : '0\\n');
    } else {
      if (typeof v !== 'string') throw new TypeError('expected a string, got ' + cpKind(v));
      out.push(Buffer.byteLength(v) + '\\n' + v + '\\n');
    }
  };
  const cpResult = ${signature.name}(${args});
  const cpOut = ['\\n${marker}\\n'];
  cpW(cpResult, '${base}', ${depth}, cpOut);
  cpFs.writeSync(1, cpOut.join(''));
})();
`;
}
