'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ResendButton } from '@/features/auth/resend-button';
import { createApiClient } from '@/lib/api-client';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { TextInput } from '@/ui/text-input';
import { useToast } from '@/ui/toast';
import { useSave } from './use-save';

const api = createApiClient();

type Email = { email: string; isPrimary: boolean; verified: boolean };

/** Every address on the account: verify, make main, remove, add (AUTH-4). */
export function EmailsPanel({ emails }: { emails: Email[] }) {
  const router = useRouter();
  const toast = useToast();
  const [adding, setAdding] = useState('');
  const add = useSave<'email'>();
  const row = useSave<'primaryEmail'>();
  const [busy, setBusy] = useState<string | null>(null);

  async function makeMain(email: string) {
    setBusy(email);
    const ok = await row.run(async () => {
      await api.patch('/api/v1/users/me', { primaryEmail: email });
    });
    setBusy(null);
    if (ok) {
      toast({ title: 'Main email changed', description: `Emails now go to ${email}.` });
      router.refresh();
    }
  }

  async function remove(email: string) {
    setBusy(email);
    const ok = await row.run(async () => {
      await api.delete('/api/v1/auth/emails/{email}', undefined, { params: { email } });
    });
    setBusy(null);
    if (ok) {
      toast({ title: 'Email removed', description: email });
      router.refresh();
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const email = adding.trim();
    if (!email) {
      add.setErrors({ email: 'Enter an email address.' });
      return;
    }
    const ok = await add.run(async () => {
      await api.post('/api/v1/auth/emails', { email });
    });
    if (ok) {
      setAdding('');
      toast({ title: 'Check your inbox', description: `We sent a link to ${email}.` });
      router.refresh();
    }
  }

  const rowProblem = row.problem ?? row.errors.primaryEmail;

  return (
    <div className="flex flex-col gap-4">
      {rowProblem && (
        <div role="alert">
          <Notice tone="danger" title={rowProblem} />
        </div>
      )}
      <ul className="flex flex-col divide-y divide-line rounded-panel border border-line">
        {emails.map((e) => (
          <li key={e.email} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-medium break-all">{e.email}</span>
              {e.isPrimary && <Badge tone="info">Main</Badge>}
              {e.verified ? (
                <Badge tone="success">Verified</Badge>
              ) : (
                <Badge tone="warning">Not verified</Badge>
              )}
            </span>
            <span className="flex flex-wrap gap-2">
              {!e.verified && <ResendButton email={e.email} />}
              {e.verified && !e.isPrimary && (
                <Button
                  size="sm"
                  loading={busy === e.email}
                  onClick={() => void makeMain(e.email)}
                  aria-label={`Make ${e.email} your main email`}
                >
                  Make main
                </Button>
              )}
              {!e.isPrimary && (
                <Button
                  size="sm"
                  variant="quiet"
                  onClick={() => void remove(e.email)}
                  aria-label={`Remove ${e.email}`}
                >
                  Remove
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>

      <form noValidate onSubmit={(e) => void submit(e)} className="flex max-w-form flex-col gap-3">
        {add.problem && (
          <div role="alert">
            <Notice tone="danger" title={add.problem} />
          </div>
        )}
        <Field
          label="Add an email"
          hint="For example your college or work address. We send it a link to verify."
          error={add.errors.email}
          optional
        >
          <TextInput
            type="email"
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            autoComplete="email"
          />
        </Field>
        <div>
          <Button type="submit" loading={add.saving}>
            Add email
          </Button>
        </div>
      </form>
    </div>
  );
}
