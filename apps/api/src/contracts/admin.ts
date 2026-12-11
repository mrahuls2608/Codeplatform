import { z } from 'zod';

export const roleSchema = z.enum(['USER', 'REVIEWER', 'ADMIN']);

/** A person as admins see them (docs/api-spec.md, section 13). */
export const adminUserSchema = z
  .object({
    id: z.uuid(),
    username: z.string(),
    role: roleSchema,
    /** The primary address; null only for a broken account. */
    email: z.email().nullable(),
    emailVerified: z.boolean(),
    /** Signs in with a password, Google or GitHub. */
    signIn: z.array(z.enum(['PASSWORD', 'GOOGLE', 'GITHUB'])),
    bannedAt: z.iso.datetime().nullable(),
    mutedUntil: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'AdminUser' });

export const adminUserListSchema = z
  .object({
    users: z.array(adminUserSchema),
    /** Pass as `before` for the next page; null on the last page. */
    nextCursor: z.uuid().nullable(),
  })
  .meta({ id: 'AdminUserList' });

const cursor = z.uuid('This page link is not valid.').optional();

export const adminUserQuerySchema = z
  .strictObject({
    /** Part of a username or email, any letter case. */
    q: z.string().trim().max(254, 'Use at most 254 characters.').optional(),
    role: roleSchema.optional(),
    status: z.enum(['banned', 'muted']).optional(),
    before: cursor,
  })
  .meta({ id: 'AdminUserQuery' });

export const reasonSchema = z
  .string({ error: 'Say why, for the audit log.' })
  .trim()
  .min(3, 'Say why, for the audit log.')
  .max(500, 'Use at most 500 characters.');

export const adminUserPatchSchema = z
  .strictObject({
    role: roleSchema.optional(),
    banned: z.boolean().optional(),
    /** A future time, or null to unmute. */
    mutedUntil: z.iso
      .datetime({ offset: true, error: 'Enter a date and time.' })
      .nullable()
      .optional(),
    reason: reasonSchema,
  })
  .refine((b) => b.role !== undefined || b.banned !== undefined || b.mutedUntil !== undefined, {
    message: 'Change the role, the ban or the mute.',
    path: ['role'],
  })
  .meta({ id: 'AdminUserPatch' });

export const auditEntrySchema = z
  .object({
    id: z.uuid(),
    /** Null when done from the server command line. */
    actor: z.object({ id: z.uuid(), username: z.string() }).nullable(),
    action: z.string(),
    targetType: z.string(),
    targetId: z.string(),
    /** The target's username, when the target is a person. */
    targetName: z.string().nullable(),
    reason: z.string().nullable(),
    details: z.record(z.string(), z.unknown()).nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'AuditEntry' });

export const auditLogSchema = z
  .object({ entries: z.array(auditEntrySchema), nextCursor: z.uuid().nullable() })
  .meta({ id: 'AuditLog' });

export const auditLogQuerySchema = z
  .strictObject({
    actorId: z.uuid('Pick a person from the list.').optional(),
    targetId: z.string().max(100).optional(),
    action: z.string().max(60).optional(),
    before: cursor,
  })
  .meta({ id: 'AuditLogQuery' });

export const userIdParamsSchema = z.strictObject({ id: z.uuid('No such person.') });

export type AdminUser = z.infer<typeof adminUserSchema>;
export type AuditEntry = z.infer<typeof auditEntrySchema>;
