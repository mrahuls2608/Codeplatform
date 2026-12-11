'use client';

import { Check, Circle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { createApiClient } from '@/lib/api-client';
import { useSave } from '@/features/settings/use-save';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { TextInput } from '@/ui/text-input';
import { useToast } from '@/ui/toast';
import type { Workspace } from './labels';

const api = createApiClient();

type Transfer = NonNullable<Workspace['transfer']>;

/** The four keys of a transfer (ACC-6), ticked as they turn. */
export function TransferSteps({ transfer }: { transfer: Transfer }) {
  const steps = [
    { done: true, label: `Started for ${transfer.toEmail}` },
    {
      done: transfer.ownerConfirmed || transfer.startedByAdmin,
      label: transfer.startedByAdmin
        ? 'Started by an admin; the registered email can object'
        : 'Registered email confirms',
    },
    { done: transfer.accepted, label: 'New owner accepts' },
    { done: false, label: 'We review and approve' },
  ];
  return (
    <ol className="flex flex-col gap-2" aria-label="Transfer progress">
      {steps.map((s) => (
        <li key={s.label} className="flex items-center gap-2 text-compact">
          {s.done ? (
            <Check aria-hidden="true" size={16} className="text-success" />
          ) : (
            <Circle aria-hidden="true" size={16} className="text-muted" />
          )}
          <span className={s.done ? undefined : 'text-muted'}>
            {s.label}
            <span className="sr-only">{s.done ? ', done' : ', waiting'}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Start or cancel a transfer, for the owner. */
export function TransferPanel({
  workspace,
  hasPassword,
}: {
  workspace: Workspace;
  hasPassword: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [toEmail, setToEmail] = useState('');
  const [password, setPassword] = useState('');
  const { errors, problem, saving, run } = useSave<'toEmail' | 'password'>();
  const transfer = workspace.transfer;

  async function start(event: FormEvent) {
    event.preventDefault();
    const ok = await run(async () => {
      await api.post(
        '/api/v1/workspaces/{id}/transfer',
        { toEmail: toEmail.trim(), ...(hasPassword && { password }) },
        { params: { id: workspace.id } },
      );
    });
    if (ok) {
      toast({ title: 'Transfer started', description: 'Check your registered email to confirm.' });
      setPassword('');
      router.refresh();
    }
  }

  async function cancel() {
    const ok = await run(async () => {
      await api.delete('/api/v1/workspaces/{id}/transfer', undefined, {
        params: { id: workspace.id },
      });
    });
    if (ok) {
      toast({ title: 'Transfer cancelled' });
      router.refresh();
    }
  }

  if (transfer) {
    return (
      <div className="flex flex-col gap-4">
        {problem && (
          <div role="alert">
            <Notice tone="danger" title={problem} />
          </div>
        )}
        <TransferSteps transfer={transfer} />
        <div>
          <Button variant="danger" loading={saving} onClick={() => void cancel()}>
            Cancel transfer
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={(e) => void start(e)} className="flex max-w-form flex-col gap-4">
      {problem && (
        <div role="alert">
          <Notice tone="danger" title={problem} />
        </div>
      )}
      <Field
        label="New owner's email"
        hint={
          workspace.domain
            ? `Must be at ${workspace.domain}. Events, payments, team and free events move with the account.`
            : 'Events, payments, team and free events move with the account.'
        }
        error={errors.toEmail}
      >
        <TextInput
          type="email"
          autoComplete="off"
          value={toEmail}
          onChange={(e) => setToEmail(e.target.value)}
        />
      </Field>
      {hasPassword && (
        <Field label="Your password" error={errors.password}>
          <TextInput
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
      )}
      <div>
        <Button type="submit" loading={saving}>
          Start transfer
        </Button>
      </div>
    </form>
  );
}
