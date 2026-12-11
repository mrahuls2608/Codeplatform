import { z } from 'zod';

const logLevels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_INTERNAL_URL: z.url({ protocol: /^https?$/ }),
  JUDGE_ID: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,39}$/, 'Use 1 to 40 lowercase letters, digits and hyphens'),
  JUDGE_TOKEN: z.string().min(32, 'Must be at least 32 characters'),
  JUDGE_SLOTS: z.coerce.number().int().min(1).max(16).default(1),
  LOG_LEVEL: z.enum(logLevels).default('info'),
  /** isolate in production; process only for local development and tests. */
  JUDGE_SANDBOX: z.enum(['isolate', 'process']).default('isolate'),
  JUDGE_ISOLATE: z.string().min(1).default('isolate'),
  // Toolchains, as judge-setup.sh writes them to /etc/codeplatform-judge/toolchains.env.
  JUDGE_OPT: z.string().min(1).default('/opt/codeplatform'),
  JUDGE_GCC: z.string().min(1).default('gcc'),
  JUDGE_GXX: z.string().min(1).default('g++'),
  JUDGE_JAVA_HOME: z.string().min(1).optional(),
  JUDGE_PYTHON: z.string().min(1).default('python3'),
  JUDGE_NODE: z.string().min(1).default('node'),
  JUDGE_ESBUILD: z.string().min(1).default('esbuild'),
});

export type Config = Readonly<{
  env: 'development' | 'test' | 'production';
  apiUrl: string;
  judgeId: string;
  judgeToken: string;
  slots: number;
  logLevel: (typeof logLevels)[number];
  sandbox: 'isolate' | 'process';
  isolate: string;
  toolchains: {
    opt: string;
    gcc: string;
    gxx: string;
    javaHome: string | null;
    python: string;
    node: string;
    esbuild: string;
  };
}>;

export class ConfigError extends Error {
  override name = 'ConfigError';
}

/**
 * Reads and checks settings once at startup. A missing or wrong setting stops
 * the worker with a message naming every problem, never the secret values.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new ConfigError(`Settings are missing or wrong:\n${problems}\nSee .env.example.`);
  }
  const s = parsed.data;
  if (s.NODE_ENV === 'production' && s.JUDGE_SANDBOX !== 'isolate') {
    throw new ConfigError(
      'Settings are missing or wrong:\n  - JUDGE_SANDBOX: production must use isolate; "process" is not a sandbox.\nSee .env.example.',
    );
  }
  return Object.freeze({
    env: s.NODE_ENV,
    apiUrl: s.API_INTERNAL_URL.replace(/\/+$/, ''),
    judgeId: s.JUDGE_ID,
    judgeToken: s.JUDGE_TOKEN,
    slots: s.JUDGE_SLOTS,
    logLevel: s.LOG_LEVEL,
    sandbox: s.JUDGE_SANDBOX,
    isolate: s.JUDGE_ISOLATE,
    toolchains: {
      opt: s.JUDGE_OPT,
      gcc: s.JUDGE_GCC,
      gxx: s.JUDGE_GXX,
      javaHome: s.JUDGE_JAVA_HOME ?? null,
      python: s.JUDGE_PYTHON,
      node: s.JUDGE_NODE,
      esbuild: s.JUDGE_ESBUILD,
    },
  });
}
