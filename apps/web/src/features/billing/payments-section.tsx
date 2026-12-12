import Link from 'next/link';
import type { ApiResponse } from '@/lib/api-client';
import { Badge } from '@/ui/badge';
import { money, orderKind, orderStatus } from './labels';

type List = ApiResponse<'get', '/api/v1/workspaces/{wid}/orders'>;

/** BILL-5: what the account paid, with receipts, and its free events. */
export function PaymentsSection({
  list,
  workspaceId,
  timeZone,
  noun,
}: {
  list: List;
  workspaceId: string;
  timeZone: string;
  noun: string;
}) {
  const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone });
  return (
    <div className="flex flex-col gap-3">
      <p>
        {list.freeEventsLeft} free {noun} left. After that each one has a base fee, and anything
        over 3 questions or 30 people costs extra.
      </p>
      {list.orders.length === 0 ? (
        <p className="text-muted">No payments yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-panel border border-line">
          {list.orders.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-3 p-3">
              <div className="flex min-w-0 flex-1 flex-col">
                <Link href={`/w/${workspaceId}/payments/${o.id}`} className="font-medium">
                  {o.eventTitle}
                </Link>
                <span className="text-small text-muted">
                  {orderKind[o.kind]} · {date.format(new Date(o.paidAt ?? o.createdAt))} ·{' '}
                  {o.receiptNumber}
                </span>
              </div>
              <span className="tabular-nums">{money(o.amountPaise)}</span>
              <Badge tone={orderStatus[o.status][1]}>{orderStatus[o.status][0]}</Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
