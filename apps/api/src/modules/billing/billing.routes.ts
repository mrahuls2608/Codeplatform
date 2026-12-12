import { createHash } from 'node:crypto';
import express, { Router } from 'express';
import {
  adminOrderParamsSchema,
  adminOrderQuerySchema,
  createOrderBodySchema,
  orderParamsSchema,
  priceParamsSchema,
  refundBodySchema,
  setPriceBodySchema,
} from '../../contracts/billing.js';
import { workspaceEventParamsSchema, workspaceParamsSchema } from '../../contracts/events.js';
import { AppError } from '../../http/errors.js';
import { validate } from '../../http/validate.js';
import { requireRole } from '../admin/roles.js';
import { currentUser, requireUser } from '../auth/index.js';
import {
  adminOrders,
  cancelOrder,
  createOrder,
  getOrder,
  handleWebhook,
  listOrders,
  listPrices,
  refundOrder,
  setPrice,
  type BillingDeps,
} from './billing.service.js';

/** A malformed ID is a thing that doesn't exist. */
function ids<T>(schema: { safeParse: (v: unknown) => { success: boolean; data?: T } }, v: unknown) {
  const parsed = schema.safeParse(v);
  if (!parsed.success) throw new AppError('NOT_FOUND', 'No such payment.');
  return parsed.data!;
}

/**
 * Razorpay calls this, not a browser: it is mounted before the JSON parser,
 * because the signature covers the exact bytes sent.
 */
export function razorpayWebhookRoute(deps: BillingDeps): Router {
  const router = Router();
  router.post(
    '/webhooks/razorpay',
    express.raw({ type: '*/*', limit: '100kb' }),
    async (req, res) => {
      const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const eventId =
        req.get('x-razorpay-event-id') ?? createHash('sha256').update(raw).digest('hex');
      await handleWebhook(deps, raw, req.get('x-razorpay-signature') ?? '', eventId);
      res.json({ ok: true });
    },
  );
  return router;
}

/** docs/api-spec.md, section 12. */
export function billingRoutes(deps: BillingDeps): Router {
  const { db } = deps;
  const router = Router();

  router.post('/workspaces/:wid/events/:id/orders', requireUser, async (req, res) => {
    const { wid, id } = ids(workspaceEventParamsSchema, req.params);
    const { body } = validate(req, { body: createOrderBodySchema });
    const result = await createOrder(deps, currentUser(req), wid, id, body);
    res.status(result.order ? 201 : 200).json(result);
  });
  router.get('/workspaces/:wid/orders', requireUser, async (req, res) => {
    const { wid } = ids(workspaceParamsSchema, req.params);
    res.json(await listOrders(db, currentUser(req), wid));
  });
  router.get('/workspaces/:wid/orders/:orderId', requireUser, async (req, res) => {
    const { wid, orderId } = ids(orderParamsSchema, req.params);
    res.json(await getOrder(deps, currentUser(req), wid, orderId));
  });
  router.delete('/workspaces/:wid/orders/:orderId', requireUser, async (req, res) => {
    const { wid, orderId } = ids(orderParamsSchema, req.params);
    await cancelOrder(db, currentUser(req), wid, orderId);
    res.status(204).end();
  });

  router.get('/admin/prices', requireUser, requireRole('ADMIN'), async (_req, res) => {
    res.json(await listPrices(db, deps.gateway !== undefined));
  });
  router.put(
    '/admin/prices/:workspaceType',
    requireUser,
    requireRole('ADMIN'),
    async (req, res) => {
      const { params, body } = validate(req, {
        params: priceParamsSchema,
        body: setPriceBodySchema,
      });
      res.json(await setPrice(db, currentUser(req), params.workspaceType, body));
    },
  );
  router.get('/admin/orders', requireUser, requireRole('ADMIN'), async (req, res) => {
    const { query } = validate(req, { query: adminOrderQuerySchema });
    res.json(await adminOrders(db, query.status));
  });
  router.post('/admin/orders/:id/refund', requireUser, requireRole('ADMIN'), async (req, res) => {
    const { id } = ids(adminOrderParamsSchema, req.params);
    const { body } = validate(req, { body: refundBodySchema });
    res.json(await refundOrder(deps, currentUser(req), id, body.reason));
  });
  return router;
}
