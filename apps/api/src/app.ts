import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Config } from './config.js';
import type { DatabaseHandle } from './db/client.js';
import type { Mailer } from './email/mailer.js';
import { errorHandler, notFoundHandler } from './http/errors.js';
import { requireSameOrigin } from './http/origin.js';
import { rateLimit } from './http/rate-limit.js';
import { requestId } from './http/request-id.js';
import type { Logger } from './logger.js';
import { accountRoutes } from './modules/account/index.js';
import { eventRoutes, weeklyRoutes } from './modules/events/index.js';
import { ratingRoutes } from './modules/ratings/index.js';
import { ChatHub, chatRoutes } from './modules/chat/index.js';
import { hiringRoutes } from './modules/hiring/index.js';
import {
  billingRoutes,
  razorpayWebhookRoute,
  type PaymentGateway,
} from './modules/billing/index.js';
import { contestRoutes } from './modules/contests/index.js';
import { workspaceRoutes } from './modules/workspaces/index.js';
import { adminRoutes } from './modules/admin/index.js';
import { authRoutes, loadSession, oauthRoutes, type OAuthProviders } from './modules/auth/index.js';
import { healthRoutes } from './modules/health/index.js';
import { authoringRoutes } from './modules/authoring/index.js';
import { mockRoutes } from './modules/mock/index.js';
import { questionRoutes } from './modules/questions/index.js';
import { judgeRoutes, operationsRoutes, submissionRoutes } from './modules/submissions/index.js';

export const apiBasePath = '/api/v1';

/** Paths called by servers rather than browsers; they bring their own credentials. */
const serverToServerPrefixes = ['/internal/', '/webhooks/'] as const;

export type AppDependencies = {
  config: Pick<Config, 'appOrigin' | 'trustProxy'> & Partial<Pick<Config, 'backupsEnabled'>>;
  database: DatabaseHandle;
  logger: Logger;
  mailer: Mailer;
  /** Google and GitHub, when their keys are set. */
  oauthProviders: OAuthProviders;
  /** Open chat streams; tests pass their own to control the timers. */
  chatHub?: ChatHub;
  /** Razorpay, when its keys are set; without it only free events publish. */
  payments?: PaymentGateway | undefined;
};

/**
 * Builds the Express app without listening, so tests can call it directly.
 * Order matters: request ID and logs first, the one error handler last.
 */
export function createApp({
  config,
  database,
  logger,
  mailer,
  oauthProviders,
  chatHub = new ChatHub(),
  payments,
}: AppDependencies): Express {
  const billing = { db: database.db, gateway: payments, logger };
  const app = express();
  // The server closes open chat streams on shutdown.
  app.locals.chatHub = chatHub;

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.set('query parser', 'simple');

  app.use(
    pinoHttp({
      logger,
      genReqId: requestId,
      // Log the path only: query strings can carry tokens.
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          path: req.url.split('?')[0],
        }),
        res: (res: { statusCode: number }) => ({ status: res.statusCode }),
      },
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
      autoLogging: { ignore: (req) => req.url === '/healthz' || req.url === '/readyz' },
    }),
  );

  // The API returns JSON only, so the strictest policy fits.
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      },
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );

  app.use(healthRoutes(database.pool));

  const api = express.Router();
  // Judges bring their own token and poll often, so they skip sessions and per-person limits.
  api.use('/internal/judge', judgeRoutes({ db: database.db }));
  // Signed by Razorpay over the exact bytes, so it reads the body itself.
  api.use(razorpayWebhookRoute(billing));
  api.use(express.json({ limit: '100kb', strict: true }));
  api.use(cookieParser());
  api.use(
    requireSameOrigin({ appOrigin: config.appOrigin, exemptPrefixes: serverToServerPrefixes }),
  );
  api.use(loadSession(database.db));
  // Default limit (docs/security.md, section 10): per person when signed in,
  // because a college lab shares one IP; per IP for guests.
  api.use(
    rateLimit(database.db, {
      name: 'global',
      limit: 300,
      windowSeconds: 60,
      keyOf: (req) => (req.user ? `user:${req.user.id}` : `ip:${req.ip ?? 'unknown'}`),
    }),
  );
  api.use(authRoutes({ db: database.db, mailer, appOrigin: config.appOrigin }));
  api.use(
    oauthRoutes({
      db: database.db,
      providers: oauthProviders,
      appOrigin: config.appOrigin,
      // The site forwards /api to this app, so the API's public address is on the site.
      apiUrl: `${config.appOrigin}${apiBasePath}`,
    }),
  );
  api.use(accountRoutes({ db: database.db }));
  api.use(questionRoutes({ db: database.db }));
  api.use(authoringRoutes({ db: database.db }));
  api.use(operationsRoutes({ db: database.db, backupsEnabled: config.backupsEnabled ?? false }));
  api.use(submissionRoutes({ db: database.db }));
  api.use(mockRoutes({ db: database.db }));
  api.use(eventRoutes({ db: database.db }));
  api.use(contestRoutes({ db: database.db }));
  api.use(weeklyRoutes({ db: database.db }));
  api.use(ratingRoutes({ db: database.db }));
  api.use(chatRoutes({ db: database.db, hub: chatHub }));
  api.use(workspaceRoutes({ db: database.db, mailer, appOrigin: config.appOrigin }));
  api.use(hiringRoutes({ db: database.db, mailer, appOrigin: config.appOrigin }));
  api.use(billingRoutes(billing));
  api.use(adminRoutes({ db: database.db }));
  api.use(notFoundHandler);
  app.use(apiBasePath, api);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
