import { parseType, snakeCase, type Signature } from '../types.js';

const pyTypes = { int: 'int', long: 'int', double: 'float', bool: 'bool', string: 'str' } as const;

function pyType(type: string): string {
  const { base, depth } = parseType(type);
  let text: string = pyTypes[base];
  for (let i = 0; i < depth; i++) text = `list[${text}]`;
  return text;
}

export function pythonStarter(signature: Signature): string {
  const params = signature.params.map((p) => `${snakeCase(p.name)}: ${pyType(p.type)}`).join(', ');
  return `def ${snakeCase(signature.name)}(${params}) -> ${pyType(signature.returns)}:\n    # Write your code here\n    pass\n`;
}

function reader(type: string): string {
  const { base, depth } = parseType(type);
  let fn = `_cp_r_${base}`;
  for (let i = 0; i < depth; i++) fn = `_cp_list(${fn})`;
  return fn;
}

export function pythonProgram(signature: Signature, code: string, marker: string): string {
  const { base, depth } = parseType(signature.returns);
  const args = signature.params.map((p) => `${reader(p.type)}()`).join(', ');
  return `${code}

import sys as _cp_sys

_cp_in = _cp_sys.stdin.buffer


def _cp_line():
    return _cp_in.readline().rstrip(b"\\n")


def _cp_r_int():
    return int(_cp_line())


_cp_r_long = _cp_r_int


def _cp_r_double():
    return float(_cp_line())


def _cp_r_bool():
    return _cp_line() == b"1"


def _cp_r_string():
    n = int(_cp_line())
    s = _cp_in.read(n)
    _cp_in.read(1)
    return s.decode("utf-8")


def _cp_list(item):
    def read():
        return [item() for _ in range(int(_cp_line()))]

    return read


def _cp_w(v, base, depth, out):
    if depth > 0:
        if not isinstance(v, (list, tuple)):
            raise TypeError("expected a list, got " + type(v).__name__)
        out.append(str(len(v)).encode() + b"\\n")
        for item in v:
            _cp_w(item, base, depth - 1, out)
    elif base in ("int", "long"):
        if type(v) is not int:
            raise TypeError("expected int, got " + type(v).__name__)
        out.append(str(v).encode() + b"\\n")
    elif base == "double":
        if type(v) not in (int, float):
            raise TypeError("expected float, got " + type(v).__name__)
        out.append(repr(float(v)).encode() + b"\\n")
    elif base == "bool":
        if type(v) is not bool:
            raise TypeError("expected bool, got " + type(v).__name__)
        out.append(b"1\\n" if v else b"0\\n")
    else:
        if type(v) is not str:
            raise TypeError("expected str, got " + type(v).__name__)
        b = v.encode("utf-8")
        out.append(str(len(b)).encode() + b"\\n" + b + b"\\n")


def _cp_main():
    _cp_result = ${snakeCase(signature.name)}(${args})
    _cp_out = [b"\\n${marker}\\n"]
    _cp_w(_cp_result, "${base}", ${depth}, _cp_out)
    _cp_sys.stdout.flush()
    _cp_sys.stdout.buffer.write(b"".join(_cp_out))
    _cp_sys.stdout.buffer.flush()


_cp_main()
`;
}
