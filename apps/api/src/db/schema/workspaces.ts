import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './users.js';

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });
const time = () => timestamp({ withTimezone: true });

export const workspaceTypes = ['CONTEST', 'COMPANY'] as const;
export const workspaceStatuses = ['PENDING', 'ACTIVE', 'SUSPENDED', 'CLOSED'] as const;
export const memberRoles = ['RECRUITER', 'VIEWER'] as const;
export type WorkspaceType = (typeof workspaceTypes)[number];
export type WorkspaceStatus = (typeof workspaceStatuses)[number];

/**
 * Contest and company accounts (docs/data-model.md, section 2). One per main
 * domain and type, closed ones included, so closing never gives a new allowance.
 */
export const workspaces = pgTable(
  'workspaces',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    type: text({ enum: workspaceTypes }).notNull(),
    name: text().notNull(),
    website: text(),
    /** Main domain of the owner's email; null for a club with a public email. */
    domain: text(),
    /** An admin let a second account share this domain. */
    domainException: boolean().notNull().default(false),
    status: text({ enum: workspaceStatuses }).notNull(),
    ownerId: uuid()
      .notNull()
      .references(() => users.id),
    ownerEmail: text().notNull(),
    freeEventsUsed: smallint().notNull().default(0),
    createdAt: time().notNull().defaultNow(),
  },
  (t) => [
    check('workspaces_type_check', sql`${t.type} IN ('CONTEST','COMPANY')`),
    check('workspaces_status_check', sql`${t.status} IN ('PENDING','ACTIVE','SUSPENDED','CLOSED')`),
    check('workspaces_domain_lower_check', sql`${t.domain} = lower(${t.domain})`),
    check('workspaces_free_check', sql`${t.freeEventsUsed} BETWEEN 0 AND 3`),
    check('workspaces_company_domain_check', sql`${t.type} = 'CONTEST' OR ${t.domain} IS NOT NULL`),
    uniqueIndex('workspaces_domain_key')
      .on(t.type, t.domain)
      .where(sql`${t.domain} IS NOT NULL AND NOT ${t.domainException}`),
    uniqueIndex('workspaces_owner_key')
      .on(t.type, t.ownerId)
      .where(sql`${t.status} <> 'CLOSED'`),
  ],
);

/** Company team members besides the owner (ACC-3). */
export const workspaceMembers = pgTable(
  'workspace_members',
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    role: text({ enum: memberRoles }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.userId] }),
    check('workspace_members_role_check', sql`${t.role} IN ('RECRUITER','VIEWER')`),
  ],
);

export const memberInvites = pgTable(
  'member_invites',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    email: text().notNull(),
    role: text({ enum: memberRoles }).notNull(),
    tokenHash: bytea().notNull().unique(),
    expiresAt: time().notNull(),
  },
  (t) => [
    unique('member_invites_email_key').on(t.workspaceId, t.email),
    check('member_invites_email_check', sql`${t.email} = lower(${t.email})`),
    check('member_invites_role_check', sql`${t.role} IN ('RECRUITER','VIEWER')`),
  ],
);
