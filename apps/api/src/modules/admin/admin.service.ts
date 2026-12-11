import {
  aliasedTable,
  and,
  desc,
  eq,
  ilike,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { AdminUser, AuditEntry } from '../../contracts/admin.js';
import { withTransaction, type Database } from '../../db/client.js';
import { auditLog, oauthIdentities, sessions, userEmails, users } from '../../db/schema/index.js';
import { AppError } from '../../http/errors.js';
import { recordAudit } from './audit.js';

const pageSize = 25;
const auditPageSize = 50;

type Role = 'USER' | 'REVIEWER' | 'ADMIN';

/** `%` and `_` are wildcards in LIKE; search for them literally. */
const likeEscape = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

const signInMethods = sql<string[]>`array_remove(array[
    CASE WHEN ${users.passwordHash} IS NOT NULL THEN 'PASSWORD' END,
    CASE WHEN EXISTS (SELECT 1 FROM ${oauthIdentities} i WHERE i.user_id = ${users.id} AND i.provider = 'GOOGLE') THEN 'GOOGLE' END,
    CASE WHEN EXISTS (SELECT 1 FROM ${oauthIdentities} i WHERE i.user_id = ${users.id} AND i.provider = 'GITHUB') THEN 'GITHUB' END
  ], NULL)`;

const adminUserColumns = {
  id: users.id,
  username: users.username,
  role: users.role,
  email: userEmails.email,
  verifiedAt: userEmails.verifiedAt,
  signIn: signInMethods,
  bannedAt: users.bannedAt,
  mutedUntil: users.mutedUntil,
  createdAt: users.createdAt,
};

type AdminUserRow = {
  id: string;
  username: string;
  role: Role;
  email: string | null;
  verifiedAt: Date | null;
  signIn: string[];
  bannedAt: Date | null;
  mutedUntil: Date | null;
  createdAt: Date;
};

function toAdminUser(row: AdminUserRow): AdminUser {
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    email: row.email,
    emailVerified: row.verifiedAt !== null,
    signIn: row.signIn.filter(
      (m): m is AdminUser['signIn'][number] => m === 'PASSWORD' || m === 'GOOGLE' || m === 'GITHUB',
    ),
    bannedAt: row.bannedAt?.toISOString() ?? null,
    mutedUntil: row.mutedUntil?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function selectAdminUsers(db: Database) {
  return db
    .select(adminUserColumns)
    .from(users)
    .leftJoin(userEmails, and(eq(userEmails.userId, users.id), eq(userEmails.isPrimary, true)));
}

/** GET /admin/users: newest first, 25 a page. Deleted people are left out. */
export async function searchUsers(
  db: Database,
  query: {
    q?: string | undefined;
    role?: Role | undefined;
    status?: 'banned' | 'muted' | undefined;
    before?: string | undefined;
  },
): Promise<{ users: AdminUser[]; nextCursor: string | null }> {
  const where: (SQL | undefined)[] = [isNull(users.deletedAt)];
  if (query.q) {
    const pattern = `%${likeEscape(query.q.toLowerCase())}%`;
    where.push(
      or(
        ilike(users.username, pattern),
        sql`EXISTS (SELECT 1 FROM ${userEmails} e WHERE e.user_id = ${users.id} AND e.email LIKE ${pattern})`,
      ),
    );
  }
  if (query.role) where.push(eq(users.role, query.role));
  if (query.status === 'banned') where.push(isNotNull(users.bannedAt));
  if (query.status === 'muted') where.push(sql`${users.mutedUntil} > now()`);
  if (query.before) where.push(lt(users.id, query.before));

  const rows = await selectAdminUsers(db)
    .where(and(...where))
    .orderBy(desc(users.id))
    .limit(pageSize + 1);
  const page = rows.slice(0, pageSize);
  return {
    users: page.map(toAdminUser),
    nextCursor: rows.length > pageSize ? (page.at(-1)?.id ?? null) : null,
  };
}

export async function findAdminUser(db: Database, id: string): Promise<AdminUser | null> {
  const [row] = await selectAdminUsers(db).where(and(eq(users.id, id), isNull(users.deletedAt)));
  return row ? toAdminUser(row) : null;
}

export type UserChange = {
  role?: Role | undefined;
  banned?: boolean | undefined;
  mutedUntil?: string | null | undefined;
  reason: string;
};

const notAllowed = (message: string) => new AppError('NOT_ALLOWED', message);

/**
 * PATCH /admin/users/:id and the set-role command (ADMIN-2). Every change is
 * written with its audit entry in one transaction. A ban ends every session,
 * so it takes effect on the person's next request (AC-ADMIN-2.1).
 */
export async function changeUser(
  db: Database,
  actorId: string | null,
  targetId: string,
  change: UserChange,
): Promise<AdminUser> {
  await withTransaction(db, async (tx) => {
    // Role changes take turns, so two admins can't demote each other at once
    // and leave no admin.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('admin-roles'))`);

    const [target] = await tx
      .select({
        id: users.id,
        role: users.role,
        bannedAt: users.bannedAt,
        mutedUntil: users.mutedUntil,
      })
      .from(users)
      .where(and(eq(users.id, targetId), isNull(users.deletedAt)))
      .for('update');
    if (!target) throw new AppError('NOT_FOUND', 'No such person.');

    const audit = (action: string, details?: Record<string, unknown>) =>
      recordAudit(tx, {
        actorId,
        action,
        targetType: 'user',
        targetId,
        reason: change.reason,
        ...(details && { details }),
      });
    const endSessions = () => tx.delete(sessions).where(eq(sessions.userId, targetId));

    const newRole = change.role ?? target.role;
    if (newRole !== target.role) {
      if (target.role === 'ADMIN') {
        const [admins] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(users)
          .where(and(eq(users.role, 'ADMIN'), isNull(users.bannedAt), isNull(users.deletedAt)));
        if ((admins?.count ?? 0) <= 1) {
          throw notAllowed('This is the only admin. Make someone else an admin first.');
        }
      }
      if (newRole === 'ADMIN') {
        const [identity] = await tx
          .select({ provider: oauthIdentities.provider })
          .from(oauthIdentities)
          .where(eq(oauthIdentities.userId, targetId))
          .limit(1);
        if (!identity) {
          throw notAllowed(
            "Admins sign in with Google or GitHub, and this person hasn't connected either.",
          );
        }
      }
      await tx.update(users).set({ role: newRole }).where(eq(users.id, targetId));
      await audit('user.role', { from: target.role, to: newRole });
      // A new admin signs in again, with Google or GitHub (docs/security.md).
      if (newRole === 'ADMIN') await endSessions();
    }

    const isBanned = target.bannedAt !== null;
    if (change.banned !== undefined && change.banned !== isBanned) {
      if (change.banned) {
        if (targetId === actorId) throw notAllowed("You can't ban yourself.");
        if (newRole === 'ADMIN') throw notAllowed('Remove their admin role before banning them.');
        await tx
          .update(users)
          .set({ bannedAt: sql`now()` })
          .where(eq(users.id, targetId));
        await endSessions();
        await audit('user.ban');
      } else {
        await tx.update(users).set({ bannedAt: null }).where(eq(users.id, targetId));
        await audit('user.unban');
      }
    }

    if (change.mutedUntil !== undefined) {
      if (change.mutedUntil === null) {
        if (target.mutedUntil && target.mutedUntil > new Date()) {
          await tx.update(users).set({ mutedUntil: null }).where(eq(users.id, targetId));
          await audit('user.unmute');
        }
      } else {
        const until = new Date(change.mutedUntil);
        if (until <= new Date()) {
          throw new AppError('VALIDATION_FAILED', undefined, {
            fields: { mutedUntil: 'Pick a time in the future.' },
          });
        }
        if (target.mutedUntil?.getTime() !== until.getTime()) {
          await tx.update(users).set({ mutedUntil: until }).where(eq(users.id, targetId));
          await audit('user.mute', { until: until.toISOString() });
        }
      }
    }
  });

  const user = await findAdminUser(db, targetId);
  if (!user) throw new AppError('NOT_FOUND', 'No such person.');
  return user;
}

const actors = aliasedTable(users, 'actor');
const targets = aliasedTable(users, 'target');

/** GET /admin/audit-log: newest first, 50 a page. */
export async function searchAuditLog(
  db: Database,
  query: {
    actorId?: string | undefined;
    targetId?: string | undefined;
    action?: string | undefined;
    before?: string | undefined;
  },
): Promise<{ entries: AuditEntry[]; nextCursor: string | null }> {
  const where: (SQL | undefined)[] = [];
  if (query.actorId) where.push(eq(auditLog.actorId, query.actorId));
  if (query.targetId) where.push(eq(auditLog.targetId, query.targetId));
  if (query.action) where.push(eq(auditLog.action, query.action));
  if (query.before) where.push(lt(auditLog.id, query.before));

  const rows = await db
    .select({
      id: auditLog.id,
      actorId: actors.id,
      actorName: actors.username,
      action: auditLog.action,
      targetType: auditLog.targetType,
      targetId: auditLog.targetId,
      targetName: targets.username,
      reason: auditLog.reason,
      details: auditLog.details,
      createdAt: auditLog.createdAt,
    })
    .from(auditLog)
    .leftJoin(actors, eq(actors.id, auditLog.actorId))
    .leftJoin(
      targets,
      and(eq(auditLog.targetType, 'user'), sql`${targets.id}::text = ${auditLog.targetId}`),
    )
    .where(and(...where))
    .orderBy(desc(auditLog.id))
    .limit(auditPageSize + 1);

  const page = rows.slice(0, auditPageSize);
  return {
    entries: page.map((row) => ({
      id: row.id,
      actor: row.actorId && row.actorName ? { id: row.actorId, username: row.actorName } : null,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      targetName: row.targetName,
      reason: row.reason,
      details: row.details,
      createdAt: row.createdAt.toISOString(),
    })),
    nextCursor: rows.length > auditPageSize ? (page.at(-1)?.id ?? null) : null,
  };
}

/** The live account with this email, for the set-role command. */
export async function userIdByEmail(db: Database, email: string): Promise<string | null> {
  const [row] = await db
    .select({ id: users.id })
    .from(userEmails)
    .innerJoin(users, eq(users.id, userEmails.userId))
    .where(and(eq(userEmails.email, email.trim().toLowerCase()), isNull(users.deletedAt)));
  return row?.id ?? null;
}
