import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import type { Language } from '../../src/harness/index.js';

const exec = promisify(execFile);

/** The tools each language needs on this machine. CI's Ubuntu runner has all of them. */
const tools: Record<Language, string[]> = {
  C: ['gcc'],
  CPP: ['g++'],
  JAVA: ['javac', 'java'],
  PYTHON: ['python3'],
  JAVASCRIPT: ['node'],
  TYPESCRIPT: ['node'],
};

export async function hasTools(language: Language): Promise<boolean> {
  for (const tool of tools[language]) {
    try {
      await exec('sh', ['-c', `command -v ${tool}`]);
    } catch {
      return false;
    }
  }
  return true;
}

export type Compiled = {
  run(stdin: string): Promise<{ stdout: Buffer; stderr: string; code: number }>;
  dispose(): Promise<void>;
};

/** Compiles a program the way the judge does, without the sandbox. */
export async function compile(language: Language, source: string): Promise<Compiled> {
  const dir = await mkdtemp(path.join(tmpdir(), 'cp-harness-'));
  const file = {
    C: 'main.c',
    CPP: 'main.cpp',
    JAVA: 'Main.java',
    PYTHON: 'main.py',
    JAVASCRIPT: 'main.cjs',
    TYPESCRIPT: 'main.cts',
  }[language];
  await writeFile(path.join(dir, file), source);
  const opts = { cwd: dir, maxBuffer: 16 << 20 };
  try {
    if (language === 'C')
      await exec('gcc', ['-std=c17', '-O2', '-pipe', '-Wall', '-o', 'main', file, '-lm'], opts);
    if (language === 'CPP')
      await exec('g++', ['-std=c++20', '-O2', '-pipe', '-o', 'main', file], opts);
    if (language === 'JAVA') await exec('javac', ['-encoding', 'UTF-8', file], opts);
    if (language === 'PYTHON')
      await exec(
        'python3',
        ['-c', 'import sys; compile(open(sys.argv[1], "rb").read(), sys.argv[1], "exec")', file],
        opts,
      );
    if (language === 'JAVASCRIPT') await exec('node', ['--check', file], opts);
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw new Error(
      `Compile failed for ${language}:\n${(error as { stderr?: string }).stderr ?? String(error)}`,
      { cause: error },
    );
  }
  const command: [string, string[]] = {
    C: ['./main', []],
    CPP: ['./main', []],
    JAVA: ['java', ['-Xss64m', '-cp', '.', 'Main']],
    PYTHON: ['python3', ['-I', '-B', file]],
    JAVASCRIPT: ['node', [file]],
    TYPESCRIPT: ['node', ['--experimental-strip-types', '--no-warnings', file]],
  }[language] as [string, string[]];
  return {
    run: (stdin) =>
      new Promise((resolve) => {
        const child = execFile(
          command[0],
          command[1],
          { ...opts, encoding: 'buffer' },
          (error, stdout, stderr) => {
            resolve({
              stdout,
              stderr: stderr.toString(),
              code: error ? ((error as { code?: number }).code ?? 1) : 0,
            });
          },
        );
        child.stdin?.end(stdin);
      }),
    dispose: () => rm(dir, { recursive: true, force: true }),
  };
}

/** Splits the output at the marker: the person's own output, then the encoded result. */
export function splitOutput(
  stdout: Buffer,
  marker: string,
): { own: string; result: Buffer } | null {
  const tag = Buffer.from(`\n${marker}\n`);
  const at = stdout.indexOf(tag);
  if (at < 0) return null;
  return { own: stdout.subarray(0, at).toString(), result: stdout.subarray(at + tag.length) };
}
