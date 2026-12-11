import { spawn } from 'node:child_process';
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export type Limits = {
  /** CPU seconds. Wall time is twice this plus 1 s. */
  timeSec: number;
  memoryMb: number;
  processes: number;
};

export type RunRequest = {
  /** Box number; each slot uses its own two, so slots never share one. */
  box: number;
  command: string[];
  limits: Limits;
  /** Files to put in the box's working folder before running. */
  files?: Record<string, string>;
  stdin?: string;
  /** A folder shown read-only at /prog: the compiled program. */
  programDir?: string;
  /** Extra read-only folders, such as a toolchain's settings. */
  dirs?: string[];
  /** After running, copy these files (or `*.ext`) from the box into this folder. */
  collect?: { names: string[]; into: string };
};

export type RunOutcome = {
  /** OK, a runtime error (RE), a signal (SG) or a timeout (TO). */
  status: 'OK' | 'RE' | 'SG' | 'TO';
  exitCode: number | null;
  signal: number | null;
  timeMs: number;
  wallMs: number;
  memoryKb: number | null;
  killedForMemory: boolean;
  /** Wrote more than the 1 MB output limit. */
  outputLimit: boolean;
  stdout: Buffer;
  stderr: Buffer;
};

/** The sandbox itself failed: the job is given back and retried, never judged. */
export class SandboxError extends Error {
  override name = 'SandboxError';
}

export type Sandbox = { run(request: RunRequest): Promise<RunOutcome> };

export const OUTPUT_LIMIT_BYTES = 1024 * 1024;
const SIGXFSZ = 25;

type ExecResult = {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: Buffer;
  stderr: Buffer;
};

function exec(
  command: string,
  args: string[],
  options: { cwd?: string; stdin?: string | undefined; timeoutMs?: number } = {},
) {
  return new Promise<ExecResult>((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    const timer = options.timeoutMs
      ? setTimeout(() => child.kill('SIGKILL'), options.timeoutMs)
      : undefined;
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout: Buffer.concat(out), stderr: Buffer.concat(err) });
    });
    child.stdin.on('error', () => undefined);
    child.stdin.end(options.stdin ?? '');
  });
}

async function collect(from: string, request: RunRequest): Promise<void> {
  if (!request.collect) return;
  const present = await readdir(from);
  for (const name of request.collect.names) {
    const matches = name.startsWith('*.')
      ? present.filter((f) => f.endsWith(name.slice(1)))
      : present.filter((f) => f === name);
    if (matches.length === 0) throw new Error(`Compiler did not write ${name}`);
    for (const match of matches) {
      const target = path.join(request.collect.into, match);
      await copyFile(path.join(from, match), target);
      // The run box's user is not the judge's: let everyone read it, and run it if it runs.
      const { mode } = await stat(target);
      await chmod(target, mode | 0o444 | (mode & 0o100 ? 0o111 : 0));
    }
  }
}

/** Reads up to `limit` bytes, so a huge file can't fill memory. */
async function readCapped(file: string, limit: number): Promise<Buffer> {
  try {
    const data = await readFile(file);
    return data.length > limit ? data.subarray(0, limit) : data;
  } catch {
    return Buffer.alloc(0);
  }
}

/**
 * The real sandbox (docs/architecture.md, section 5). Each run gets a freshly cleaned box,
 * no network, a read-only program, a CPU limit with wall time 2t + 1, a memory control
 * group, a process limit and 1 MB per output file. The flags match deploy/judge-trial.sh.
 */
