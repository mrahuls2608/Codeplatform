import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import { money, orderKind, orderStatus } from '@/features/billing/labels';
import { PrintButton } from '@/features/billing/print-button';
import { ApiError } from '@/lib/api-client';
import { Badge } from '@/ui/badge';

export const metadata: Metadata = { title: 'Receipt', robots: { index: false } };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One payment's receipt (BILL-5), ready to print or save as PDF. */
export default async function ReceiptPage({ params }: PageProps<'/w/[id]/payments/[orderId]'>) {
  const { id, orderId } = await params;
  if (!uuid.test(id) || !uuid.test(orderId)) notFound();
  const me = await getCurrentUser();
  if (!me) redirect(authHref('/signin', `/w/${id}/payments/${orderId}`));
  let order;
  try {
    order = await (
      await serverApi()
    ).get('/api/v1/workspaces/{wid}/orders/{orderId}', {
      params: { wid: id, orderId },
    });
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) notFound();
    throw error;
  }
  const when = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: me.user.timeZone,
  });

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <Link href={`/w/${id}#payments`} className="text-small print:hidden">
        ← {order.workspaceName}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-compact text-muted">CodePlatform receipt</p>
          <h1 className="text-title font-semibold">{order.receiptNumber}</h1>
        </div>
        <Badge tone={orderStatus[order.status][1]}>{orderStatus[order.status][0]}</Badge>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2">
        <div>
          <dt className="text-small text-muted">Billed to</dt>
          <dd>{order.workspaceName}</dd>
        </div>
        <div>
          <dt className="text-small text-muted">For</dt>
          <dd>
            {orderKind[order.kind]}: {order.eventTitle}
          </dd>
        </div>
        <div>
          <dt className="text-small text-muted">Paid</dt>
          <dd>{order.paidAt ? when.format(new Date(order.paidAt)) : 'Not paid'}</dd>
        </div>
        <div>
          <dt className="text-small text-muted">Razorpay payment</dt>
          <dd className="font-mono text-small">{order.providerPaymentId ?? '—'}</dd>
        </div>
        {order.refundedAt && (
          <div>
            <dt className="text-small text-muted">Refunded</dt>
            <dd>{when.format(new Date(order.refundedAt))}</dd>
          </div>
        )}
      </dl>
      <table className="w-full">
        <caption className="sr-only">What was paid for</caption>
        <thead>
          <tr className="border-b border-line text-left text-small text-muted">
            <th scope="col" className="py-2">
              Item
            </th>
            <th scope="col" className="py-2 text-right">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {order.lines.map((l) => (
            <tr key={l.label} className="border-b border-line">
              <td className="py-2">{l.label}</td>
              <td className="py-2 text-right tabular-nums">{money(l.amountPaise)}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="py-2">Total</td>
            <td className="py-2 text-right tabular-nums">{money(order.amountPaise)}</td>
          </tr>
        </tbody>
      </table>
      <p className="text-small text-muted">
        Up to {order.maxQuestions} questions and {order.maxPeople} people. Amounts in Indian rupees.
      </p>
      <div className="print:hidden">
        <PrintButton />
      </div>
    </div>
  );
}
