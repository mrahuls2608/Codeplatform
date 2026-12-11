'use client';

import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Dialog } from '@/ui/dialog';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { TextArea } from '@/ui/text-area';
import { useToast } from '@/ui/toast';

/**
 * A button that opens a dialog asking why, then runs one admin action. Every admin
 * action is saved in the audit log with this reason (ADMIN-5).
 */
export function ReasonDialog({
  label,
  ariaLabel,
  title,
  description,
  confirm,
  danger = false,
  run,
}: {
  label: string;
  ariaLabel?: string;
  title: string;
  description: ReactNode;
  confirm: string;
  danger?: boolean;
  /** Does the action and returns the toast to show. */
  run: (reason: string) => Promise<string>;
}) {
  const router = useRouter();
  const toast = useToast();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (reason.trim().length < 3) {
      setError('Say why, for the audit log.');
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const done = await run(reason.trim());
      setOpen(false);
      toast({ title: done });
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError && e.fields.reason) setError(e.fields.reason);
      else setProblem(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setReason('');
          setError(undefined);
          setProblem(null);
        }
      }}
      trigger={
        <Button size="sm" variant={danger ? 'danger' : 'secondary'} aria-label={ariaLabel}>
          {label}
        </Button>
      }
      title={title}
      description={description}
      actions={
        <>
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            type="submit"
            form={formId}
            variant={danger ? 'danger' : 'primary'}
            loading={busy}
          >
            {confirm}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        {problem && (
          <div role="alert">
            <Notice tone="danger" title={problem} />
          </div>
        )}
        <Field label="Reason" hint="Seen by other admins in the audit log." error={error}>
          <TextArea value={reason} rows={3} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
