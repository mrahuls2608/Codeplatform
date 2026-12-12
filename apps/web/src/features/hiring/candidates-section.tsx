import Link from 'next/link';
import type { ApiResponse } from '@/lib/api-client';

type Results = ApiResponse<'get', '/api/v1/workspaces/{wid}/events/{id}/candidates'>;

export function duration(seconds: number | null): string {
  if (seconds === null) return '—';
  const m = Math.floor(seconds / 60);
  return `${m}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The ranked candidate list (HIRE-5), with the deletion date (HIRE-7). */
export function CandidatesSection({
  results,
  base,
  timeZone,
}: {
  results: Results;
  base: string;
  timeZone: string;
}) {
  const finished = results.items.filter((r) => r.state !== 'INVITED');
  const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone });
  return (
    <section aria-labelledby="candidates-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="candidates-title" className="text-heading font-semibold">
          Results
        </h2>
        <a href={`/api/v1${base}/candidates.csv`} download className="text-compact font-medium">
          Download CSV
        </a>
      </div>
      <p className="text-compact text-muted">
        Candidates’ answers and recordings are deleted on{' '}
        {date.format(new Date(results.deleteAfter))}.
      </p>
      {finished.length === 0 ? (
        <p className="text-muted">Nobody has started yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-compact">
            <caption className="sr-only">Candidates, best score first</caption>
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th scope="col" className="p-2">
                  Rank
                </th>
                <th scope="col" className="p-2">
                  Candidate
                </th>
                <th scope="col" className="p-2 text-right">
                  Score
                </th>
                <th scope="col" className="p-2 text-right">
                  Time
                </th>
                <th scope="col" className="p-2 text-right">
                  Tab switches
                </th>
                <th scope="col" className="p-2 text-right">
                  Pastes
                </th>
              </tr>
            </thead>
            <tbody>
              {finished.map((r) => (
                <tr key={r.attemptId ?? r.email} className="border-b border-line">
                  <td className="p-2 tabular-nums">{r.rank ?? '—'}</td>
                  <td className="p-2">
                    {r.attemptId ? (
                      <Link
                        href={`/w${base.slice('/workspaces'.length)}/candidates/${r.attemptId}`}
                      >
                        {r.email}
                      </Link>
                    ) : (
                      r.email
                    )}
                    {r.state === 'IN_PROGRESS' && <span className="text-muted"> · taking it</span>}
                  </td>
                  <td className="p-2 text-right tabular-nums">
                    {r.score ?? '—'} / {results.maxScore}
                  </td>
                  <td className="p-2 text-right tabular-nums">{duration(r.secondsUsed)}</td>
                  <td className="p-2 text-right tabular-nums">{r.tabSwitches}</td>
                  <td className="p-2 text-right tabular-nums">{r.pastes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-small text-muted">
        Tab switches and pastes are signals, not proof. Talk to the candidate before deciding.
      </p>
    </section>
  );
}
