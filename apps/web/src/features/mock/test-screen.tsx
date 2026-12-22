'use client';

import { Clock } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Workspace } from '@/features/questions/workspace';
import { createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Dialog } from '@/ui/dialog';
import { clock, isAnswered, questionName, type Attempt, type AttemptQuestion } from './labels';
import { McqPanel } from './mcq-panel';
import { useSecondsLeft } from './use-clock';

const api = createApiClient();
/** Time on screen is reported this often, and whenever the question changes. */
const REPORT_EVERY = 30;

const idOf = (q: AttemptQuestion) => q.coding?.id ?? q.mcq?.id ?? '';

/**
 * A running mock test: one question at a time, a countdown by the server's
 * clock, answers saved as they change, and Finish (MOCK-3, MOCK-4).
 */
export function TestScreen({
  initial,
  userId,
  signInHref,
}: {
  initial: Attempt;
  userId: string;
  signInHref: string;
}) {
  const router = useRouter();
  const [attempt, setAttempt] = useState(initial);
  const [index, setIndex] = useState(0);
  const [submitted, setSubmitted] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const current = attempt.questions[index]!;
  const total = attempt.questions.length;
  const answered = attempt.questions.filter((q) => isAnswered(attempt, q, submitted)).length;
  const hiring = attempt.kind === 'HIRING';
  // Candidates never see a report (HIRE-6).
  const reportHref = hiring ? '/hiring/finished' : `/mock-tests/${attempt.id}/report`;

  // Coding questions already submitted in this test, for the answered marks.
  useEffect(() => {
    api
      .get('/api/v1/submissions', { query: { attemptId: attempt.id, mode: 'SUBMIT' } })
      .then(({ submissions }) => setSubmitted(new Set(submissions.map((s) => s.questionId))))
      .catch(() => undefined);
  }, [attempt.id]);

  // Seconds each question is on screen while the page is visible (AC-MOCK-5.1).
  const seen = useRef(new Map<string, number>());
  // Hiring tests: tab switches and paste lengths, never the pasted text (HIRE-4).
  const signals = useRef<{ questionId: string; kind: 'TAB_HIDDEN' | 'PASTE'; size?: number }[]>([]);
  const flush = useCallback(() => {
    const pending = signals.current.splice(0);
    const ids = new Set([...seen.current.keys(), ...pending.map((p) => p.questionId)]);
    for (const questionId of ids) {
      const seconds = Math.min(seen.current.get(questionId) ?? 0, 300);
      const mine = pending
        .filter((p) => p.questionId === questionId)
        .map(({ kind, size }) => (size === undefined ? { kind } : { kind, size }));
      if (seconds < 1 && mine.length === 0) continue;
      seen.current.set(questionId, 0);
      void api
        .post(
          '/api/v1/attempts/{id}/activity',
          { questionId, seconds, ...(mine.length > 0 && { signals: mine }) },
          { params: { id: attempt.id } },
        )
        .catch(() => undefined);
    }
  }, [attempt.id]);

  const currentId = idOf(current);
  useEffect(() => {
    let ticks = 0;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      seen.current.set(currentId, (seen.current.get(currentId) ?? 0) + 1);
      if (++ticks % REPORT_EVERY === 0) flush();
    }, 1000);
    const hide = () => {
      if (document.visibilityState !== 'hidden') return;
      if (hiring) signals.current.push({ questionId: currentId, kind: 'TAB_HIDDEN' });
      flush();
    };
    const paste = (e: ClipboardEvent) => {
      if (!hiring) return;
      const size = e.clipboardData?.getData('text').length ?? 0;
      signals.current.push({ questionId: currentId, kind: 'PASTE', size });
    };
    document.addEventListener('visibilitychange', hide);
    document.addEventListener('paste', paste, true);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', hide);
      document.removeEventListener('paste', paste, true);
      flush();
    };
  }, [currentId, flush, hiring]);

  const finish = useCallback(async () => {
    setFinishing(true);
    flush();
    try {
      await api.post('/api/v1/attempts/{id}/finish', undefined, { params: { id: attempt.id } });
    } catch {
      // The server marks a test once its time is up, so the report still opens.
    }
    router.replace(reportHref);
  }, [attempt.id, flush, reportHref, router]);

  // Time's up: the server closes the test; show the report.
  const secondsLeft = useSecondsLeft(attempt.deadlineAt, attempt.serverTime, () => void finish());

  const warning =
    secondsLeft <= 60 ? 'One minute left.' : secondsLeft <= 300 ? 'Five minutes left.' : '';

  const setChosen = (questionId: string, chosen: number[]) =>
    setAttempt((a) => ({
      ...a,
      answers: [
        ...a.answers.filter((x) => x.questionId !== questionId),
        { questionId, chosen, secondsSpent: 0 },
      ],
    }));

  return (
    <div className="flex flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-3 py-2">
        <span className="font-semibold">{hiring ? 'Hiring test' : 'Mock test'}</span>
        <nav aria-label="Questions" className="flex flex-1 flex-wrap gap-1">
          {attempt.questions.map((q, i) => {
            const done = isAnswered(attempt, q, submitted);
            return (
              <button
                key={q.position}
                type="button"
                onClick={() => setIndex(i)}
                aria-current={i === index ? 'step' : undefined}
                aria-label={`Question ${q.position}: ${questionName(q)}${done ? ', answered' : ''}`}
                title={questionName(q)}
                className={`relative size-8 cursor-pointer rounded-control border text-small tabular-nums transition-colors ${
                  i === index
                    ? 'border-accent bg-accent text-on-accent'
                    : done
                      ? 'border-success text-success hover:bg-sunken'
                      : 'border-line hover:bg-sunken'
                }`}
              >
                {q.position}
                {done && i !== index && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 -right-1 size-2.5 rounded-full bg-success"
                  />
                )}
              </button>
            );
          })}
        </nav>
        <span
          role="timer"
          aria-label="Time left"
          className={`flex items-center gap-1.5 rounded-control px-2 py-1 font-mono tabular-nums ${
            secondsLeft <= 300
              ? 'animate-pulse bg-danger text-on-accent motion-reduce:animate-none'
              : 'bg-sunken'
          }`}
        >
          <Clock aria-hidden="true" size={16} strokeWidth={1.75} />
          {clock(secondsLeft)}
        </span>
        <span className="sr-only" aria-live="assertive">
          {warning}
        </span>
        <Button
          variant="primary"
          size="sm"
          onClick={() => setConfirming(true)}
          disabled={finishing}
        >
          {finishing ? 'Finishing…' : 'Finish'}
        </Button>
      </header>

      <div key={currentId} className="flex flex-1 animate-[fade-in_160ms_ease-out] flex-col">
        {current.coding ? (
          <Workspace
            question={current.coding}
            userId={userId}
            signInHref={signInHref}
            attemptId={attempt.id}
            onSubmitted={() => setSubmitted((s) => new Set(s).add(currentId))}
          />
        ) : current.mcq ? (
          <McqPanel
            attemptId={attempt.id}
            question={current.mcq}
            points={current.points}
            chosen={attempt.answers.find((a) => a.questionId === current.mcq!.id)?.chosen ?? []}
            onChange={(chosen) => setChosen(current.mcq!.id, chosen)}
            onClosed={() => router.replace(reportHref)}
          />
        ) : null}
      </div>

      <footer className="flex items-center gap-2 border-t border-line bg-surface px-3 py-2">
        <Button size="sm" onClick={() => setIndex(index - 1)} disabled={index === 0}>
          Previous
        </Button>
        <span className="flex-1 text-center text-small text-muted">
          Question {index + 1} of {total} · {answered} answered
        </span>
        <Button size="sm" onClick={() => setIndex(index + 1)} disabled={index === total - 1}>
          Next
        </Button>
      </footer>

      <Dialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Finish the test?"
        description={
          answered < total
            ? `You've answered ${answered} of ${total} questions. You can't change answers after finishing.`
            : "You've answered every question. You can't change answers after finishing."
        }
        actions={
          <>
            <Button onClick={() => setConfirming(false)}>Keep going</Button>
            <Button
              variant="primary"
              onClick={() => {
                setConfirming(false);
                void finish();
              }}
            >
              Finish test
            </Button>
          </>
        }
      />
    </div>
  );
}
