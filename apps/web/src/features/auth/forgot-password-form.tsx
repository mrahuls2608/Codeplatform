'use client';

import { useState } from 'react';
import { createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { TextInput } from '@/ui/text-input';
import { FormProblem } from './form-problem';
import { checkEmail, checkForgot } from './rules';
import { useAuthForm } from './use-auth-form';

const api = createApiClient();

/**
 * Asks for a reset link. The answer is the same whether or not the address
 * has an account (AC-AUTH-5.1), so the page says "if".
 */
export function ForgotPasswordForm() {
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (sentTo) {
    return (
      <div role="status">
        <Notice
          tone="success"
          title="Check your inbox"
          action={
            <Button size="sm" onClick={() => setSentTo(null)}>
              Use a different email
            </Button>
          }
        >
          <p>
            If an account uses <span className="font-medium break-all">{sentTo}</span>, we&apos;ve
            sent it a link to choose a new password. The link works for 1 hour.
          </p>
          <p className="mt-2 text-muted">Nothing there after a few minutes? Check spam.</p>
        </Notice>
      </div>
    );
  }

  return <EmailForm onSent={setSentTo} />;
}

function EmailForm({ onSent }: { onSent: (email: string) => void }) {
  const form = useAuthForm({
    initial: { email: '' },
    order: ['email'] as const,
    checkField: (_name, value) => checkEmail(value),
    checkAll: checkForgot,
    send: async ({ email }) => {
      await api.post('/api/v1/auth/password/forgot', { email: email.trim() });
      onSent(email.trim());
    },
  });

  return (
    <form noValidate onSubmit={form.onSubmit}>
      <FormProblem problem={form.problem} />
      <div className="flex flex-col gap-4">
        <Field label="Email" hint="The address you signed up with." error={form.errors.email}>
          <TextInput {...form.field('email')} type="email" autoComplete="email" inputMode="email" />
        </Field>
        <Button type="submit" variant="primary" loading={form.submitting} className="w-full">
          Send reset link
        </Button>
      </div>
    </form>
  );
}
