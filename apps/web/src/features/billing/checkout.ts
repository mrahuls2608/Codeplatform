'use client';

import { createApiClient, type ApiResponse } from '@/lib/api-client';

const api = createApiClient();

export type Checkout = ApiResponse<'post', '/api/v1/workspaces/{wid}/events/{id}/orders'>;
export type Order = ApiResponse<'get', '/api/v1/workspaces/{wid}/orders/{orderId}'>;

type RazorpayOptions = {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  handler: (response: { razorpay_payment_id: string }) => void;
  modal: { ondismiss: () => void };
  theme?: { color: string };
};
type RazorpayInstance = {
  open(): void;
  on(event: 'payment.failed', callback: () => void): void;
};

declare global {
  // Adding to the browser's own Window type needs an interface.
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

const scriptUrl = 'https://checkout.razorpay.com/v1/checkout.js';

/** Loads Razorpay Checkout once, on the first payment only. */
function loadCheckout(): Promise<NonNullable<Window['Razorpay']>> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    script.onload = () =>
      window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Checkout did not load'));
    script.onerror = () => reject(new Error('Checkout did not load'));
    document.head.appendChild(script);
  });
}

export type PayResult = 'paid' | 'closed';

/** Opens the checkout; settles when it says paid or the person closes it. */
export async function openCheckout(
  checkout: NonNullable<Checkout['checkout']>,
): Promise<PayResult> {
  const Razorpay = await loadCheckout();
  return new Promise((resolve) => {
    const rzp = new Razorpay({
      key: checkout.keyId,
      order_id: checkout.providerOrderId,
      amount: checkout.amountPaise,
      currency: checkout.currency,
      name: checkout.name,
      description: checkout.description,
      handler: () => resolve('paid'),
      modal: { ondismiss: () => resolve('closed') },
    });
    rzp.open();
  });
}

/**
 * The webhook, or the server asking Razorpay, marks the order paid. Waits for
 * that for up to a minute, then hands back the latest state.
 */
async function readOrder(workspaceId: string, orderId: string): Promise<Order> {
  const order = await api.get('/api/v1/workspaces/{wid}/orders/{orderId}', {
    params: { wid: workspaceId, orderId },
  });
  if (!order) throw new Error('No order in the reply');
  return order;
}

export async function waitForPaid(workspaceId: string, orderId: string): Promise<Order> {
  const read = () => readOrder(workspaceId, orderId);
  let order = await read();
  for (let i = 0; i < 30 && order.status === 'CREATED'; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    order = await read();
  }
  return order;
}

export function createOrder(
  workspaceId: string,
  eventId: string,
  body: { kind: 'PUBLISH' } | { kind: 'MORE_PLACES'; maxPeople: number },
) {
  return api.post('/api/v1/workspaces/{wid}/events/{id}/orders', body, {
    params: { wid: workspaceId, id: eventId },
  });
}

/** One whole payment: order, checkout, confirmation. A message for each outcome. */
export async function payFor(
  workspaceId: string,
  eventId: string,
  body: Parameters<typeof createOrder>[2],
): Promise<{ done: boolean; message: string }> {
  const result = await createOrder(workspaceId, eventId, body);
  if (!result.order || !result.checkout) return { done: true, message: 'Done: nothing to pay.' };
  const outcome = await openCheckout(result.checkout);
  if (outcome === 'closed') {
    // The person may have paid by UPI on their phone and then closed the window.
    const order = await readOrder(workspaceId, result.order.id);
    if (order.status === 'PAID') return { done: true, message: 'Payment received.' };
    return { done: false, message: 'Payment cancelled. Nothing was charged.' };
  }
  const order = await waitForPaid(workspaceId, result.order.id);
  if (order.status === 'PAID' && order.applied) return { done: true, message: 'Payment received.' };
  if (order.status === 'PAID') {
    return {
      done: false,
      message: 'We received the payment, but the event had changed. We’ll refund it.',
    };
  }
  return {
    done: false,
    message:
      'We’re still waiting for Razorpay to confirm. If you were charged, the event updates within a few minutes.',
  };
}
