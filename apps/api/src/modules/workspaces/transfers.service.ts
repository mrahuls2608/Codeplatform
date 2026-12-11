import { randomBytes } from 'node:crypto';
import { and, asc, eq, gt, lte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AdminTransfer, Transfer } from '../../contracts/workspaces.js';
import { withTransaction, type Database, type Transaction } from '../../db/client.js';
import {
  ownershipTransfers,
  userEmails,
  users,
  workspaceMembers,
  workspaces,
} from '../../db/schema/index.js';
import type { Mailer } from '../../email/mailer.js';
import { AppError } from '../../http/errors.js';
import type { Logger } from '../../logger.js';
import { confirmIdentity } from '../account/account.service.js';
import { recordAudit } from '../admin/audit.js';
import { databaseError } from '../auth/auth.service.js';
import { sendLater } from '../auth/email-links.service.js';
import { hashToken } from '../auth/sessions.js';
import { mainDomain } from './domains.js';
import {
  acceptTransferEmail,
  confirmTransferEmail,
  objectTransferEmail,
  transferOutcomeEmail,
} from './emails.js';
import { roleIn } from './workspaces.service.js';

export type TransferDeps = { db: Database; mailer: Mailer; appOrigin: string };

/** Steps 2 and 3 expire after 7 days; an admin-started one also waits 7 days (ACC-6). */
const stepDays = 7;

type Row = typeof ownershipTransfers.$inferSelect;
type WorkspaceRow = typeof workspaces.$inferSelect;
type Db = Database | Transaction;

const invalid = (fields: Record<string, string>) =>
  new AppError('VALIDATION_FAILED', undefined, { fields });
const badToken = () => new AppError('BAD_TOKEN', 'This link has expired or was already used.');
const newToken = () => randomBytes(32).toString('base64url');
const iso = (d: Date | null) => (d ? d.toISOString() : null);

function toTransfer(t: Row, w: Pick<WorkspaceRow, 'name' | 'type'>): Transfer {
  return {
    id: t.id,
    workspaceId: t.workspaceId,
    workspaceName: w.name,
    workspaceType: w.type,
    toEmail: t.toEmail,
    startedByAdmin: t.startedByAdmin,
    status: t.status,
    ownerConfirmed: t.ownerConfirmedAt !== null,
    accepted: t.acceptedAt !== null,
    notBefore: iso(t.notBefore),
    expiresAt: t.expiresAt.toISOString(),
    createdAt: t.createdAt.toISOString(),
  };
}

/** Open transfers that ran out of time become EXPIRED. */
export async function expireTransfers(db: Db): Promise<number> {
  const rows = await db
    .update(ownershipTransfers)
    .set({ status: 'EXPIRED' })
    .where(
      and(eq(ownershipTransfers.status, 'OPEN'), lte(ownershipTransfers.expiresAt, sql`now()`)),
    )
    .returning({ id: ownershipTransfers.id });
  return rows.length;
}

/** The open transfer of an account, for its owner's page. */
export async function openTransferOf(db: Db, workspace: WorkspaceRow): Promise<Transfer | null> {
  const [row] = await db
    .select()
    .from(ownershipTransfers)
    .where(
      and(
        eq(ownershipTransfers.workspaceId, workspace.id),
        eq(ownershipTransfers.status, 'OPEN'),
        gt(ownershipTransfers.expiresAt, sql`now()`),
      ),
    );
  return row ? toTransfer(row, workspace) : null;
}

/** AC-ACC-6.3: the new owner must be on the account's domain, when it has one. */
function checkNewOwnerEmail(workspace: WorkspaceRow, toEmail: string) {
  if (toEmail === workspace.ownerEmail) {
    throw invalid({ toEmail: 'This is already the registered email.' });
  }
  if (workspace.domain && mainDomain(toEmail) !== workspace.domain) {
    throw invalid({ toEmail: `Use an email at ${workspace.domain}.` });
  }
}

function openConflict(error: unknown): never {
  if (databaseError(error)?.constraint === 'ownership_transfers_open_key') {
    throw new AppError('TRANSFER_OPEN', 'This account already has a transfer in progress.');
  }
  throw error;
}

