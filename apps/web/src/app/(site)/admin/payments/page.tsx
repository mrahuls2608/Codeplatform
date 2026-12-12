import type { Metadata } from 'next';
import Link from 'next/link';
import { formatWhen } from '@/features/admin/labels';
import { requireAdmin } from '@/features/admin/require-admin';
import { serverApi } from '@/features/auth/server-api';
import { money, orderKind, orderStatus } from '@/features/billing/labels';
import { RefundOrder } from '@/features/billing/refund-order';
import { Badge } from '@/ui/badge';

export const metadata: Metadata = { title: 'Payments' };

const filters = [
  ['', 'All'],
  ['PAID', 'Paid'],
  ['CREATED', 'Waiting'],
  ['REFUNDED', 'Refunded'],
  ['EXPIRED', 'Closed'],
] as const;
type Status = 'CREATED' | 'PAID' | 'EXPIRED' | 'REFUNDED';
const isStatus = (s: unknown): s is Status =>
  s === 'CREATED' || s === 'PAID' || s === 'EXPIRED' || s === 'REFUNDED';

/** BILL-6: every order, newest first, with refunds. */
export default async function PaymentsPage({ searchParams }: PageProps<'/admin/payments'>) {
  const me = await requireAdmin();
  const { status } = await searchParams;
  const current = isStatus(status) ? status : undefined;
  const { orders } = await (
    await serverApi()
  ).get('/api/v1/admin/orders', {
    query: current ? { status: current } : {},
  });

  return (
    <section aria-labelledby="payments-title" className="flex flex-col gap-3">
      <h2 id="payments-title" className="text-heading font-semibold">
        Orders
      </h2>
      <nav aria-label="Filter orders" className="flex flex-wrap gap-2 text-small">
        {filters.map(([value, label]) => (
          <Link
            key={label}
            href={value ? `/admin/payments?status=${value}` : '/admin/payments'}
            aria-current={(current ?? '') === value ? 'page' : undefined}
            className="rounded-control border border-line px-3 py-1 no-underline aria-[current=page]:border-accent aria-[current=page]:font-semibold"
          >
            {label}
          </Link>
        ))}
      </nav>
      {orders.length === 0 ? (
        <p className="rounded-panel border border-line bg-surface p-6 text-muted">No orders.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
          {orders.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-3 p-3">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">
                  {o.workspaceName} · {o.eventTitle}
                </span>
                <span className="text-small text-muted">
                  {orderKind[o.kind]} · {formatWhen(o.paidAt ?? o.createdAt, me.user.timeZone)} ·{' '}
                  {o.receiptNumber}
                  {!o.applied && o.status === 'PAID' && ' · not applied'}
                </span>
              </div>
              <span className="tabular-nums">{money(o.amountPaise)}</span>
              <Badge tone={orderStatus[o.status][1]}>{orderStatus[o.status][0]}</Badge>
              {o.status === 'PAID' && (
                <RefundOrder id={o.id} amountPaise={o.amountPaise} receipt={o.receiptNumber} />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
