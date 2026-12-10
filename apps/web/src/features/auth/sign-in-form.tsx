'use client';

import Link from 'next/link';
import { createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { TextInput } from '@/ui/text-input';
import { FormProblem } from './form-problem';
import { PasswordInput } from './password-input';
import { checkCurrentPassword, checkEmail, checkSignIn } from './rules';
import { useAuthForm } from './use-auth-form';

const api = createApiClient();

export function SignInForm({ returnTo }: { returnTo: string }) {
  const form = useAuthForm({
    initial: { email: '', password: '' },
    order: ['email', 'password'] as const,
    checkField: (name, value) =>
      name === 'email' ? checkEmail(value) : checkCurrentPassword(value),
    checkAll: checkSignIn,
    send: async ({ email, password }) => {
      await api.post('/api/v1/auth/login', { email: email.trim(), password });
      // A full load, so every part of the page sees the new session.
      window.location.assign(returnTo);
    },
    onApiError: (error, { clear, focus }) => {
      if (error.code !== 'WRONG_CREDENTIALS') return undefined;
      clear('password');
      focus('password');
      return { title: error.message, text: 'Check both and try again.' };
    },
  });

  return (
    <form noValidate onSubmit={form.onSubmit}>
      <FormProblem problem={form.problem} />
      <div className="flex flex-col gap-4">
        <Field label="Email" error={form.errors.email}>
          <TextInput {...form.field('email')} type="email" autoComplete="email" inputMode="email" />
        </Field>
        <div className="flex flex-col gap-2">
          <Field label="Password" error={form.errors.password}>
            <PasswordInput {...form.field('password')} autoComplete="current-password" />
          </Field>
          <Link href="/forgot-password" className="self-end text-compact">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" variant="primary" loading={form.submitting} className="w-full">
          Sign in
        </Button>
      </div>
    </form>
  );
}
