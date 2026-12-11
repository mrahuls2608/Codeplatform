import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { formatWhen } from '@/features/admin/labels';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import { languageLabels } from '@/features/questions/labels';
import { statusText, verdictTones } from '@/features/questions/verdicts';
import { Badge } from '@/ui/badge';

export const metadata: Metadata = { title: 'Submissions' };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Your own Submits, newest first (PRAC-3). Runs stay on the coding screen. */
export default async function SubmissionsPage({ searchParams }: PageProps<'/submissions'>) {
  const me = await getCurrentUser();
  if (!me) redirect(authHref('/signin', '/submissions'));
  const { before } = await searchParams;
  const cursor = typeof before === 'string' && uuid.test(before) ? before : undefined;
  const page = await (
    await serverApi()
  ).get('/api/v1/submissions', {
    query: { mode: 'SUBMIT', before: cursor },
  });
  const named = new Map(page.questions.map((q) => [q.id, q]));

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-title font-semibold">Submissions</h1>
      {page.submissions.length === 0 ? (
        <p className="rounded-panel border border-line bg-surface p-6 text-muted">
          Nothing submitted yet. <Link href="/questions">Pick a question</Link> to start.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-panel border border-line bg-surface">
          <table className="w-full text-compact">
            <caption className="sr-only">Your submissions, newest first</caption>
            <thead className="text-left text-small text-muted">
              <tr className="border-b border-line">
                <th scope="col" className="px-4 py-2 font-medium">
                  Question
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Result
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Language
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Time
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Sent
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {page.submissions.map((s) => {
                const q = named.get(s.questionId);
                return (
                  <tr key={s.id}>
                    <td className="px-4 py-2">
                      {q?.slug ? (
                        <Link href={`/questions/${q.slug}`}>{q.title}</Link>
                      ) : (
                        (q?.title ?? 'A removed question')
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <Badge tone={s.verdict ? verdictTones[s.verdict] : 'neutral'}>
                        {statusText(s)}
                      </Badge>{' '}
                      <span className="text-small text-muted">
                        {s.testsPassed}/{s.testsTotal}
                      </span>
                    </td>
                    <td className="px-4 py-2">{languageLabels[s.language]}</td>
                    <td className="px-4 py-2 tabular-nums">
                      {s.timeMs === null ? '—' : `${s.timeMs} ms`}
                    </td>
                    <td className="px-4 py-2 text-muted">
                      <time dateTime={s.receivedAt}>
                        {formatWhen(s.receivedAt, me.user.timeZone)}
                      </time>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {page.nextCursor && (
        <div>
          <Link href={`/submissions?before=${page.nextCursor}`}>Older submissions</Link>
        </div>
      )}
    </div>
  );
}
