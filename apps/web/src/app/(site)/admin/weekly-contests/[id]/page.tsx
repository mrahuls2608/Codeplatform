import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAdmin } from '@/features/admin/require-admin';
import { serverApi } from '@/features/auth/server-api';
import { WEEKLY } from '@/features/events/event-api';
import { EventEditor } from '@/features/events/event-editor';
import { eventStatusLabel, eventStatusTone } from '@/features/events/labels';
import { ResultsSection } from '@/features/events/results-section';
import { ApplyRatings } from '@/features/ratings/apply-ratings';
import { PublishQuestions } from '@/features/ratings/publish-questions';
import { ApiError } from '@/lib/api-client';
import { Badge } from '@/ui/badge';

export const metadata: Metadata = { title: 'Weekly contest' };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One weekly contest: the same editor as a club contest, plus Apply ratings. */
export default async function WeeklyContestPage({
  params,
}: PageProps<'/admin/weekly-contests/[id]'>) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const me = await requireAdmin();
  const api = await serverApi();
  let event;
  try {
    event = await api.get('/api/v1/admin/weekly-contests/{id}', { params: { id } });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  // Platform questions in any state, so a contest can use unseen ones.
  const { questions } = await api.get('/api/v1/authoring/questions');
  const now = new Date();
  const started = new Date(event.startsAt) <= now;
  const ended = new Date(event.endsAt) <= now;
  const results =
    event.status === 'PUBLISHED' && started
      ? await api.get('/api/v1/admin/weekly-contests/{id}/results', { params: { id } })
      : null;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <Link href="/admin/weekly-contests" className="text-small">
        ← Weekly contests
      </Link>
      <div className="flex flex-col gap-2">
        <p className="text-compact text-muted">Weekly contest · rated</p>
        <h2 className="text-title font-semibold">{event.title}</h2>
        <div className="flex gap-2">
          <Badge tone={eventStatusTone[event.status]}>{eventStatusLabel[event.status]}</Badge>
          {event.ratingsAppliedAt && <Badge tone="success">Ratings applied</Badge>}
        </div>
      </div>
      <EventEditor
        initial={event}
        initialQuote={null}
        workspaceId={WEEKLY}
        available={questions.filter((q) => q.type === 'CODING')}
        canEdit
        timeZone={me.user.timeZone}
        started={started}
        results={
          results && (
            <>
              <ResultsSection results={results}>
                <ApplyRatings
                  id={id}
                  ended={ended}
                  final={results.state === 'FINAL'}
                  applied={event.ratingsAppliedAt !== null}
                />
              </ResultsSection>
              {ended && (
                <section aria-labelledby="publish-questions" className="flex flex-col gap-3">
                  <h2 id="publish-questions" className="text-heading font-semibold">
                    Questions for everyone
                  </h2>
                  <PublishQuestions id={id} />
                </section>
              )}
            </>
          )
        }
      />
    </div>
  );
}
