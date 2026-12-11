import type { Limits } from './sandbox.js';

export type Language = 'C' | 'CPP' | 'JAVA' | 'PYTHON' | 'JAVASCRIPT' | 'TYPESCRIPT';

/** Where each toolchain lives. judge-setup.sh writes these to toolchains.env. */
export type Toolchains = {
  gcc: string;
  gxx: string;
  javaHome: string | null;
  python: string;
  node: string;
  esbuild: string;
  /** Extra read-only folders a toolchain needs, such as Java's settings under /etc. */
  javaDirs: string[];
};

type Spec = {
  compile: {
    command: (t: Toolchains, file: string) => string[];
    /** What to keep from the compile box: the program the run box executes. */
    outputs: string[];
    processes: number;
  };
  run: (t: Toolchains, memoryMb: number) => string[];
  processes: number;
  /** Starting values from docs/architecture.md, section 5. */
  timeFactor: number;
  extraMemoryMb: number;
  dirs: (t: Toolchains) => string[];
};

const java = (t: Toolchains, tool: string) => (t.javaHome ? `${t.javaHome}/bin/${tool}` : tool);
const jvmFlags = ['-XX:+UseSerialGC', '-XX:-UsePerfData', '-Xshare:auto'];

/** Compile and run commands, the same as deploy/judge-trial.sh uses. */
export const languages: Record<Language, Spec> = {
  C: {
    compile: {
      command: (t, f) => [t.gcc, '-std=c17', '-O2', '-pipe', '-o', 'main', f, '-lm'],
      outputs: ['main'],
      processes: 16,
    },
    run: () => ['/prog/main'],
    processes: 1,
    timeFactor: 1,
    extraMemoryMb: 0,
    dirs: () => [],
  },
  CPP: {
    compile: {
      command: (t, f) => [t.gxx, '-std=c++20', '-O2', '-pipe', '-o', 'main', f],
      outputs: ['main'],
      processes: 16,
    },
    run: () => ['/prog/main'],
    processes: 1,
    timeFactor: 1,
    extraMemoryMb: 0,
    dirs: () => [],
  },
  JAVA: {
    compile: {
      command: (t, f) => [
        java(t, 'javac'),
        '-J-Xmx256m',
        ...jvmFlags.map((flag) => `-J${flag}`),
        '-encoding',
        'UTF-8',
        f,
      ],
      outputs: ['*.class'],
      processes: 64,
    },
    run: (t, memoryMb) => [
      java(t, 'java'),
      `-Xmx${memoryMb}m`,
      '-Xss64m',
      ...jvmFlags,
      '-cp',
      '/prog',
      'Main',
    ],
    processes: 64,
    timeFactor: 2,
    extraMemoryMb: 128,
    dirs: (t) => t.javaDirs,
  },
  PYTHON: {
    compile: {
      command: (t, f) => [t.python, '-I', '-m', 'py_compile', f],
      outputs: ['main.py'],
      processes: 1,
    },
    run: (t) => [t.python, '-I', '-B', '/prog/main.py'],
    processes: 1,
    timeFactor: 3,
    extraMemoryMb: 0,
    dirs: () => [],
  },
  JAVASCRIPT: {
    compile: { command: (t, f) => [t.node, '--check', f], outputs: ['main.js'], processes: 16 },
    run: (t, memoryMb) => [t.node, `--max-old-space-size=${memoryMb}`, '/prog/main.js'],
    processes: 16,
    timeFactor: 2,
    extraMemoryMb: 64,
    dirs: () => [],
  },
  TYPESCRIPT: {
    compile: {
      // Types are removed, not checked (docs/architecture.md, section 5).
      command: (t, f) => [
        t.esbuild,
        f,
        '--outfile=main.js',
        '--format=cjs',
        '--platform=node',
        '--log-level=warning',
      ],
      outputs: ['main.js'],
      processes: 32,
    },
    run: (t, memoryMb) => [t.node, `--max-old-space-size=${memoryMb}`, '/prog/main.js'],
    processes: 16,
    timeFactor: 2,
    extraMemoryMb: 64,
    dirs: () => [],
  },
};

/** Compiling gets its own box: 15 s, 512 MB, no network. */
export const compileLimits = (spec: Spec): Limits => ({
  timeSec: 15,
  memoryMb: 512,
  processes: spec.compile.processes,
});

/** A test's limits for this language, from the question's limits. */
export function runLimits(spec: Spec, timeLimitMs: number, memoryLimitMb: number): Limits {
  return {
    timeSec: (timeLimitMs * spec.timeFactor) / 1000,
    memoryMb: memoryLimitMb + spec.extraMemoryMb,
    processes: spec.processes,
  };
}
