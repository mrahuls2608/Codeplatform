import Link from 'next/link';
import { Check, X } from 'lucide-react';
import { difficultyLabels, difficultyTones } from '@/features/questions/labels';
import { Statement } from '@/features/questions/statement';
import { verdictLabels, verdictTones, type Verdict } from '@/features/questions/verdicts';
import { Badge } from '@/ui/badge';
import { percent, spent, type MockReport } from './labels';
import { NotesForm } from './notes-form';

/** The report after a test: score, time per question, MCQ answers and explanations (MOCK-5). */
export function ReportView({ report }: { report: MockReport }) {
  const p = percent(report.score, report.maxScore);
  const slowest = Math.max(1, ...report.questions.map((q) => q.secondsSpent));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Link href="/mock-tests" className="text-small">
            ← Mock tests
          </Link>
          <h1 className="text-title font-semibold">Test report</h1>
        </div>
        <Link href="/mock-tests" className="font-medium">
          Start another test
        </Link>
      </div>

      <section
        aria-label="Score"
        className="grid items-center gap-6 rounded-panel border border-line bg-surface p-5 sm:grid-cols-[auto_1fr]"
      >
        <div
          role="img"
          aria-label={`${p}% scored`}
          className="relative grid size-32 place-items-center rounded-full"
          style={{
            background: `conic-gradient(var(--accent) ${p * 3.6}deg, var(--sunken) 0deg)`,
          }}
        >
          <span className="grid size-24 place-items-center rounded-full bg-surface text-heading font-semibold tabular-nums">
            {p}%
          </span>
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="Score" value={`${report.score} / ${report.maxScore}`} />
          <Stat label="Time used" value={spent(report.secondsUsed)} />
          <Stat
            label="Correct"
            value={`${report.questions.filter((q) => q.earned === q.points).length} of ${report.questions.length}`}
          />
        </dl>
      </section>

      <section aria-labelledby="by-question" className="flex flex-col gap-3">
        <h2 id="by-question" className="text-heading font-semibold">
          Question by question
        </h2>
        <ol className="flex flex-col gap-3">
          {report.questions.map((q) => {
            const right = q.earned === q.points;
            return (
              <li
                key={q.questionId}
                className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`grid size-6 place-items-center rounded-full text-on-accent ${right ? 'bg-success' : 'bg-danger'}`}
                  >
                    {right ? (
                      <Check size={14} strokeWidth={2.5} />
                    ) : (
                      <X size={14} strokeWidth={2.5} />
                    )}
                  </span>
                  <h3 className="font-semibold">
                    {q.position}.{' '}
                    {q.slug ? <Link href={`/questions/${q.slug}`}>{q.title}</Link> : q.title}
                  </h3>
                  <Badge tone={difficultyTones[q.difficulty]}>
                    {difficultyLabels[q.difficulty]}
                  </Badge>
                  <span className="sr-only">{right ? 'Correct.' : 'Not correct.'}</span>
                  <span className="ml-auto text-compact tabular-nums">
                    {q.earned} / {q.points} points
                  </span>
                </div>
                <div className="grid grid-cols-[7rem_1fr_4rem] items-center gap-3 text-small text-muted">
                  <span>Time on it</span>
                  <span className="h-1.5 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
                    <span
                      className="block h-full rounded-full bg-accent transition-[width] duration-500 ease-out motion-reduce:transition-none"
                      style={{ width: `${(q.secondsSpent / slowest) * 100}%` }}
                    />
                  </span>
                  <span className="text-right tabular-nums">{spent(q.secondsSpent)}</span>
                </div>
                {q.type === 'CODING' && (
                  <p className="flex flex-wrap items-center gap-2 text-compact">
                    {q.verdict ? (
                      <Badge tone={verdictTones[q.verdict as Verdict] ?? 'neutral'}>
                        {verdictLabels[q.verdict as Verdict] ?? q.verdict}
                      </Badge>
                    ) : (
                      <span className="text-muted">Not submitted</span>
                    )}
                    <span className="text-muted">
                      {q.submits ?? 0} {q.submits === 1 ? 'Submit' : 'Submits'} before the end
                    </span>
                  </p>
                )}
                {q.options && (
                  <ul className="flex flex-col gap-1.5" aria-label="Options">
                    {q.options.map((o) => (
                      <li
                        key={o.position}
                        className={`flex items-start gap-2 rounded-control border p-2 text-compact ${
                          o.isCorrect
                            ? 'border-success'
                            : o.chosen
                              ? 'border-danger'
                              : 'border-line'
                        }`}
                      >
                        <span className="w-20 shrink-0 text-small font-medium">
                          {o.isCorrect ? (
                            <span className="text-success">Right</span>
                          ) : o.chosen ? (
                            <span className="text-danger">Your pick</span>
                          ) : null}
                          {o.isCorrect && o.chosen && (
                            <span className="text-success"> · yours</span>
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <Statement text={o.body} />
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {q.explanation && (
                  <details className="rounded-control bg-sunken p-3 text-compact">
                    <summary className="cursor-pointer font-medium">Explanation</summary>
                    <div className="mt-2">
                      <Statement text={q.explanation} />
                    </div>
                  </details>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <NotesForm attemptId={report.id} initial={report.notes} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-small text-muted">{label}</dt>
      <dd className="text-heading font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
