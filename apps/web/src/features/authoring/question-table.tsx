import Link from 'next/link';
import { Badge } from '@/ui/badge';
import { statusLabels, statusTones, type AuthoredSummary } from './labels';

/** Questions with their status; each title opens `${base}/${id}`. */
export function QuestionTable({
  questions,
  base,
  showAuthor = false,
  empty,
}: {
  questions: AuthoredSummary[];
  base: string;
  showAuthor?: boolean;
  empty: string;
}) {
  if (questions.length === 0)
    return <p className="rounded-panel border border-line bg-surface p-6 text-muted">{empty}</p>;
  return (
    <div className="overflow-x-auto rounded-panel border border-line bg-surface">
      <table className="w-full text-left text-compact">
        <thead className="border-b border-line text-small text-muted">
          <tr>
            <th scope="col" className="px-4 py-2 font-medium">
              Title
            </th>
            <th scope="col" className="px-4 py-2 font-medium">
              Kind
            </th>
            <th scope="col" className="px-4 py-2 font-medium">
              Status
            </th>
            {showAuthor && (
              <th scope="col" className="px-4 py-2 font-medium">
                Author
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {questions.map((q) => (
            <tr key={q.id} className="border-b border-line last:border-0">
              <th scope="row" className="px-4 py-3 font-medium">
                <Link href={`${base}/${q.id}`}>{q.title}</Link>
              </th>
              <td className="px-4 py-3 text-muted">
                {q.type === 'CODING' ? 'Coding' : 'Multiple choice'}
              </td>
              <td className="px-4 py-3">
                <Badge tone={statusTones[q.status]}>{statusLabels[q.status]}</Badge>
              </td>
              {showAuthor && <td className="px-4 py-3 text-muted">{q.author ?? '—'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