/** POST /workspaces/:id/transfer: step 1, by the owner. */
export async function startTransfer(
  deps: TransferDeps,
  log: Logger,
  owner: { id: string; signedInAt: Date | undefined },
  workspaceId: string,
  input: { toEmail: string; password?: string | undefined },
): Promise<Transfer> {
  const { db } = deps;
  const found = await roleIn(db, owner.id, workspaceId);
  if (!found) throw new AppError('NOT_FOUND', 'No such account.');
  if (found.role !== 'OWNER') throw new AppError('NOT_ALLOWED', 'Only the owner can do this.');
  const workspace = found.row;
  checkNewOwnerEmail(workspace, input.toEmail);
  await confirmIdentity(db, owner.id, owner.signedInAt, input.password);

  const token = newToken();
  let row: Row;
  try {
    row = await withTransaction(db, async (tx) => {
      await expireTransfers(tx);
      const [created] = await tx
        .insert(ownershipTransfers)
        .values({
          workspaceId,
          fromUserId: owner.id,
          toEmail: input.toEmail,
          confirmTokenHash: hashToken(token),
          expiresAt: sql`now() + make_interval(days => ${stepDays})`,
        })
        .returning();
      return created!;
    });
  } catch (error) {
    openConflict(error);
  }
  sendLater(
    deps.mailer,
    log,
    confirmTransferEmail({
      to: workspace.ownerEmail,
      account: workspace.name,
      toEmail: input.toEmail,
      url: `${deps.appOrigin}/transfers/confirm?token=${token}`,
    }),
    'transfer-confirm',
  );
  return toTransfer(row, workspace);
}

/** DELETE /workspaces/:id/transfer: the owner stops it before approval. */
export async function cancelTransfer(db: Database, userId: string, workspaceId: string) {
  const found = await roleIn(db, userId, workspaceId);
  if (!found) throw new AppError('NOT_FOUND', 'No such account.');
  if (found.role !== 'OWNER') throw new AppError('NOT_ALLOWED', 'Only the owner can do this.');
  const rows = await db
    .update(ownershipTransfers)
    .set({ status: 'CANCELLED' })
    .where(
      and(eq(ownershipTransfers.workspaceId, workspaceId), eq(ownershipTransfers.status, 'OPEN')),
    )
    .returning({ id: ownershipTransfers.id });
  if (rows.length === 0) throw new AppError('NOT_FOUND', 'There is no transfer to cancel.');
}

/** Finds the open, unexpired transfer for a link and the account it's for. */
async function byToken(
  db: Db,
  column: 'confirmTokenHash' | 'acceptTokenHash' | 'objectTokenHash',
  token: string,
) {
  const [found] = await db
    .select({ transfer: ownershipTransfers, workspace: workspaces })
    .from(ownershipTransfers)
    .innerJoin(workspaces, eq(workspaces.id, ownershipTransfers.workspaceId))
    .where(
      and(
        eq(ownershipTransfers[column], hashToken(token)),
        eq(ownershipTransfers.status, 'OPEN'),
        gt(ownershipTransfers.expiresAt, sql`now()`),
      ),
    )
    .for('update', { of: ownershipTransfers });
  return found;
}

/** POST /transfers/confirm: step 2, from the registered owner's email. */
export async function confirmTransfer(deps: TransferDeps, log: Logger, token: string) {
  const acceptToken = newToken();
  const found = await withTransaction(deps.db, async (tx) => {
    const found = await byToken(tx, 'confirmTokenHash', token);
    if (!found) throw badToken();
    await tx
      .update(ownershipTransfers)
      .set({
        ownerConfirmedAt: sql`now()`,
        confirmTokenHash: null,
        acceptTokenHash: hashToken(acceptToken),
      })
      .where(eq(ownershipTransfers.id, found.transfer.id));
    return found;
  });
  sendLater(
    deps.mailer,
    log,
    acceptTransferEmail({
      to: found.transfer.toEmail,
      account: found.workspace.name,
      url: `${deps.appOrigin}/transfers/accept?token=${acceptToken}`,
    }),
    'transfer-accept',
  );
  return { workspaceName: found.workspace.name, workspaceType: found.workspace.type };
}

