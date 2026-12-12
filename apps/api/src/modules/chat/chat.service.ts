import { and, asc, count, desc, eq, gt, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type {
  chatMessageSchema,
  chatReportSchema,
  chatRoomSchema,
  resolveReportBodySchema,
} from '../../contracts/chat.js';
import type { Database, Transaction } from '../../db/client.js';
import {
  attempts,
  chatMessages,
  chatReports,
  events,
  questions,
  users,
} from '../../db/schema/index.js';
import { AppError } from '../../http/errors.js';
import { recordAudit } from '../admin/index.js';
import type { SessionUser } from '../auth/index.js';
import { beingTested } from '../mock/mock.service.js';
import { roleIn } from '../workspaces/workspaces.service.js';

type Db = Database | Transaction;
export type ChatMessage = z.infer<typeof chatMessageSchema>;
export type ChatRoom = z.infer<typeof chatRoomSchema>;

const PAGE = 50;

/** Where a room's messages live, and what the person may do there. */
export type Access = {
  room: ChatRoom;
  where: { questionId: string } | { eventId: string };
};

const notFound = () => new AppError('NOT_FOUND', "This chat room doesn't exist.");

/**
 * Who may read a room, and whether they may post now (CHAT-1 to CHAT-3).
 * Throws when they can't read it at all.
 */
export async function access(db: Db, user: SessionUser, room: string): Promise<Access> {
  const dash = room.indexOf('-');
  const kind = room.slice(0, dash);
  const slug = room.slice(dash + 1);
  const admin = user.role === 'ADMIN';

  if (kind === 'question') {
    const [q] = await db
      .select({ id: questions.id, title: questions.title })
      .from(questions)
      .where(
        and(
          eq(questions.slug, slug),
          eq(questions.status, 'PUBLISHED'),
          eq(questions.type, 'CODING'),
          isNull(questions.workspaceId),
        ),
      );
    if (!q) throw notFound();
    // Chat could give the answer away during a test (docs/architecture.md, section 3).
    if (await beingTested(db, user.id, q.id))
      throw new AppError('BEING_TESTED', 'Chat for this question is off during your test.');
    return {
      room: {
        room,
        kind: 'QUESTION',
        title: q.title,
        closedReason: null,
        canModerate: admin,
        canAnnounce: false,
        me: user.username,
      },
      where: { questionId: q.id },
    };
  }

  if (kind !== 'contest') throw notFound();
  const [e] = await db
    .select()
    .from(events)
    .where(and(eq(events.slug, slug), eq(events.status, 'PUBLISHED')));
  if (!e || e.kind === 'HIRING') throw notFound();
  const role = e.workspaceId ? (await roleIn(db, user.id, e.workspaceId))?.role : undefined;
  // The people running it: the club's owner and recruiters, or admins for weekly contests.
  const runs = e.kind === 'WEEKLY' ? admin : role === 'OWNER' || role === 'RECRUITER';
  const [registered] = await db
    .select({ id: attempts.id })
    .from(attempts)
    .where(and(eq(attempts.eventId, e.id), eq(attempts.userId, user.id)))
    .limit(1);
  if (!runs && !registered && !admin && !role)
    throw new AppError('NOT_REGISTERED', 'Register for this contest to join its chat.');
  const now = Date.now();
  const running = e.startsAt.getTime() <= now && now < e.endsAt.getTime();
  return {
    room: {
      room,
      kind: 'CONTEST',
      title: e.title,
      // Participants can't post while it runs, to stop shared answers (CHAT-3, OPEN-5).
      closedReason: running && !runs ? 'Only announcements while the contest is running.' : null,
      canModerate: runs || admin,
      canAnnounce: runs,
      me: user.username,
    },
    where: { eventId: e.id },
  };
}

function inRoom(a: Access) {
  return 'questionId' in a.where
    ? eq(chatMessages.questionId, a.where.questionId)
    : eq(chatMessages.eventId, a.where.eventId);
}

const messageColumns = {
  id: chatMessages.id,
  author: users.username,
  body: chatMessages.body,
  announcement: chatMessages.isAnnouncement,
  createdAt: chatMessages.createdAt,
};

type Row = {
  id: string;
  author: string | null;
  body: string;
  announcement: boolean;
  createdAt: Date;
};
export const toMessage = (r: Row): ChatMessage => ({
  ...r,
  author: r.author,
  createdAt: r.createdAt.toISOString(),
});

/** A page of a room, oldest first (docs/api-spec.md, section 10). */
export async function messages(
  db: Db,
  a: Access,
  { after, before }: { after?: string | undefined; before?: string | undefined },
) {
  const base = and(inRoom(a), isNull(chatMessages.deletedAt));
  if (after) {
    const rows = await db
      .select(messageColumns)
      .from(chatMessages)
      .leftJoin(users, and(eq(users.id, chatMessages.userId), isNull(users.deletedAt)))
      .where(and(base, gt(chatMessages.id, after)))
      .orderBy(asc(chatMessages.id))
      .limit(200);
    return { items: rows.map(toMessage), hasMore: false };
  }
  const rows = await db
    .select(messageColumns)
    .from(chatMessages)
    .leftJoin(users, and(eq(users.id, chatMessages.userId), isNull(users.deletedAt)))
    .where(before ? and(base, lt(chatMessages.id, before)) : base)
    .orderBy(desc(chatMessages.id))
    .limit(PAGE + 1);
  return { items: rows.slice(0, PAGE).reverse().map(toMessage), hasMore: rows.length > PAGE };
}

/** CHAT-1 to CHAT-4: checks the mute and the room, then saves. */
export async function post(
  db: Db,
  user: SessionUser,
  a: Access,
  body: { body: string; announcement?: boolean | undefined },
): Promise<ChatMessage> {
  const [me] = await db
    .select({ mutedUntil: users.mutedUntil })
    .from(users)
    .where(eq(users.id, user.id));
  if (me?.mutedUntil && me.mutedUntil.getTime() > Date.now())
    throw new AppError('MUTED', `You’re muted until ${me.mutedUntil.toISOString()}.`, {
      // The end time, so the page can show it in the person's time zone (AC-CHAT-4.1).
      fields: { mutedUntil: me.mutedUntil.toISOString() },
    });
  if (body.announcement && !a.room.canAnnounce)
    throw new AppError('NOT_ALLOWED', 'Only the people running the contest post announcements.');
  if (a.room.closedReason) throw new AppError('CHAT_CLOSED', a.room.closedReason);
  const [row] = await db
    .insert(chatMessages)
    .values({
      ...a.where,
      userId: user.id,
      body: body.body,
      isAnnouncement: body.announcement ?? false,
    })
    .returning();
  return toMessage({
    id: row!.id,
    author: user.username,
    body: row!.body,
    announcement: row!.isAnnouncement,
    createdAt: row!.createdAt,
  });
}

/** The room a message belongs to, as its `question-…` or `contest-…` name. */
async function roomOf(db: Db, messageId: string) {
  const [row] = await db
    .select({
      message: chatMessages,
      questionSlug: questions.slug,
      questionTitle: questions.title,
      eventSlug: events.slug,
      eventTitle: events.title,
    })
    .from(chatMessages)
    .leftJoin(questions, eq(questions.id, chatMessages.questionId))
    .leftJoin(events, eq(events.id, chatMessages.eventId))
    .where(eq(chatMessages.id, messageId));
  if (!row) return null;
  return {
    message: row.message,
    room: row.questionSlug ? `question-${row.questionSlug}` : `contest-${row.eventSlug}`,
    title: row.questionTitle ?? row.eventTitle ?? '',
  };
}

/** CHAT-4: the author, an admin, or the people running the contest. Returns the room. */
export async function remove(db: Db, user: SessionUser, messageId: string): Promise<string> {
  const found = await roomOf(db, messageId);
  if (!found || found.message.deletedAt)
    throw new AppError('NOT_FOUND', "This message doesn't exist.");
  const a = await access(db, user, found.room).catch(() => null);
  const own = found.message.userId === user.id;
  if (!own && !(a?.room.canModerate ?? user.role === 'ADMIN'))
    throw new AppError('NOT_ALLOWED', 'You can delete only your own messages.');
  await db
    .update(chatMessages)
    .set({ deletedAt: new Date(), deletedBy: user.id })
    .where(eq(chatMessages.id, messageId));
  if (!own)
    await recordAudit(db, {
      actorId: user.id,
      action: 'chat.delete',
      targetType: 'chat_message',
      targetId: messageId,
      reason: null,
      details: { room: found.room },
    });
  return found.room;
}

/** CHAT-4: once per person and message; not your own. */
export async function report(db: Db, user: SessionUser, messageId: string, reason: string) {
  const found = await roomOf(db, messageId);
  if (!found || found.message.deletedAt)
    throw new AppError('NOT_FOUND', "This message doesn't exist.");
  await access(db, user, found.room);
  if (found.message.userId === user.id)
    throw new AppError('NOT_ALLOWED', 'You can’t report your own message.');
  await db
    .insert(chatReports)
    .values({ messageId, reporterId: user.id, reason })
    .onConflictDoNothing();
}

/** GET /admin/chat-reports: open reports, oldest first. */
export async function openReports(db: Db) {
  const reporter = sql<
    string | null
  >`(SELECT username FROM users r WHERE r.id = ${chatReports.reporterId} AND r.deleted_at IS NULL)`;
  const rows = await db
    .select({
      id: chatReports.id,
      messageId: chatReports.messageId,
      reason: chatReports.reason,
      reporter,
      createdAt: chatReports.createdAt,
    })
    .from(chatReports)
    .where(isNull(chatReports.resolvedAt))
    .orderBy(asc(chatReports.createdAt))
    .limit(200);
  const ids = [...new Set(rows.map((r) => r.messageId))];
  const counts = new Map(
    ids.length === 0
      ? []
      : (
          await db
            .select({ messageId: chatReports.messageId, n: count() })
            .from(chatReports)
            .where(and(inArray(chatReports.messageId, ids), isNull(chatReports.resolvedAt)))
            .groupBy(chatReports.messageId)
        ).map((r) => [r.messageId, r.n]),
  );
  const reports: z.infer<typeof chatReportSchema>[] = [];
  for (const r of rows) {
    const found = (await roomOf(db, r.messageId))!;
    const [author] = await db
      .select({ username: users.username })
      .from(users)
      .where(and(eq(users.id, found.message.userId), isNull(users.deletedAt)));
    reports.push({
      id: r.id,
      room: found.room,
      roomTitle: found.title,
      message: {
        id: found.message.id,
        author: author?.username ?? null,
        body: found.message.body,
        announcement: found.message.isAnnouncement,
        createdAt: found.message.createdAt.toISOString(),
        deleted: found.message.deletedAt !== null,
      },
      reporter: r.reporter,
      reason: r.reason,
      reports: counts.get(r.messageId) ?? 1,
      createdAt: r.createdAt.toISOString(),
    });
  }
  return { reports };
}

/**
 * Closes every open report on the message, and can delete it and mute its
 * author. Returns the room and message when it was deleted, for the live update.
 */
export async function resolveReport(
  db: Database,
  admin: SessionUser,
  reportId: string,
  body: z.infer<typeof resolveReportBodySchema>,
): Promise<{ room: string; messageId: string } | null> {
  return db.transaction(async (tx) => {
    const [r] = await tx
      .select()
      .from(chatReports)
      .where(eq(chatReports.id, reportId))
      .for('update');
    if (!r || r.resolvedAt) throw new AppError('NOT_FOUND', 'This report is already closed.');
    const found = (await roomOf(tx, r.messageId))!;
    const now = new Date();
    await tx
      .update(chatReports)
      .set({ resolvedAt: now, resolvedBy: admin.id })
      .where(and(eq(chatReports.messageId, r.messageId), isNull(chatReports.resolvedAt)));
    const deleting = body.deleteMessage && !found.message.deletedAt;
    if (deleting)
      await tx
        .update(chatMessages)
        .set({ deletedAt: now, deletedBy: admin.id })
        .where(eq(chatMessages.id, r.messageId));
    if (body.muteUntil) {
      if (new Date(body.muteUntil) <= now)
        throw new AppError('VALIDATION_FAILED', 'Check the highlighted fields.', {
          fields: { muteUntil: 'Choose a time in the future.' },
        });
      await tx
        .update(users)
        .set({ mutedUntil: new Date(body.muteUntil) })
        .where(eq(users.id, found.message.userId));
    }
    await recordAudit(tx, {
      actorId: admin.id,
      action: 'chat.resolve-report',
      targetType: 'chat_message',
      targetId: r.messageId,
      reason: body.reason,
      details: { deleted: deleting, muteUntil: body.muteUntil ?? null, room: found.room },
    });
    return deleting ? { room: found.room, messageId: r.messageId } : null;
  });
}
