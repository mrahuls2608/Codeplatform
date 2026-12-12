import { LeaderboardTable } from '@/features/contests/leaderboard-table';
import type { ApiResponse } from '@/lib/api-client';

type Results = ApiResponse<'get', '/api/v1/workspaces/{wid}/events/{id}/results'>;

/** Standings for the organizer once a contest has started (CON-11). */
export function ResultsSection({
  results,
  csvHref,
  children,
}: {
  results: Results;
  csvHref?: string;
  /** Extra actions under the heading, such as Apply ratings. */
  children?: React.ReactNode;
}) {
  return (
    <section aria-labelledby="results-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="results-title" className="text-heading font-semibold">
          Results{' '}
          <span className="text-compact font-normal text-muted">
            {results.state === 'FINAL' ? 'Final' : 'Provisional'} · {results.total}{' '}
            {results.total === 1 ? 'person' : 'people'}
          </span>
        </h2>
        {csvHref && (
          <a href={csvHref} download className="text-compact font-medium">
            Download CSV
          </a>
        )}
      </div>
      {children}
      {results.total === 0 ? (
        <p className="text-muted">No Submits yet.</p>
      ) : (
        <LeaderboardTable board={results} />
      )}
    </section>
  );
}
