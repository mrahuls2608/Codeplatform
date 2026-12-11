import { z } from 'zod';

export const workspaceTypeSchema = z.enum(['CONTEST', 'COMPANY']);
export const workspaceStatusSchema = z.enum(['PENDING', 'ACTIVE', 'SUSPENDED', 'CLOSED']);

/** Free events a new account may publish (BILL-1). */
export const FREE_EVENTS = 3;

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
  .omit({ role: true })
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

export type Workspace = z.infer<typeof workspaceSchema>;
export type AdminWorkspace = z.infer<typeof adminWorkspaceSchema>;
