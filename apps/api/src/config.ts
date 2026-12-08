import { z } from 'zod';

const logLevels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  APP_URL: z.url({ protocol: /^https?$/ }),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  LOG_LEVEL: z.enum(logLevels).default('info'),
  TRUST_PROXY: z.string().default('loopback'),
});

export type Config = Readonly<{
  env: 'development' | 'test' | 'production';
  port: number;
  appOrigin: string;
  databaseUrl: string;
  databasePoolMax: number;
  logLevel: (typeof logLevels)[number];
  trustProxy: string;
}>;

export class ConfigError extends Error {
  override name = 'ConfigError';
}

/**
 * Reads and checks settings once at startup. A missing or wrong setting stops
 * the program with a message naming every problem, never the secret values.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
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
    port: s.PORT,
    appOrigin: new URL(s.APP_URL).origin,
    databaseUrl: s.DATABASE_URL,
    databasePoolMax: s.DATABASE_POOL_MAX,
    logLevel: s.LOG_LEVEL,
    trustProxy: s.TRUST_PROXY,
  });
}
