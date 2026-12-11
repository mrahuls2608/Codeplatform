'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { authHref } from '@/features/auth/return-to';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Notice } from '@/ui/notice';

const api = createApiClient();

type Kind = 'confirm' | 'accept' | 'object';

const copy: Record<Kind, { intro: string; button: string; danger?: boolean }> = {
  confirm: {
    intro:
      'Confirm that the account may be handed to the new owner. Nothing changes until they accept and we approve it.',
    button: 'Confirm transfer',
  },
  accept: {
    intro: 'Accept ownership of this account. We review every transfer before it completes.',
    button: 'Accept ownership',
  },
  object: {
    intro: "If you didn't agree to this transfer, stop it. The current owner keeps the account.",
    button: 'Stop the transfer',
    danger: true,
  },
};

type State =
  | { step: 'ready' }
  | { step: 'done'; title: string; text: string; href?: string }
  | { step: 'bad'; title: string; text?: string };

/**
 * The page a transfer link opens (ACC-6). Nothing happens until the person
 * presses the button, so email scanners that open links can't use them.
 */
export function TransferLink({
  kind,
  token,
  signedIn,
}: {
  kind: Kind;
  token: string | null;
  signedIn: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState<State>(
    token ? { step: 'ready' } : { step: 'bad', title: 'This link is incomplete' },
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const here = `/transfers/${kind}?token=${token ?? ''}`;

  if (kind === 'accept' && !signedIn && state.step === 'ready') {
    return (
      <Notice
        tone="info"
        title="Sign in to accept"
        action={
          <Link href={authHref('/signin', here)} className="text-compact font-medium">
            Sign in
          </Link>
        }
      >
        Sign in with the email address this invitation was sent to. New here?{' '}
        <Link href={authHref('/signup', here)}>Create an account</Link> with that address.
      </Notice>
    );
  }

  async function run() {
    if (!token) return;
    setBusy(true);
    setProblem(null);
    try {
      if (kind === 'confirm') {
        const { workspaceName } = await api.post('/api/v1/transfers/confirm', { token });
        setState({
          step: 'done',
          title: 'Transfer confirmed',
          text: `We've invited the new owner of ${workspaceName}. They accept next, then we review it.`,
        });
      } else if (kind === 'accept') {
        const t = await api.post('/api/v1/transfers/accept', { token });
        setState({
          step: 'done',
          title: 'Accepted',
          text: `We'll review the transfer of ${t.workspaceName} and email you both when it's done.`,
        });
        router.refresh();
      } else {
        await api.post('/api/v1/transfers/object', { token });
        setState({
          step: 'done',
          title: 'Transfer stopped',
          text: 'The account stays with its current owner.',
        });
      }
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.code === 'BAD_TOKEN' || error.code === 'VALIDATION_FAILED') {
        setState({
          step: 'bad',
          title: 'This link has expired or was already used',
          text: 'Transfer links work once and for 7 days. The owner can start a new transfer.',
        });
      } else {
        setProblem(error.message);
      }
    } finally {
      setBusy(false);
    }
  }

  if (state.step === 'done') {
    return (
      <div role="status">
        <Notice
          tone="success"
          title={state.title}
          action={
            <Link href={state.href ?? '/'} className="text-compact font-medium">
              Continue to CodePlatform
            </Link>
          }
        >
          {state.text}
        </Notice>
      </div>
    );
  }
  if (state.step === 'bad') {
    return (
      <div role="alert">
        <Notice tone="danger" title={state.title}>
          {state.text}
        </Notice>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {problem && (
        <div role="alert">
          <Notice tone="danger" title={problem} />
        </div>
      )}
      <p className="text-body text-muted">{copy[kind].intro}</p>
      <Button
        variant={copy[kind].danger ? 'danger' : 'primary'}
        className="w-full"
        loading={busy}
        onClick={() => void run()}
      >
        {copy[kind].button}
      </Button>
    </div>
  );
}
