import { parseType, type BaseType, type Signature } from '../types.js';

const javaTypes = {
  int: 'int',
  long: 'long',
  double: 'double',
  bool: 'boolean',
  string: 'String',
} as const;
const zero = { int: '0', long: '0', double: '0.0', bool: 'false', string: '""' } as const;

function javaType(type: string): string {
  const { base, depth } = parseType(type);
  return javaTypes[base] + '[]'.repeat(depth);
}

export function javaStarter(signature: Signature): string {
  const params = signature.params.map((p) => `${javaType(p.type)} ${p.name}`).join(', ');
  const { base, depth } = parseType(signature.returns);
  const value = depth > 0 ? `new ${javaTypes[base]}[0]${'[]'.repeat(depth - 1)}` : zero[base];
  return `import java.util.*;

class Solution {
    public ${javaType(signature.returns)} ${signature.name}(${params}) {
        // Write your code here
        return ${value};
    }
}
`;
}

function readerName(base: BaseType, depth: number): string {
  return `cpR${base[0]!.toUpperCase()}${base.slice(1)}${depth > 0 ? String(depth) : ''}`;
}

/** Methods that read a list, and a list of lists, of every type. */
function listReaders(): string {
  const bases: BaseType[] = ['int', 'long', 'double', 'bool', 'string'];
  return bases
    .flatMap((base) =>
      [1, 2].map((depth) => {
        const type = javaTypes[base] + '[]'.repeat(depth);
        const make = `new ${javaTypes[base]}[n]${'[]'.repeat(depth - 1)}`;
        return `    private static ${type} ${readerName(base, depth)}() { int n = cpRInt(); ${type} a = ${make}; for (int i = 0; i < n; i++) a[i] = ${readerName(base, depth - 1)}(); return a; }`;
      }),
    )
    .join('\n');
}

function writer(base: BaseType, depth: number, value: string, level = 0): string {
  if (depth === 0) {
    switch (base) {
      case 'int':
      case 'long':
        return `cpPut(String.valueOf(${value}));`;
      case 'double':
        return `cpPut(Double.toString(${value}));`;
      case 'bool':
        return `cpPut(${value} ? "1" : "0");`;
      case 'string':
        return `cpPutString(${value});`;
    }
  }
  const item = `cpI${level}`;
  return `cpList(${value}); for (${javaTypes[base]}${'[]'.repeat(depth - 1)} ${item} : ${value}) { ${writer(base, depth - 1, item, level + 1)} }`;
}

export function javaProgram(signature: Signature, code: string, marker: string): string {
  const { base, depth } = parseType(signature.returns);
  const reads = signature.params
    .map((p) => {
      const t = parseType(p.type);
      return `        ${javaType(p.type)} cpA_${p.name} = ${readerName(t.base, t.depth)}();`;
    })
    .join('\n');
  const args = signature.params.map((p) => `cpA_${p.name}`).join(', ');
  return `${code}

public class Main {
    private static final java.io.InputStream cpIn = new java.io.BufferedInputStream(System.in, 1 << 16);
    private static final java.io.ByteArrayOutputStream cpOut = new java.io.ByteArrayOutputStream();

    private static String cpLine() throws java.io.IOException {
        java.io.ByteArrayOutputStream line = new java.io.ByteArrayOutputStream();
        int c;
        while ((c = cpIn.read()) != -1 && c != '\\n') line.write(c);
        return line.toString(java.nio.charset.StandardCharsets.UTF_8);
    }

    private static int cpRInt() { try { return Integer.parseInt(cpLine()); } catch (java.io.IOException e) { throw new java.io.UncheckedIOException(e); } }
    private static long cpRLong() { try { return Long.parseLong(cpLine()); } catch (java.io.IOException e) { throw new java.io.UncheckedIOException(e); } }
    private static double cpRDouble() { try { return Double.parseDouble(cpLine()); } catch (java.io.IOException e) { throw new java.io.UncheckedIOException(e); } }
    private static boolean cpRBool() { try { return cpLine().equals("1"); } catch (java.io.IOException e) { throw new java.io.UncheckedIOException(e); } }
    private static String cpRString() {
        try {
            int n = Integer.parseInt(cpLine());
            byte[] bytes = cpIn.readNBytes(n);
            cpIn.read();
            return new String(bytes, java.nio.charset.StandardCharsets.UTF_8);
        } catch (java.io.IOException e) { throw new java.io.UncheckedIOException(e); }
    }
${listReaders()}

    private static void cpPut(String text) {
        cpOut.writeBytes(text.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        cpOut.write('\\n');
    }
    private static void cpPutString(String text) {
        if (text == null) throw new NullPointerException("returned null instead of a String");
        byte[] bytes = text.getBytes(java.nio.charset.StandardCharsets.UTF_8);
        cpPut(String.valueOf(bytes.length));
        cpOut.writeBytes(bytes);
        cpOut.write('\\n');
    }
    private static void cpList(Object list) {
        if (list == null) throw new NullPointerException("returned null instead of an array");
        cpPut(String.valueOf(java.lang.reflect.Array.getLength(list)));
    }

    public static void main(String[] cpArgs) throws Exception {
${reads}
        ${javaType(signature.returns)} cpResult = new Solution().${signature.name}(${args});
        cpPut("");
        cpPut("${marker}");
        ${writer(base, depth, 'cpResult')}
        System.out.flush();
        cpOut.writeTo(System.out);
        System.out.flush();
    }
}
`;
}
