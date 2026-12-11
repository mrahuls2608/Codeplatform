import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { decodeValue } from '../../src/harness/decode.js';
import {
  buildProgram,
  encodeArgs,
  languages,
  newMarker,
  starterCode,
  valueTypes,
  type Language,
  type Signature,
} from '../../src/harness/index.js';
import { compile, hasTools, splitOutput, type Compiled } from './run-program.js';

/** Two inputs for every type: a full one with edge values, and an empty or zero one. */
const samples: Record<string, unknown[]> = {
  int: [-2147483648, 2147483647],
  long: ['-9223372036854775808', '9223372036854775807'],
  double: [-0.1, 12345.678e100],
  bool: [true, false],
  string: ['héllo\nwörld 🙂 "quoted" \\ tab\t', ''],
};
function sampleValues(type: string): unknown[] {
  const base = type.replace(/\[\]/g, '');
  const [a, b] = samples[base]!;
  if (type.endsWith('[][]')) return [[[a, b], [], [b]], []];
  if (type.endsWith('[]')) return [[a, b, a], []];
  return [a, b];
}

/** Turns the starter code into a function that returns its only argument unchanged. */
function identity(language: Language, signature: Signature): string {
  const starter = starterCode(signature, language);
  const depth = (signature.returns.match(/\[\]/g) ?? []).length;
  switch (language) {
    case 'PYTHON':
      return starter.replace('    pass', '    return x');
    case 'JAVASCRIPT':
    case 'TYPESCRIPT':
      return starter.replace('// Write your code here', 'return x;');
    case 'JAVA':
    case 'CPP':
      return starter.replace(/\/\/ Write your code here\n\s*return [^\n]*;/, 'return x;');
    case 'C': {
      const body =
        depth === 0
          ? 'return x;'
          : depth === 1
            ? '*returnSize = xSize;\n    return x;'
            : '*returnSize = xSize;\n    *returnColumnSizes = xColSize;\n    return x;';
      return starter.replace(/\/\/ Write your code here[\s\S]*\n\}/, `${body}\n}`);
    }
  }
}

function normalize(value: unknown): unknown {
  // Doubles go through text, so compare them the way the judge does: as numbers.
  return JSON.parse(JSON.stringify(value)) as unknown;
}

