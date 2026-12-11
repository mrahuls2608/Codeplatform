import { and, eq, ne, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { claimedJobSchema, resultBodySchema } from '../../contracts/judge.js';
import type { Database } from '../../db/client.js';
import { judges } from '../../db/schema/index.js';
import { decodeValue } from '../../harness/decode.js';
import { matches, splitAtMarker } from '../../harness/compare.js';
import { AppError } from '../../http/errors.js';
import type { Logger } from '../../logger.js';
import {
  addJudge,
  claimJob,
  heartbeat,
  judgeTests,
  releaseJob,
  saveResult,
} from './judge.service.js';

type ClaimedJob = z.infer<typeof claimedJobSchema>;
type Result = z.output<typeof resultBodySchema>;
type Verdict = Result['verdict'];
type Language = ClaimedJob['language'];

/** The judges table row for the hosted runner, so admins can turn it off on the System page. */
export const HOSTED_JUDGE_ID = 'hosted-backup';
/** Only these go to an outside service: contest and hiring tests never leave (D-06). */
export const HOSTED_PURPOSES = ['PRACTICE', 'MOCK'] as const;
/** Our own judges must have been silent this long first (docs/architecture.md, section 5). */
export const SILENT_SECONDS = 120;
const JOBS_PER_ROUND = 5;
const MAX_TEXT = 8_192;

/** Same allowances as our own judge (apps/judge/src/languages.ts). */
const timeFactor: Record<Language, number> = {
  C: 1,
  CPP: 1,
  JAVA: 2,
  PYTHON: 3,
  JAVASCRIPT: 2,
  TYPESCRIPT: 2,
};

/** One program run by the hosted service. */
export type HostedOutcome = {
  status: 'OK' | 'COMPILE_ERROR' | 'TIME_LIMIT' | 'MEMORY_LIMIT' | 'RUNTIME_ERROR';
  stdout: Buffer;
  stderr: string;
  compileOutput: string | null;
  timeMs: number | null;
  memoryKb: number | null;
};

export type HostedRunner = {
  /** Whether this runner has a language id for it. */
  supports(language: Language): boolean;
  /** Throws on a service failure, so the job goes back to the queue. */
  run(input: {
    language: Language;
    program: string;
    stdin: string;
    timeLimitSec: number;
    memoryLimitKb: number;
  }): Promise<HostedOutcome>;
};

/** Judge CE language ids (judge0.com). Override with BACKUP_RUNNER_LANGUAGES. */
export const defaultLanguageIds: Record<Language, number> = {
  C: 50,
  CPP: 54,
  JAVA: 62,
  PYTHON: 71,
  JAVASCRIPT: 63,
  TYPESCRIPT: 74,
};

/**
 * A runner for the Judge0 API, self-hosted or through RapidAPI. The key goes in
 * X-Auth-Token, or in X-RapidAPI-Key when the address is on rapidapi.com.
 */
export function judge0Runner(options: {
  url: string;
  key: string;
  languageIds: Partial<Record<Language, number>>;
  fetch?: typeof fetch;
}): HostedRunner {
  const send = options.fetch ?? fetch;
  const base = new URL(options.url);
  const rapid = base.hostname.endsWith('.rapidapi.com');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(rapid
      ? { 'X-RapidAPI-Key': options.key, 'X-RapidAPI-Host': base.hostname }
      : options.key && { 'X-Auth-Token': options.key }),
  };
  const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
  const unb64 = (s: unknown) =>
    typeof s === 'string' ? Buffer.from(s, 'base64') : Buffer.alloc(0);

  return {
    supports: (language) => options.languageIds[language] !== undefined,
    async run(input) {
      const endpoint = new URL(
        'submissions?base64_encoded=true&wait=true',
        `${base.href.replace(/\/?$/, '/')}`,
      );
      const response = await send(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          language_id: options.languageIds[input.language],
          source_code: b64(input.program),
          stdin: b64(input.stdin),
          cpu_time_limit: input.timeLimitSec,
          wall_time_limit: Math.min(input.timeLimitSec * 3, 30),
          memory_limit: input.memoryLimitKb,
          redirect_stderr_to_stdout: false,
        }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) throw new Error(`Hosted runner answered ${response.status}`);
      const body = (await response.json()) as {
        status?: { id?: number };
        stdout?: string | null;
        stderr?: string | null;
        compile_output?: string | null;
        time?: string | null;
        memory?: number | null;
      };
      const id = body.status?.id ?? 0;
      // 1–2: still running (wait=true shouldn't return these); 13–14: the service failed.
      if (id < 3 || id >= 13) throw new Error(`Hosted runner status ${id}`);
      const memoryKb = typeof body.memory === 'number' ? body.memory : null;
      const status: HostedOutcome['status'] =
        id === 3
          ? 'OK'
          : id === 5
            ? 'TIME_LIMIT'
            : id === 6
              ? 'COMPILE_ERROR'
              : memoryKb !== null && memoryKb >= input.memoryLimitKb
                ? 'MEMORY_LIMIT'
                : 'RUNTIME_ERROR';
      return {
        status,
        stdout: unb64(body.stdout),
        stderr: unb64(body.stderr).toString('utf8'),
        compileOutput: body.compile_output ? unb64(body.compile_output).toString('utf8') : null,
        timeMs: body.time ? Math.round(Number(body.time) * 1000) : null,
        memoryKb,
      };
    },
  };
}

/** `C:50,CPP:54` → ids per language. Unknown names are an error. */
export function parseLanguageIds(text: string | undefined): Partial<Record<Language, number>> {
  if (!text) return { ...defaultLanguageIds };
  const ids: Partial<Record<Language, number>> = {};
  for (const pair of text
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)) {
    const [name, id] = pair.split(':');
    if (!name || !(name in defaultLanguageIds) || !/^\d+$/.test(id ?? ''))
      throw new Error(`Use NAME:id pairs such as C:50; got "${pair}"`);
    ids[name as Language] = Number(id);
  }
  return ids;
}

