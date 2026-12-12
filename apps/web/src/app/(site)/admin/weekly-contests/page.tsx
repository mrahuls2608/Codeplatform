import type { Metadata } from 'next';
import { requireAdmin } from '@/features/admin/require-admin';
import { serverApi } from '@/features/auth/server-api';
import { WEEKLY } from '@/features/events/event-api';
import { EventList } from '@/features/events/event-list';
import { NewEventForm } from '@/features/events/new-event-form';

export const metadata: Metadata = { title: 'Weekly contests' };

/** The free, rated contests everyone can enter (RANK-1). */
export default async function WeeklyContestsPage() {
  const me = await requireAdmin();
  const { events } = await (await serverApi()).get('/api/v1/admin/weekly-contests');
  return (
    <div className="flex flex-col gap-6">
      <p className="text-muted">
        Free for everyone, with no size limit. Once a contest ends and its results are final, apply
        ratings to move everyone’s rating.
      </p>
      <EventList
        events={events}
        workspaceId={WEEKLY}
        timeZone={me.user.timeZone}
        empty="No weekly contests yet."
      />
      <section aria-labelledby="new-weekly" className="flex flex-col gap-3">
        <h2 id="new-weekly" className="text-heading font-semibold">
          New weekly contest
        </h2>
        <NewEventForm
          workspaceId={WEEKLY}
          hiring={false}
          timeZone={me.user.timeZone}
          now={new Date().toISOString()}
        />
      </section>
    </div>
  );
}
