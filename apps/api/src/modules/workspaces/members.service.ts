import { randomBytes } from 'node:crypto';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import type { Team } from '../../contracts/workspaces.js';
import { withTransaction, type Database, type Transaction } from '../../db/client.js';
import {
  memberInvites,
  userEmails,
  users,
  workspaceMembers,
  workspaces,
  type MemberRole,
} from '../../db/schema/index.js';
import type { Mailer } from '../../email/mailer.js';
import { AppError } from '../../http/errors.js';
import type { Logger } from '../../logger.js';
import { recordAudit } from '../admin/audit.js';
import { sendLater } from '../auth/email-links.service.js';
import { hashToken } from '../auth/sessions.js';
import { memberInviteEmail } from './emails.js';
import { roleIn } from './workspaces.service.js';

export type MemberDeps = { db: Database; mailer: Mailer; appOrigin: string };

const inviteDays = 7;
const roleName: Record<MemberRole, string> = { RECRUITER: 'Recruiter', VIEWER: 'Viewer' };
const notFound = () => new AppError('NOT_FOUND', 'No such account.');

/** Company accounts only; everyone on the team may look (ACC-3). */
async function companyRole(db: Database | Transaction, userId: string, workspaceId: string) {
  const found = await roleIn(db, userId, workspaceId);
  if (!found) throw notFound();
  if (found.row.type !== 'COMPANY') {
    throw new AppError('NOT_ALLOWED', 'Only company accounts have a team.');
  }
  return found;
}

async function ownerOf(db: Database, userId: string, workspaceId: string) {
  const found = await companyRole(db, userId, workspaceId);
  if (found.role !== 'OWNER') throw new AppError('NOT_ALLOWED', 'Only the owner can do this.');
  return found.row;
}

/** GET /workspaces/:id/members: the owner, the team and invites not yet accepted. */
export async function team(db: Database, userId: string, workspaceId: string): Promise<Team> {
  const { row } = await companyRole(db, userId, workspaceId);
  const [owner] = await db
    .select({ username: users.username })
    .from(users)
    .where(eq(users.id, row.ownerId));
  const rows = await db
    .select({
      userId: workspaceMembers.userId,
      role: workspaceMembers.role,
      username: users.username,
      email: userEmails.email,
    })
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .innerJoin(userEmails, and(eq(userEmails.userId, users.id), eq(userEmails.isPrimary, true)))
    .where(eq(workspaceMembers.workspaceId, workspaceId))
    .orderBy(asc(users.username));
  const invites = await db
    .select()
    .from(memberInvites)
    .where(and(eq(memberInvites.workspaceId, workspaceId), gt(memberInvites.expiresAt, sql`now()`)))
    .orderBy(asc(memberInvites.email));
  return {
    members: [
      {
        userId: row.ownerId,
        username: owner?.username ?? '',
        email: row.ownerEmail,
        role: 'OWNER',
      },
      ...rows,
    ],
    invites: invites.map((i) => ({
      id: i.id,
      email: i.email,
      role: i.role,
      expiresAt: i.expiresAt.toISOString(),
    })),
  };
}

/** POST /workspaces/:id/members: sends a link that works for that email only. */
export async function inviteMember(
  deps: MemberDeps,
  log: Logger,
  userId: string,
  workspaceId: string,
  input: { email: string; role: MemberRole },
): Promise<Team> {
  const { db } = deps;
  const workspace = await ownerOf(db, userId, workspaceId);
  const [existing] = await db
    .select({ id: userEmails.userId })
    .from(userEmails)
    .where(eq(userEmails.email, input.email));
  if (existing) {
    const already = await roleIn(db, existing.id, workspaceId);
    if (already) {
      throw new AppError('VALIDATION_FAILED', undefined, {
        fields: { email: 'This person is already on the team.' },
      });
    }
  }
  const token = randomBytes(32).toString('base64url');
  await db
    .insert(memberInvites)
    .values({
      workspaceId,
      email: input.email,
      role: input.role,
      tokenHash: hashToken(token),
      expiresAt: sql`now() + make_interval(days => ${inviteDays})`,
    })
    .onConflictDoUpdate({
      target: [memberInvites.workspaceId, memberInvites.email],
      set: {
        role: input.role,
        tokenHash: hashToken(token),
        expiresAt: sql`now() + make_interval(days => ${inviteDays})`,
      },
    });
  sendLater(
    deps.mailer,
    log,
    memberInviteEmail({
      to: input.email,
      account: workspace.name,
      role: roleName[input.role],
      url: `${deps.appOrigin}/team-invites/accept?token=${token}`,
    }),
    'member-invite',
  );
  return team(db, userId, workspaceId);
}

