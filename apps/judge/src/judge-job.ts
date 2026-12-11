import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  ApiError,
  type ApiClient,
  type ClaimedJob,
  type JobResult,
  type TestResult,
  type TestSuite,
  type Verdict,
} from './api-client.js';
import { decodeResult, matches, splitAtMarker } from './compare.js';
import { compileLimits, languages, runLimits, type Toolchains } from './languages.js';
import type { Logger } from './logger.js';
import { SandboxError, type RunOutcome, type Sandbox } from './sandbox.js';

/** Text kept per sample: printed output and error messages. */
const MAX_TEXT = 8_192;
const MAX_COMPILE_OUTPUT = 32_768;
const HEARTBEAT_MS = 10_000;

const runtimeOutOfMemory =
  /java\.lang\.OutOfMemoryError|JavaScript heap out of memory|^MemoryError\b|\nMemoryError\b|std::bad_alloc/m;

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max)}\n… (cut)` : text;

/**
 * One test's verdict (docs/architecture.md, section 5). The first match wins: output over
 * 1 MB, killed for memory, out of time, a crash or no marker, a different value, else passed.
 */
export function testVerdict(
  outcome: RunOutcome,
  job: Pick<ClaimedJob, 'marker' | 'returns' | 'compare'>,
  expected: unknown,
): { verdict: Verdict; returned?: unknown; printed: string; errorText: string | null } {
  const parts = splitAtMarker(outcome.stdout, job.marker);
  const printed = clip(parts?.printed ?? outcome.stdout.toString('utf8'), MAX_TEXT);
  const errorText =
    outcome.stderr.length > 0 ? clip(outcome.stderr.toString('utf8'), MAX_TEXT) : null;
  if (outcome.outputLimit) return { verdict: 'OUTPUT_LIMIT', printed, errorText };
  if (outcome.killedForMemory) return { verdict: 'MEMORY_LIMIT', printed, errorText };
  if (outcome.status === 'TO') return { verdict: 'TIME_LIMIT', printed, errorText };
  // Java, Node and Python stop themselves at their heap limit before the control group does.
  if (outcome.status !== 'OK' && runtimeOutOfMemory.test(outcome.stderr.toString('utf8')))
    return { verdict: 'MEMORY_LIMIT', printed, errorText };
  if (outcome.status !== 'OK' || !parts) return { verdict: 'RUNTIME_ERROR', printed, errorText };
  const decoded = decodeResult(job.returns, parts.result);
  if (!decoded) return { verdict: 'WRONG_ANSWER', printed, errorText };
  return {
    verdict: matches(decoded.value, expected, job.compare) ? 'ACCEPTED' : 'WRONG_ANSWER',
    returned: decoded.value,
    printed,
    errorText,
  };
}

type Deps = {
  api: ApiClient;
  sandbox: Sandbox;
  toolchains: Toolchains;
  logger: Logger;
  heartbeatMs?: number;
};

/** Keeps the last few questions' tests, so a busy question isn't fetched for every job. */
function testCache(api: ApiClient, size = 32) {
  const cache = new Map<string, TestSuite>();
  return async (questionId: string, revision: number): Promise<TestSuite> => {
    const key = `${questionId}:${revision}`;
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      return hit;
    }
    const suite = await api.tests(questionId, revision);
    cache.set(key, suite);
    if (cache.size > size) cache.delete(cache.keys().next().value!);
    return suite;
  };
}

class LeaseLost extends Error {
  override name = 'LeaseLost';
}

/**
 * Judges claimed jobs: fetch tests, compile once, run each test in a fresh box, send
 * heartbeats, then the result. A sandbox failure gives the job back to be retried.
 * Each slot has its own two boxes, so slots never share one.
 */
export function createJudgeJob({
  api,
  sandbox,
  toolchains,
  logger,
  heartbeatMs = HEARTBEAT_MS,
}: Deps) {
  const getTests = testCache(api);

  return async function judgeJob(job: ClaimedJob, slot: number): Promise<void> {
    const log = logger.child({ submissionId: job.submissionId, attempt: job.attempt });
    const boxes = { compile: slot * 2, run: slot * 2 + 1 };
    let passed = 0;
    let lost = false;
    const beat = setInterval(() => {
      api.heartbeat(job, passed).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 409) lost = true;
        log.warn({ err: error }, 'Heartbeat failed');
      });
    }, heartbeatMs);
    const programDir = await mkdtemp(path.join(tmpdir(), 'cp-prog-'));
    try {
      // Mounted read-only at /prog for a sandbox user who is not the judge.
      await chmod(programDir, 0o755);
      const result = await judge(
        job,
        boxes,
        programDir,
        () => {
          if (lost) throw new LeaseLost('The lease ended; another judge has the job');
        },
        (n) => (passed = n),
      );
      if (lost) throw new LeaseLost('The lease ended; another judge has the job');
      await api.result(job, result);
      log.info({ verdict: result.verdict, tests: result.tests.length }, 'Judged');
    } catch (error) {
      if (error instanceof LeaseLost) {
        log.warn('Lease lost; dropping the job');
        return;
      }
      if (error instanceof ApiError && error.status === 409) {
        log.warn({ err: error }, 'The API refused the lease or revision; giving the job back');
        await api.release(job, 'REVISION_CHANGED').catch(() => undefined);
        return;
      }
      const reason =
        error instanceof SandboxError
          ? `SANDBOX_FAILED: ${error.message}`
          : `JUDGE_FAILED: ${String(error)}`;
      log.error({ err: error }, 'Could not judge; giving the job back');
      await api.release(job, reason).catch((releaseError: unknown) => {
        log.error({ err: releaseError }, 'Could not give the job back; its lease will end');
      });
    } finally {
      clearInterval(beat);
      await rm(programDir, { recursive: true, force: true });
    }
  };

  async function judge(
    job: ClaimedJob,
    boxes: { compile: number; run: number },
    programDir: string,
    checkLease: () => void,
    progress: (passed: number) => void,
  ): Promise<JobResult> {
    const spec = languages[job.language];
    const suite = await getTests(job.questionId, job.revision);
    const selected = job.samplesOnly ? suite.tests.filter((t) => t.isSample) : suite.tests;

    const compiled = await sandbox.run({
      box: boxes.compile,
      command: spec.compile.command(toolchains, job.sourceFile),
      limits: compileLimits(spec),
      files: { [job.sourceFile]: job.program },
      dirs: spec.dirs(toolchains),
      collect: { names: spec.compile.outputs, into: programDir },
    });
    if (compiled.status !== 'OK') {
      const output = Buffer.concat([compiled.stdout, compiled.stderr]).toString('utf8');
      return {
        verdict: 'COMPILE_ERROR',
        timeMs: null,
        memoryKb: null,
        compileOutput: clip(
          compiled.status === 'TO' ? `Compiling took too long.\n${output}` : output,
          MAX_COMPILE_OUTPUT,
        ),
        tests: [],
      };
    }

    const limits = runLimits(spec, job.timeLimitMs, job.memoryLimitMb);
    const results: TestResult[] = [];
    let verdict: Verdict = 'ACCEPTED';
    for (const test of selected) {
      checkLease();
      const outcome = await sandbox.run({
        box: boxes.run,
        command: spec.run(toolchains, job.memoryLimitMb),
        limits,
        stdin: test.stdin,
        programDir,
        dirs: spec.dirs(toolchains),
      });
      const judged = testVerdict(outcome, job, test.expected);
      results.push({
        position: test.position,
        verdict: judged.verdict,
        timeMs: outcome.timeMs,
        memoryKb: outcome.memoryKb,
        // Hidden tests send nothing but the verdict and resources (JUDGE-4).
        ...(test.isSample
          ? {
              returned: judged.returned ?? null,
              printed: judged.printed,
              errorText: judged.errorText,
            }
          : {}),
      });
      if (judged.verdict === 'ACCEPTED')
        progress(results.filter((r) => r.verdict === 'ACCEPTED').length);
      else {
        if (verdict === 'ACCEPTED') verdict = judged.verdict;
        if (job.stopAtFirstFailure) break;
      }
    }

    const most = (pick: (r: TestResult) => number | null) =>
      results.reduce<number | null>((max, r) => {
        const value = pick(r);
        return value === null ? max : Math.max(max ?? 0, value);
      }, null);
    return {
      verdict,
      timeMs: most((r) => r.timeMs),
      memoryKb: most((r) => r.memoryKb),
      compileOutput:
        compiled.stderr.length > 0
          ? clip(compiled.stderr.toString('utf8'), MAX_COMPILE_OUTPUT)
          : null,
      tests: results,
    };
  }
}
