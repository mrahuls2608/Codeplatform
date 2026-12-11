import { z } from 'zod';

/** What the API shows about a signed-in person. */
export const userSchema = z
  .object({
    id: z.uuid(),
    username: z.string(),
    role: z.enum(['USER', 'REVIEWER', 'ADMIN']),
    timeZone: z.string(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'User' });

export const userEmailSchema = z
  .object({
    email: z.email(),
    isPrimary: z.boolean(),
    verified: z.boolean(),
  })
  .meta({ id: 'UserEmail' });

/** A contest or company account the person can switch to (docs/data-model.md). */
export const workspaceSummarySchema = z
  .object({
    id: z.uuid(),
    type: z.enum(['CONTEST', 'COMPANY']),
    name: z.string(),
    role: z.enum(['OWNER', 'RECRUITER', 'VIEWER']),
  })
  .meta({ id: 'WorkspaceSummary' });

export const meSchema = z
  .object({
    user: userSchema,
    emails: z.array(userEmailSchema),
    /** How the person can sign in; settings shows these. */
    signIn: z.array(z.enum(['PASSWORD', 'GOOGLE', 'GITHUB'])),
    /** Contest and company accounts the person owns or belongs to. */
    workspaces: z.array(workspaceSummarySchema),
  })
  .meta({ id: 'Me', description: 'The signed-in person, their emails and accounts.' });

// Requests. Rules that need words for the person (password, username) are
// checked in the service, so every message reads the same.
const email = z
  .string({ error: 'Enter your email address.' })
  .trim()
  .toLowerCase()
  .max(254, 'Use at most 254 characters.')
  .pipe(z.email('Enter an email address like name@example.com.'));

export const registerBodySchema = z
  .strictObject({
    username: z.string({ error: 'Choose a username.' }).trim(),
    email,
    password: z.string({ error: 'Choose a password.' }),
  })
  .meta({ id: 'RegisterBody' });

export const loginBodySchema = z
  .strictObject({
    email,
    password: z.string({ error: 'Enter your password.' }).min(1, 'Enter your password.'),
  })
  .meta({ id: 'LoginBody' });

const token = z
  .string({ error: 'The link is missing its code.' })
  .min(1, 'The link is missing its code.')
  .max(100, 'This link is not valid.');

export const emailBodySchema = z.strictObject({ email }).meta({ id: 'EmailBody' });

export const verifyEmailBodySchema = z.strictObject({ token }).meta({ id: 'VerifyEmailBody' });

export const resetPasswordBodySchema = z
  .strictObject({
    token,
    password: z.string({ error: 'Choose a password.' }),
  })
  .meta({ id: 'ResetPasswordBody' });

// Google and GitHub sign-in (task 2.3).
export const oauthProviderKeySchema = z.enum(['google', 'github']);

export const oauthProvidersSchema = z
  .object({
    providers: z.array(z.object({ key: oauthProviderKeySchema, label: z.string() })),
  })
  .meta({ id: 'OAuthProviders', description: 'The sign-in providers turned on, in button order.' });

export const oauthSignupSchema = z
  .object({
    provider: z.enum(['GOOGLE', 'GITHUB']),
    /** Verified by the provider. */
    email: z.email(),
    suggestedUsername: z.string().nullable(),
  })
  .meta({ id: 'OAuthSignup', description: 'A first sign-in waiting for a username.' });

export const oauthCompleteBodySchema = z
  .strictObject({ username: z.string({ error: 'Choose a username.' }).trim() })
  .meta({ id: 'OAuthCompleteBody' });

export const oauthCompleteSchema = z
  .object({
    user: userSchema,
    /** The page the person started from, checked to be on this site. */
    returnTo: z.string(),
  })
  .meta({ id: 'OAuthComplete' });

export type User = z.infer<typeof userSchema>;
export type WorkspaceSummary = z.infer<typeof workspaceSummarySchema>;
export type Me = z.infer<typeof meSchema>;
export type UserEmail = z.infer<typeof userEmailSchema>;
