import { z } from 'zod';

/** `question-<slug>` or `contest-<slug>` (docs/api-spec.md, section 10). */
export const roomSchema = z
  .string()
  .regex(/^(question|contest)-[a-z0-9-]{1,80}$/, 'Not a chat room.');

export const chatMessageSchema = z
  .object({
    id: z.uuid(),
    /** Null when the author deleted their account. */
    author: z.string().nullable(),
    /** Plain text; pages show it as text, never as HTML (AC-CHAT-1.2). */
    body: z.string(),
    announcement: z.boolean(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'ChatMessage' });

export const chatRoomSchema = z
  .object({
    room: z.string(),
    kind: z.enum(['QUESTION', 'CONTEST']),
    title: z.string(),
    /** Why posting is off right now, or null when it's on. */
    closedReason: z.string().nullable(),
    /** Delete anyone's message here: admins, and the people running a contest. */
    canModerate: z.boolean(),
    /** Post announcements: the people running a contest. */
    canAnnounce: z.boolean(),
    me: z.string(),
  })
  .meta({ id: 'ChatRoom' });

export const chatPageSchema = z
  .object({
    room: chatRoomSchema,
    /** Oldest first. */
    items: z.array(chatMessageSchema),
    /** More messages before the first one here. */
    hasMore: z.boolean(),
  })
  .meta({ id: 'ChatPage' });

export const chatQuerySchema = z.strictObject({
  /** Messages after this one, for catching up after a reconnect. */
  after: z.uuid().optional(),
  /** Messages before this one, for reading further back. */
  before: z.uuid().optional(),
});

export const postMessageBodySchema = z
  .strictObject({
    body: z
      .string()
      .trim()
      .min(1, 'Write something first.')
      .max(1000, 'Use at most 1,000 characters.'),
    announcement: z.boolean().optional(),
  })
  .meta({ id: 'PostChatMessage' });

export const reportBodySchema = z
  .strictObject({
    reason: z.string().trim().min(3, 'Say what is wrong.').max(500),
  })
  .meta({ id: 'ReportChatMessage' });

export const chatReportSchema = z
  .object({
    id: z.uuid(),
    room: z.string(),
    roomTitle: z.string(),
    message: chatMessageSchema.extend({ deleted: z.boolean() }),
    reporter: z.string().nullable(),
    reason: z.string(),
    /** Open reports on the same message, this one included. */
    reports: z.int(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'ChatReport' });

export const chatReportListSchema = z
  .object({ reports: z.array(chatReportSchema) })
  .meta({ id: 'ChatReportList' });

export const resolveReportBodySchema = z
  .strictObject({
    deleteMessage: z.boolean(),
    /** Mutes the author until then. */
    muteUntil: z.iso.datetime().optional(),
    reason: z.string().trim().min(3, 'Give a reason for the audit log.').max(500),
  })
  .meta({ id: 'ResolveChatReport' });
