import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { userSchema } from '../../src/contracts/auth.js';
import {
  chatMessageSchema,
  chatPageSchema,
  chatReportListSchema,
} from '../../src/contracts/chat.js';
import { errorBodySchema } from '../../src/contracts/errors.js';
import { workspaceSchema } from '../../src/contracts/workspaces.js';
import {
  attemptQuestions,
  attempts,
  events,
  questions,
  userEmails,
  users,
} from '../../src/db/schema/index.js';
import type { ChatHub } from '../../src/modules/chat/index.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

const hour = 3_600_000;

describe('chat (CHAT-1 to CHAT-4)', () => {
  const { app, database } = useTestApp({ ownDatabase: true });
  const { db } = database;
  const hub = app.locals.chatHub as ChatHub;
  let ip = 0;

  function call(method: 'get' | 'post' | 'delete', path: string, cookie?: string) {
    const agent = request(app);
    const req = agent[method](`/api/v1${path}`)
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', `203.0.113.${(++ip % 250) + 1}`);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  async function person(
    { role = 'USER', verified = true }: { role?: 'USER' | 'ADMIN'; verified?: boolean } = {},
    email = `c${randomUUID().slice(0, 8)}@example.org`,
  ) {
    const username = `c${randomUUID().slice(0, 8)}`;
    const res = await call('post', '/auth/register')
      .send({ username, email, password: 'violet-tram-harbour-42' })
      .expect(201);
    const cookie = ([] as string[])
      .concat(res.headers['set-cookie'] as unknown as string[])
      .find((h) => h.startsWith('__Host-session='))!
      .split(';')[0]!;
    const { id } = userSchema.parse(res.body);
    if (role !== 'USER') await db.update(users).set({ role }).where(eq(users.id, id));
    if (verified)
      await db.update(userEmails).set({ verifiedAt: new Date() }).where(eq(userEmails.userId, id));
    return { id, username, cookie, email };
  }

  let author = { id: '' };
  let slug = '';
  beforeAll(async () => {
    author = await person({ role: 'ADMIN' });
    slug = `chat-q-${randomUUID().slice(0, 8)}`;
    await db.insert(questions).values({
      authorId: author.id,
      type: 'CODING',
      status: 'PUBLISHED',
      slug,
      title: 'Add two numbers',
      difficulty: 'EASY',
      signature: { name: 'add', params: [{ name: 'a', type: 'int' }], returns: 'int' },
    });
  });

  const room = () => `question-${slug}`;
  const say = (r: string, cookie: string, body: string, announcement?: boolean) =>
    call('post', `/chat/${r}/messages`, cookie).send({
      body,
      ...(announcement && { announcement }),
    });

  test('AC-CHAT-1.1: guests get 401', async () => {
    await call('get', `/chat/${room()}/messages`).expect(401);
    await call('get', `/chat/${room()}/stream`).expect(401);
  });

  test('a question room keeps text as it was sent (AC-CHAT-1.2)', async () => {
    const me = await person();
    const html = '<script>alert(1)</script> use a <b>hash map</b>';
    const posted = chatMessageSchema.parse((await say(room(), me.cookie, html).expect(201)).body);
    expect(posted).toMatchObject({ author: me.username, body: html, announcement: false });
    const page = chatPageSchema.parse(
      (await call('get', `/chat/${room()}/messages`, me.cookie).expect(200)).body,
    );
    expect(page.room).toMatchObject({
      kind: 'QUESTION',
      title: 'Add two numbers',
      closedReason: null,
    });
    expect(page.items.at(-1)).toEqual(posted);
    // Nobody can announce in a question room.
    expect(errorCode(await say(room(), me.cookie, 'Hi', true).expect(403))).toBe('NOT_ALLOWED');
  });

  test('unverified people read but don’t post; unknown rooms are 404', async () => {
    const fresh = await person({ verified: false });
    await call('get', `/chat/${room()}/messages`, fresh.cookie).expect(200);
    expect(errorCode(await say(room(), fresh.cookie, 'Hello').expect(403))).toBe(
      'EMAIL_NOT_VERIFIED',
    );
    await call('get', '/chat/question-no-such-thing/messages', fresh.cookie).expect(404);
    await call('get', '/chat/bad room/messages', fresh.cookie).expect(404);
  });

  test('chat is off for a question in your running mock test', async () => {
    const me = await person();
    const [q] = await db.select().from(questions).where(eq(questions.slug, slug));
    const [a] = await db
      .insert(attempts)
      .values({
        kind: 'MOCK',
        userId: me.id,
        startedAt: new Date(),
        deadlineAt: new Date(Date.now() + hour),
      })
      .returning();
    await db
      .insert(attemptQuestions)
      .values({ attemptId: a!.id, questionId: q!.id, position: 1, points: 1 });
    expect(errorCode(await call('get', `/chat/${room()}/messages`, me.cookie).expect(403))).toBe(
      'BEING_TESTED',
    );
  });

  test('AC-CHAT-4.1: a muted person is refused with the end of the mute', async () => {
    const me = await person();
    const until = new Date(Date.now() + 2 * hour);
    await db.update(users).set({ mutedUntil: until }).where(eq(users.id, me.id));
    const res = await say(room(), me.cookie, 'Can I talk?').expect(403);
    const body = errorBodySchema.parse(res.body);
    expect(body.error.code).toBe('MUTED');
    expect(body.error.fields?.mutedUntil).toBe(until.toISOString());
  });

  test('ten messages a minute, then 429', async () => {
    const me = await person();
    for (let i = 0; i < 10; i++) await say(room(), me.cookie, `message ${i}`).expect(201);
    const res = await say(room(), me.cookie, 'one too many').expect(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });

  /** A published club contest with its owner, a registered person and an outsider. */
  async function contest(startsIn: number, endsIn: number) {
    const owner = await person({}, `o@k${randomUUID().slice(0, 8)}.in`);
    const ws = workspaceSchema.parse(
      (
        await call('post', '/workspaces', owner.cookie)
          .send({ type: 'CONTEST', name: 'Byte Club', email: owner.email })
          .expect(201)
      ).body,
    );
    const [e] = await db
      .insert(events)
      .values({
        kind: 'CLUB',
        workspaceId: ws.id,
        slug: `cup-${randomUUID().slice(0, 8)}`,
        title: 'Winter Cup',
        status: 'PUBLISHED',
        scoring: 'POINTS',
        maxPeople: 100,
        maxQuestions: 5,
        startsAt: new Date(Date.now() + startsIn),
        endsAt: new Date(Date.now() + endsIn),
      })
      .returning();
    const player = await person();
    await db.insert(attempts).values({ kind: 'CONTEST', userId: player.id, eventId: e!.id });
    return { owner, player, outsider: await person(), room: `contest-${e!.slug}`, event: e! };
  }

  test('AC-CHAT-2.1 and 3.1: one room for registered people; announcements only while running', async () => {
    const c = await contest(-hour, hour);
    expect(
      errorCode(await call('get', `/chat/${c.room}/messages`, c.outsider.cookie).expect(403)),
    ).toBe('NOT_REGISTERED');
    const page = chatPageSchema.parse(
      (await call('get', `/chat/${c.room}/messages`, c.player.cookie).expect(200)).body,
    );
    expect(page.room).toMatchObject({ kind: 'CONTEST', canAnnounce: false, canModerate: false });
    expect(page.room.closedReason).toMatch(/announcements/);
    expect(errorCode(await say(c.room, c.player.cookie, 'answer is 42').expect(403))).toBe(
      'CHAT_CLOSED',
    );
    const note = chatMessageSchema.parse(
      (await say(c.room, c.owner.cookie, 'Question 2 is fixed.', true).expect(201)).body,
    );
    expect(note.announcement).toBe(true);
    // Once it ends, the room opens again.
    await db
      .update(events)
      .set({ startsAt: new Date(Date.now() - 2 * hour), endsAt: new Date(Date.now() - 60_000) })
      .where(eq(events.id, c.event.id));
    await say(c.room, c.player.cookie, 'Good contest!').expect(201);
  });

  test('CHAT-4: delete your own; the club and admins delete any in their room', async () => {
    const c = await contest(hour, 3 * hour);
    const other = await person();
    await db.insert(attempts).values({ kind: 'CONTEST', userId: other.id, eventId: c.event.id });
    const mine = chatMessageSchema.parse(
      (await say(c.room, c.player.cookie, 'mine').expect(201)).body,
    );
    const theirs = chatMessageSchema.parse(
      (await say(c.room, other.cookie, 'theirs').expect(201)).body,
    );
    expect(
      errorCode(await call('delete', `/chat/messages/${theirs.id}`, c.player.cookie).expect(403)),
    ).toBe('NOT_ALLOWED');
    await call('delete', `/chat/messages/${mine.id}`, c.player.cookie).expect(204);
    await call('delete', `/chat/messages/${theirs.id}`, c.owner.cookie).expect(204);
    await call('delete', `/chat/messages/${theirs.id}`, c.owner.cookie).expect(404);
    const page = chatPageSchema.parse(
      (await call('get', `/chat/${c.room}/messages`, c.player.cookie).expect(200)).body,
    );
    expect(page.items.map((m) => m.id)).not.toContain(theirs.id);

    const q = chatMessageSchema.parse(
      (await say(room(), c.player.cookie, 'spam').expect(201)).body,
    );
    const admin = await person({ role: 'ADMIN' });
    await call('delete', `/chat/messages/${q.id}`, admin.cookie).expect(204);
  });

  test('reports: once, never your own; an admin deletes and mutes', async () => {
    const writer = await person();
    const a = await person();
    const b = await person();
    const m = chatMessageSchema.parse(
      (await say(room(), writer.cookie, 'rude words').expect(201)).body,
    );
    await call('post', `/chat/messages/${m.id}/report`, writer.cookie)
      .send({ reason: 'test' })
      .expect(403);
    await call('post', `/chat/messages/${m.id}/report`, a.cookie)
      .send({ reason: 'Rude' })
      .expect(204);
    await call('post', `/chat/messages/${m.id}/report`, a.cookie)
      .send({ reason: 'Again' })
      .expect(204);
    await call('post', `/chat/messages/${m.id}/report`, b.cookie)
      .send({ reason: 'Abusive' })
      .expect(204);

    const admin = await person({ role: 'ADMIN' });
    const list = chatReportListSchema.parse(
      (await call('get', '/admin/chat-reports', admin.cookie).expect(200)).body,
    );
    const mine = list.reports.filter((r) => r.message.id === m.id);
    expect(mine).toHaveLength(2);
    expect(mine[0]).toMatchObject({
      room: room(),
      reports: 2,
      message: { author: writer.username },
    });

    const until = new Date(Date.now() + 24 * hour).toISOString();
    await call('post', `/admin/chat-reports/${mine[0]!.id}/resolve`, admin.cookie)
      .send({ deleteMessage: true, muteUntil: until, reason: 'Abuse in chat' })
      .expect(204);
    const after = chatReportListSchema.parse(
      (await call('get', '/admin/chat-reports', admin.cookie).expect(200)).body,
    );
    expect(after.reports.some((r) => r.message.id === m.id)).toBe(false);
    expect(errorCode(await say(room(), writer.cookie, 'sorry').expect(403))).toBe('MUTED');
    await call('post', `/admin/chat-reports/${mine[1]!.id}/resolve`, admin.cookie)
      .send({ deleteMessage: false, reason: 'Already done' })
      .expect(404);
  });

  describe('live updates', () => {
    let base = '';
    let close: () => void = () => undefined;
    beforeAll(async () => {
      const server = app.listen(0, '127.0.0.1');
      await new Promise((resolve) => server.once('listening', resolve));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
      close = () => {
        hub.close();
        server.close();
      };
    });
    afterAll(() => close());

    /** Reads a stream until `until` appears in it, or 5 s pass. */
    async function stream(path: string, cookie: string, headers: Record<string, string> = {}) {
      const controller = new AbortController();
      const res = await fetch(`${base}${path}`, {
        headers: { Cookie: cookie, ...headers },
        signal: controller.signal,
      });
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let text = '';
      return {
        status: res.status,
        type: res.headers.get('content-type'),
        async until(needle: string) {
          const stop = Date.now() + 5000;
          while (!text.includes(needle) && Date.now() < stop) {
            const chunk: { value?: Uint8Array | undefined; done: boolean } = await Promise.race([
              reader.read() as Promise<{ value?: Uint8Array | undefined; done: boolean }>,
              new Promise<{ value: undefined; done: true }>((r) =>
                setTimeout(() => r({ value: undefined, done: true }), stop - Date.now()),
              ),
            ]);
            if (chunk.value) text += decoder.decode(chunk.value, { stream: true });
            if (chunk.done && !chunk.value) break;
          }
          return text;
        },
        stop: () => controller.abort(),
      };
    }

    test('new and deleted messages reach open pages (AC-CHAT-4.2)', async () => {
      const reader = await person();
      const writer = await person();
      const s = await stream(`/chat/${room()}/stream`, reader.cookie);
      expect(s.status).toBe(200);
      expect(s.type).toMatch(/^text\/event-stream/);
      const m = chatMessageSchema.parse(
        (await say(room(), writer.cookie, 'live hello').expect(201)).body,
      );
      expect(await s.until('live hello')).toContain(`id: ${m.id}\nevent: message\n`);
      await call('delete', `/chat/messages/${m.id}`, writer.cookie).expect(204);
      expect(await s.until('event: deleted')).toContain(`"id":"${m.id}"`);
      s.stop();
    });

    test('a reconnect gets what it missed, from Last-Event-ID', async () => {
      const reader = await person();
      const first = chatMessageSchema.parse(
        (await say(room(), reader.cookie, 'before').expect(201)).body,
      );
      await say(room(), reader.cookie, 'missed one').expect(201);
      const s = await stream(`/chat/${room()}/stream`, reader.cookie, {
        'Last-Event-ID': first.id,
      });
      expect(await s.until('missed one')).not.toContain('"before"');
      s.stop();
    });

    test('losing access closes the stream on the next check', async () => {
      const c = await contest(hour, 3 * hour);
      const s = await stream(`/chat/${c.room}/stream`, c.player.cookie);
      expect(hub.listeners(c.room)).toBe(1);
      await db.delete(attempts).where(eq(attempts.userId, c.player.id));
      await hub.recheckAll();
      expect(await s.until('event: closed')).toContain('Register for this contest');
      expect(hub.listeners(c.room)).toBe(0);
      s.stop();
    });
  });
});
