import Link from 'next/link';
import { formatWhen } from '@/features/admin/labels';
import { Badge } from '@/ui/badge';
import { isRunning, percent, type MockSummary } from './labels';

/** Past tests, newest first, with a bar per test so the trend is easy to see (MOCK-5). */
export function MockHistory({ mocks, timeZone }: { mocks: MockSummary[]; timeZone: string }) {
  const finished = mocks.filter((m) => m.score !== null);
  const trend = finished.slice(0, 12).toReversed();

  if (mocks.length === 0)
    return (
      <p className="rounded-panel border border-line bg-surface p-6 text-muted">
        No tests yet. Your scores will show here after your first test.
      </p>
    );

  return (
    <div className="flex flex-col gap-4">
      {trend.length > 1 && (
        <figure className="flex flex-col gap-2 rounded-panel border border-line bg-surface p-4">
          <figcaption className="text-small text-muted">
            Score of your last {trend.length} tests, oldest first
          </figcaption>
          <ol className="flex h-28 items-end gap-2" aria-label="Scores, oldest first">
            {trend.map((m) => {
              const p = percent(m.score!, m.maxScore);
              return (
                <li key={m.id} className="flex h-full flex-1 flex-col justify-end">
                  <span className="sr-only">
                    {formatWhen(m.startedAt, timeZone)}: {p}%
                  </span>
                  <span
                    aria-hidden="true"
                    title={`${p}%`}
                    className="block min-h-1 origin-bottom animate-[grow-up_600ms_ease-out_both] rounded-t-control bg-accent motion-reduce:animate-none"
                    style={{ height: `${Math.max(p, 2)}%` }}
                  />
                </li>
              );
            })}
          </ol>
        </figure>
      )}
      <div className="overflow-x-auto rounded-panel border border-line bg-surface">
        <table className="w-full text-compact">
          <caption className="sr-only">Your mock tests, newest first</caption>
          <thead className="text-left text-small text-muted">
            <tr className="border-b border-line">
              <th scope="col" className="px-4 py-2 font-medium">
                Started
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                Length
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                Questions
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                Score
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                <span className="sr-only">Open</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {mocks.map((m) => {
              const running = isRunning(m);
              return (
                <tr key={m.id}>
                  <td className="px-4 py-2 whitespace-nowrap">
                    {formatWhen(m.startedAt, timeZone)}
                  </td>
                  <td className="px-4 py-2">{m.minutes} min</td>
                  <td className="px-4 py-2">{m.questionCount}</td>
                  <td className="px-4 py-2 tabular-nums">
                    {running ? (
                      <Badge tone="info">Running</Badge>
                    ) : m.score === null ? (
                      <span className="text-muted">Marking…</span>
                    ) : (
                      `${m.score} / ${m.maxScore} (${percent(m.score, m.maxScore)}%)`
                    )}
                  </td>
                  <td className="px-4 py-2 text-right">
                    {running ? (
                      <Link href={`/mock-tests/${m.id}`}>Resume</Link>
                    ) : (
                      <Link href={`/mock-tests/${m.id}/report`}>Report</Link>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
