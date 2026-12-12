import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import { LeaderboardTable } from '@/features/contests/leaderboard-table';
import { EventEditor } from '@/features/events/event-editor';
import { eventStatusLabel, eventStatusTone } from '@/features/events/labels';
import { ApiError } from '@/lib/api-client';
import { Badge } from '@/ui/badge';

export const metadata: Metadata = { title: 'Contest', robots: { index: false } };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One contest or hiring test of an account (CON-1 to CON-4). Other accounts get "not found". */
export default async function EventPage({ params }: PageProps<'/w/[id]/events/[eventId]'>) {
  const { id, eventId } = await params;
  if (!uuid.test(id) || !uuid.test(eventId)) notFound();
  const me = await getCurrentUser();
  if (!me) redirect(authHref('/signin', `/w/${id}/events/${eventId}`));

  const api = await serverApi();
  let workspace, event;
  try {
    [workspace, event] = await Promise.all([
      api.get('/api/v1/workspaces/{id}', { params: { id } }),
      api.get('/api/v1/workspaces/{wid}/events/{id}', { params: { wid: id, id: eventId } }),
    ]);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const canEdit = workspace.role !== 'VIEWER' && workspace.status !== 'CLOSED';
  const [{ questions }, quote] = await Promise.all([
    api.get('/api/v1/authoring/questions', { query: { workspaceId: id } }),
    canEdit && event.status === 'DRAFT'
      ? api.get('/api/v1/workspaces/{wid}/events/{id}/quote', {
          params: { wid: id, id: eventId },
        })
      : Promise.resolve(null),
  ]);

  const started = new Date(event.startsAt) <= new Date();
  const results =
    event.kind !== 'HIRING' && event.status === 'PUBLISHED' && started
      ? await api.get('/api/v1/workspaces/{wid}/events/{id}/results', {
          params: { wid: id, id: eventId },
        })
      : null;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <Link href={`/w/${id}#events`} className="text-small">
        ← {workspace.name}
      </Link>
      <div className="flex flex-col gap-2">
        <p className="text-compact text-muted">
          {event.kind === 'HIRING' ? 'Hiring test' : 'Contest'}
        </p>
        <h1 className="text-title font-semibold">{event.title}</h1>
        <div>
          <Badge tone={eventStatusTone[event.status]}>{eventStatusLabel[event.status]}</Badge>
        </div>
      </div>
      <EventEditor
        initial={event}
        initialQuote={quote}
        workspaceId={id}
        available={questions}
        canEdit={canEdit}
        timeZone={me.user.timeZone}
        started={started}
        results={
          results && (
            <section aria-labelledby="results-title" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="results-title" className="text-heading font-semibold">
                  Results{' '}
                  <span className="text-compact font-normal text-muted">
                    {results.state === 'FINAL' ? 'Final' : 'Provisional'} · {results.total}{' '}
                    {results.total === 1 ? 'person' : 'people'}
                  </span>
                </h2>
                <a
                  href={`/api/v1/workspaces/${id}/events/${eventId}/results.csv`}
                  download
                  className="text-compact font-medium"
                >
                  Download CSV
                </a>
              </div>
              {results.total === 0 ? (
                <p className="text-muted">No Submits yet.</p>
              ) : (
                <LeaderboardTable board={results} />
              )}
            </section>
          )
        }
      />
    </div>
  );
}
