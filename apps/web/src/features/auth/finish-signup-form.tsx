'use client';

import Link from 'next/link';
import { createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { TextInput } from '@/ui/text-input';
import { FormProblem } from './form-problem';
import { checkUsername } from './rules';
import { useAuthForm } from './use-auth-form';

const api = createApiClient();

/** The username step of a first Google or GitHub sign-in (AC-AUTH-2.1). */
export function FinishSignupForm({ suggested }: { suggested: string | null }) {
  const form = useAuthForm({
    initial: { username: suggested ?? '' },
    order: ['username'] as const,
    checkField: (_name, value) => checkUsername(value),
    checkAll: ({ username }) => {
      const problem = checkUsername(username);
      return problem ? { username: problem } : {};
    },
    send: async ({ username }) => {
      const { returnTo } = await api.post('/api/v1/auth/oauth/complete', {
        username: username.trim(),
      });
      // A full load, so every part of the page sees the new session.
      window.location.assign(returnTo);
    },
    onApiError: (error) => {
      if (error.code === 'BAD_TOKEN') {
        return {
          title: error.message,
          text: (
            <>
              <Link href="/signin">Go to sign in</Link> and press the button again.
            </>
          ),
        };
      }
      if (error.code === 'EMAIL_TAKEN') {
        return {
          title: 'An account was made with this email in the meantime',
          text: (
            <>
              <Link href="/signin">Sign in</Link> to that account instead.
            </>
          ),
        };
      }
      return undefined;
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
          />
        </Field>
        <Button type="submit" variant="primary" loading={form.submitting} className="w-full">
          Create account
        </Button>
      </div>
    </form>
  );
}
