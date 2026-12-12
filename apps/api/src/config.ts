import { z } from 'zod';
import type { RazorpaySettings } from './modules/billing/gateway.js';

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
  /** Google sign-in. Set both or neither; without them the button is hidden. */
  GOOGLE_CLIENT_ID: blankAsMissing(z.string().trim().min(1).max(300)),
  GOOGLE_CLIENT_SECRET: blankAsMissing(z.string().trim().min(1).max(300)),
  /** GitHub sign-in. Set both or neither; without them the button is hidden. */
  GITHUB_CLIENT_ID: blankAsMissing(z.string().trim().min(1).max(300)),
  GITHUB_CLIENT_SECRET: blankAsMissing(z.string().trim().min(1).max(300)),
  /** Razorpay (BILL-2). Set all three or none; without them only free events publish. */
  RAZORPAY_KEY_ID: blankAsMissing(z.string().trim().min(1).max(100)),
  RAZORPAY_KEY_SECRET: blankAsMissing(z.string().trim().min(1).max(200)),
  RAZORPAY_WEBHOOK_SECRET: blankAsMissing(z.string().trim().min(1).max(200)),
  RAZORPAY_API_URL: z.url({ protocol: /^https?$/ }).default('https://api.razorpay.com'),
  /** Who gets alert emails: slow queue, no judge, old backups, full disk. Empty: alerts are only logged. */
  ALERT_EMAIL: blankAsMissing(z.email({ error: 'Use an email address' })),
  /** Hosted code runner (Judge0 API) for practice and mock jobs when no judge of ours is seen. Empty: off. */
  BACKUP_RUNNER_URL: blankAsMissing(z.url({ protocol: /^https?$/ })),
  BACKUP_RUNNER_KEY: blankAsMissing(z.string().trim().min(1).max(500)),
  /** Judge0 language ids, such as C:50,CPP:54,JAVA:62,PYTHON:71,JAVASCRIPT:63,TYPESCRIPT:74. */
  BACKUP_RUNNER_LANGUAGES: blankAsMissing(
    z
      .string()
      .trim()
      .regex(
        /^(C|CPP|JAVA|PYTHON|JAVASCRIPT|TYPESCRIPT):\d+(,(C|CPP|JAVA|PYTHON|JAVASCRIPT|TYPESCRIPT):\d+)*$/,
        {
          error: 'Use NAME:id pairs, such as C:50,PYTHON:71',
        },
      ),
  ),
  /** `true` once the backup containers run (apps/api/deploy/backup): their reports are then checked. */
  BACKUPS_ENABLED: z
    .enum(['true', 'false'], { error: 'Use true or false' })
    .default('false')
    .transform((v) => v === 'true'),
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
  alertEmail: string | undefined;
  backupsEnabled: boolean;
  backupRunner: Readonly<{ url: string; key: string; languages: string | undefined }> | undefined;
  smtpUrl: string;
  emailFrom: string;
  /** Only the providers whose ID and secret are both set. */
  oauth: Readonly<{ google: OAuthClient | undefined; github: OAuthClient | undefined }>;
  /** Set only when all three Razorpay settings are. */
  razorpay: RazorpaySettings | undefined;
}>;

export type OAuthClient = Readonly<{ clientId: string; clientSecret: string }>;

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
  const problems: string[] = [];
  // Production must name a real mail server; elsewhere Mailpit is the default.
  if (s.NODE_ENV === 'production') {
    for (const name of ['SMTP_URL', 'EMAIL_FROM'] as const) {
      if (!s[name]) problems.push(`  - ${name}: required in production`);
    }
  }
  // Half a pair is a mistake, not "off".
  for (const [id, secret] of [
    ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'],
  ] as const) {
    if (!s[id] !== !s[secret]) {
      problems.push(`  - ${s[id] ? secret : id}: set it too, or remove ${s[id] ? id : secret}`);
    }
  }
  const razorpay = ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'] as const;
  const razorpaySet = razorpay.filter((name) => s[name]);
  if (razorpaySet.length > 0 && razorpaySet.length < razorpay.length) {
    for (const name of razorpay.filter((n) => !s[n])) {
      problems.push(`  - ${name}: set it too, or remove the other Razorpay settings`);
    }
  }
  if (problems.length > 0) {
    throw new ConfigError(
      `Settings are missing or wrong:\n${problems.join('\n')}\nSee .env.example.`,
    );
  }
  const client = (clientId?: string, clientSecret?: string) =>
    clientId && clientSecret ? Object.freeze({ clientId, clientSecret }) : undefined;
  return Object.freeze({
    env: s.NODE_ENV,
    port: s.PORT,
    appOrigin: new URL(s.APP_URL).origin,
    databaseUrl: s.DATABASE_URL,
    databasePoolMax: s.DATABASE_POOL_MAX,
    logLevel: s.LOG_LEVEL,
    trustProxy: s.TRUST_PROXY,
    alertEmail: s.ALERT_EMAIL,
    backupsEnabled: s.BACKUPS_ENABLED,
    backupRunner: s.BACKUP_RUNNER_URL
      ? Object.freeze({
          url: s.BACKUP_RUNNER_URL,
          key: s.BACKUP_RUNNER_KEY ?? '',
          languages: s.BACKUP_RUNNER_LANGUAGES,
        })
      : undefined,
    smtpUrl: s.SMTP_URL ?? localSmtpUrl,
    emailFrom: s.EMAIL_FROM ?? localEmailFrom,
    oauth: Object.freeze({
      google: client(s.GOOGLE_CLIENT_ID, s.GOOGLE_CLIENT_SECRET),
      github: client(s.GITHUB_CLIENT_ID, s.GITHUB_CLIENT_SECRET),
    }),
    razorpay:
      s.RAZORPAY_KEY_ID && s.RAZORPAY_KEY_SECRET && s.RAZORPAY_WEBHOOK_SECRET
        ? Object.freeze({
            keyId: s.RAZORPAY_KEY_ID,
            keySecret: s.RAZORPAY_KEY_SECRET,
            webhookSecret: s.RAZORPAY_WEBHOOK_SECRET,
            apiUrl: s.RAZORPAY_API_URL.replace(/\/$/, ''),
          })
        : undefined,
  });
}
