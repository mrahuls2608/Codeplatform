import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { serverApi } from '@/features/auth/server-api';
import { AutoRefresh } from '@/features/contests/auto-refresh';
import { LeaderboardTable } from '@/features/contests/leaderboard-table';
import { ApiError } from '@/lib/api-client';
import { Badge } from '@/ui/badge';

export const metadata: Metadata = { title: 'Leaderboard' };

/** Public standings (CON-10): Provisional while running or judging, then Final. */
export default async function LeaderboardPage({
  params,
  searchParams,
}: PageProps<'/contests/[slug]/leaderboard'>) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,120}$/.test(slug)) notFound();
  const from = (await searchParams).from;
  const cursor = typeof from === 'string' && /^\d{1,6}$/.test(from) ? from : undefined;
  const me = await getCurrentUser();
  const api = await serverApi();
  let contest, board;
  try {
    [contest, board] = await Promise.all([
      api.get('/api/v1/contests/{slug}', { params: { slug } }),
      api.get('/api/v1/contests/{slug}/leaderboard', {
        params: { slug },
        query: { cursor },
      }),
    ]);
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) redirect(`/contests/${slug}`);
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const final = board.state === 'FINAL';
  return (
    <div className="flex flex-col gap-4">
      {!final && <AutoRefresh seconds={20} />}
      <Link href={`/contests/${slug}`} className="text-small">
        ← {contest.title}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-title font-semibold">Leaderboard</h1>
        <Badge tone={final ? 'success' : 'warning'}>{final ? 'Final' : 'Provisional'}</Badge>
      </div>
      <p className="text-small text-muted" aria-live="polite">
        {final
          ? `${board.total} ${board.total === 1 ? 'person' : 'people'} ranked.`
          : board.pending > 0
            ? `${board.pending} ${board.pending === 1 ? 'Submit is' : 'Submits are'} still being judged. Updates every 20 seconds.`
            : 'Updates every 20 seconds until the end.'}
      </p>
      {board.total === 0 ? (
        <p className="rounded-panel border border-line bg-surface p-6 text-muted">
          No Submits yet.
        </p>
      ) : (
        <LeaderboardTable board={board} highlight={me?.user.username} />
      )}
      {board.nextCursor && (
        <Link
          href={`/contests/${slug}/leaderboard?from=${board.nextCursor}`}
          className="text-compact"
        >
          Next 100 →
        </Link>
      )}
    </div>
  );
}
