import { z } from 'zod';

const logLevels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

/** `NAME=` in an env file means "not set". */
const blankAsMissing = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  APP_URL: z.url({ protocol: /^https?$/ }),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  LOG_LEVEL: z.enum(logLevels).default('info'),
  TRUST_PROXY: z.string().default('loopback'),
  /** Where emails are handed over. Gmail: smtps://you%40gmail.com:app-password@smtp.gmail.com:465 */
  SMTP_URL: blankAsMissing(z.url({ protocol: /^smtps?$/, error: 'Use smtp:// or smtps://' })),
  /** The sender people see, such as `CodePlatform <you@gmail.com>`. */
  EMAIL_FROM: blankAsMissing(z.string().trim().min(3).max(200)),
});

/** Local default: Mailpit from compose.yml catches every email (http://localhost:8025). */
const localSmtpUrl = 'smtp://localhost:1025';
const localEmailFrom = 'CodePlatform <no-reply@codeplatform.local>';

export type Config = Readonly<{
  env: 'development' | 'test' | 'production';
  port: number;
  appOrigin: string;
  databaseUrl: string;
  databasePoolMax: number;
  logLevel: (typeof logLevels)[number];
  trustProxy: string;
  smtpUrl: string;
  emailFrom: string;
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
  // Production must name a real mail server; elsewhere Mailpit is the default.
  if (s.NODE_ENV === 'production') {
    const missing = (['SMTP_URL', 'EMAIL_FROM'] as const).filter((name) => !s[name]);
    if (missing.length > 0) {
      const problems = missing.map((name) => `  - ${name}: required in production`).join('\n');
      throw new ConfigError(`Settings are missing or wrong:\n${problems}\nSee .env.example.`);
    }
  }
  return Object.freeze({
    env: s.NODE_ENV,
    port: s.PORT,
    appOrigin: new URL(s.APP_URL).origin,
    databaseUrl: s.DATABASE_URL,
    databasePoolMax: s.DATABASE_POOL_MAX,
    logLevel: s.LOG_LEVEL,
    trustProxy: s.TRUST_PROXY,
    smtpUrl: s.SMTP_URL ?? localSmtpUrl,
    emailFrom: s.EMAIL_FROM ?? localEmailFrom,
  });
}
