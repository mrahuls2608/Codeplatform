import express, { Router, type Request, type RequestHandler } from 'express';
import {
  heartbeatBodySchema,
  judgeTestsQuerySchema,
  questionIdParamsSchema,
  releaseBodySchema,
  resultBodySchema,
  submissionIdParamsSchema,
} from '../../contracts/judge.js';
import type { Database } from '../../db/client.js';
import { AppError } from '../../http/errors.js';
import { validate } from '../../http/validate.js';
import {
  authenticateJudge,
  claimJob,
  heartbeat,
  judgeTests,
  releaseJob,
  saveResult,
} from './judge.service.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
    interface Request {
      /** Set on judge endpoints once the token checks out. */
      judgeId?: string;
    }
  }
}

function judgeId(req: Request): string {
  if (!req.judgeId) throw new AppError('NOT_SIGNED_IN', 'Send a judge token.');
  return req.judgeId;
}

function jobId(req: Request): string {
  const parsed = submissionIdParamsSchema.safeParse(req.params);
  if (!parsed.success) throw new AppError('NOT_FOUND', 'No such job.');
  return parsed.data.submissionId;
}

/**
 * The judge endpoints (docs/api-spec.md, section 14). Each judge has its own token. The
 * public entry point never routes /internal, and these skip the browser session, origin
 * check and per-person limits: judges poll every 500 ms per slot.
 */
export function judgeRoutes({ db }: { db: Database }): Router {
  const router = Router();
  router.use(express.json({ limit: '2mb', strict: true }));

  const requireJudge: RequestHandler = async (req, _res, next) => {
    const header = req.get('authorization') ?? '';
    const token = /^Bearer (\S{32,200})$/.exec(header)?.[1];
    const id = token ? await authenticateJudge(db, token) : null;
    if (!id) throw new AppError('NOT_SIGNED_IN', 'This judge token is not valid.');
    req.judgeId = id;
    next();
  };
  router.use(requireJudge);

  router.post('/claim', async (req, res) => {
    const job = await claimJob(db, judgeId(req));
    if (!job) return void res.status(204).end();
    res.json(job);
  });

  router.get('/questions/:id/tests', async (req, res) => {
    const { params, query } = validate(req, {
      params: questionIdParamsSchema,
      query: judgeTestsQuerySchema,
    });
    res.json(await judgeTests(db, params.id, query.revision));
  });

  router.post('/jobs/:submissionId/heartbeat', async (req, res) => {
    const { body } = validate(req, { body: heartbeatBodySchema });
    await heartbeat(db, judgeId(req), jobId(req), body);
    res.status(204).end();
  });

  router.post('/jobs/:submissionId/release', async (req, res) => {
    const { body } = validate(req, { body: releaseBodySchema });
    await releaseJob(db, judgeId(req), jobId(req), body);
    res.status(204).end();
  });

  router.post('/jobs/:submissionId/result', async (req, res) => {
    const { body } = validate(req, { body: resultBodySchema });
    await saveResult(db, judgeId(req), jobId(req), body);
    res.status(204).end();
  });

  return router;
}
