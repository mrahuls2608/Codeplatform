'use client';

import Link from 'next/link';
import { createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { FormProblem } from './form-problem';
import { PasswordInput } from './password-input';
import { checkNewPassword, checkReset } from './rules';
import { useAuthForm } from './use-auth-form';

const api = createApiClient();

/** Chooses a new password with the token from a reset link. */
export function ResetPasswordForm({ token }: { token: string }) {
  const form = useAuthForm({
    initial: { password: '' },
    order: ['password'] as const,
    checkField: (_name, value) => checkNewPassword(value),
    checkAll: checkReset,
    send: async ({ password }) => {
      await api.post('/api/v1/auth/password/reset', { token, password });
      // Every session has ended, this one too. A full load, so the top bar
      // shows the signed-out state; a client push keeps the old layout.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- see above
      window.location.assign('/signin?reset=1');
    },
    onApiError: (error) =>
      error.code === 'BAD_TOKEN'
        ? {
            title: error.message,
            text: (
              <>
                Reset links work for 1 hour, once.{' '}
                <Link href="/forgot-password">Get a new link</Link>
              </>
            ),
          }
        : undefined,
  });

  return (
    <form noValidate onSubmit={form.onSubmit}>
      <FormProblem problem={form.problem} />
      <div className="flex flex-col gap-4">
        <Field label="New password" hint="At least 10 characters." error={form.errors.password}>
          <PasswordInput {...form.field('password')} autoComplete="new-password" />
        </Field>
        <Button type="submit" variant="primary" loading={form.submitting} className="w-full">
          Change password
        </Button>
      </div>
    </form>
  );
}
