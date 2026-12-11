'use client';

import { useState, type FormEvent } from 'react';
import { PasswordInput } from '@/features/auth/password-input';
import { createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { useToast } from '@/ui/toast';
import { useSave } from './use-save';

const api = createApiClient();

/** Change the password, or set a first one for Google and GitHub accounts. */
export function PasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [has, setHas] = useState(hasPassword);
  const { errors, setErrors, problem, saving, run } = useSave<'currentPassword' | 'newPassword'>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (has && !current) {
      setErrors({ currentPassword: 'Enter your current password.' });
      return;
    }
    if (!next) {
      setErrors({ newPassword: 'Choose a new password.' });
      return;
    }
    const ok = await run(async () => {
      await api.post('/api/v1/auth/password/change', {
        ...(has && { currentPassword: current }),
        newPassword: next,
      });
    });
    if (ok) {
      setCurrent('');
      setNext('');
      toast({
        title: has ? 'Password changed' : 'Password set',
        description: 'You were signed out on your other devices.',
      });
      setHas(true);
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex max-w-form flex-col gap-4">
      {problem && (
        <div role="alert">
          <Notice tone="danger" title={problem} />
        </div>
      )}
      {has && (
        <Field label="Current password" error={errors.currentPassword}>
          <PasswordInput
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoComplete="current-password"
          />
        </Field>
      )}
      <Field
        label={has ? 'New password' : 'Password'}
        hint="At least 10 characters. A few unrelated words work well."
        error={errors.newPassword}
      >
        <PasswordInput
          value={next}
          onChange={(e) => setNext(e.target.value)}
          autoComplete="new-password"
        />
      </Field>
      <div>
        <Button type="submit" variant="primary" loading={saving}>
          {has ? 'Change password' : 'Set password'}
        </Button>
      </div>
    </form>
  );
}
