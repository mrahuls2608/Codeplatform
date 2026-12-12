import type { ApiResponse } from '@/lib/api-client';
import { cn } from '@/ui/cn';

export type Leaderboard = ApiResponse<'get', '/api/v1/contests/{slug}/leaderboard'>;
type Row = Leaderboard['items'][number];

/** 3725 → "1:02:05", 125 → "2:05". */
export function clock(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function Cell({ cell }: { cell: Row['questions'][number] | undefined }) {
  if (!cell) return <span className="text-muted">·</span>;
  if (cell.solvedSeconds !== null)
    return (
      <span className="text-success">
        <span aria-hidden>✓ </span>
        {clock(cell.solvedSeconds)}
        {cell.wrongAttempts > 0 && (
          <span className="text-muted"> ({cell.wrongAttempts} wrong)</span>
        )}
      </span>
    );
  if (cell.pending) return <span className="text-muted">Judging…</span>;
  return <span className="text-danger">{cell.wrongAttempts} wrong</span>;
}

/** Standings with one column per question (CON-10). */
export function LeaderboardTable({
  board,
  highlight,
}: {
  board: Pick<Leaderboard, 'scoring' | 'questions' | 'items'> & { me?: Leaderboard['me'] };
  highlight?: string;
}) {
  const penalty = board.scoring === 'PENALTY';
  const row = (r: Row, mine: boolean) => {
    const cells = new Map(r.questions.map((c) => [c.position, c]));
    return (
      <tr
        key={`${mine ? 'me-' : ''}${r.username}`}
        className={cn('border-b border-line last:border-0', mine && 'bg-sunken')}
        aria-current={mine ? 'true' : undefined}
      >
        <td className="px-3 py-2 tabular-nums">{r.rank}</td>
        <th scope="row" className="px-3 py-2 text-left font-medium">
          {r.username}
          {mine && <span className="text-muted"> (you)</span>}
        </th>
        <td className="px-3 py-2 text-right tabular-nums">{penalty ? r.solved : r.points}</td>
        <td className="px-3 py-2 text-right tabular-nums">
          {penalty ? r.penalty : r.lastSolvedSeconds !== null ? clock(r.lastSolvedSeconds) : '—'}
        </td>
        {board.questions.map((q) => (
          <td key={q.position} className="px-3 py-2 text-small whitespace-nowrap">
            <Cell cell={cells.get(q.position)} />
          </td>
        ))}
      </tr>
    );
  };
  return (
    <div className="overflow-x-auto rounded-panel border border-line bg-surface">
      <table className="w-full text-compact">
        <caption className="sr-only">
          Standings, {penalty ? 'by solved, then penalty minutes' : 'by points, then time'}
        </caption>
        <thead className="border-b border-line text-small text-muted">
          <tr>
            <th scope="col" className="px-3 py-2 text-left font-medium">
              Rank
            </th>
            <th scope="col" className="px-3 py-2 text-left font-medium">
              Who
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              {penalty ? 'Solved' : 'Points'}
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              {penalty ? 'Penalty' : 'Time'}
            </th>
            {board.questions.map((q) => (
              <th key={q.position} scope="col" className="px-3 py-2 text-left font-medium">
                <abbr title={q.title}>Q{q.position}</abbr>
                {!penalty && <span className="block font-normal">{q.points}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {board.me &&
            !board.items.some((r) => r.username === board.me!.username) &&
            row(board.me, true)}
          {board.items.map((r) => row(r, r.username === highlight))}
        </tbody>
      </table>
    </div>
  );
}
