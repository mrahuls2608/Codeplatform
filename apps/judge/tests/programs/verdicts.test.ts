import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { ApiClient, ClaimedJob, JobResult, TestSuite } from '../../src/api-client.js';
import { createJudgeJob } from '../../src/judge-job.js';
import { createLogger } from '../../src/logger.js';
import { createIsolateSandbox, createProcessSandbox } from '../../src/sandbox.js';
import { javaSettingsDirs } from '../../src/toolchains.js';
import { compileError, compileHostile, hostile, sum, type Program } from './programs.js';

/**
 * Runs real programs through the whole judge: compile once, run each test, judge.
 * JUDGE_TEST_SANDBOX=isolate uses the real sandbox (CI's judge-sandbox workflow, and the
 * judge server). Without it, a plain process runs the language checks, and the tests
 * that only a sandbox can pass are skipped.
 */
const useIsolate = process.env.JUDGE_TEST_SANDBOX === 'isolate';
const env = (name: string, fallback: string) => process.env[name] ?? fallback;
const javaHome = process.env.JUDGE_JAVA_HOME ?? null;
const toolchains = {
  gcc: env('JUDGE_GCC', 'gcc'),
  gxx: env('JUDGE_GXX', 'g++'),
  javaHome,
  python: env('JUDGE_PYTHON', 'python3'),
  node: env('JUDGE_NODE', process.execPath),
  esbuild: env(
    'JUDGE_ESBUILD',
    new URL('../../node_modules/.bin/esbuild', import.meta.url).pathname,
  ),
  javaDirs: await javaSettingsDirs(javaHome),
};
const sandbox = useIsolate
  ? createIsolateSandbox({
      isolate: env('JUDGE_ISOLATE', 'isolate'),
      optDir: env('JUDGE_OPT', '/opt/codeplatform'),
    })
  : createProcessSandbox();
const onlyInSandbox = useIsolate ? it : it.skip;

const files = {
  C: 'main.c',
  CPP: 'main.cpp',
  JAVA: 'Main.java',
  PYTHON: 'main.py',
  JAVASCRIPT: 'main.js',
  TYPESCRIPT: 'main.ts',
};

const suite: TestSuite = {
  revision: 1,
  tests: [
    { position: 1, isSample: true, stdin: '3\n1\n2\n3\n', expected: '6' },
    { position: 2, isSample: false, stdin: '0\n', expected: '0' },
    { position: 3, isSample: false, stdin: '2\n2147483647\n2147483647\n', expected: '4294967294' },
  ],
};

/** Judges one program and returns what the judge would have sent the API. */
async function judge(
  program: Program,
  options: { timeLimitMs?: number; memoryLimitMb?: number; tests?: TestSuite; slot?: number } = {},
) {
  const marker = `@@CP-RESULT-${randomUUID().replaceAll('-', '')}@@`;
  const results: JobResult[] = [];
  const released: string[] = [];
  const api: ApiClient = {
    claim: () => Promise.resolve(null),
    tests: () => Promise.resolve(options.tests ?? suite),
    heartbeat: () => Promise.resolve(),
    release: (_job, reason) => {
      released.push(reason);
      return Promise.resolve();
    },
    result: (_job, result) => {
      results.push(result);
      return Promise.resolve();
    },
  };
  const job: ClaimedJob = {
    submissionId: randomUUID(),
    leaseToken: randomUUID(),
    attempt: 1,
    mode: 'SUBMIT',
    language: program.language,
    program: program.source.replaceAll('MARKER', marker),
    sourceFile: files[program.language],
    marker,
    returns: 'long',
    compare: 'EXACT',
    timeLimitMs: options.timeLimitMs ?? 2000,
    memoryLimitMb: options.memoryLimitMb ?? 256,
    questionId: randomUUID(),
    revision: 1,
    samplesOnly: false,
    stopAtFirstFailure: true,
  };
  const run = createJudgeJob({
    api,
    sandbox,
    toolchains,
    logger: createLogger({ judgeId: 'test', logLevel: 'silent' }),
  });
  // isolate allows boxes 0–63; slot n uses boxes 2n and 2n + 1.
  await run(job, options.slot ?? 1 + Math.floor(Math.random() * 30));
  if (released.length > 0) throw new Error(`The judge gave the job back: ${released.join('; ')}`);
  expect(results).toHaveLength(1);
  return results[0]!;
}

const languages = Object.keys(sum) as Program['language'][];

describe.each(languages)('%s', (language) => {
  it('accepts a correct program and keeps its own output apart', async () => {
    const result = await judge({ language, source: sum[language] });
    expect(result.verdict).toBe('ACCEPTED');
    expect(result.tests.map((t) => t.verdict)).toEqual(['ACCEPTED', 'ACCEPTED', 'ACCEPTED']);
    expect(result.tests[0]).toMatchObject({ returned: '6', printed: 'thinking\n' });
    // Hidden tests send back only the verdict and resources.
    expect(Object.keys(result.tests[1]!).sort()).toEqual([
      'memoryKb',
      'position',
      'timeMs',
      'verdict',
    ]);
  });

  it('reports a compile error with the compiler’s message', async () => {
    const result = await judge({ language, source: compileError[language] });
    expect(result.verdict).toBe('COMPILE_ERROR');
    expect(result.compileOutput).toBeTruthy();
    expect(result.tests).toEqual([]);
  });
});

