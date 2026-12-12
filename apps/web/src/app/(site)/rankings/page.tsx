import type { Metadata } from 'next';
import Link from 'next/link';
import { serverApi } from '@/features/auth/server-api';
import { Stars } from '@/features/ratings/stars';

export const metadata: Metadata = { title: 'Rankings' };

/** Everyone with a rating, highest first; ties share a rank (RANK-3). */
export default async function RankingsPage({ searchParams }: PageProps<'/rankings'>) {
  const raw = (await searchParams).page;
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(raw ?? '1'), 10) || 1));
  const board = await (
    await serverApi()
  ).get('/api/v1/rankings', { query: { page: String(page) } });
  const pages = Math.max(1, Math.ceil(board.total / board.pageSize));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold">Rankings</h1>
        <p className="text-muted">
          Ratings come from the weekly contests. Everyone starts at 1200.
        </p>
      </div>
      {board.total === 0 ? (
        <p className="rounded-panel border border-line p-4 text-muted">
          No one is rated yet. Ratings appear after the first weekly contest.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-panel border border-line">
          <table className="w-full text-left text-compact">
            <caption className="sr-only">Rankings, page {board.page}</caption>
            <thead className="bg-sunken text-muted">
              <tr>
                <th scope="col" className="px-3 py-2 text-right">
                  Rank
                </th>
                <th scope="col" className="px-3 py-2">
                  Person
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Rating
                </th>
                <th scope="col" className="px-3 py-2">
                  Stars
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Contests
                </th>
              </tr>
            </thead>
            <tbody>
              {board.items.map((r) => (
                <tr key={r.username} className="border-t border-line">
                  <td className="px-3 py-2 text-right tabular-nums">{r.rank}</td>
                  <td className="px-3 py-2">
                    <Link href={`/users/${encodeURIComponent(r.username)}`}>{r.username}</Link>
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{r.rating}</td>
                  <td className="px-3 py-2">
                    <Stars count={r.stars} />
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.contests}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-4 text-compact">
          {page > 1 && <Link href={`/rankings?page=${page - 1}`}>← Previous</Link>}
          <span className="text-muted">
            Page {page} of {pages}
          </span>
          {page < pages && <Link href={`/rankings?page=${page + 1}`}>Next →</Link>}
        </nav>
      )}
    </div>
  );
}