const clip = (text: string) =>
  text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n… (cut)` : text;

/** Judges one claimed job with the hosted runner, like our own judge would. */
export async function judgeHosted(
  job: ClaimedJob,
  suite: { position: number; isSample: boolean; stdin: string; expected: unknown }[],
  runner: HostedRunner,
  onProgress: (passed: number) => Promise<void>,
): Promise<Result> {
  const tests = job.samplesOnly ? suite.filter((t) => t.isSample) : suite;
  const results: Result['tests'] = [];
  let verdict: Verdict = 'ACCEPTED';
  let timeMs = 0;
  let memoryKb = 0;
  let passed = 0;

  for (const test of tests) {
    const outcome = await runner.run({
      language: job.language,
      program: job.program,
      stdin: test.stdin,
      timeLimitSec: (job.timeLimitMs * timeFactor[job.language]) / 1000,
      memoryLimitKb: job.memoryLimitMb * 1024,
    });
    if (outcome.status === 'COMPILE_ERROR')
      return {
        leaseToken: job.leaseToken,
        verdict: 'COMPILE_ERROR',
        timeMs: null,
        memoryKb: null,
        compileOutput: clip(outcome.compileOutput ?? outcome.stderr).slice(0, MAX_TEXT * 4),
        tests: [],
      };
    const parts = splitAtMarker(outcome.stdout, job.marker);
    let testVerdict: Verdict = outcome.status === 'OK' ? 'ACCEPTED' : outcome.status;
    let returned: unknown;
    if (testVerdict === 'ACCEPTED') {
      if (!parts) testVerdict = 'RUNTIME_ERROR';
      else {
        returned = decodeValue(job.returns, parts.result);
        testVerdict =
          returned !== null && matches(returned, test.expected, job.compare)
            ? 'ACCEPTED'
            : 'WRONG_ANSWER';
      }
    }
    timeMs = Math.max(timeMs, outcome.timeMs ?? 0);
    memoryKb = Math.max(memoryKb, outcome.memoryKb ?? 0);
    results.push({
      position: test.position,
      verdict: testVerdict,
      timeMs: outcome.timeMs,
      memoryKb: outcome.memoryKb,
      ...(test.isSample && {
        ...(returned !== undefined && returned !== null && { returned }),
        printed: clip(parts?.printed ?? outcome.stdout.toString('utf8')),
        errorText: outcome.stderr ? clip(outcome.stderr) : null,
      }),
    });
    if (testVerdict === 'ACCEPTED') {
      passed += 1;
      await onProgress(passed);
    } else {
      if (verdict === 'ACCEPTED') verdict = testVerdict;
      if (job.stopAtFirstFailure) break;
    }
  }
  return {
    leaseToken: job.leaseToken,
    verdict,
    timeMs,
    memoryKb,
    compileOutput: null,
    tests: results,
  };
}

/**
 * One round of the backup (every 30 s): when no judge of ours has asked for work
 * for 2 minutes, waiting practice and mock jobs go to the hosted runner. Admins
 * turn it off by turning off the `hosted-backup` judge. Returns jobs judged.
 */
export async function runHostedBackup(
  db: Database,
  runner: HostedRunner,
  logger: Logger,
): Promise<number> {
  const [row] = await db.select().from(judges).where(eq(judges.id, HOSTED_JUDGE_ID));
  if (!row) await addJudge(db, HOSTED_JUDGE_ID, 1);
  else if (!row.enabled) return 0;

  const [own] = await db
    .select({ online: sql<number>`count(*)::int` })
    .from(judges)
    .where(
      and(
        ne(judges.id, HOSTED_JUDGE_ID),
        eq(judges.enabled, true),
        sql`${judges.lastSeenAt} > now() - make_interval(secs => ${SILENT_SECONDS})`,
      ),
    );
  if ((own?.online ?? 0) > 0) return 0;

  let judged = 0;
  for (let i = 0; i < JOBS_PER_ROUND; i++) {
    await db
      .update(judges)
      .set({ lastSeenAt: sql`now()` })
      .where(eq(judges.id, HOSTED_JUDGE_ID));
    const job = await claimJob(db, HOSTED_JUDGE_ID, { purposes: HOSTED_PURPOSES });
    if (!job) break;
    const log = logger.child({ submissionId: job.submissionId });
    const giveBack = (reason: string) =>
      releaseJob(db, HOSTED_JUDGE_ID, job.submissionId, {
        leaseToken: job.leaseToken,
        reason,
      }).catch(() => undefined);
    if (!runner.supports(job.language)) {
      await giveBack('HOSTED_LANGUAGE_MISSING');
      continue;
    }
    try {
      const { tests } = await judgeTests(db, job.questionId, job.revision);
      const result = await judgeHosted(job, tests, runner, (passed) =>
        heartbeat(db, HOSTED_JUDGE_ID, job.submissionId, {
          leaseToken: job.leaseToken,
          testsPassed: passed,
        }),
      );
      await saveResult(db, HOSTED_JUDGE_ID, job.submissionId, result);
      judged += 1;
      log.info({ verdict: result.verdict }, 'Judged by the hosted backup');
    } catch (error) {
      if (error instanceof AppError && error.code === 'LEASE_LOST') {
        log.warn('Lease lost while judging on the hosted backup');
        continue;
      }
      log.warn({ err: error }, 'Hosted backup failed; the job goes back to the queue');
      await giveBack('HOSTED_RUNNER_FAILED');
      break;
    }
  }
  return judged;
}