/** POST /transfers/accept: step 3, by the new owner, signed in with that email verified. */
export async function acceptTransfer(db: Database, userId: string, token: string) {
  return withTransaction(db, async (tx) => {
    const found = await byToken(tx, 'acceptTokenHash', token);
    if (!found) throw badToken();
    const { transfer, workspace } = found;
    const [email] = await tx
      .select({ verifiedAt: userEmails.verifiedAt })
      .from(userEmails)
      .where(and(eq(userEmails.userId, userId), eq(userEmails.email, transfer.toEmail)));
    if (!email?.verifiedAt) {
      throw new AppError(
        'NOT_ALLOWED',
        `Sign in with ${transfer.toEmail}, or add and verify it in Settings, then open the link again.`,
      );
    }
    if (userId === workspace.ownerId) {
      throw new AppError('NOT_ALLOWED', 'You already own this account.');
    }
    const [updated] = await tx
      .update(ownershipTransfers)
      .set({ acceptedAt: sql`now()`, toUserId: userId, acceptTokenHash: null })
      .where(eq(ownershipTransfers.id, transfer.id))
      .returning();
    return toTransfer(updated!, workspace);
  });
}

/** POST /transfers/object: the registered email stops an admin-started transfer. */
export async function objectToTransfer(deps: TransferDeps, log: Logger, token: string) {
  const found = await withTransaction(deps.db, async (tx) => {
    const found = await byToken(tx, 'objectTokenHash', token);
    if (!found) throw badToken();
    await tx
      .update(ownershipTransfers)
      .set({
        status: 'REJECTED',
        objectTokenHash: null,
        acceptTokenHash: null,
        decidedAt: sql`now()`,
        reason: 'The registered email objected.',
      })
      .where(eq(ownershipTransfers.id, found.transfer.id));
    return found;
  });
  tellBoth(deps, log, found.workspace, found.transfer.toEmail, false);
}

function tellBoth(
  deps: TransferDeps,
  log: Logger,
  workspace: WorkspaceRow,
  toEmail: string,
  approved: boolean,
) {
  for (const to of [workspace.ownerEmail, toEmail]) {
    sendLater(
      deps.mailer,
      log,
      transferOutcomeEmail({ to, account: workspace.name, approved }),
      'transfer-outcome',
    );
  }
}

// Admin.

const fromUser = alias(users, 'from_user');
const toUser = alias(users, 'to_user');

/** GET /admin/transfers: open ones, oldest first. */
export async function listTransfers(db: Database): Promise<AdminTransfer[]> {
  await expireTransfers(db);
  const rows = await db
    .select({
      transfer: ownershipTransfers,
      workspace: workspaces,
      fromUsername: fromUser.username,
      toUsername: toUser.username,
    })
    .from(ownershipTransfers)
    .innerJoin(workspaces, eq(workspaces.id, ownershipTransfers.workspaceId))
    .innerJoin(fromUser, eq(fromUser.id, ownershipTransfers.fromUserId))
    .leftJoin(toUser, eq(toUser.id, ownershipTransfers.toUserId))
    .where(eq(ownershipTransfers.status, 'OPEN'))
    .orderBy(asc(ownershipTransfers.createdAt));
  return rows.map((r) => ({
    ...toTransfer(r.transfer, r.workspace),
    fromUsername: r.fromUsername,
    ownerEmail: r.workspace.ownerEmail,
    toUsername: r.toUsername,
  }));
}

