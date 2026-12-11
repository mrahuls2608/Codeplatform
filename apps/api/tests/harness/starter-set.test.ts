import { describe, expect, it } from 'vitest';
import { decodeValue } from '../../src/harness/decode.js';
import { buildProgram, encodeArgs, newMarker } from '../../src/harness/index.js';
import { starterSet, testsOf } from '../../src/seed/index.js';
import { compile, hasTools, splitOutput } from './run-program.js';

/**
 * Runs each starter question's Python reference through the real wrapper against every
 * test. The expected answers come from the TypeScript reference, so the two check each other.
 */
const python = await hasTools('PYTHON');

describe('starter set references agree', () => {
  it.skipIf(!python).each(starterSet.coding.map((s) => [s.title, s] as const))(
    '%s',
    async (_, seed) => {
      const marker = newMarker();
      const program = await compile(
        'PYTHON',
        buildProgram(seed.signature, 'PYTHON', seed.python, marker),
      );
      try {
        const limit = seed.timeLimitMs ?? 2000;
        for (const t of testsOf(seed)) {
          const input = encodeArgs(seed.signature, t.args);
          let started = Date.now();
          let { stdout, stderr, code } = await program.run(input);
          let took = Date.now() - started;
          if (took >= limit) {
            // A busy CI runner can stall one run; the reference must manage the limit once.
            started = Date.now();
            ({ stdout, stderr, code } = await program.run(input));
            took = Math.min(took, Date.now() - started);
          }
          const parts = splitOutput(stdout, marker);
          expect(code, `test ${t.position}: ${stderr.slice(0, 500)}`).toBe(0);
          const got = decodeValue(seed.signature.returns, parts!.result);
          expect(got, `test ${t.position}`).toEqual(t.expected);
          // The judge's limit; a slower reference would make the question unfair.
          expect(took, `test ${t.position} time`).toBeLessThan(limit);
        }
      } finally {
        await program.dispose();
      }
    },
  );
});
