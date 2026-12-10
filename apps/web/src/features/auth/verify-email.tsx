'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Notice } from '@/ui/notice';
import { FormProblem } from './form-problem';
import { ResendButton } from './resend-button';
import { authHref } from './return-to';
import { waitMessage } from './rules';
import type { FormProblem as Problem } from './use-auth-form';

const api = createApiClient();

type Props = {
  token: string | null;
  /** Null when signed out; otherwise the email still waiting, if any. */
  account: { unverifiedEmail: string | null } | null;
};

type State = { step: 'ready' } | { step: 'done'; email: string } | { step: 'bad'; title: string };

/**
 * The page a verification link opens. Nothing happens until the person
 * presses the button, so email scanners that open links can't use them up.
 */
export function VerifyEmail({ token, account }: Props) {
  const router = useRouter();
  const [state, setState] = useState<State>(
    token ? { step: 'ready' } : { step: 'bad', title: 'This link is incomplete' },
  );
  const [problem, setProblem] = useState<Problem | null>(null);
  const [sending, setSending] = useState(false);

  async function verify() {
    if (!token) return;
    setSending(true);
    setProblem(null);
    try {
      const { email } = await api.post('/api/v1/auth/emails/verify', { token });
      setState({ step: 'done', email });
      // Drops the "verify your email" banner from the rest of the site.
      router.refresh();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.code === 'BAD_TOKEN' || error.code === 'VALIDATION_FAILED') {
        setState({ step: 'bad', title: 'This link has expired or was already used' });
      } else if (error.code === 'TOO_MANY_REQUESTS') {
        setProblem({ title: 'Too many attempts', text: waitMessage(error.retryAfterSeconds) });
      } else {
        setProblem({ title: error.message });
      }
    } finally {
      setSending(false);
    }
  }

  if (state.step === 'done') {
    return (
      <div role="status">
        <Notice
          tone="success"
          title="Email verified"
          action={
            <Link href="/" className="text-compact font-medium">
              Continue to CodePlatform
            </Link>
          }
        >
          <span className="break-all">{state.email}</span> is verified. Thanks!
        </Notice>
      </div>
    );
  }

  if (state.step === 'bad') {
    return (
      <div role="alert">
        <Notice tone="danger" title={state.title} action={<NewLinkAction account={account} />}>
          {newLinkText(account)}
        </Notice>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <FormProblem problem={problem} />
      <p className="mb-4 text-body text-muted">
        Press the button to confirm this address belongs to you.
      </p>
      <Button variant="primary" className="w-full" loading={sending} onClick={() => void verify()}>
        Verify email
      </Button>
    </div>
  );
}

function newLinkText(account: Props['account']): string {
  if (!account) return 'Sign in to get a new link.';
  if (!account.unverifiedEmail) return 'Your email is already verified, so there is nothing to do.';
  return `Get a new link sent to ${account.unverifiedEmail}. It works for 24 hours.`;
}

function NewLinkAction({ account }: { account: Props['account'] }) {
  if (!account) {
    return (
      <Link href={authHref('/signin', '/verify-email')} className="text-compact font-medium">
        Sign in
      </Link>
    );
  }
  if (!account.unverifiedEmail) {
    return (
      <Link href="/" className="text-compact font-medium">
        Continue to CodePlatform
      </Link>
    );
  }
  return <ResendButton email={account.unverifiedEmail} />;
}