export function createIsolateSandbox(options: { isolate: string; optDir: string }): Sandbox {
  const isolate = (args: string[]) =>
    exec(options.isolate, ['--cg', ...args], { timeoutMs: 60_000 });

  return {
    async run(request) {
      const boxArg = `--box-id=${request.box}`;
      await isolate([boxArg, '--cleanup']);
      const init = await isolate([boxArg, '--init']);
      if (init.code !== 0)
        throw new SandboxError(`isolate --init failed: ${init.stderr.toString().slice(0, 300)}`);
      const boxDir = path.join(init.stdout.toString().trim(), 'box');
      const metaDir = await mkdtemp(path.join(tmpdir(), 'cp-meta-'));
      const meta = path.join(metaDir, 'meta');
      try {
        for (const [name, content] of Object.entries(request.files ?? {}))
          await writeFile(path.join(boxDir, name), content);
        await writeFile(path.join(boxDir, 'in.txt'), request.stdin ?? '');
        const { timeSec, memoryMb, processes } = request.limits;
        const args = [
          boxArg,
          `--meta=${meta}`,
          `--time=${timeSec}`,
          `--wall-time=${timeSec * 2 + 1}`,
          `--cg-mem=${memoryMb * 1024}`,
          `--processes=${processes}`,
          `--fsize=${OUTPUT_LIMIT_BYTES / 1024}`,
          '--open-files=64',
          '--stdin=in.txt',
          '--stdout=out.txt',
          '--stderr=err.txt',
          '--env=PATH=/usr/bin:/bin',
          '--env=HOME=/box',
          '--env=LANG=C.UTF-8',
          `--dir=${options.optDir}`,
          ...(request.programDir ? [`--dir=/prog=${request.programDir}`] : []),
          ...(request.dirs ?? []).map((dir) => `--dir=${dir}`),
          '--run',
          '--',
          ...request.command,
        ];
        const ran = await exec(options.isolate, ['--cg', ...args], {
          timeoutMs: (request.limits.timeSec * 2 + 30) * 1000,
        });
        const fields = new Map(
          (await readFile(meta, 'utf8').catch(() => ''))
            .split('\n')
            .map((line) => line.split(':', 2) as [string, string])
            .filter(([key]) => key),
        );
        const status = fields.get('status');
        if (status === 'XX' || (ran.code !== 0 && ran.code !== 1) || fields.size === 0)
          throw new SandboxError(
            `isolate failed: ${fields.get('message') ?? ran.stderr.toString().slice(0, 300)}`,
          );
        const signal = fields.has('exitsig') ? Number(fields.get('exitsig')) : null;
        const stdout = await readCapped(path.join(boxDir, 'out.txt'), OUTPUT_LIMIT_BYTES + 1);
        const outcome: RunOutcome = {
          status: (status as RunOutcome['status'] | undefined) ?? 'OK',
          exitCode: fields.has('exitcode') ? Number(fields.get('exitcode')) : null,
          signal,
          timeMs: Math.round(Number(fields.get('time') ?? 0) * 1000),
          wallMs: Math.round(Number(fields.get('time-wall') ?? 0) * 1000),
          memoryKb: fields.has('cg-mem') ? Number(fields.get('cg-mem')) : null,
          killedForMemory: fields.has('cg-oom-killed'),
          outputLimit: signal === SIGXFSZ || stdout.length > OUTPUT_LIMIT_BYTES,
          stdout,
          stderr: await readCapped(path.join(boxDir, 'err.txt'), 64 * 1024),
        };
        if (outcome.status === 'OK') await collect(boxDir, request);
        return outcome;
      } finally {
        await rm(metaDir, { recursive: true, force: true });
        await isolate([boxArg, '--cleanup']);
      }
    },
  };
}

/**
 * For local development and tests only: runs the command as a plain process with a wall
 * clock and an output cap. It is NOT a sandbox, so production refuses it (config.ts).
 */
export function createProcessSandbox(): Sandbox {
  return {
    async run(request) {
      const boxDir = await mkdtemp(path.join(tmpdir(), 'cp-box-'));
      try {
        for (const [name, content] of Object.entries(request.files ?? {}))
          await writeFile(path.join(boxDir, name), content);
        await mkdir(boxDir, { recursive: true });
        const command = request.command.map((part) =>
          request.programDir ? part.replace(/^\/prog(?=\/|$)/, request.programDir) : part,
        );
        const wallMs = (request.limits.timeSec * 2 + 1) * 1000;
        const started = process.hrtime.bigint();
        const ran = await exec(command[0]!, command.slice(1), {
          cwd: boxDir,
          stdin: request.stdin,
          timeoutMs: wallMs,
        });
        const elapsed = Number((process.hrtime.bigint() - started) / 1_000_000n);
        const timedOut = ran.signal === 'SIGKILL' && elapsed >= wallMs - 50;
        const outcome: RunOutcome = {
          status: timedOut ? 'TO' : ran.signal ? 'SG' : ran.code === 0 ? 'OK' : 'RE',
          exitCode: ran.code,
          signal: ran.signal ? 9 : null,
          timeMs: elapsed,
          wallMs: elapsed,
          memoryKb: null,
          killedForMemory: false,
          outputLimit: ran.stdout.length > OUTPUT_LIMIT_BYTES,
          stdout: ran.stdout.subarray(0, OUTPUT_LIMIT_BYTES + 1),
          stderr: ran.stderr.subarray(0, 64 * 1024),
        };
        if (outcome.status === 'OK') await collect(boxDir, request);
        return outcome;
      } catch (error) {
        if (error instanceof SandboxError) throw error;
        if ((error as NodeJS.ErrnoException).code === 'ENOENT')
          throw new SandboxError(`Command not found: ${request.command[0]}`);
        throw error;
      } finally {
        await rm(boxDir, { recursive: true, force: true });
      }
    },
  };
}
