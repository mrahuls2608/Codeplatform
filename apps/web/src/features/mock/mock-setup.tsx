'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { topicLabel } from '@/features/questions/labels';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { Select } from '@/ui/select';
import type { MockCheck, MockSettings } from './labels';

const api = createApiClient();
const minuteChoices = [15, 30, 45, 60, 90, 120, 180];
const codingChoices = [0, 1, 2, 3];
const mcqChoices = [0, 1, 2, 3, 5, 10, 15, 20, 25, 30];
const MAX_TOPICS = 5;

type Difficulty = NonNullable<MockSettings['difficulty']>;

/** Choose a mock test, see what's available as you choose, then start (MOCK-1). */
export function MockSetup({ topics }: { topics: string[] }) {
  const router = useRouter();
  const [settings, setSettings] = useState<MockSettings>({
    minutes: 60,
    codingCount: 2,
    mcqCount: 10,
    difficulty: null,
    topics: [],
  });
  const [check, setCheck] = useState<MockCheck | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const empty = settings.codingCount + settings.mcqCount === 0;

  useEffect(() => {
    if (empty) return;
    let live = true;
    const timer = setTimeout(() => {
      api
        .post('/api/v1/mock-tests/check', settings)
        .then((result) => live && setCheck(result))
        .catch(() => live && setCheck(null));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [settings, empty]);

  const change = (next: Partial<MockSettings>) => {
    setProblem(null);
    setSettings((s) => ({ ...s, ...next }));
  };

  const toggleTopic = (topic: string) =>
    change({
      topics: settings.topics.includes(topic)
        ? settings.topics.filter((t) => t !== topic)
        : [...settings.topics, topic],
    });

  const short =
    check &&
    !empty &&
    (check.coding.available < check.coding.wanted || check.mcq.available < check.mcq.wanted);

  async function start(event: React.FormEvent) {
    event.preventDefault();
    if (empty) return setProblem('Choose at least one question.');
    setStarting(true);
    setProblem(null);
    try {
      const attempt = await api.post('/api/v1/mock-tests', settings);
      router.push(`/mock-tests/${attempt.id}`);
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : 'Could not start the test. Try again.');
      setStarting(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void start(e)}
      aria-labelledby="new-test"
      className="flex flex-col gap-5 rounded-panel border border-line bg-surface p-5"
      noValidate
    >
      <h2 id="new-test" className="text-heading font-semibold">
        New mock test
      </h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Length">
          <Select
            value={settings.minutes}
            onChange={(e) => change({ minutes: Number(e.target.value) })}
          >
            {minuteChoices.map((m) => (
              <option key={m} value={m}>
                {m} minutes
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Coding questions">
          <Select
            value={settings.codingCount}
            onChange={(e) => change({ codingCount: Number(e.target.value) })}
          >
            {codingChoices.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="MCQs">
          <Select
            value={settings.mcqCount}
            onChange={(e) => change({ mcqCount: Number(e.target.value) })}
          >
            {mcqChoices.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Difficulty">
          <Select
            value={settings.difficulty ?? ''}
            onChange={(e) =>
              change({ difficulty: e.target.value === '' ? null : (e.target.value as Difficulty) })
            }
          >
            <option value="">Any</option>
            <option value="EASY">Easy</option>
            <option value="MEDIUM">Medium</option>
            <option value="HARD">Hard</option>
          </Select>
        </Field>
      </div>

      {topics.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-compact font-medium">
            Topics <span className="font-normal text-muted">(optional, up to {MAX_TOPICS})</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {topics.map((topic) => {
              const on = settings.topics.includes(topic);
              const full = !on && settings.topics.length >= MAX_TOPICS;
              return (
                <label
                  key={topic}
                  className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-compact transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent has-focus-visible:outline-solid ${
                    on ? 'border-accent bg-accent text-on-accent' : 'border-control hover:bg-sunken'
                  } ${full ? 'cursor-not-allowed opacity-50' : ''}`}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={on}
                    disabled={full}
                    onChange={() => toggleTopic(topic)}
                  />
                  {topicLabel(topic)}
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      <p role="status" aria-live="polite" className="text-compact text-muted">
        {empty
          ? 'Choose at least one question.'
          : check
            ? `${check.coding.available} of ${check.coding.wanted} coding · ${check.mcq.available} of ${check.mcq.wanted} MCQs available.${short ? ' Choose fewer, or widen the difficulty and topics.' : ''}`
            : ' '}
      </p>
      {problem && (
        <p role="alert" className="font-medium text-danger">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={starting || !!short || empty}>
          {starting ? 'Starting…' : 'Start test'}
        </Button>
        <span className="text-small text-muted">
          The clock starts at once. Hints are hidden until you finish.
        </span>
      </div>
    </form>
  );
}
