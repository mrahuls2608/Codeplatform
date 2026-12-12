import type { Metadata } from 'next';
import Link from 'next/link';
import { formatWhen } from '@/features/admin/labels';
import { requireAdmin } from '@/features/admin/require-admin';
import { ResolveReport } from '@/features/admin/resolve-report';
import { serverApi } from '@/features/auth/server-api';
import { Badge } from '@/ui/badge';

export const metadata: Metadata = { title: 'Chat reports' };

function roomHref(room: string) {
  return room.startsWith('question-')
    ? `/questions/${room.slice('question-'.length)}`
    : `/contests/${room.slice('contest-'.length)}`;
}

/** Open chat reports, one row per message (CHAT-4). */
export default async function ChatReportsPage() {
  const me = await requireAdmin();
  const { reports } = await (await serverApi()).get('/api/v1/admin/chat-reports');

  return (
    <section aria-labelledby="reports-title" className="flex flex-col gap-3">
      <h2 id="reports-title" className="text-heading font-semibold">
        Open reports
      </h2>
      {reports.length === 0 ? (
        <p className="rounded-panel border border-line bg-surface p-6 text-muted">
          No reports are open.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {reports.map((r) => (
            <li
              key={r.id}
              className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-4"
            >
              <div className="flex flex-wrap items-baseline gap-2 text-small">
                <Link href={roomHref(r.room)} className="font-medium">
                  {r.roomTitle}
                </Link>
                <span className="text-muted">
                  · {r.reports} {r.reports === 1 ? 'report' : 'reports'}
                </span>
                {r.message.deleted && <Badge tone="neutral">Already deleted</Badge>}
              </div>
              <blockquote className="border-l-4 border-line pl-3">
                <p className="text-small text-muted">
                  {r.message.author ?? 'Deleted account'} ·{' '}
                  {formatWhen(r.message.createdAt, me.user.timeZone)}
                </p>
                <p className="break-words whitespace-pre-wrap">{r.message.body}</p>
              </blockquote>
              <p className="text-small">
                <span className="text-muted">Reported by {r.reporter ?? 'a deleted account'}:</span>{' '}
                {r.reason}
              </p>
              <div>
                <ResolveReport id={r.id} author={r.message.author} deleted={r.message.deleted} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
