import type { Metadata } from 'next';
import Link from 'next/link';
import { getCurrentUser } from '@/features/auth/current-user';
import { serverApi } from '@/features/auth/server-api';
import {
  difficultyLabels,
  difficultyTones,
  topicLabel,
  type Difficulty,
} from '@/features/questions/labels';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { TextInput } from '@/ui/text-input';

export const metadata: Metadata = { title: 'Questions' };

const one = (value: string | string[] | undefined) =>
  typeof value === 'string' ? value : undefined;

const selectClass =
  'h-(--control-height) rounded-control border border-control bg-surface px-3 text-body';

export default async function QuestionsPage({ searchParams }: PageProps<'/questions'>) {
  const params = await searchParams;
  const me = await getCurrentUser();
  const filters = {
    q: one(params.q)?.trim().slice(0, 100) || undefined,
    difficulty: (['EASY', 'MEDIUM', 'HARD'] as const).find((d) => d === one(params.difficulty)),
    topic: one(params.topic)?.match(/^[a-z0-9-]{1,40}$/)?.[0],
    solved: me ? (['yes', 'no'] as const).find((s) => s === one(params.solved)) : undefined,
  };
  const page = Math.min(Math.max(Number(one(params.page)) || 1, 1), 1000);

  const api = await serverApi();
  const [list, { topics }] = await Promise.all([
    api.get('/api/v1/questions', { query: { ...filters, page: String(page) } }),
    api.get('/api/v1/topics'),
  ]);
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  // Filters live in the address, so a filtered list can be shared (AC-PRAC-1.2).
  const href = (target: number) =>
    `/questions?${new URLSearchParams(
      Object.entries({ ...filters, page: String(target) }).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '',
      ),
    ).toString()}`;
  const filtered = Object.values(filters).some(Boolean);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold">Questions</h1>
        <p className="text-muted">
          Write one function in C, C++, Java, Python, JavaScript or TypeScript. Run checks the
          examples; Submit checks every test.
        </p>
      </div>

      {/* A plain GET form: works before scripts load. */}
      <form role="search" action="/questions" className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-60 flex-1 flex-col gap-1 text-compact font-medium">
          Title
          <TextInput name="q" type="search" defaultValue={filters.q ?? ''} autoComplete="off" />
        </label>
        <label className="flex flex-col gap-1 text-compact font-medium">
          Difficulty
          <select name="difficulty" defaultValue={filters.difficulty ?? ''} className={selectClass}>
            <option value="">Any</option>
            {(Object.keys(difficultyLabels) as Difficulty[]).map((d) => (
              <option key={d} value={d}>
                {difficultyLabels[d]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-compact font-medium">
          Topic
          <select name="topic" defaultValue={filters.topic ?? ''} className={selectClass}>
            <option value="">Any topic</option>
            {topics.map((t) => (
              <option key={t.topic} value={t.topic}>
                {topicLabel(t.topic)} ({t.count})
              </option>
            ))}
          </select>
        </label>
        {me && (
          <label className="flex flex-col gap-1 text-compact font-medium">
            Status
            <select name="solved" defaultValue={filters.solved ?? ''} className={selectClass}>
              <option value="">All</option>
              <option value="no">Not solved</option>
              <option value="yes">Solved</option>
            </select>
          </label>
        )}
        <Button type="submit" variant="primary">
          Filter
        </Button>
        {filtered && (
          <Link href="/questions" className="self-center text-compact">
            Clear filters
          </Link>
        )}
      </form>

      <p className="text-compact text-muted" role="status">
        {list.total === 1 ? '1 question' : `${list.total} questions`}
      </p>

      {list.questions.length === 0 ? (
        <p className="rounded-panel border border-line bg-surface p-6 text-muted">
          {filtered ? 'No questions match these filters.' : 'No questions are published yet.'}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-panel border border-line bg-surface">
          <table className="w-full text-left text-compact">
            <thead className="border-b border-line text-small text-muted">
              <tr>
                {me && (
                  <th scope="col" className="w-12 px-4 py-2 font-medium">
                    <span className="sr-only">Solved</span>
                  </th>
                )}
                <th scope="col" className="px-4 py-2 font-medium">
                  Title
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Difficulty
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Topics
                </th>
              </tr>
            </thead>
            <tbody>
              {list.questions.map((q) => (
                <tr key={q.id} className="border-b border-line last:border-0">
                  {me && (
                    <td className="px-4 py-3">
                      {q.solved ? (
                        <span className="text-success" title="Solved">
                          <span aria-hidden="true">✓</span>
                          <span className="sr-only">Solved</span>
                        </span>
                      ) : null}
                    </td>
                  )}
                  <th scope="row" className="px-4 py-3 font-medium">
                    <Link href={`/questions/${q.slug}`}>{q.title}</Link>
                  </th>
                  <td className="px-4 py-3">
                    <Badge tone={difficultyTones[q.difficulty]}>
                      {difficultyLabels[q.difficulty]}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-muted">{q.topics.map(topicLabel).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-4 text-compact">
          {page > 1 && <Link href={href(page - 1)}>Previous</Link>}
          <span className="text-muted">
            Page {page} of {pages}
          </span>
          {page < pages && <Link href={href(page + 1)}>Next</Link>}
        </nav>
      )}
    </div>
  );
}
