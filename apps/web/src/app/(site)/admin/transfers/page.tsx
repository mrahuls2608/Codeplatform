import type { Metadata } from 'next';
import { formatWhen } from '@/features/admin/labels';
import { requireAdmin } from '@/features/admin/require-admin';
import { serverApi } from '@/features/auth/server-api';
import { SettingsSection } from '@/features/settings/section';
import { StartTransferForm, TransferDecision } from '@/features/workspaces/admin-transfer-actions';
import { typeLabel } from '@/features/workspaces/labels';
import { TransferSteps } from '@/features/workspaces/transfer-panel';

export const metadata: Metadata = { title: 'Transfers' };

/** Ownership transfers waiting for a decision (ACC-6). */
export default async function AdminTransfersPage() {
  const me = await requireAdmin();
  const api = await serverApi();
  const [{ transfers }, { workspaces }] = await Promise.all([
    api.get('/api/v1/admin/transfers'),
    api.get('/api/v1/admin/workspaces', { query: { status: 'ACTIVE' } }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="open-title" className="flex flex-col gap-3">
        <h2 id="open-title" className="text-heading font-semibold">
          Waiting for a decision
        </h2>
        {transfers.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-6 text-muted">
            No transfers are open.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {transfers.map((t) => (
              <li
                key={t.id}
                className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-4"
              >
                <div className="flex flex-col gap-1">
                  <h3 className="font-semibold">{t.workspaceName}</h3>
                  <p className="text-small text-muted">
                    {typeLabel[t.workspaceType]} · from {t.fromUsername} ({t.ownerEmail}) to{' '}
                    {t.toUsername ? `${t.toUsername} (${t.toEmail})` : t.toEmail}
                  </p>
                  <p className="text-small text-muted">
                    Started {formatWhen(t.createdAt, me.user.timeZone)}
                    {t.notBefore &&
                      ` · can complete from ${formatWhen(t.notBefore, me.user.timeZone)}`}
                    {' · expires '}
                    {formatWhen(t.expiresAt, me.user.timeZone)}
                  </p>
                </div>
                <TransferSteps transfer={t} />
                <TransferDecision id={t.id} account={t.workspaceName} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <SettingsSection
        id="start"
        title="Start a transfer for a lost email"
        intro="Only with proof from the organization. It waits 7 days and the registered email is told."
      >
        {workspaces.length === 0 ? (
          <p className="text-compact text-muted">No active accounts.</p>
        ) : (
          <StartTransferForm
            accounts={workspaces.map((w) => ({
              id: w.id,
              label: `${w.name} · ${w.ownerEmail}`,
            }))}
          />
        )}
      </SettingsSection>
    </div>
  );
}
