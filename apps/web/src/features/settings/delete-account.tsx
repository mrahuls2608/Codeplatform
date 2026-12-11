'use client';

import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';
import { PasswordInput } from '@/features/auth/password-input';
import { createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Dialog } from '@/ui/dialog';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { TextInput } from '@/ui/text-input';
import { useSave } from './use-save';

const api = createApiClient();

/**
 * Delete the account (AUTH-6). Asks for the username and, when there is one,
 * the password. Results stay on leaderboards under an anonymous name.
 */
export function DeleteAccount({
  username,
  hasPassword,
}: {
  username: string;
  hasPassword: boolean;
}) {
  const router = useRouter();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const { errors, problem, saving, run, setErrors, setProblem } = useSave<
    'confirmUsername' | 'password'
  >();

  function toggle(next: boolean) {
    setOpen(next);
    if (next) {
      setTyped('');
      setPassword('');
      setErrors({});
      setProblem(null);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const ok = await run(async () => {
      await api.delete('/api/v1/users/me', {
        confirmUsername: typed,
        ...(hasPassword && { password }),
      });
    });
    if (ok) {
      router.replace('/?deleted=1');
      // The top bar and banner are server-rendered; ask for them again, signed out.
      router.refresh();
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={toggle}
      trigger={<Button>Delete account…</Button>}
      title="Delete your account?"
      description="This can't be undone. Your emails, password, code and sign-in links are removed. Contest results stay on leaderboards under an anonymous name."
      actions={
        <>
          <Button onClick={() => setOpen(false)}>Keep account</Button>
          <Button type="submit" form={formId} variant="danger" loading={saving}>
            Delete account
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
        <Field label={`Type ${username} to confirm`} error={errors.confirmUsername}>
          <TextInput
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="none"
          />
        </Field>
        {hasPassword ? (
          <Field label="Password" error={errors.password}>
            <PasswordInput
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
          </Field>
        ) : (
          <p className="text-compact text-muted">
            You sign in with Google or GitHub, so this works within 15 minutes of signing in.
          </p>
        )}
      </form>
    </Dialog>
  );
}
