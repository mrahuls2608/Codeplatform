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
export type MemberRole = (typeof memberRoles)[number];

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

export const transferStatuses = ['OPEN', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED'] as const;
export type TransferStatus = (typeof transferStatuses)[number];

/**
 * Handing an account to a new owner (ACC-6). The owner's email, the new owner and an
 * admin must all agree; the checks make it impossible to approve one missing a step.
 */
export const ownershipTransfers = pgTable(
  'ownership_transfers',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    fromUserId: uuid()
      .notNull()
      .references(() => users.id),
    toEmail: text().notNull(),
    toUserId: uuid().references(() => users.id),
    startedByAdmin: boolean().notNull().default(false),
    status: text({ enum: transferStatuses }).notNull().default('OPEN'),
    ownerConfirmedAt: time(),
    acceptedAt: time(),
    /** An admin-started transfer can't complete before this (AC-ACC-6.4). */
    notBefore: time(),
    decidedBy: uuid().references(() => users.id),
    decidedAt: time(),
    reason: text(),
    /** Links in the emails; hashed like every other token. */
    confirmTokenHash: bytea().unique(),
    acceptTokenHash: bytea().unique(),
    objectTokenHash: bytea().unique(),
    expiresAt: time().notNull(),
    createdAt: time().notNull().defaultNow(),
  },
  (t) => [
    check('ownership_transfers_email_check', sql`${t.toEmail} = lower(${t.toEmail})`),
    check(
      'ownership_transfers_status_check',
      sql`${t.status} IN ('OPEN','APPROVED','REJECTED','CANCELLED','EXPIRED')`,
    ),
    check(
      'ownership_transfers_admin_check',
      sql`NOT ${t.startedByAdmin} OR ${t.notBefore} IS NOT NULL`,
    ),
    check(
      'ownership_transfers_approved_check',
      sql`${t.status} <> 'APPROVED' OR (${t.acceptedAt} IS NOT NULL AND ${t.toUserId} IS NOT NULL AND ${t.decidedBy} IS NOT NULL AND (${t.ownerConfirmedAt} IS NOT NULL OR ${t.startedByAdmin}))`,
    ),
    uniqueIndex('ownership_transfers_open_key')
      .on(t.workspaceId)
      .where(sql`${t.status} = 'OPEN'`),
  ],
);
