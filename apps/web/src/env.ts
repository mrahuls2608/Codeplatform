import { z } from 'zod';

const serverEnvSchema = z.object({
  /** Private address of the API, used for server-side calls and the /api proxy. */
  API_INTERNAL_URL: z.url({ protocol: /^https?$/ }).default('http://localhost:4000'),
  /** Where people write for help; shown on the support page and in the policies. */
  SUPPORT_EMAIL: z.preprocess((v) => (v === '' ? undefined : v), z.email().optional()),
  /** Shows the /design preview pages in production builds. */
  SHOW_DESIGN_PAGES: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/**
 * Reads and checks server settings. A wrong value stops the build or server
 * with a message naming each problem (docs/tech-stack.md, section 8).
 */
export function loadServerEnv(env: Record<string, string | undefined> = process.env): ServerEnv {
  const parsed = serverEnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Settings are missing or wrong:\n${problems}\nSee .env.example.`);
  }
  return parsed.data;
}
