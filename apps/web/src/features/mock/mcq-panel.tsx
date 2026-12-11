'use client';

import { useState } from 'react';
import { difficultyLabels, difficultyTones } from '@/features/questions/labels';
import { Statement } from '@/features/questions/statement';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Badge } from '@/ui/badge';
import type { AttemptQuestion } from './labels';

const api = createApiClient();

type Mcq = NonNullable<AttemptQuestion['mcq']>;
type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

/** One MCQ in a test. Each change is saved at once; the right answers are never sent here. */
export function McqPanel({
  attemptId,
  question,
  points,
  chosen,
  onChange,
  onClosed,
}: {
  attemptId: string;
  question: Mcq;
  points: number;
  chosen: number[];
  onChange: (chosen: number[]) => void;
  /** The test ended on the server (time ran out): move to the report. */
  onClosed: () => void;
}) {
  const [state, setState] = useState<SaveState>('idle');
  const [pending, setPending] = useState<number[] | null>(null);

  async function save(next: number[]) {
    onChange(next);
    setPending(next);
    setState('saving');
    try {
      await api.put(
        '/api/v1/attempts/{id}/answers/{questionId}',
        { chosen: next },
        { params: { id: attemptId, questionId: question.id } },
      );
      setState('saved');
      setPending(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ATTEMPT_FINISHED') return onClosed();
      setState('failed');
    }
  }

  const pick = (position: number) =>
    void save(
      question.multiple
        ? chosen.includes(position)
          ? chosen.filter((p) => p !== position)
          : [...chosen, position].sort((a, b) => a - b)
        : [position],
    );

  return (
    <section
      aria-labelledby="mcq-title"
      className="mx-auto flex w-full max-w-prose flex-col gap-5 p-4 md:p-6"
    >
      <div className="flex flex-col gap-2">
        <h1 id="mcq-title" className="text-heading font-semibold">
          {question.title}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={difficultyTones[question.difficulty]}>
            {difficultyLabels[question.difficulty]}
          </Badge>
          <span className="text-small text-muted">
            {points} {points === 1 ? 'point' : 'points'}
          </span>
        </div>
      </div>
      <Statement text={question.statement} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-compact font-medium">
          {question.multiple ? 'Choose all that apply' : 'Choose one'}
        </legend>
        {question.options.map((o) => {
          const on = chosen.includes(o.position);
          return (
            <label
              key={o.position}
              className={`flex cursor-pointer items-start gap-3 rounded-control border p-3 transition-colors ${
                on ? 'border-accent bg-sunken' : 'border-line hover:bg-sunken'
              }`}
            >
              <input
                type={question.multiple ? 'checkbox' : 'radio'}
                name={`mcq-${question.id}`}
                checked={on}
                onChange={() => pick(o.position)}
                className="mt-1 size-4 accent-(--accent)"
              />
              <span className="min-w-0 flex-1">
                <Statement text={o.body} />
              </span>
            </label>
          );
        })}
      </fieldset>
      <div className="flex min-h-6 items-center gap-3 text-small" aria-live="polite">
        {state === 'saving' && <span className="text-muted">Saving…</span>}
        {state === 'saved' && <span className="text-success">Saved</span>}
        {state === 'failed' && (
          <>
            <span className="text-danger">Not saved. Check your connection.</span>
            <button
              type="button"
              className="cursor-pointer font-medium text-accent underline"
              onClick={() => void save(pending ?? chosen)}
            >
              Try again
            </button>
          </>
        )}
        {chosen.length > 0 && state !== 'saving' && (
          <button
            type="button"
            className="ml-auto cursor-pointer text-muted underline"
            onClick={() => void save([])}
          >
            Clear answer
          </button>
        )}
      </div>
    </section>
  );
}
