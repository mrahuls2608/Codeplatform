'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { TextInput } from '@/ui/text-input';
import { WEEKLY } from './event-api';
import { eventHref } from './labels';
import { fromLocalInput, toLocalInput } from './time';

const api = createApiClient();
const HOUR = 3_600_000;

type Errors = Partial<Record<'title' | 'startsAt' | 'endsAt', string>>;

/**
 * Starts a draft with just a title and its window; everything else is set in
 * the editor it opens. A contest defaults to tomorrow, 2 hours long; a hiring
 * test opens tomorrow for a week.
 */
export function NewEventForm({
  workspaceId,
  hiring,
  timeZone,
  now,
}: {
  workspaceId: string;
  hiring: boolean;
  timeZone: string;
  /** From the server, so the defaults match on both sides. */
  now: string;
}) {
  const router = useRouter();
  const start = new Date(Math.ceil((Date.parse(now) + 24 * HOUR) / HOUR) * HOUR);
  const end = new Date(start.getTime() + (hiring ? 7 * 24 : 2) * HOUR);
  const [title, setTitle] = useState('');
  const [startsAt, setStartsAt] = useState(toLocalInput(start.toISOString(), timeZone));
  const [endsAt, setEndsAt] = useState(toLocalInput(end.toISOString(), timeZone));
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    const s = fromLocalInput(startsAt, timeZone);
    const e = fromLocalInput(endsAt, timeZone);
    const local: Errors = {};
    if (!s) local.startsAt = 'Choose a date and time.';
    if (!e) local.endsAt = 'Choose a date and time.';
    setErrors(local);
    setProblem(null);
    if (!s || !e) return;
    setBusy(true);
    try {
      const body = { title, startsAt: s, endsAt: e };
      const created =
        workspaceId === WEEKLY
          ? await api.post('/api/v1/admin/weekly-contests', body)
          : await api.post('/api/v1/workspaces/{wid}/events', body, {
              params: { wid: workspaceId },
            });
      router.push(eventHref(workspaceId, created.id));
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        if (Object.keys(err.fields).length === 0) setProblem(err.message);
      } else setProblem('Something went wrong. Try again.');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void create(e)} className="flex flex-col gap-4" noValidate>
      <Field label="Title" error={errors.title}>
        <TextInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={hiring ? 'Opens' : 'Starts'} hint={timeZone} error={errors.startsAt}>
          <TextInput
            type="datetime-local"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
          />
        </Field>
        <Field label={hiring ? 'Closes' : 'Ends'} hint={timeZone} error={errors.endsAt}>
          <TextInput
            type="datetime-local"
            value={endsAt}
            onChange={(e) => setEndsAt(e.target.value)}
          />
        </Field>
      </div>
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      <div>
        <Button type="submit" variant="primary" loading={busy}>
          {hiring ? 'Start a hiring test' : 'Start a contest'}
        </Button>
      </div>
    </form>
  );
}
