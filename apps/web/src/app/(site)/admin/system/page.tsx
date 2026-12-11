import type { Metadata } from 'next';
import { formatWhen } from '@/features/admin/labels';
import { requireAdmin } from '@/features/admin/require-admin';
import { JudgeSwitch, RejudgeSubmission } from '@/features/admin/system-actions';
import { serverApi } from '@/features/auth/server-api';
import { Badge } from '@/ui/badge';
import { Notice } from '@/ui/notice';

export const metadata: Metadata = { title: 'System' };

/** Alerts, the queue, judges, backups and recent judge errors (ADMIN-4). */
export default async function SystemPage() {
  const me = await requireAdmin();
  const timeZone = me.user.timeZone;
  const system = await (await serverApi()).get('/api/v1/admin/system');
  const stats = [
    { label: 'Waiting', value: system.queue.waiting },
    { label: 'Running', value: system.queue.running },
    {
      label: 'Oldest wait',
      value: system.queue.oldestWaitSeconds === null ? '—' : `${system.queue.oldestWaitSeconds} s`,
    },
    { label: 'Judged in the last hour', value: system.lastHour.judged },
    { label: 'Judge errors in the last hour', value: system.lastHour.judgeErrors },
  ];

  const b = system.backups;
  const backupStats = [
    { label: 'Newest full copy', value: b.fullCopyAt ? formatWhen(b.fullCopyAt, timeZone) : '—' },
    { label: 'Log last sent', value: b.logSentAt ? formatWhen(b.logSentAt, timeZone) : '—' },
    { label: 'Disk used', value: b.diskPercent === null ? '—' : `${b.diskPercent}%` },
  ];

  return (
    <div className="flex flex-col gap-6">
      {system.alerts.length > 0 && (
        <section aria-label="Alerts" className="flex flex-col gap-2">
          {system.alerts.map((a) => (
            <Notice key={a.kind} tone="warning" title="Needs attention">
              {a.message}{' '}
              <span className="text-muted">Since {formatWhen(a.openedAt, timeZone)}.</span>
            </Notice>
          ))}
        </section>
      )}
      <section aria-labelledby="queue-title" className="flex flex-col gap-3">
        <h2 id="queue-title" className="text-heading font-semibold">
          Queue
        </h2>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {stats.map((s) => (
            <div
              key={s.label}
              className="flex flex-col gap-1 rounded-panel border border-line bg-surface p-4"
            >
              <dt className="text-small text-muted">{s.label}</dt>
              <dd className="text-heading font-semibold tabular-nums">{s.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="judges-title" className="flex flex-col gap-3">
        <h2 id="judges-title" className="text-heading font-semibold">
          Judges
        </h2>
        {system.judges.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-6 text-muted">
            No judge has been added yet. See the judge setup guide.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
            {system.judges.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-compact">
                <span className="font-medium">{j.id}</span>
                <Badge tone={!j.enabled ? 'neutral' : j.online ? 'success' : 'warning'}>
                  {!j.enabled ? 'Turned off' : j.online ? 'Online' : 'Not seen'}
                </Badge>
                <span className="text-muted">
                  {j.slots} {j.slots === 1 ? 'slot' : 'slots'}
                  {j.lastSeenAt && ` · last seen ${formatWhen(j.lastSeenAt, timeZone)}`}
                </span>
                <span className="flex-1" />
                <JudgeSwitch id={j.id} enabled={j.enabled} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="backups-title" className="flex flex-col gap-3">
        <h2 id="backups-title" className="text-heading font-semibold">
          Backups
        </h2>
        {b.enabled ? (
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {backupStats.map((s) => (
              <div
                key={s.label}
                className="flex flex-col gap-1 rounded-panel border border-line bg-surface p-4"
              >
                <dt className="text-small text-muted">{s.label}</dt>
                <dd className="font-semibold tabular-nums">{s.value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="rounded-panel border border-line bg-surface p-6 text-muted">
            Backups aren&apos;t turned on for this server. See the backup guide in
            apps/api/deploy/backup.
          </p>
        )}
      </section>

      <section aria-labelledby="errors-title" className="flex flex-col gap-3">
        <h2 id="errors-title" className="text-heading font-semibold">
          Judge errors this week
        </h2>
        {system.recentErrors.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-6 text-muted">
            No judge errors. 🎉
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
            {system.recentErrors.map((e) => (
              <li
                key={e.submissionId}
                className="flex flex-wrap items-center gap-3 px-4 py-3 text-compact"
              >
                <span className="font-medium">{e.questionTitle}</span>
                <span className="text-muted">
                  {e.note ?? 'No note'}
                  {e.judgedAt && ` · ${formatWhen(e.judgedAt, timeZone)}`}
                </span>
                <span className="flex-1" />
                <RejudgeSubmission id={e.submissionId} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
