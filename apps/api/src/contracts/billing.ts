import { z } from 'zod';

const paise = z.int().min(0).max(10_000_000);

export const priceSchema = z
  .object({
    workspaceType: z.enum(['CONTEST', 'COMPANY']),
    basePaise: z.int(),
    extraQuestionPaise: z.int(),
    extraPersonPaise: z.int(),
  })
  .meta({ id: 'Price' });

export const priceListSchema = z
  .object({
    prices: z.array(priceSchema),
    /** False until the Razorpay settings are in place; prices then have no effect. */
    paymentsOn: z.boolean(),
  })
  .meta({ id: 'PriceList' });

export const setPriceBodySchema = z
  .strictObject({
    basePaise: paise,
    extraQuestionPaise: paise,
    extraPersonPaise: paise,
    reason: z.string().trim().min(1, 'Give a reason.').max(500),
  })
  .meta({ id: 'SetPrice' });

export const priceParamsSchema = z.object({ workspaceType: z.enum(['CONTEST', 'COMPANY']) });

export const createOrderBodySchema = z
  .strictObject({
    kind: z.enum(['PUBLISH', 'MORE_PLACES']),
    /** MORE_PLACES only: the new number of places. */
    maxPeople: z.int().min(1).max(100_000).optional(),
  })
  .meta({ id: 'CreateOrder' });

const lineSchema = z.object({ label: z.string(), amountPaise: z.int() });

export const orderSchema = z
  .object({
    id: z.uuid(),
    /** Printed on the receipt. */
    receiptNumber: z.string(),
    kind: z.enum(['PUBLISH', 'MORE_PLACES']),
    status: z.enum(['CREATED', 'PAID', 'EXPIRED', 'REFUNDED']),
    eventId: z.uuid(),
    eventTitle: z.string(),
    workspaceId: z.uuid(),
    workspaceName: z.string(),
    lines: z.array(lineSchema),
    amountPaise: z.int(),
    maxQuestions: z.int(),
    maxPeople: z.int(),
    providerPaymentId: z.string().nullable(),
    /** False when the payment arrived after the event changed; an admin refunds it. */
    applied: z.boolean().nullable(),
    createdAt: z.iso.datetime(),
    paidAt: z.iso.datetime().nullable(),
    refundedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'Order' });

export const checkoutSchema = z
  .object({
    /** Null when nothing is owed, such as places within the 30 included: already applied. */
    // A union, not .nullable(): that would make the shared Order schema nullable too.
    order: z.union([orderSchema, z.null()]),
    /** What Razorpay Checkout needs; null when nothing is owed. */
    checkout: z
      .object({
        keyId: z.string(),
        providerOrderId: z.string(),
        amountPaise: z.int(),
        currency: z.literal('INR'),
        name: z.string(),
        description: z.string(),
      })
      .nullable(),
  })
  .meta({ id: 'Checkout' });

export const orderListSchema = z
  .object({ orders: z.array(orderSchema), freeEventsLeft: z.int() })
  .meta({ id: 'OrderList' });

export const adminOrderListSchema = z
  .object({ orders: z.array(orderSchema) })
  .meta({ id: 'AdminOrderList' });

export const orderParamsSchema = z.object({ wid: z.uuid(), orderId: z.uuid() });
export const adminOrderParamsSchema = z.object({ id: z.uuid() });
export const adminOrderQuerySchema = z.object({
  status: z.enum(['CREATED', 'PAID', 'EXPIRED', 'REFUNDED']).optional(),
});

export const refundBodySchema = z
  .strictObject({ reason: z.string().trim().min(1, 'Give a reason.').max(500) })
  .meta({ id: 'Refund' });

export type Order = z.infer<typeof orderSchema>;
export type Checkout = z.infer<typeof checkoutSchema>;
