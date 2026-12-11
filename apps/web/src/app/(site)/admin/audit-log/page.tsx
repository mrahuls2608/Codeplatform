import type { Metadata } from 'next';
import Link from 'next/link';
import { auditActions, describeAction, formatWhen } from '@/features/admin/labels';
import { requireAdmin } from '@/features/admin/require-admin';
import { serverApi } from '@/features/auth/server-api';
import { Button } from '@/ui/button';

export const metadata: Metadata = { title: 'Audit log' };

const one = (value: string | string[] | undefined) =>
  typeof value === 'string' ? value : undefined;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AuditLogPage({ searchParams }: PageProps<'/admin/audit-log'>) {
  const params = await searchParams;
  const me = await requireAdmin();
  const timeZone = me.user.timeZone;
  const filters = {
    action: auditActions.find((a) => a.value === one(params.action))?.value,
    targetId: one(params.targetId)?.slice(0, 100),
    actorId: [one(params.actorId)].find((id) => id !== undefined && uuid.test(id)),
  };

  const api = await serverApi();
  const { entries, nextCursor } = await api.get('/api/v1/admin/audit-log', {
    query: { ...filters, before: [one(params.before)].find((id) => id && uuid.test(id)) },
  });

  const nextHref = nextCursor
    ? `/admin/audit-log?${new URLSearchParams(
        Object.entries({ ...filters, before: nextCursor }).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      ).toString()}`
    : null;

  return (
    <section aria-labelledby="audit-title" className="flex flex-col gap-4">
      <h2 id="audit-title" className="sr-only">
        Audit log
      </h2>
      <form role="search" action="/admin/audit-log" className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-compact font-medium">
          Action
          <select
            name="action"
            defaultValue={filters.action ?? ''}
            className="h-(--control-height) rounded-control border border-control bg-surface px-3 text-body"
          >
            <option value="">All actions</option>
            {auditActions.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
        {filters.targetId && <input type="hidden" name="targetId" value={filters.targetId} />}
        {filters.actorId && <input type="hidden" name="actorId" value={filters.actorId} />}
        <Button type="submit" variant="primary">
          Filter
        </Button>
        {(filters.targetId ?? filters.actorId) && (
          <Link href="/admin/audit-log" className="self-center text-compact">
            Show everyone
          </Link>
        )}
      </form>

      {entries.length === 0 ? (
        <p className="rounded-panel border border-line bg-surface p-6 text-muted">
          Nothing recorded yet.
        </p>
      ) : (
        <ol className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
          {entries.map((entry) => (
            <li key={entry.id} className="flex flex-col gap-1 px-4 py-3 text-compact">
              <p>
                <span className="font-medium">
                  {entry.actor ? (
                    <Link href={`/admin/audit-log?actorId=${entry.actor.id}`}>
                      {entry.actor.username}
                    </Link>
                  ) : (
                    'Server command line'
                  )}
                </span>{' '}
                · {describeAction(entry, timeZone)}
                {entry.targetType === 'user' && (
                  <>
                    {' '}
                    ·{' '}
                    <Link href={`/admin/audit-log?targetId=${entry.targetId}`}>
                      {entry.targetName ?? 'a deleted person'}
                    </Link>
                  </>
                )}
              </p>
              {entry.reason && <p className="text-muted">“{entry.reason}”</p>}
              <p className="text-small text-muted">
                <time dateTime={entry.createdAt}>{formatWhen(entry.createdAt, timeZone)}</time>
              </p>
            </li>
          ))}
        </ol>
      )}

      {nextHref && (
        <div>
          <Link href={nextHref}>Older entries</Link>
        </div>
      )}
    </section>
  );
}
