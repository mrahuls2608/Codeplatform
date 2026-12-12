import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import { duration } from '@/features/hiring/candidates-section';
import { DeleteCandidate } from '@/features/hiring/delete-candidate';
import { verdictLabels, verdictTones, type Verdict } from '@/features/questions/verdicts';
import { ApiError } from '@/lib/api-client';
import { Badge } from '@/ui/badge';

export const metadata: Metadata = { title: 'Candidate report', robots: { index: false } };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One candidate's answers and signals, for the company team (HIRE-5, HIRE-6). */
export default async function CandidatePage({
  params,
}: PageProps<'/w/[id]/events/[eventId]/candidates/[attemptId]'>) {
  const { id, eventId, attemptId } = await params;
  if (![id, eventId, attemptId].every((v) => uuid.test(v))) notFound();
  const here = `/w/${id}/events/${eventId}/candidates/${attemptId}`;
  const me = await getCurrentUser();
  if (!me) redirect(authHref('/signin', here));

  const api = await serverApi();
  let workspace, report;
  try {
    [workspace, report] = await Promise.all([
      api.get('/api/v1/workspaces/{id}', { params: { id } }),
      api.get('/api/v1/workspaces/{wid}/events/{id}/candidates/{attemptId}', {
        params: { wid: id, id: eventId, attemptId },
      }),
    ]);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const when = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: me.user.timeZone,
  });
  const tabs = report.signals.filter((s) => s.kind === 'TAB_HIDDEN').length;
  const pastes = report.signals.filter((s) => s.kind === 'PASTE');

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <Link href={`/w/${id}/events/${eventId}`} className="text-small">
        ← Back to the test
      </Link>
      <div className="flex flex-col gap-1">
        <p className="text-compact text-muted">Candidate</p>
        <h1 className="text-title font-semibold">{report.email}</h1>
        <p className="text-compact text-muted">
          {report.username} · started {when.format(new Date(report.startedAt))}
          {report.finishedAt && ` · finished ${when.format(new Date(report.finishedAt))}`}
        </p>
      </div>

      <dl className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-panel border border-line bg-surface p-4">
          <dt className="text-small text-muted">Score</dt>
          <dd className="text-title font-semibold tabular-nums">
            {report.score} / {report.maxScore}
          </dd>
        </div>
        <div className="rounded-panel border border-line bg-surface p-4">
          <dt className="text-small text-muted">Tab switches</dt>
          <dd className="text-title font-semibold tabular-nums">{tabs}</dd>
        </div>
        <div className="rounded-panel border border-line bg-surface p-4">
          <dt className="text-small text-muted">Pastes</dt>
          <dd className="text-title font-semibold tabular-nums">
            {pastes.length}
            {pastes.length > 0 && (
              <span className="text-compact font-normal text-muted">
                {' '}
                · largest {Math.max(...pastes.map((p) => p.size ?? 0))} characters
              </span>
            )}
          </dd>
        </div>
      </dl>
      <p className="text-small text-muted">
        Signals, not proof: a tab switch can be a notification, a paste can be the candidate’s own
        notes.
      </p>

      <ol className="flex flex-col gap-4">
        {report.questions.map((q) => (
          <li
            key={q.position}
            className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-heading font-semibold">
                {q.position}. {q.title}
              </h2>
              <span className="tabular-nums">
                {q.earned} / {q.points} points · {duration(q.secondsSpent)}
              </span>
            </div>
            {q.type === 'CODING' ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-compact">
                  {q.verdict ? (
                    <Badge tone={verdictTones[q.verdict as Verdict] ?? 'neutral'}>
                      {verdictLabels[q.verdict as Verdict] ?? q.verdict}
                    </Badge>
                  ) : (
                    <Badge>Not submitted</Badge>
                  )}
                  {q.language && <span className="text-muted">{q.language}</span>}
                  {q.submits !== null && (
                    <span className="text-muted">
                      {q.submits} {q.submits === 1 ? 'Submit' : 'Submits'}
                    </span>
                  )}
                </div>
                {q.code && (
                  <pre
                    className="max-h-96 overflow-auto rounded-control bg-sunken p-3 font-mono text-small"
                    aria-label={`Last submitted code for question ${q.position}`}
                    tabIndex={0}
                  >
                    <code>{q.code}</code>
                  </pre>
                )}
              </>
            ) : (
              <ul className="flex flex-col gap-1">
                {(q.options ?? []).map((o) => (
                  <li key={o.position} className="flex items-start gap-2">
                    <span className="w-24 shrink-0 text-small text-muted">
                      {o.chosen ? 'Chosen' : ''}
                      {o.chosen && o.isCorrect ? ', correct' : o.isCorrect ? 'Correct' : ''}
                    </span>
                    <span>{o.body}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>

      {workspace.role === 'OWNER' && (
        <section aria-labelledby="delete-title" className="flex flex-col gap-2">
          <h2 id="delete-title" className="text-heading font-semibold">
            Delete on request
          </h2>
          <p className="text-compact text-muted">
            If the candidate asks, delete their data now instead of waiting for the automatic
            deletion.
          </p>
          <div>
            <DeleteCandidate
              workspaceId={id}
              eventId={eventId}
              attemptId={attemptId}
              email={report.email}
            />
          </div>
        </section>
      )}
    </div>
  );
}