/** POST /admin/transfers: for an owner who lost their email (AC-ACC-6.4). */
export async function adminStartTransfer(
  deps: TransferDeps,
  log: Logger,
  actorId: string,
  input: { workspaceId: string; toEmail: string; reason: string },
): Promise<Transfer> {
  const acceptToken = newToken();
  const objectToken = newToken();
  let result: { row: Row; workspace: WorkspaceRow };
  try {
    result = await withTransaction(deps.db, async (tx) => {
      const [workspace] = await tx
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, input.workspaceId));
      if (!workspace || workspace.status === 'CLOSED') {
        throw new AppError('NOT_FOUND', 'No such account.');
      }
      checkNewOwnerEmail(workspace, input.toEmail);
      await expireTransfers(tx);
      const [row] = await tx
        .insert(ownershipTransfers)
        .values({
          workspaceId: workspace.id,
          fromUserId: workspace.ownerId,
          toEmail: input.toEmail,
          startedByAdmin: true,
          notBefore: sql`now() + make_interval(days => ${stepDays})`,
          acceptTokenHash: hashToken(acceptToken),
          objectTokenHash: hashToken(objectToken),
          expiresAt: sql`now() + make_interval(days => ${stepDays * 2})`,
          reason: input.reason,
        })
        .returning();
      await recordAudit(tx, {
        actorId,
        action: 'transfer.start',
        targetType: 'workspace',
        targetId: workspace.id,
        reason: input.reason,
        details: { toEmail: input.toEmail },
      });
      return { row: row!, workspace };
    });
  } catch (error) {
    openConflict(error);
  }
  const { row, workspace } = result;
  sendLater(
    deps.mailer,
    log,
    objectTransferEmail({
      to: workspace.ownerEmail,
      account: workspace.name,
      toEmail: input.toEmail,
      url: `${deps.appOrigin}/transfers/object?token=${objectToken}`,
    }),
    'transfer-object',
  );
  sendLater(
    deps.mailer,
    log,
    acceptTransferEmail({
      to: input.toEmail,
      account: workspace.name,
      url: `${deps.appOrigin}/transfers/accept?token=${acceptToken}`,
    }),
    'transfer-accept',
  );
  return toTransfer(row, workspace);
}

/** POST /admin/transfers/:id/decision: step 4. Approval moves everything at once. */
export async function decideTransfer(
  deps: TransferDeps,
  log: Logger,
  actorId: string,
  id: string,
  input: { approve: boolean; reason: string },
): Promise<Transfer> {
  let outcome: { row: Row; workspace: WorkspaceRow };
  try {
    outcome = await withTransaction(deps.db, async (tx) => {
      const [found] = await tx
        .select({ transfer: ownershipTransfers, workspace: workspaces })
        .from(ownershipTransfers)
        .innerJoin(workspaces, eq(workspaces.id, ownershipTransfers.workspaceId))
        .where(eq(ownershipTransfers.id, id))
        .for('update');
      if (!found) throw new AppError('NOT_FOUND', 'No such transfer.');
      const { transfer, workspace } = found;
      if (transfer.status !== 'OPEN' || transfer.expiresAt.getTime() <= Date.now()) {
        throw new AppError('ALREADY_DECIDED', 'This transfer is no longer open.');
      }
      if (input.approve) {
        const missing = [
          !transfer.startedByAdmin && !transfer.ownerConfirmedAt && "the owner's email to confirm",
          !transfer.acceptedAt && 'the new owner to accept',
          transfer.notBefore &&
            transfer.notBefore.getTime() > Date.now() &&
            `the waiting period to end on ${transfer.notBefore.toISOString().slice(0, 10)}`,
        ].filter(Boolean);
        if (missing.length > 0) {
          throw new AppError('NOT_ALLOWED', `Still waiting for ${missing.join(' and ')}.`);
        }
        await tx
          .update(workspaces)
          .set({ ownerId: transfer.toUserId!, ownerEmail: transfer.toEmail })
          .where(eq(workspaces.id, workspace.id));
        // The new owner stops being a plain member.
        await tx
          .delete(workspaceMembers)
          .where(
            and(
              eq(workspaceMembers.workspaceId, workspace.id),
              eq(workspaceMembers.userId, transfer.toUserId!),
            ),
          );
      }
      const [row] = await tx
        .update(ownershipTransfers)
        .set({
          status: input.approve ? 'APPROVED' : 'REJECTED',
          decidedBy: actorId,
          decidedAt: sql`now()`,
          reason: input.reason,
          confirmTokenHash: null,
          acceptTokenHash: null,
          objectTokenHash: null,
        })
        .where(eq(ownershipTransfers.id, id))
        .returning();
      await recordAudit(tx, {
        actorId,
        action: input.approve ? 'transfer.approve' : 'transfer.reject',
        targetType: 'workspace',
        targetId: workspace.id,
        reason: input.reason,
        details: { transferId: id, toEmail: transfer.toEmail },
      });
      return { row: row!, workspace };
    });
  } catch (error) {
    if (databaseError(error)?.constraint === 'workspaces_owner_key') {
      throw new AppError(
        'NOT_ALLOWED',
        'The new owner already owns another account of this type. They must close it first.',
      );
    }
    throw error;
  }
  tellBoth(deps, log, outcome.workspace, outcome.row.toEmail, input.approve);
  return toTransfer(outcome.row, outcome.workspace);
}
