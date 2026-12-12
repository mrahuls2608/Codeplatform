import { z } from 'zod';

export const workspaceTypeSchema = z.enum(['CONTEST', 'COMPANY']);
export const workspaceStatusSchema = z.enum(['PENDING', 'ACTIVE', 'SUSPENDED', 'CLOSED']);

/** Free events a new account may publish (BILL-1). */
export const FREE_EVENTS = 3;

/** An ownership transfer and how far it has got (ACC-6). */
export const transferSchema = z
  .object({
    id: z.uuid(),
    workspaceId: z.uuid(),
    workspaceName: z.string(),
    workspaceType: workspaceTypeSchema,
    toEmail: z.string(),
    startedByAdmin: z.boolean(),
    status: z.enum(['OPEN', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED']),
    ownerConfirmed: z.boolean(),
    accepted: z.boolean(),
    /** An admin-started transfer can't be approved before this. */
    notBefore: z.iso.datetime().nullable(),
    expiresAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Transfer' });

/** A contest or company account as its owner and team see it (docs/api-spec.md, section 5). */
export const workspaceSchema = z
  .object({
    id: z.uuid(),
    type: workspaceTypeSchema,
    name: z.string(),
    website: z.string().nullable(),
    /** Main domain of the registered email; null for a club with a public email. */
    domain: z.string().nullable(),
    status: workspaceStatusSchema,
    role: z.enum(['OWNER', 'RECRUITER', 'VIEWER']),
    freeEventsLeft: z.int().min(0).max(FREE_EVENTS),
    createdAt: z.iso.datetime(),
    /** The open transfer, shown to the owner only. */
    transfer: z.union([transferSchema, z.null()]),
  })
  .meta({ id: 'Workspace' });

const name = z
  .string({ error: 'Enter a name.' })
  .trim()
  .min(2, 'Use at least 2 characters.')
  .max(80, 'Use at most 80 characters.');

const website = z
  .url({ protocol: /^https?$/, error: 'Enter a full address, such as https://acme.in.' })
  .trim()
  .max(200, 'Use at most 200 characters.')
  .nullable()
  .optional();

export const createWorkspaceBodySchema = z
  .strictObject({
    type: workspaceTypeSchema,
    name,
    website,
    /** One of the person's verified emails; its domain becomes the account's domain. */
    email: z
      .string({ error: 'Choose an email.' })
      .trim()
      .toLowerCase()
      .pipe(z.email('Choose an email.')),
  })
  .meta({ id: 'CreateWorkspace' });

export const updateWorkspaceBodySchema = z
  .strictObject({ name: name.optional(), website })
  .refine((b) => b.name !== undefined || b.website !== undefined, 'Change at least one field.')
  .meta({ id: 'UpdateWorkspace' });

export const workspaceIdParamsSchema = z.object({ id: z.uuid() });

/** For the admin approval list (docs/api-spec.md, section 13). */
export const adminWorkspaceSchema = workspaceSchema
  .omit({ role: true, transfer: true })
  .extend({
    ownerUsername: z.string(),
    ownerEmail: z.string(),
    domainException: z.boolean(),
  })
  .meta({ id: 'AdminWorkspace' });

export const adminWorkspaceListSchema = z
  .object({ workspaces: z.array(adminWorkspaceSchema) })
  .meta({ id: 'AdminWorkspaceList' });

export const adminWorkspaceQuerySchema = z
  .strictObject({ status: workspaceStatusSchema.optional() })
  .meta({ id: 'AdminWorkspaceQuery' });

export const adminWorkspacePatchSchema = z
  .strictObject({
    status: workspaceStatusSchema.optional(),
    domainException: z.boolean().optional(),
    reason: z
      .string({ error: 'Give a reason.' })
      .trim()
      .min(1, 'Give a reason.')
      .max(500, 'Use at most 500 characters.'),
  })
  .refine((b) => b.status !== undefined || b.domainException !== undefined, 'Change something.')
  .meta({ id: 'AdminWorkspacePatch' });

const toEmail = z
  .string({ error: "Enter the new owner's email." })
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter the new owner's email."));

export const startTransferBodySchema = z
  .strictObject({
    toEmail,
    /** Needed when you have a password; otherwise sign in again first. */
    password: z.string().max(128).optional(),
  })
  .meta({ id: 'StartTransfer' });

export const transferTokenBodySchema = z
  .strictObject({ token: z.string().min(1).max(200) })
  .meta({ id: 'TransferToken' });

export const transferConfirmedSchema = z
  .object({ workspaceName: z.string(), workspaceType: workspaceTypeSchema })
  .meta({ id: 'TransferConfirmed' });

export const adminTransferSchema = transferSchema
  .extend({
    fromUsername: z.string(),
    ownerEmail: z.string(),
    toUsername: z.string().nullable(),
  })
  .meta({ id: 'AdminTransfer' });

export const adminTransferListSchema = z
  .object({ transfers: z.array(adminTransferSchema) })
  .meta({ id: 'AdminTransferList' });

const reason = z
  .string({ error: 'Give a reason.' })
  .trim()
  .min(1, 'Give a reason.')
  .max(500, 'Use at most 500 characters.');

export const adminStartTransferBodySchema = z
  .strictObject({ workspaceId: z.uuid('Choose an account.'), toEmail, reason })
  .meta({ id: 'AdminStartTransfer' });

export const transferDecisionBodySchema = z
  .strictObject({ approve: z.boolean(), reason })
  .meta({ id: 'TransferDecision' });

export type Transfer = z.infer<typeof transferSchema>;
export type AdminTransfer = z.infer<typeof adminTransferSchema>;
export type Workspace = z.infer<typeof workspaceSchema>;
export type AdminWorkspace = z.infer<typeof adminWorkspaceSchema>;

// Company team (ACC-3).

export const memberRoleSchema = z.enum(['RECRUITER', 'VIEWER']);

export const memberSchema = z
  .object({
    userId: z.uuid(),
    username: z.string(),
    email: z.string(),
    role: z.enum(['OWNER', 'RECRUITER', 'VIEWER']),
  })
  .meta({ id: 'Member' });

export const memberInviteSchema = z
  .object({
    id: z.uuid(),
    email: z.string(),
    role: memberRoleSchema,
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: 'MemberInvite' });

export const teamSchema = z
  .object({ members: z.array(memberSchema), invites: z.array(memberInviteSchema) })
  .meta({ id: 'Team' });

export const inviteMemberBodySchema = z
  .strictObject({
    email: z
      .string({ error: 'Enter their email.' })
      .trim()
      .toLowerCase()
      .pipe(z.email('Enter their email.')),
    role: memberRoleSchema,
  })
  .meta({ id: 'InviteMember' });

export const memberRoleBodySchema = z
  .strictObject({ role: memberRoleSchema })
  .meta({ id: 'MemberRole' });

export const memberParamsSchema = z.object({ id: z.uuid(), userId: z.uuid() });
export const memberInviteParamsSchema = z.object({ id: z.uuid(), inviteId: z.uuid() });

export const memberAcceptedSchema = z
  .object({ workspaceId: z.uuid(), workspaceName: z.string(), role: memberRoleSchema })
  .meta({ id: 'MemberAccepted' });

export type Team = z.infer<typeof teamSchema>;
