import type { Metadata } from 'next';
import { formatWhen } from '@/features/admin/labels';
import { requireAdmin } from '@/features/admin/require-admin';
import { serverApi } from '@/features/auth/server-api';
import { WorkspaceAdminActions } from '@/features/workspaces/admin-actions';
import { statusLabel, statusTone, typeLabel } from '@/features/workspaces/labels';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';

export const metadata: Metadata = { title: 'Accounts' };

const statuses = ['PENDING', 'ACTIVE', 'SUSPENDED', 'CLOSED'] as const;

/** Contest and company accounts; clubs with personal emails wait here for approval (AC-ACC-1.3). */
export default async function AdminWorkspacesPage({
  searchParams,
}: PageProps<'/admin/workspaces'>) {
  const me = await requireAdmin();
  const asked = (await searchParams).status;
  const status = statuses.find((s) => s === asked);
  const { workspaces } = await (
    await serverApi()
  ).get('/api/v1/admin/workspaces', {
    query: { status },
  });

  return (
    <section aria-labelledby="accounts-title" className="flex flex-col gap-4">
      <h2 id="accounts-title" className="sr-only">
        Accounts
      </h2>
      <form action="/admin/workspaces" className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-compact font-medium">
          Status
          <select
            name="status"
            defaultValue={status ?? ''}
            className="h-(--control-height) rounded-control border border-control bg-surface px-3 text-body"
          >
            <option value="">Any status</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {statusLabel[s]}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="primary">
          Show
        </Button>
      </form>

      {workspaces.length === 0 ? (
        <p className="rounded-panel border border-line bg-surface p-6 text-muted">
          No accounts here.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {workspaces.map((w) => (
            <li
              key={w.id}
              className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <h3 className="font-semibold">{w.name}</h3>
                  <p className="text-small text-muted">
                    {typeLabel[w.type]} · {w.ownerUsername} · {w.ownerEmail}
                    {w.website && (
                      <>
                        {' · '}
                        <a href={w.website} rel="noopener noreferrer nofollow" target="_blank">
                          {w.website}
                        </a>
                      </>
                    )}
                  </p>
                  <p className="text-small text-muted">
                    Registered {formatWhen(w.createdAt, me.user.timeZone)} · {w.freeEventsLeft} free
                    left
                    {w.domainException && ' · shares its domain'}
                  </p>
                </div>
                <Badge tone={statusTone[w.status]}>{statusLabel[w.status]}</Badge>
              </div>
              <WorkspaceAdminActions
                id={w.id}
                name={w.name}
                status={w.status}
                domainException={w.domainException}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
