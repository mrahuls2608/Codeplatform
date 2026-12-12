import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, test } from 'vitest';
import { userSchema } from '../../src/contracts/auth.js';
import { userEmails, users } from '../../src/db/schema/index.js';
import { listRoutes } from '../support/routes.js';
import { testOrigin, useTestApp } from '../support/test-app.js';

/**
 * Who may call each endpoint (docs/security.md, section 6; docs/testing.md).
 * Every route the app has must be listed, so a new endpoint can't ship without
 * a decision here. Another organization's data (404) joins with workspaces.
 *
 * - public: anyone, signed in or not
 * - user: any signed-in person; guests get 401
 * - reviewer: reviewers and admins; others 403
 * - admin: admins only; others 403
 * - judge: judge workers with their token only; every browser caller gets 401
 */
type Who = 'public' | 'user' | 'reviewer' | 'admin' | 'judge';

const table: Record<string, Who> = {
  'GET /healthz': 'public',
  'GET /readyz': 'public',

  'POST /api/v1/auth/register': 'public',
  'POST /api/v1/auth/login': 'public',
  'POST /api/v1/auth/logout': 'user',
  'GET /api/v1/auth/me': 'user',
  'POST /api/v1/auth/emails/verify': 'public',
  'POST /api/v1/auth/emails/resend': 'user',
  'POST /api/v1/auth/emails': 'user',
  'POST /api/v1/auth/password/forgot': 'public',
  'POST /api/v1/auth/password/reset': 'public',

  'GET /api/v1/auth/oauth/providers': 'public',
  'GET /api/v1/auth/oauth/signup': 'public',
  'POST /api/v1/auth/oauth/complete': 'public',
  'GET /api/v1/auth/oauth/:provider': 'public',
  'GET /api/v1/auth/oauth/:provider/callback': 'public',

  'PATCH /api/v1/users/me': 'user',
  'DELETE /api/v1/users/me': 'user',
  'POST /api/v1/auth/password/change': 'user',
  'DELETE /api/v1/auth/emails/:email': 'user',
  'GET /api/v1/users/:username': 'public',

  'GET /api/v1/admin/users': 'admin',
  'GET /api/v1/admin/users/:id': 'admin',
  'PATCH /api/v1/admin/users/:id': 'admin',
  'GET /api/v1/admin/audit-log': 'admin',
  'GET /api/v1/admin/workspaces': 'admin',
  'PATCH /api/v1/admin/workspaces/:id': 'admin',

  'POST /api/v1/workspaces': 'user',
  'GET /api/v1/workspaces/:id': 'user',
  'PATCH /api/v1/workspaces/:id': 'user',
  'POST /api/v1/workspaces/:id/close': 'user',
  'GET /api/v1/workspaces/:wid/events': 'user',
  'POST /api/v1/workspaces/:wid/events': 'user',
  'GET /api/v1/workspaces/:wid/events/:id': 'user',
  'PATCH /api/v1/workspaces/:wid/events/:id': 'user',
  'DELETE /api/v1/workspaces/:wid/events/:id': 'user',
  'PUT /api/v1/workspaces/:wid/events/:id/questions': 'user',
  'GET /api/v1/workspaces/:wid/events/:id/quote': 'user',
  'POST /api/v1/workspaces/:wid/events/:id/publish': 'user',
  'POST /api/v1/workspaces/:wid/events/:id/extend': 'user',
  'POST /api/v1/workspaces/:wid/events/:id/cancel': 'user',
  'GET /api/v1/workspaces/:wid/events/:id/results': 'user',
  'GET /api/v1/workspaces/:wid/events/:id/results.csv': 'user',
  'GET /api/v1/workspaces/:wid/events/:id/invites': 'user',
  'POST /api/v1/workspaces/:wid/events/:id/invites/check': 'user',
  'POST /api/v1/workspaces/:wid/events/:id/invites': 'user',
  'DELETE /api/v1/workspaces/:wid/events/:id/invites/:inviteId': 'user',
  'GET /api/v1/workspaces/:wid/events/:id/candidates': 'user',
  'GET /api/v1/workspaces/:wid/events/:id/candidates.csv': 'user',
  'GET /api/v1/workspaces/:wid/events/:id/candidates/:attemptId': 'user',
  'DELETE /api/v1/workspaces/:wid/events/:id/candidates/:attemptId': 'user',
  'GET /api/v1/hiring-invites/:token': 'user',
  'POST /api/v1/hiring-invites/:token/start': 'user',
  'POST /api/v1/workspaces/:wid/events/:id/orders': 'user',
  'GET /api/v1/workspaces/:wid/orders': 'user',
  'GET /api/v1/workspaces/:wid/orders/:orderId': 'user',
  'DELETE /api/v1/workspaces/:wid/orders/:orderId': 'user',
  'POST /api/v1/webhooks/razorpay': 'public',
  'GET /api/v1/admin/prices': 'admin',
  'PUT /api/v1/admin/prices/:workspaceType': 'admin',
  'GET /api/v1/admin/orders': 'admin',
  'POST /api/v1/admin/orders/:id/refund': 'admin',
  'GET /api/v1/contests': 'public',
  'GET /api/v1/contests/:slug': 'public',
  'POST /api/v1/contests/:slug/registration': 'user',
  'DELETE /api/v1/contests/:slug/registration': 'user',
  'GET /api/v1/contests/:slug/questions': 'user',
  'GET /api/v1/contests/:slug/questions/:position': 'user',
  'GET /api/v1/contests/:slug/leaderboard': 'public',
  'GET /api/v1/rankings': 'public',
  'GET /api/v1/users/:username/ratings': 'public',
  'GET /api/v1/admin/weekly-contests': 'admin',
  'POST /api/v1/admin/weekly-contests': 'admin',
  'GET /api/v1/admin/weekly-contests/:id': 'admin',
  'PATCH /api/v1/admin/weekly-contests/:id': 'admin',
  'DELETE /api/v1/admin/weekly-contests/:id': 'admin',
  'PUT /api/v1/admin/weekly-contests/:id/questions': 'admin',
  'POST /api/v1/admin/weekly-contests/:id/publish': 'admin',
  'POST /api/v1/admin/weekly-contests/:id/extend': 'admin',
  'POST /api/v1/admin/weekly-contests/:id/cancel': 'admin',
  'GET /api/v1/admin/weekly-contests/:id/results': 'admin',
  'POST /api/v1/admin/weekly-contests/:id/apply-ratings': 'admin',
  'POST /api/v1/admin/weekly-contests/:id/publish-questions': 'admin',
  'GET /api/v1/workspaces/:id/members': 'user',
  'POST /api/v1/workspaces/:id/members': 'user',
  'PATCH /api/v1/workspaces/:id/members/:userId': 'user',
  'DELETE /api/v1/workspaces/:id/members/:userId': 'user',
  'DELETE /api/v1/workspaces/:id/member-invites/:inviteId': 'user',
  'POST /api/v1/member-invites/accept': 'user',
  'POST /api/v1/workspaces/:id/transfer': 'user',
  'DELETE /api/v1/workspaces/:id/transfer': 'user',
  'POST /api/v1/transfers/confirm': 'public',
  'POST /api/v1/transfers/object': 'public',
  'POST /api/v1/transfers/accept': 'user',
  'GET /api/v1/admin/transfers': 'admin',
  'POST /api/v1/admin/transfers': 'admin',
  'POST /api/v1/admin/transfers/:id/decision': 'admin',

  'GET /api/v1/questions': 'public',
  'GET /api/v1/topics': 'public',
  'GET /api/v1/questions/:slug': 'public',
  'GET /api/v1/questions/:slug/hints/:number': 'user',
  'GET /api/v1/questions/:slug/solution': 'user',

  'GET /api/v1/authoring/questions': 'user',
  'POST /api/v1/authoring/questions': 'user',
  'GET /api/v1/authoring/questions/:id': 'user',
  'PATCH /api/v1/authoring/questions/:id': 'user',
  'DELETE /api/v1/authoring/questions/:id': 'user',
  'PUT /api/v1/authoring/questions/:id/options': 'user',
  'POST /api/v1/authoring/questions/:id/tests': 'user',
  'POST /api/v1/authoring/questions/:id/tests/import': 'user',
  'PATCH /api/v1/authoring/questions/:id/tests/:testId': 'user',
  'DELETE /api/v1/authoring/questions/:id/tests/:testId': 'user',
  'POST /api/v1/authoring/questions/:id/propose': 'user',
  'GET /api/v1/review/questions': 'reviewer',
  'GET /api/v1/review/questions/:id': 'reviewer',
  'POST /api/v1/review/questions/:id/decision': 'reviewer',
  'POST /api/v1/admin/questions/:id/publish': 'admin',
  'POST /api/v1/admin/questions/:id/archive': 'admin',
  'POST /api/v1/admin/questions/:id/rejudge': 'admin',
  'POST /api/v1/admin/submissions/:id/rejudge': 'admin',
  'GET /api/v1/admin/system': 'admin',
  'PATCH /api/v1/admin/system': 'admin',

  'POST /api/v1/submissions': 'user',
  'GET /api/v1/submissions': 'user',
  'GET /api/v1/submissions/:id': 'user',

  'POST /api/v1/mock-tests/check': 'user',
  'POST /api/v1/mock-tests': 'user',
  'GET /api/v1/mock-tests': 'user',
  'GET /api/v1/attempts/:id': 'user',
  'PUT /api/v1/attempts/:id/answers/:questionId': 'user',
  'POST /api/v1/attempts/:id/activity': 'user',
  'POST /api/v1/attempts/:id/finish': 'user',
  'GET /api/v1/attempts/:id/report': 'user',
  'PATCH /api/v1/attempts/:id/notes': 'user',

  'GET /api/v1/chat/:room/messages': 'user',
  'GET /api/v1/chat/:room/stream': 'user',
  'POST /api/v1/chat/:room/messages': 'user',
  'DELETE /api/v1/chat/messages/:id': 'user',
  'POST /api/v1/chat/messages/:id/report': 'user',
  'GET /api/v1/admin/chat-reports': 'admin',
  'POST /api/v1/admin/chat-reports/:id/resolve': 'admin',

  'POST /api/v1/internal/judge/claim': 'judge',
  'GET /api/v1/internal/judge/questions/:id/tests': 'judge',
  'POST /api/v1/internal/judge/jobs/:submissionId/heartbeat': 'judge',
  'POST /api/v1/internal/judge/jobs/:submissionId/release': 'judge',
  'POST /api/v1/internal/judge/jobs/:submissionId/result': 'judge',
};

