'use client';

import { ReasonDialog } from '@/features/admin/reason-dialog';
import { createApiClient } from '@/lib/api-client';
import { money } from './labels';

const api = createApiClient();

export function RefundOrder({
  id,
  amountPaise,
  receipt,
}: {
  id: string;
  amountPaise: number;
  receipt: string;
}) {
  return (
    <ReasonDialog
      label="Refund"
      ariaLabel={`Refund ${receipt}`}
      title={`Refund ${money(amountPaise)}`}
      description="The full amount goes back to the payer through Razorpay. What was bought stays in place."
      confirm="Refund"
      danger
      run={async (reason) => {
        await api.post('/api/v1/admin/orders/{id}/refund', { reason }, { params: { id } });
        return 'Refund started';
      }}
    />
  );
}
