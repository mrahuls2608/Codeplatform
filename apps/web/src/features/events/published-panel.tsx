'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Dialog } from '@/ui/dialog';
import { Field } from '@/ui/field';
import { TextInput } from '@/ui/text-input';
import { useToast } from '@/ui/toast';
import { kindNoun, type ManagedEvent } from './labels';
import { fromLocalInput, toLocalInput } from './time';

const api = createApiClient();

/**
 * After publishing: move the end later (CON-5) and cancel before the start
 * (CON-6). The free event comes back when a free one is cancelled.
 */
export function PublishedPanel({
  event,
  workspaceId,
  timeZone,
  started,
  onChanged,
}: {
  event: ManagedEvent;
  workspaceId: string;
  timeZone: string;
  started: boolean;
  onChanged: (e: ManagedEvent) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [endsAt, setEndsAt] = useState(toLocalInput(event.endsAt, timeZone));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const noun = kindNoun(event.kind);
  const params = { wid: workspaceId, id: event.id };

  async function extend(e: React.FormEvent) {
    e.preventDefault();
    const iso = fromLocalInput(endsAt, timeZone);
    if (!iso) return setError('Choose a date and time.');
    setBusy(true);
    setError(null);
    try {
      onChanged(
        await api.post('/api/v1/workspaces/{wid}/events/{id}/extend', { endsAt: iso }, { params }),
      );
      toast({ title: 'End time moved' });
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? (err.fields.endsAt ?? err.message) : 'Something went wrong.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    try {
      onChanged(
        await api.post('/api/v1/workspaces/{wid}/events/{id}/cancel', undefined, { params }),
      );
      setConfirming(false);
      toast({ title: `${noun[0]!.toUpperCase()}${noun.slice(1)} cancelled` });
      router.refresh();
    } catch (err) {
      setConfirming(false);
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={(e) => void extend(e)} className="flex flex-wrap items-end gap-3" noValidate>
        <div className="min-w-60">
          <Field label="New end" hint={`Later only · ${timeZone}`} error={error}>
            <TextInput
              type="datetime-local"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
            />
          </Field>
        </div>
        <Button type="submit" loading={busy && !confirming}>
          Move the end
        </Button>
      </form>
      {!started && (
        <div className="flex flex-col gap-2">
          <p className="text-small text-muted">
            Cancelling releases every registration
            {event.usedFreeEvent ? ` and gives back the free ${noun}` : ''}. It can’t be undone.
          </p>
          <div>
            <Button variant="danger" onClick={() => setConfirming(true)}>
              Cancel {noun}
            </Button>
          </div>
        </div>
      )}
      <Dialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Cancel this ${noun}?`}
        description={`${event.registered} registered ${event.registered === 1 ? 'person loses their' : 'people lose their'} place.`}
        actions={
          <>
            <Button onClick={() => setConfirming(false)}>Keep it</Button>
            <Button variant="danger" loading={busy} onClick={() => void cancel()}>
              Cancel {noun}
            </Button>
          </>
        }
      />
    </div>
  );
}
