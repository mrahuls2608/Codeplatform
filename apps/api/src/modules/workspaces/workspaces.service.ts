import { and, asc, eq, isNotNull, ne, or, sql } from 'drizzle-orm';
import {
  adminWorkspaceSchema,
  FREE_EVENTS,
  type AdminWorkspace,
  type Workspace,
} from '../../contracts/workspaces.js';
import type { WorkspaceSummary } from '../../contracts/auth.js';
import { withTransaction, type Database, type Transaction } from '../../db/client.js';
import {
  ownershipTransfers,
  userEmails,
  users,
  workspaceMembers,
  workspaces,
  type WorkspaceStatus,
  type WorkspaceType,
} from '../../db/schema/index.js';
import { AppError } from '../../http/errors.js';
import { recordAudit } from '../admin/audit.js';
import { databaseError } from '../auth/index.js';
import { isPublicProvider, mainDomain } from './domains.js';
import { openTransferOf } from './transfers.service.js';

type Row = typeof workspaces.$inferSelect;
type Role = Workspace['role'];

const invalid = (fields: Record<string, string>) =>
  new AppError('VALIDATION_FAILED', undefined, { fields });
const notFound = () => new AppError('NOT_FOUND', 'No such account.');
const typeName = (type: WorkspaceType) => (type === 'CONTEST' ? 'contest' : 'company');

function toWorkspace(row: Row, role: Role, transfer: Workspace['transfer'] = null): Workspace {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    website: row.website,
    domain: row.domain,
    status: row.status,
    role,
    freeEventsLeft: FREE_EVENTS - row.freeEventsUsed,
    createdAt: row.createdAt.toISOString(),
    transfer,
  };
}

/** Maps a broken unique rule to the answer the person sees, without the owner's email. */
function registrationConflict(error: unknown, type: WorkspaceType): never {
  const constraint = databaseError(error)?.constraint;
  if (constraint === 'workspaces_domain_key') {
    throw new AppError(
      'ORGANIZATION_REGISTERED',
      `Your organization already has a ${typeName(type)} account. Ask its owner to add you, or contact us.`,
    );
  }
  if (constraint === 'workspaces_owner_key') {
    throw new AppError('NOT_ALLOWED', `You already own a ${typeName(type)} account.`);
  }
  throw error;
}

/** POST /workspaces (ACC-1, ACC-4, ACC-5). */
export async function createWorkspace(
  db: Database,
  userId: string,
  input: { type: WorkspaceType; name: string; website?: string | null | undefined; email: string },
): Promise<Workspace> {
  const [owned] = await db
    .select({ verifiedAt: userEmails.verifiedAt })
    .from(userEmails)
    .where(and(eq(userEmails.userId, userId), eq(userEmails.email, input.email)));
  if (!owned) throw invalid({ email: "This email isn't on your account." });
  if (!owned.verifiedAt) throw invalid({ email: 'Verify this email first.' });

  const found = mainDomain(input.email);
  if (!found) throw invalid({ email: 'Use an email with a real domain.' });
  const publicEmail = isPublicProvider(found);
  if (publicEmail && input.type === 'COMPANY') {
    throw new AppError(
      'WORK_EMAIL_REQUIRED',
      'Company accounts need a work email. Add one in Settings, verify it, then try again.',
      { fields: { email: 'Use your work email, not a personal one.' } },
    );
  }

  const [already] = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(
      and(
        eq(workspaces.ownerId, userId),
        eq(workspaces.type, input.type),
        ne(workspaces.status, 'CLOSED'),
      ),
    );
  if (already) {
    throw new AppError('NOT_ALLOWED', `You already own a ${typeName(input.type)} account.`);
  }

  try {
    const [row] = await db
      .insert(workspaces)
      .values({
        type: input.type,
        name: input.name,
        website: input.website ?? null,
        domain: publicEmail ? null : found,
        // A club with a personal email waits for an admin (AC-ACC-1.3).
        status: publicEmail ? 'PENDING' : 'ACTIVE',
        ownerId: userId,
        ownerEmail: input.email,
      })
      .returning();
    return toWorkspace(row!, 'OWNER');
  } catch (error) {
    registrationConflict(error, input.type);
  }
}

/** The person's role in an account, or null when they have none. Closed accounts count as gone. */
export async function roleIn(
  db: Database | Transaction,
  userId: string,
  workspaceId: string,
): Promise<{ row: Row; role: Role } | null> {
  const [row] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
  if (!row || row.status === 'CLOSED') return null;
  if (row.ownerId === userId) return { row, role: 'OWNER' };
  const [member] = await db
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));
  return member ? { row, role: member.role } : null;
}

/** GET /workspaces/:id. Another organization's account is a 404, never a 403. */
export async function findWorkspace(db: Database, userId: string, id: string): Promise<Workspace> {
  const found = await roleIn(db, userId, id);
  if (!found) throw notFound();
  const transfer = found.role === 'OWNER' ? await openTransferOf(db, found.row) : null;
  return toWorkspace(found.row, found.role, transfer);
}

async function ownedBy(db: Database | Transaction, userId: string, id: string): Promise<Row> {
  const found = await roleIn(db, userId, id);
  if (!found) throw notFound();
  if (found.role !== 'OWNER') throw new AppError('NOT_ALLOWED', 'Only the owner can do this.');
  return found.row;
}

