'use client';

import Link from 'next/link';
import { createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { TextInput } from '@/ui/text-input';
import { FormProblem } from './form-problem';
import { PasswordInput } from './password-input';
import { checkEmail, checkNewPassword, checkSignUp, checkUsername } from './rules';
import { useAuthForm } from './use-auth-form';

const api = createApiClient();

const checks = { username: checkUsername, email: checkEmail, password: checkNewPassword };

export function SignUpForm({ returnTo }: { returnTo: string }) {
  const form = useAuthForm({
    initial: { username: '', email: '', password: '' },
    order: ['username', 'email', 'password'] as const,
    checkField: (name, value) => checks[name](value),
    checkAll: checkSignUp,
    send: async ({ username, email, password }) => {
      await api.post('/api/v1/auth/register', {
        username: username.trim(),
        email: email.trim(),
        password,
      });
      window.location.assign(returnTo);
    },
  });

  return (
    <form noValidate onSubmit={form.onSubmit}>
      <FormProblem problem={form.problem} />
      <div className="flex flex-col gap-4">
        <Field
          label="Username"
          hint="Shown on leaderboards. 3 to 20 letters, digits, - or _."
          error={form.errors.username}
        >
          <TextInput
            {...form.field('username')}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={20}
          />
        </Field>
        <Field label="Email" error={form.errors.email}>
          <TextInput {...form.field('email')} type="email" autoComplete="email" inputMode="email" />
        </Field>
        <Field label="Password" hint="At least 10 characters." error={form.errors.password}>
          <PasswordInput {...form.field('password')} autoComplete="new-password" />
        </Field>
        <Button type="submit" variant="primary" loading={form.submitting} className="w-full">
          Create account
        </Button>
      </div>
      <p className="text-small text-muted">
        By creating an account you agree to the <Link href="/terms">terms</Link> and the{' '}
        <Link href="/privacy">privacy policy</Link>.
      </p>
    </form>
  );
}
