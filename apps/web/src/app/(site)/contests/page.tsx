import type { Metadata } from 'next';
import Link from 'next/link';
import { getCurrentUser } from '@/features/auth/current-user';
import { serverApi } from '@/features/auth/server-api';
import { ContestList } from '@/features/contests/contest-list';

export const metadata: Metadata = { title: 'Contests' };

/** Times show in the person's zone; guests see India time, where most contests run. */
const guestZone = 'Asia/Kolkata';

export default async function ContestsPage({ searchParams }: PageProps<'/contests'>) {
  const ended = (await searchParams).show === 'ended';
  const me = await getCurrentUser();
  const timeZone = me?.user.timeZone ?? guestZone;
  const api = await serverApi();
  const { contests } = ended
    ? await api.get('/api/v1/contests', { query: { phase: 'ENDED' } })
    : await api.get('/api/v1/contests');
  const shown = ended ? contests : contests.filter((c) => c.phase !== 'ENDED');

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold">Contests</h1>
        <p className="max-w-prose text-muted">
          Register, then every question opens at the start for everyone at once.
        </p>
      </div>
      <nav aria-label="Contest lists" className="flex gap-4 text-compact">
        <Link
          href="/contests"
          aria-current={ended ? undefined : 'page'}
          className={ended ? '' : 'font-semibold'}
        >
          Upcoming and live
        </Link>
        <Link
          href="/contests?show=ended"
          aria-current={ended ? 'page' : undefined}
          className={ended ? 'font-semibold' : ''}
        >
          Ended
        </Link>
      </nav>
      <ContestList
        contests={shown}
        timeZone={timeZone}
        empty={ended ? 'No contests have ended yet.' : 'No contests coming up. Check back soon.'}
      />
    </div>
  );
}
