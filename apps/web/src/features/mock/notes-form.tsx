'use client';

import { useState } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { TextArea } from '@/ui/text-area';

const api = createApiClient();

/** Private notes on a finished test, for the next time (MOCK-5). */
export function NotesForm({ attemptId, initial }: { attemptId: string; initial: string }) {
  const [notes, setNotes] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setState('saving');
    setError(null);
    try {
      await api.patch('/api/v1/attempts/{id}/notes', { notes }, { params: { id: attemptId } });
      setSaved(notes);
      setState('saved');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not save your notes. Try again.');
      setState('idle');
    }
  }

  return (
    <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3" aria-labelledby="notes">
      <h2 id="notes" className="text-heading font-semibold">
        Notes
      </h2>
      <Field label="What to work on next" hint="Only you can see these." optional error={error}>
        <TextArea
          rows={4}
          maxLength={5000}
          value={notes}
          onChange={(e) => {
            setNotes(e.target.value);
            setState('idle');
          }}
        />
      </Field>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={state === 'saving' || notes === saved}>
          {state === 'saving' ? 'Saving…' : 'Save notes'}
        </Button>
        <span role="status" className="text-small text-success">
          {state === 'saved' ? 'Saved' : ''}
        </span>
      </div>
    </form>
  );
}