/** PATCH /workspaces/:id: name and website. */
export async function updateWorkspace(
  db: Database,
  userId: string,
  id: string,
  input: { name?: string | undefined; website?: string | null | undefined },
): Promise<Workspace> {
  await ownedBy(db, userId, id);
  const [row] = await db
    .update(workspaces)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.website !== undefined ? { website: input.website } : {}),
    })
    .where(eq(workspaces.id, id))
    .returning();
  return toWorkspace(row!, 'OWNER');
}

/**
 * POST /workspaces/:id/close. The row stays, so the domain can't register again
 * with a fresh allowance (AC-ACC-5.4). Phase 5.3 adds the check for live events.
 */
export async function closeWorkspace(db: Database, userId: string, id: string): Promise<void> {
  await withTransaction(db, async (tx) => {
    await ownedBy(tx, userId, id);
    await tx.update(workspaces).set({ status: 'CLOSED' }).where(eq(workspaces.id, id));
    await tx
      .update(ownershipTransfers)
      .set({ status: 'CANCELLED' })
      .where(and(eq(ownershipTransfers.workspaceId, id), eq(ownershipTransfers.status, 'OPEN')));
    await tx.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, id));
  });
}

/** For `/auth/me` and the account switcher (AC-ACC-2.1). */
export async function workspacesOf(db: Database, userId: string): Promise<WorkspaceSummary[]> {
  const rows = await db
    .select({
      id: workspaces.id,
      type: workspaces.type,
      name: workspaces.name,
      ownerId: workspaces.ownerId,
      memberRole: workspaceMembers.role,
    })
    .from(workspaces)
    .leftJoin(
      workspaceMembers,
      and(eq(workspaceMembers.workspaceId, workspaces.id), eq(workspaceMembers.userId, userId)),
    )
    .where(
      and(
        ne(workspaces.status, 'CLOSED'),
        or(eq(workspaces.ownerId, userId), isNotNull(workspaceMembers.userId)),
      ),
    )
    .orderBy(asc(workspaces.type), asc(workspaces.name));
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    name: r.name,
    role: r.ownerId === userId ? 'OWNER' : (r.memberRole ?? 'VIEWER'),
  }));
}

/** Owners must close or hand over their accounts before deleting themselves (AC-AUTH-6.2). */
export async function ownsOpenWorkspace(db: Database, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(and(eq(workspaces.ownerId, userId), ne(workspaces.status, 'CLOSED')))
    .limit(1);
  return row !== undefined;
}

// Admin (docs/api-spec.md, section 13).

const adminColumns = {
  row: workspaces,
  ownerUsername: users.username,
};

function toAdminWorkspace(r: { row: Row; ownerUsername: string }): AdminWorkspace {
  return adminWorkspaceSchema.parse({
    ...toWorkspace(r.row, 'OWNER'),
    ownerUsername: r.ownerUsername,
    ownerEmail: r.row.ownerEmail,
    domainException: r.row.domainException,
  });
}

/** GET /admin/workspaces, pending ones first by default. */
export async function listWorkspaces(
  db: Database,
  query: { status?: WorkspaceStatus | undefined },
): Promise<AdminWorkspace[]> {
  const rows = await db
    .select(adminColumns)
    .from(workspaces)
    .innerJoin(users, eq(users.id, workspaces.ownerId))
    .where(query.status ? eq(workspaces.status, query.status) : undefined)
    .orderBy(
      sql`CASE ${workspaces.status} WHEN 'PENDING' THEN 0 ELSE 1 END`,
      asc(workspaces.createdAt),
    )
    .limit(200);
  return rows.map(toAdminWorkspace);
}

/** PATCH /admin/workspaces/:id: approve, suspend, close, reopen or allow a shared domain. */
export async function changeWorkspace(
  db: Database,
  actorId: string,
  id: string,
  input: {
    status?: WorkspaceStatus | undefined;
    domainException?: boolean | undefined;
    reason: string;
  },
): Promise<AdminWorkspace> {
  try {
    return await withTransaction(db, async (tx) => {
      const [before] = await tx
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, id))
        .for('update');
      if (!before) throw notFound();
      if (input.status === 'PENDING' && before.status !== 'PENDING') {
        throw invalid({ status: 'An approved account cannot go back to waiting.' });
      }
      await tx
        .update(workspaces)
        .set({
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.domainException !== undefined
            ? { domainException: input.domainException }
            : {}),
        })
        .where(eq(workspaces.id, id));
      await recordAudit(tx, {
        actorId,
        action: 'workspace.update',
        targetType: 'workspace',
        targetId: id,
        reason: input.reason,
        details: {
          ...(input.status !== undefined ? { status: [before.status, input.status] } : {}),
          ...(input.domainException !== undefined
            ? { domainException: [before.domainException, input.domainException] }
            : {}),
        },
      });
      const [after] = await tx
        .select(adminColumns)
        .from(workspaces)
        .innerJoin(users, eq(users.id, workspaces.ownerId))
        .where(eq(workspaces.id, id));
      return toAdminWorkspace(after!);
    });
  } catch (error) {
    const constraint = databaseError(error)?.constraint;
    if (constraint === 'workspaces_owner_key') {
      throw new AppError('NOT_ALLOWED', 'The owner already has another open account of this type.');
    }
    if (constraint === 'workspaces_domain_key') {
      throw new AppError(
        'ORGANIZATION_REGISTERED',
        'Another account already uses this domain. Allow a shared domain first.',
      );
    }
    throw error;
  }
}
