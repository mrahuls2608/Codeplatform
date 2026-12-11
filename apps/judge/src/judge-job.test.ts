/* eslint-disable @typescript-eslint/unbound-method -- the API methods here are vi.fn() mocks with no `this`. */
import { describe, expect, it, vi } from 'vitest';
import { exampleJob } from './api-client.test.js';
import {
  ApiError,
  type ApiClient,
  type ClaimedJob,
  type JobResult,
  type TestSuite,
} from './api-client.js';
import { createJudgeJob, testVerdict } from './judge-job.js';
import { createLogger } from './logger.js';
import { SandboxError, type RunOutcome, type RunRequest, type Sandbox } from './sandbox.js';

const marker = exampleJob.marker;
const logger = createLogger({ judgeId: 'test', logLevel: 'silent' });
const toolchains = {
  gcc: 'gcc',
  gxx: 'g++',
  javaHome: null,
  python: 'python3',
  node: 'node',
  esbuild: 'esbuild',
  javaDirs: [],
};

function outcome(stdout: string, extra: Partial<RunOutcome> = {}): RunOutcome {
  return {
    status: 'OK',
    exitCode: 0,
    signal: null,
    timeMs: 5,
    wallMs: 6,
    memoryKb: 1000,
    killedForMemory: false,
    outputLimit: false,
    stdout: Buffer.from(stdout),
    stderr: Buffer.alloc(0),
    ...extra,
  };
}

const answer = (value: number, printed = '') => outcome(`${printed}\n${marker}\n${value}\n`);

describe('testVerdict', () => {
  const job = { marker, returns: 'int', compare: 'EXACT' as const };
  it('follows the documented order', () => {
    // Output beats memory, memory beats time, time beats a crash.
    expect(
      testVerdict(outcome('', { outputLimit: true, killedForMemory: true }), job, 1).verdict,
    ).toBe('OUTPUT_LIMIT');
    expect(testVerdict(outcome('', { killedForMemory: true, status: 'TO' }), job, 1).verdict).toBe(
      'MEMORY_LIMIT',
    );
    expect(testVerdict(outcome('', { status: 'TO' }), job, 1).verdict).toBe('TIME_LIMIT');
    expect(testVerdict(outcome('', { status: 'RE', exitCode: 1 }), job, 1).verdict).toBe(
      'RUNTIME_ERROR',
    );
    expect(testVerdict(outcome('no marker here\n'), job, 1).verdict).toBe('RUNTIME_ERROR');
    const oom = (text: string) =>
      outcome('', { status: 'RE', exitCode: 1, stderr: Buffer.from(text) });
    expect(
      testVerdict(
        oom('Exception in thread "main" java.lang.OutOfMemoryError: Java heap space'),
        job,
        1,
      ).verdict,
    ).toBe('MEMORY_LIMIT');
    expect(
      testVerdict(oom('FATAL ERROR: Reached heap limit … JavaScript heap out of memory'), job, 1)
        .verdict,
    ).toBe('MEMORY_LIMIT');
    expect(
      testVerdict(oom('Traceback (most recent call last):\nMemoryError'), job, 1).verdict,
    ).toBe('MEMORY_LIMIT');
    expect(testVerdict(answer(2), job, 1).verdict).toBe('WRONG_ANSWER');
    expect(testVerdict(answer(1, 'debug'), job, 1)).toMatchObject({
      verdict: 'ACCEPTED',
      returned: 1,
      printed: 'debug',
    });
  });

  it("can't be fooled by the person printing a marker they guessed", () => {
    expect(testVerdict(outcome('\n@@CP-RESULT-guess@@\n1\n'), job, 1).verdict).toBe(
      'RUNTIME_ERROR',
    );
  });
});

type Script = (request: RunRequest) => RunOutcome | Promise<RunOutcome>;

function setup(opts: {
  job?: Partial<ClaimedJob>;
  suite?: TestSuite;
  runs?: Script;
  compile?: Script;
  api?: Partial<ApiClient>;
}) {
  const suite: TestSuite = opts.suite ?? {
    revision: 3,
    tests: [
      { position: 1, isSample: true, stdin: '1\n', expected: 1 },
      { position: 2, isSample: true, stdin: '2\n', expected: 2 },
      { position: 3, isSample: false, stdin: '3\n', expected: 3 },
      { position: 4, isSample: false, stdin: '4\n', expected: 4 },
    ],
  };
  const results: JobResult[] = [];
  const api: ApiClient = {
    claim: vi.fn(),
    tests: vi.fn(() => Promise.resolve(suite)),
    heartbeat: vi.fn(() => Promise.resolve()),
    release: vi.fn(() => Promise.resolve()),
    result: vi.fn((_job: ClaimedJob, r: JobResult) => {
      results.push(r);
      return Promise.resolve();
    }),
    ...opts.api,
  };
  const requests: RunRequest[] = [];
  const sandbox: Sandbox = {
    run: vi.fn(async (request: RunRequest) => {
      requests.push(request);
      if (request.collect) return (opts.compile ?? (() => outcome('')))(request);
      return (opts.runs ?? ((r) => answer(Number(r.stdin))))(request);
    }),
  };
  const run = createJudgeJob({ api, sandbox, toolchains, logger, heartbeatMs: 5 });
  return { run: () => run({ ...exampleJob, ...opts.job }, 3), api, results, requests };
}