/** DELETE /workspaces/:id/member-invites/:inviteId. */
export async function cancelMemberInvite(
  db: Database,
  userId: string,
  workspaceId: string,
  inviteId: string,
) {
  await ownerOf(db, userId, workspaceId);
  const gone = await db
    .delete(memberInvites)
    .where(and(eq(memberInvites.id, inviteId), eq(memberInvites.workspaceId, workspaceId)))
    .returning({ id: memberInvites.id });
  if (gone.length === 0) throw new AppError('NOT_FOUND', 'No such invite.');
}

/** PATCH /workspaces/:id/members/:userId. */
export async function changeMemberRole(
  db: Database,
  userId: string,
  workspaceId: string,
  memberId: string,
  role: MemberRole,
): Promise<Team> {
  await ownerOf(db, userId, workspaceId);
  const changed = await db
    .update(workspaceMembers)
    .set({ role })
    .where(
      and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, memberId)),
    )
    .returning({ userId: workspaceMembers.userId });
  if (changed.length === 0) throw new AppError('NOT_FOUND', 'This person is not on the team.');
  return team(db, userId, workspaceId);
}

/** DELETE /workspaces/:id/members/:userId: their next request is refused (AC-ACC-3.2). */
export async function removeMember(
  db: Database,
  userId: string,
  workspaceId: string,
  memberId: string,
) {
  const workspace = await ownerOf(db, userId, workspaceId);
  const gone = await db
    .delete(workspaceMembers)
    .where(
      and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, memberId)),
    )
    .returning({ userId: workspaceMembers.userId });
  if (gone.length === 0) throw new AppError('NOT_FOUND', 'This person is not on the team.');
  await recordAudit(db, {
    actorId: userId,
    action: 'workspace.remove-member',
    targetType: 'workspace',
    targetId: workspaceId,
    reason: null,
    details: { memberId, account: workspace.name },
  });
}

/** POST /member-invites/accept: signed in with the invited, verified email. */
export async function acceptMemberInvite(db: Database, userId: string, token: string) {
  return withTransaction(db, async (tx) => {
    const [invite] = await tx
      .select()
      .from(memberInvites)
      .where(
        and(eq(memberInvites.tokenHash, hashToken(token)), gt(memberInvites.expiresAt, sql`now()`)),
      )
      .for('update');
    if (!invite) throw new AppError('BAD_TOKEN', 'This link has expired or was already used.');
    const [email] = await tx
      .select({ verifiedAt: userEmails.verifiedAt })
      .from(userEmails)
      .where(and(eq(userEmails.userId, userId), eq(userEmails.email, invite.email)));
    if (!email?.verifiedAt) {
      throw new AppError(
        'NOT_ALLOWED',
        `Sign in with ${invite.email}, or add and verify it in Settings, then open the link again.`,
      );
    }
    const found = await roleIn(tx, userId, invite.workspaceId);
    if (!found) {
      await tx
        .insert(workspaceMembers)
        .values({ workspaceId: invite.workspaceId, userId, role: invite.role })
        .onConflictDoNothing();
    }
    await tx.delete(memberInvites).where(eq(memberInvites.id, invite.id));
    const [{ name } = { name: '' }] = await tx
      .select({ name: workspaces.name })
      .from(workspaces)
      .where(eq(workspaces.id, invite.workspaceId));
    return { workspaceId: invite.workspaceId, workspaceName: name, role: invite.role };
  });
}