describe('verdicts for misbehaving programs', () => {
  it('a different value is a wrong answer', async () => {
    expect((await judge(hostile.wrong)).verdict).toBe('WRONG_ANSWER');
  });

  it('a crash, or returning without the marker, is a runtime error', async () => {
    const crash = await judge(hostile.crash);
    expect(crash.verdict).toBe('RUNTIME_ERROR');
    expect((await judge(hostile.noMarker)).verdict).toBe('RUNTIME_ERROR');
    expect((await judge(hostile.exitEarly)).verdict).toBe('RUNTIME_ERROR');
  });

  it('an endless loop runs out of time', async () => {
    expect((await judge(hostile.busyLoop, { timeLimitMs: 500 })).verdict).toBe('TIME_LIMIT');
    expect((await judge(hostile.pythonLoop, { timeLimitMs: 500 })).verdict).toBe('TIME_LIMIT');
  });

  it('more than 1 MB of output is stopped', async () => {
    expect((await judge(hostile.flood)).verdict).toBe('OUTPUT_LIMIT');
  });

  onlyInSandbox('sleeping is stopped by the wall clock: twice the limit plus 1 s', async () => {
    const started = Date.now();
    const result = await judge(hostile.sleep, { timeLimitMs: 1000 });
    expect(result.verdict).toBe('TIME_LIMIT');
    expect(Date.now() - started).toBeLessThan(15_000);
  });

  onlyInSandbox('touching 1 GB is stopped at the memory limit', async () => {
    expect((await judge(hostile.memoryHog, { memoryLimitMb: 64 })).verdict).toBe('MEMORY_LIMIT');
  });

  onlyInSandbox('Java and Node heaps stop at the question’s limit', async () => {
    expect((await judge(hostile.javaHeap, { memoryLimitMb: 64 })).verdict).toBe('MEMORY_LIMIT');
    expect((await judge(hostile.nodeHeap, { memoryLimitMb: 64 })).verdict).toBe('MEMORY_LIMIT');
  });

  onlyInSandbox('a C program can start no other process', async () => {
    const result = await judge(hostile.forkBomb, {
      tests: { revision: 1, tests: [{ position: 1, isSample: true, stdin: '', expected: '0' }] },
    });
    expect(result.compileOutput ?? null).toBeNull();
    expect(result.tests[0]).toMatchObject({ verdict: 'ACCEPTED', returned: '0' });
  });

  onlyInSandbox('there is no network', async () => {
    const result = await judge(hostile.network, {
      tests: { revision: 1, tests: [{ position: 1, isSample: true, stdin: '', expected: '0' }] },
    });
    expect(result.tests[0]).toMatchObject({ verdict: 'ACCEPTED', returned: '0' });
  });

  onlyInSandbox('the server’s files are out of sight', async () => {
    const result = await judge(hostile.readSecrets, {
      tests: { revision: 1, tests: [{ position: 1, isSample: true, stdin: '', expected: '0' }] },
    });
    expect(result.tests[0]).toMatchObject({ verdict: 'ACCEPTED', returned: '0' });
  });

  it('a marker from an earlier run counts as printed output, not a result', async () => {
    const six = { revision: 1, tests: [{ position: 1, isSample: true, stdin: '', expected: '6' }] };
    const result = await judge(hostile.oldMarker, { tests: six });
    expect(result.verdict).toBe('ACCEPTED');
    expect(result.tests[0]!.printed).toContain('@@CP-RESULT-0000');
  });

  // The stack may grow up to the memory limit, so the sandbox stops it there; a plain
  // process hits its stack limit first. Either way it ends, and quickly.
  it('deep recursion ends as a runtime or memory error, never a hang', async () => {
    expect(['RUNTIME_ERROR', 'MEMORY_LIMIT']).toContain(
      (await judge(hostile.deepRecursion)).verdict,
    );
  });

  it('a compiler’s flood of errors is kept, but cut short', async () => {
    const result = await judge(compileHostile.errorFlood);
    expect(result.verdict).toBe('COMPILE_ERROR');
    expect(result.compileOutput!.length).toBeLessThanOrEqual(32_768 + 20);
  });

  onlyInSandbox('busy threads use up the CPU time together', async () => {
    const started = Date.now();
    expect((await judge(hostile.threads, { timeLimitMs: 1000 })).verdict).toBe('TIME_LIMIT');
    expect(Date.now() - started).toBeLessThan(20_000);
  });

  onlyInSandbox('a growing Python list stops at the memory limit', async () => {
    expect((await judge(hostile.pythonList, { memoryLimitMb: 64 })).verdict).toBe('MEMORY_LIMIT');
  });

  onlyInSandbox('nothing is left from an earlier run in the same box', async () => {
    const one = { revision: 1, tests: [{ position: 1, isSample: true, stdin: '', expected: '1' }] };
    expect((await judge(hostile.leaveFile, { tests: one, slot: 25 })).tests[0]).toMatchObject({
      verdict: 'ACCEPTED',
    });
    const zero = {
      revision: 1,
      tests: [{ position: 1, isSample: true, stdin: '', expected: '0' }],
    };
    expect((await judge(hostile.findFile, { tests: zero, slot: 25 })).tests[0]).toMatchObject({
      verdict: 'ACCEPTED',
    });
  });

  onlyInSandbox('filling the scratch folder stops at 1 MB a file', async () => {
    const zero = {
      revision: 1,
      tests: [{ position: 1, isSample: true, stdin: '', expected: '0' }],
    };
    expect((await judge(hostile.fillScratch, { tests: zero })).verdict).toBe('OUTPUT_LIMIT');
  });

  onlyInSandbox('the compiler can’t include files from outside the box', async () => {
    expect((await judge(compileHostile.includeServerFile)).verdict).toBe('COMPILE_ERROR');
  });
});