describe('judgeJob', () => {
  it('compiles once, runs every test in its slot’s boxes and keeps hidden data back', async () => {
    const { run, results, requests } = setup({});
    await run();
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      verdict: 'ACCEPTED',
      timeMs: 5,
      memoryKb: 1000,
      compileOutput: null,
    });
    expect(results[0]!.tests.map((t) => [t.position, t.verdict])).toEqual([
      [1, 'ACCEPTED'],
      [2, 'ACCEPTED'],
      [3, 'ACCEPTED'],
      [4, 'ACCEPTED'],
    ]);
    expect(results[0]!.tests[0]).toMatchObject({ returned: 1, printed: '' });
    expect(Object.keys(results[0]!.tests[2]!).sort()).toEqual([
      'memoryKb',
      'position',
      'timeMs',
      'verdict',
    ]);
    expect(requests.map((r) => r.box)).toEqual([6, 7, 7, 7, 7]);
    expect(requests[0]!.files).toEqual({ 'main.py': exampleJob.program });
    // Python gets three times the question's time limit.
    expect(requests[1]!.limits).toEqual({ timeSec: 6, memoryMb: 256, processes: 1 });
  });

  it('stops a Submit at the first failure', async () => {
    const { run, results } = setup({
      runs: (r) => answer(r.stdin === '2\n' ? 0 : Number(r.stdin)),
    });
    await run();
    expect(results[0]!.verdict).toBe('WRONG_ANSWER');
    expect(results[0]!.tests.map((t) => t.position)).toEqual([1, 2]);
  });

  it('runs every sample, and only samples, for a Run', async () => {
    const { run, results } = setup({
      job: { mode: 'RUN', samplesOnly: true, stopAtFirstFailure: false },
      runs: (r) => answer(r.stdin === '1\n' ? 9 : Number(r.stdin)),
    });
    await run();
    expect(results[0]!.verdict).toBe('WRONG_ANSWER');
    expect(results[0]!.tests.map((t) => [t.position, t.verdict])).toEqual([
      [1, 'WRONG_ANSWER'],
      [2, 'ACCEPTED'],
    ]);
  });

  it('reports a compile error with the compiler’s message and runs nothing', async () => {
    const { run, results, requests } = setup({
      compile: () =>
        outcome('', { status: 'RE', exitCode: 1, stderr: Buffer.from('main.py:1: SyntaxError') }),
    });
    await run();
    expect(results[0]).toMatchObject({
      verdict: 'COMPILE_ERROR',
      tests: [],
      compileOutput: 'main.py:1: SyntaxError',
    });
    expect(requests).toHaveLength(1);
  });

  it('gives the job back when the sandbox fails, without a verdict', async () => {
    const { run, api, results } = setup({
      runs: () => {
        throw new SandboxError('isolate --init failed');
      },
    });
    await run();
    expect(results).toEqual([]);
    expect(api.release).toHaveBeenCalledWith(
      expect.anything(),
      'SANDBOX_FAILED: isolate --init failed',
    );
  });

  it('gives the job back when the tests changed', async () => {
    const { run, api } = setup({
      api: { tests: vi.fn(() => Promise.reject(new ApiError('changed', 409))) },
    });
    await run();
    expect(api.release).toHaveBeenCalledWith(expect.anything(), 'REVISION_CHANGED');
  });

  it('sends heartbeats with progress and drops the job once the lease is lost', async () => {
    let calls = 0;
    const { run, api, results } = setup({
      runs: async (r) => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return answer(Number(r.stdin));
      },
      api: {
        heartbeat: vi.fn(() =>
          ++calls >= 2 ? Promise.reject(new ApiError('gone', 409)) : Promise.resolve(),
        ),
      },
    });
    await run();
    expect(api.heartbeat).toHaveBeenCalled();
    expect(results).toEqual([]);
    expect(api.release).not.toHaveBeenCalled();
  });

  it('fetches a question’s tests once for many jobs', async () => {
    const { run, api } = setup({});
    await run();
    await run();
    expect(api.tests).toHaveBeenCalledTimes(1);
  });
});
