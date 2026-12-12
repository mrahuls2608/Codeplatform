import { Router } from 'express';
import { z } from 'zod';
import {
  chatQuerySchema,
  postMessageBodySchema,
  reportBodySchema,
  resolveReportBodySchema,
  roomSchema,
} from '../../contracts/chat.js';
import type { Database } from '../../db/client.js';
import { AppError } from '../../http/errors.js';
import { rateLimit } from '../../http/rate-limit.js';
import { validate } from '../../http/validate.js';
import { requireRole } from '../admin/roles.js';
import { currentUser, requireUser, requireVerifiedEmail } from '../auth/index.js';
import {
  access,
  messages,
  openReports,
  post,
  remove,
  report,
  resolveReport,
} from './chat.service.js';
import type { ChatHub } from './hub.js';

const roomParams = z.object({ room: roomSchema });
const idParams = z.object({ id: z.uuid() });

function roomOf(params: unknown) {
  const parsed = roomParams.safeParse(params);
  if (!parsed.success) throw new AppError('NOT_FOUND', "This chat room doesn't exist.");
  return parsed.data.room;
}
function idOf(params: unknown) {
  const parsed = idParams.safeParse(params);
  if (!parsed.success) throw new AppError('NOT_FOUND', "This message doesn't exist.");
  return parsed.data.id;
}

/** docs/api-spec.md, section 10. Guests get 401 everywhere (AC-CHAT-1.1). */
export function chatRoutes({ db, hub }: { db: Database; hub: ChatHub }): Router {
  const router = Router();
  router.use('/chat', requireUser);

  router.get('/chat/:room/messages', async (req, res) => {
    const { query } = validate(req, { query: chatQuerySchema });
    const a = await access(db, currentUser(req), roomOf(req.params));
    res.json({ room: a.room, ...(await messages(db, a, query)) });
  });

  router.get('/chat/:room/stream', async (req, res) => {
    const user = currentUser(req);
    const room = roomOf(req.params);
    const a = await access(db, user, room);
    hub.open(room, res, async () => {
      await access(db, user, room);
    });
    // Anything missed since the browser's last message, after a reconnect.
    const after =
      req.get('Last-Event-ID') ??
      (typeof req.query.after === 'string' ? req.query.after : undefined);
    if (after && z.uuid().safeParse(after).success)
      for (const m of (await messages(db, a, { after })).items) hub.send(res, 'message', m, m.id);
  });

  router.post(
    '/chat/:room/messages',
    requireVerifiedEmail(db),
    rateLimit(db, {
      name: 'chat',
      limit: 10,
      windowSeconds: 60,
      keyOf: (req) => `user:${currentUser(req).id}`,
    }),
    async (req, res) => {
      const { body } = validate(req, { body: postMessageBodySchema });
      const room = roomOf(req.params);
      const a = await access(db, currentUser(req), room);
      const message = await post(db, currentUser(req), a, body);
      hub.publish(room, 'message', message);
      res.status(201).json(message);
    },
  );

  router.delete('/chat/messages/:id', async (req, res) => {
    const id = idOf(req.params);
    const room = await remove(db, currentUser(req), id);
    hub.publish(room, 'deleted', { id });
    res.status(204).end();
  });

  router.post('/chat/messages/:id/report', async (req, res) => {
    const { body } = validate(req, { body: reportBodySchema });
    await report(db, currentUser(req), idOf(req.params), body.reason);
    res.status(204).end();
  });

  router.use('/admin/chat-reports', requireUser, requireRole('ADMIN'));
  router.get('/admin/chat-reports', async (_req, res) => {
    res.json(await openReports(db));
  });
  router.post('/admin/chat-reports/:id/resolve', async (req, res) => {
    const { body } = validate(req, { body: resolveReportBodySchema });
    const parsed = idParams.safeParse(req.params);
    if (!parsed.success) throw new AppError('NOT_FOUND', 'This report is already closed.');
    const deleted = await resolveReport(db, currentUser(req), parsed.data.id, body);
    if (deleted) hub.publish(deleted.room, 'deleted', { id: deleted.messageId });
    res.status(204).end();
  });

  return router;
}
