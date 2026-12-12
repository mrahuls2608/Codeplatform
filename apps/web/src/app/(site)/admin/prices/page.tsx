import type { Metadata } from 'next';
import { requireAdmin } from '@/features/admin/require-admin';
import { serverApi } from '@/features/auth/server-api';
import { PriceForm } from '@/features/billing/price-form';
import { Notice } from '@/ui/notice';

export const metadata: Metadata = { title: 'Prices' };

const titles = { CONTEST: 'Contest accounts', COMPANY: 'Company accounts' } as const;

/** BILL-1: what paid events cost. Each event keeps the prices it was quoted. */
export default async function PricesPage() {
  await requireAdmin();
  const { prices, paymentsOn } = await (await serverApi()).get('/api/v1/admin/prices');

  return (
    <div className="flex flex-col gap-4">
      {!paymentsOn && (
        <Notice tone="warning" title="Payments are off">
          Razorpay keys are not set, so paid events can&apos;t be published yet. Free events still
          work.
        </Notice>
      )}
      <p className="text-muted">
        Each account gets its first events free. A new price applies to events quoted after you save
        it; paid events keep the price they were paid at.
      </p>
      {prices.map((p) => (
        <PriceForm key={p.workspaceType} price={p} title={titles[p.workspaceType]} />
      ))}
    </div>
  );
}
