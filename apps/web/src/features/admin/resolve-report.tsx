'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Dialog, DialogClose } from '@/ui/dialog';
import { Field } from '@/ui/field';
import { Select } from '@/ui/select';
import { TextArea } from '@/ui/text-area';
import { useToast } from '@/ui/toast';

const api = createApiClient();

const muteChoices = [
  { value: 'none', label: 'Don’t mute', hours: 0 },
  { value: '1h', label: '1 hour', hours: 1 },
  { value: '1d', label: '1 day', hours: 24 },
  { value: '7d', label: '7 days', hours: 24 * 7 },
  { value: '30d', label: '30 days', hours: 24 * 30 },
] as const;

/** CHAT-4: close a report, optionally deleting the message and muting its author. */
export function ResolveReport({
  id,
  author,
  deleted,
}: {
  id: string;
  author: string | null;
  deleted: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [remove, setRemove] = useState(!deleted);
  const [mute, setMute] = useState<(typeof muteChoices)[number]['value']>('none');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError(null);
    if (reason.trim().length < 3) return setError('Give a reason for the audit log.');
    setBusy(true);
    const hours = muteChoices.find((c) => c.value === mute)?.hours ?? 0;
    try {
      await api.post(
        '/api/v1/admin/chat-reports/{id}/resolve',
        {
          deleteMessage: remove && !deleted,
          reason,
          ...(hours > 0 && { muteUntil: new Date(Date.now() + hours * 3600_000).toISOString() }),
        },
        { params: { id } },
      );
      setOpen(false);
      toast({ title: 'Report closed' });
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      trigger={<Button size="sm">Resolve</Button>}
      title="Resolve this report"
      description="Every open report on this message closes together."
      actions={
        <>
          <DialogClose asChild>
            <Button variant="secondary">Cancel</Button>
          </DialogClose>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            Close report
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {!deleted && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={remove} onChange={(e) => setRemove(e.target.checked)} />
            Delete the message
          </label>
        )}
        {author && (
          <Field label={`Mute ${author} in chat`}>
            <Select value={mute} onChange={(e) => setMute(e.target.value as typeof mute)}>
              {muteChoices.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Reason" hint="Saved in the audit log." error={error ?? undefined}>
          <TextArea
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </div>
    </Dialog>
  );
}
