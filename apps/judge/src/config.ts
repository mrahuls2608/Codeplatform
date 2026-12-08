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
});

export type Config = Readonly<{
  env: 'development' | 'test' | 'production';
  apiUrl: string;
  judgeId: string;
  judgeToken: string;
  slots: number;
  logLevel: (typeof logLevels)[number];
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
  return Object.freeze({
    env: s.NODE_ENV,
    apiUrl: s.API_INTERNAL_URL.replace(/\/+$/, ''),
    judgeId: s.JUDGE_ID,
    judgeToken: s.JUDGE_TOKEN,
    slots: s.JUDGE_SLOTS,
    logLevel: s.LOG_LEVEL,
  });
}
