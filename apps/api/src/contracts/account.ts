import { z } from 'zod';

const email = z
  .string({ error: 'Enter an email address.' })
  .trim()
  .toLowerCase()
  .max(254, 'Use at most 254 characters.');

/** PATCH /users/me: any of the three; rules are checked in the service. */
export const updateMeBodySchema = z
  .strictObject({
    username: z.string().trim().optional(),
    timeZone: z.string().trim().max(64, 'Pick a time zone from the list.').optional(),
    /** One of your verified addresses. */
    primaryEmail: email.optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: 'Change the username, time zone or primary email.',
    path: ['username'],
  })
  .meta({ id: 'UpdateMeBody' });

export const changePasswordBodySchema = z
  .strictObject({
    /** Needed when the account already has a password. */
    currentPassword: z.string().max(1000).optional(),
    newPassword: z.string({ error: 'Choose a new password.' }),
  })
  .meta({ id: 'ChangePasswordBody' });

export const deleteMeBodySchema = z
  .strictObject({
    /** Needed when the account has a password; otherwise a sign-in from the last 15 minutes. */
    password: z.string().max(1000).optional(),
    /** The person types their username, so a slip can't delete the account. */
    confirmUsername: z.string({ error: 'Type your username to confirm.' }),
  })
  .meta({ id: 'DeleteMeBody' });

export const emailParamsSchema = z.strictObject({ email });

export const profileSchema = z
  .object({
    username: z.string(),
    /** Null until the first rated contest. */
    rating: z.number().int().nullable(),
    ratedContests: z.number().int(),
    createdAt: z.iso.datetime(),
    /** Published questions solved, by difficulty; archived ones still count. */
    solved: z.object({
      total: z.number().int(),
      easy: z.number().int(),
      medium: z.number().int(),
      hard: z.number().int(),
    }),
    /** Days in a row with a first solve, in the person's time zone (STREAK-1). */
    streak: z.object({ current: z.number().int(), best: z.number().int() }),
  })
  .meta({
    id: 'Profile',
    description:
      'What anyone can see about a person. Never email, code, mock or hiring tests (AC-PROF-1.1).',
  });

export type Profile = z.infer<typeof profileSchema>;
