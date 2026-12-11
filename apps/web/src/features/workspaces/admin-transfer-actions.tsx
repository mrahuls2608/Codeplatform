'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ReasonDialog } from '@/features/admin/reason-dialog';
import { useSave } from '@/features/settings/use-save';
import { createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { Select } from '@/ui/select';
import { TextArea } from '@/ui/text-area';
import { TextInput } from '@/ui/text-input';
import { useToast } from '@/ui/toast';

const api = createApiClient();

/** Approve or reject one transfer (step 4 of ACC-6). The API refuses a missing step. */
export function TransferDecision({ id, account }: { id: string; account: string }) {
  const decide = (approve: boolean) => async (reason: string) => {
    await api.post(
      '/api/v1/admin/transfers/{id}/decision',
      { approve, reason },
      { params: { id } },
    );
    return approve ? `${account} handed over` : 'Transfer rejected';
  };
  return (
    <div className="flex flex-wrap gap-2">
      <ReasonDialog
        label="Approve"
        ariaLabel={`Approve transfer of ${account}`}
        title={`Approve the transfer of ${account}?`}
        description="Ownership, team, events, payments and free events move at once. The old owner loses access."
        confirm="Approve"
        run={decide(true)}
      />
      <ReasonDialog
        label="Reject"
        ariaLabel={`Reject transfer of ${account}`}
        title={`Reject the transfer of ${account}?`}
        description="The owner keeps the account. Both people are told."
        confirm="Reject"
        danger
        run={decide(false)}
      />
    </div>
  );
}

/** For an owner who lost their email: waits 7 days, and the registered email can object. */
export function StartTransferForm({ accounts }: { accounts: { id: string; label: string }[] }) {
  const router = useRouter();
  const toast = useToast();
  const [workspaceId, setWorkspaceId] = useState(accounts[0]?.id ?? '');
  const [toEmail, setToEmail] = useState('');
  const [reason, setReason] = useState('');
  const { errors, problem, saving, run } = useSave<'workspaceId' | 'toEmail' | 'reason'>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    const ok = await run(async () => {
      await api.post('/api/v1/admin/transfers', {
        workspaceId,
        toEmail: toEmail.trim(),
        reason: reason.trim(),
      });
    });
    if (ok) {
      toast({ title: 'Transfer started', description: 'It can be approved in 7 days.' });
      setToEmail('');
      setReason('');
      router.refresh();
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex max-w-form flex-col gap-4">
      {problem && (
        <div role="alert">
          <Notice tone="danger" title={problem} />
        </div>
      )}
      <Field label="Account" error={errors.workspaceId}>
        <Select value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="New owner's email" error={errors.toEmail}>
        <TextInput type="email" value={toEmail} onChange={(e) => setToEmail(e.target.value)} />
      </Field>
      <Field
        label="Reason"
        hint="The proof you were given. Seen in the audit log."
        error={errors.reason}
      >
        <TextArea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <div>
        <Button type="submit" loading={saving}>
          Start transfer
        </Button>
      </div>
    </form>
  );
}
