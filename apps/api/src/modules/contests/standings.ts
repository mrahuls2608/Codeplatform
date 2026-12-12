import type { Verdict } from '../../db/schema/index.js';

/** One Submit as scoring sees it (docs/prd.md, section 6.2). */
export type ScoredSubmit = {
  userId: string;
  position: number;
  receivedAt: Date;
  /** Null while it waits for a verdict. */
  verdict: Verdict | null;
};

export type Cell = {
  position: number;
  /** Seconds from the start to the first accepted Submit; null when unsolved. */
  solvedSeconds: number | null;
  /** Counted Submits before the accepted one (or all of them if unsolved). */
  wrongAttempts: number;
  pending: boolean;
};

export type Standing = {
  rank: number;
  userId: string;
  solved: number;
  points: number | null;
  penalty: number | null;
  lastSolvedSeconds: number | null;
  questions: Cell[];
};

/**
 * Compile errors and judge errors don't count as wrong attempts: neither ran
 * the person's answer against the tests.
 */
const ignored = new Set<Verdict>(['COMPILE_ERROR', 'JUDGE_ERROR']);
export const PENALTY_PER_WRONG = 20;

/**
 * Standings for both formats (section 6.2). Only the first accepted Submit on
 * a question counts; later ones are ignored. Exact ties share a rank and the
 * next rank is skipped (1, 1, 3).
 */
export function standings(input: {
  scoring: 'POINTS' | 'PENALTY';
  startsAt: Date;
  points: Map<number, number>;
  submits: ScoredSubmit[];
}): { items: Standing[]; pending: number } {
  const byUser = new Map<string, Map<number, Cell>>();
  let pending = 0;
  const sorted = [...input.submits].sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
  for (const s of sorted) {
    let cells = byUser.get(s.userId);
    if (!cells) byUser.set(s.userId, (cells = new Map<number, Cell>()));
    let cell = cells.get(s.position);
    if (!cell) {
      cell = { position: s.position, solvedSeconds: null, wrongAttempts: 0, pending: false };
      cells.set(s.position, cell);
    }
    if (cell.solvedSeconds !== null) continue;
    if (s.verdict === null) {
      // Until it's judged, it may decide the question, so later Submits wait too.
      cell.pending = true;
      pending += 1;
      continue;
    }
    if (cell.pending) {
      pending += 1;
      continue;
    }
    if (s.verdict === 'ACCEPTED') {
      cell.solvedSeconds = Math.max(
        0,
        Math.floor((s.receivedAt.getTime() - input.startsAt.getTime()) / 1000),
      );
    } else if (!ignored.has(s.verdict)) {
      cell.wrongAttempts += 1;
    }
  }

  const rows = [...byUser].map(([userId, cells]) => {
    const list = [...cells.values()].sort((a, b) => a.position - b.position);
    const solvedCells = list.filter((c) => c.solvedSeconds !== null);
    const solved = solvedCells.length;
    const points = solvedCells.reduce((sum, c) => sum + (input.points.get(c.position) ?? 0), 0);
    const lastSolvedSeconds =
      solved === 0 ? null : Math.max(...solvedCells.map((c) => c.solvedSeconds!));
    const penalty = solvedCells.reduce(
      (sum, c) => sum + Math.floor(c.solvedSeconds! / 60) + PENALTY_PER_WRONG * c.wrongAttempts,
      0,
    );
    return { userId, solved, points, penalty, lastSolvedSeconds, questions: list };
  });

  const key = (r: (typeof rows)[number]) =>
    input.scoring === 'POINTS'
      ? [-r.points, r.lastSolvedSeconds ?? Number.MAX_SAFE_INTEGER]
      : [-r.solved, r.penalty];
  const compare = (a: (typeof rows)[number], b: (typeof rows)[number]) => {
    const [a1, a2] = key(a);
    const [b1, b2] = key(b);
    return a1! - b1! || a2! - b2!;
  };
  rows.sort((a, b) => compare(a, b) || a.userId.localeCompare(b.userId));

  const items: Standing[] = [];
  rows.forEach((r, i) => {
    const previous = items[i - 1];
    const rank = previous && compare(rows[i - 1]!, r) === 0 ? previous.rank : i + 1;
    items.push({
      rank,
      userId: r.userId,
      solved: r.solved,
      points: input.scoring === 'POINTS' ? r.points : null,
      penalty: input.scoring === 'PENALTY' ? r.penalty : null,
      lastSolvedSeconds: input.scoring === 'POINTS' ? r.lastSolvedSeconds : null,
      questions: r.questions,
    });
  });
  return { items, pending };
}