describe.each(languages)('%s harness', (language) => {
  let available = false;
  beforeAll(async () => {
    available = await hasTools(language);
  });

  it('passes every type through unchanged', async ({ skip }) => {
    if (!available) skip(`no ${language} toolchain on this machine`);
    const failures: string[] = [];
    await Promise.all(
      valueTypes.map(async (type) => {
        const signature: Signature = { name: 'same', params: [{ name: 'x', type }], returns: type };
        const marker = newMarker();
        const program = await compile(
          language,
          buildProgram(signature, language, identity(language, signature), marker),
        );
        try {
          for (const value of sampleValues(type)) {
            const { stdout, stderr, code } = await program.run(encodeArgs(signature, [value]));
            const parts = splitOutput(stdout, marker);
            if (code !== 0 || !parts) {
              failures.push(
                `${type} ${JSON.stringify(value)}: exit ${code}, ${stderr.slice(0, 300)}`,
              );
              continue;
            }
            const decoded = decodeValue(type, parts.result);
            if (JSON.stringify(normalize(decoded)) !== JSON.stringify(normalize(value)))
              failures.push(
                `${type}: sent ${JSON.stringify(value)}, got ${JSON.stringify(decoded)}`,
              );
          }
        } finally {
          await program.dispose();
        }
      }),
    );
    expect(failures).toEqual([]);
  });

  describe('a two-parameter question', () => {
    const signature: Signature = {
      name: 'countAbove',
      params: [
        { name: 'nums', type: 'int[]' },
        { name: 'limit', type: 'long' },
      ],
      returns: 'int',
    };
    const solutions: Record<Language, string> = {
      PYTHON:
        'def count_above(nums, limit):\n    print("thinking")\n    return sum(1 for n in nums if n > limit)\n',
      JAVASCRIPT:
        'function countAbove(nums, limit) {\n  console.log("thinking");\n  return nums.filter((n) => BigInt(n) > limit).length;\n}\n',
      TYPESCRIPT:
        'function countAbove(nums: number[], limit: bigint): number {\n  console.log("thinking");\n  return nums.filter((n) => BigInt(n) > limit).length;\n}\n',
      JAVA: 'class Solution {\n  public int countAbove(int[] nums, long limit) {\n    System.out.println("thinking");\n    int c = 0;\n    for (int n : nums) if (n > limit) c++;\n    return c;\n  }\n}\n',
      CPP: '#include <iostream>\n#include <vector>\nclass Solution {\npublic:\n  int countAbove(std::vector<int>& nums, long long limit) {\n    std::cout << "thinking" << std::endl;\n    int c = 0;\n    for (int n : nums) if (n > limit) c++;\n    return c;\n  }\n};\n',
      C: '#include <stdio.h>\nint countAbove(int* nums, int numsSize, long long limit) {\n  printf("thinking\\n");\n  int c = 0;\n  for (int i = 0; i < numsSize; i++) if (nums[i] > limit) c++;\n  return c;\n}\n',
    };
    let program: Compiled | undefined;
    const marker = newMarker();
    beforeAll(async () => {
      if (await hasTools(language))
        program = await compile(
          language,
          buildProgram(signature, language, solutions[language], marker),
        );
    });
    afterAll(() => program?.dispose());

    it("keeps the person's own output apart from the result", async ({ skip }) => {
      if (!program) return skip();
      const { stdout } = await program.run(encodeArgs(signature, [[5, -3, 10, 7], '4']));
      const parts = splitOutput(stdout, marker);
      expect(parts?.own.trim()).toBe('thinking');
      expect(decodeValue('int', parts!.result)).toBe(3);
    });
  });

  it('prints no result marker when the function crashes', async ({ skip }) => {
    if (!available) return skip();
    const signature: Signature = {
      name: 'boom',
      params: [{ name: 'n', type: 'int' }],
      returns: 'int',
    };
    const crash: Record<Language, string> = {
      PYTHON: 'def boom(n):\n    raise ValueError("no")\n',
      JAVASCRIPT: 'function boom(n) { throw new Error("no"); }\n',
      TYPESCRIPT: 'function boom(n: number): number { throw new Error("no"); }\n',
      JAVA: 'class Solution { public int boom(int n) { throw new IllegalStateException("no"); } }\n',
      CPP: '#include <stdexcept>\nclass Solution { public: int boom(int n) { throw std::runtime_error("no"); } };\n',
      C: '#include <stdlib.h>\nint boom(int n) { abort(); }\n',
    };
    const marker = newMarker();
    const program = await compile(
      language,
      buildProgram(signature, language, crash[language], marker),
    );
    try {
      const { stdout, code } = await program.run(encodeArgs(signature, [1]));
      expect(code).not.toBe(0);
      expect(splitOutput(stdout, marker)).toBeNull();
    } finally {
      await program.dispose();
    }
  });

  it('turns a wrongly typed return value into an error, not an answer', async ({ skip }) => {
    if (!available || !['PYTHON', 'JAVASCRIPT', 'TYPESCRIPT'].includes(language)) return skip();
    const signature: Signature = {
      name: 'half',
      params: [{ name: 'n', type: 'int' }],
      returns: 'int',
    };
    const code = {
      PYTHON: 'def half(n):\n    return n / 2\n',
      JAVASCRIPT: 'function half(n) { return n / 2; }\n',
      TYPESCRIPT: 'function half(n: number): number { return n / 2; }\n',
    }[language as 'PYTHON'];
    const marker = newMarker();
    const program = await compile(language, buildProgram(signature, language, code, marker));
    try {
      const result = await program.run(encodeArgs(signature, [3]));
      expect(result.code).not.toBe(0);
      expect(result.stderr).toMatch(/expected (int|an integer)/);
    } finally {
      await program.dispose();
    }
  });
});