const roles = ['guest', 'USER', 'REVIEWER', 'ADMIN'] as const;
type Caller = (typeof roles)[number];

/** The status family each caller must get. "ok" means anything but 401 or 403. */
function expected(who: Who, caller: Caller): 401 | 403 | 'ok' {
  if (who === 'public') return 'ok';
  if (who === 'judge') return 401;
  if (caller === 'guest') return 401;
  if (who === 'user') return 'ok';
  if (who === 'reviewer') return caller === 'USER' ? 403 : 'ok';
  return caller === 'ADMIN' ? 'ok' : 403;
}

describe('permission table', () => {
  // Its own database: it makes admins.
  const { app, database } = useTestApp({ ownDatabase: true });

  let ip = 0;
  const nextIp = () => `192.0.2.${(++ip % 250) + 1}`;

  async function signedIn(role: Exclude<Caller, 'guest'>): Promise<string> {
    const tag = randomUUID().slice(0, 8);
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', nextIp())
      .send({
        username: `p${tag}`,
        email: `p${tag}@example.com`,
        password: 'violet-tram-harbour-42',
      })
      .expect(201);
    const { id } = userSchema.parse(res.body);
    if (role !== 'USER') await database.db.update(users).set({ role }).where(eq(users.id, id));
    // Verified, so a missing verification never hides a missing role.
    await database.db
      .update(userEmails)
      .set({ verifiedAt: new Date() })
      .where(eq(userEmails.userId, id));
    const header = ([] as string[]).concat(res.headers['set-cookie'] as unknown as string[]);
    return header.find((h) => h.startsWith('__Host-session='))!.split(';')[0]!;
  }

  test('lists every route the app answers, and no others', () => {
    expect(Object.keys(table).sort()).toEqual(listRoutes(app));
  });

  const filled = (path: string) =>
    path
      .replace(':provider', 'google')
      .replace(':wid', randomUUID())
      .replace(':testId', randomUUID())
      .replace(':id', randomUUID())
      .replace(':submissionId', randomUUID())
      .replace(':email', 'nobody%40example.com')
      .replace(':username', 'nobody')
      .replace(':slug', 'no-such-question')
      .replace(':number', '1')
      .replace(':position', '1')
      .replace(':questionId', randomUUID())
      .replace(':userId', randomUUID())
      .replace(':inviteId', randomUUID())
      .replace(':attemptId', randomUUID())
      .replace(':orderId', randomUUID())
      .replace(':workspaceType', 'CONTEST')
      .replace(':token', 'x'.repeat(43))
      .replace(':room', 'question-no-such-question');

  test.each(Object.entries(table))('%s is for %s', async (route, who) => {
    const [method, path] = route.split(' ') as [string, string];
    for (const caller of roles) {
      const cookie = caller === 'guest' ? undefined : await signedIn(caller);
      const agent = request(app);
      const req = agent[method.toLowerCase() as 'get' | 'post' | 'patch' | 'put' | 'delete'](
        filled(path),
      )
        .set('Origin', testOrigin)
        .set('X-Forwarded-For', nextIp());
      if (cookie) req.set('Cookie', cookie);
      const res = await req.send({});

      const want = expected(who, caller);
      const got = res.status === 401 || res.status === 403 ? res.status : 'ok';
      expect({ caller, status: got }).toEqual({ caller, status: want });
    }
  });
});
