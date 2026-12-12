'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { authHref } from '@/features/auth/return-to';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Notice } from '@/ui/notice';

const api = createApiClient();

/** Joining a company team (HIRE-1). Nothing happens until the button is pressed. */
export function TeamInviteLink({ token, signedIn }: { token: string | null; signedIn: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const here = `/team-invites/accept?token=${token ?? ''}`;

  if (!token) return <Notice tone="warning" title="This link is incomplete" />;
  if (!signedIn)
    return (
      <Notice
        tone="info"
        title="Sign in to join"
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

  async function accept() {
    setBusy(true);
    setProblem(null);
    try {
      const joined = await api.post('/api/v1/member-invites/accept', { token: token! });
      router.push(`/w/${joined.workspaceId}`);
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p>Join the company’s hiring team. You can leave or be removed at any time.</p>
      {problem && (
        <Notice tone="danger" title="Couldn’t join">
          {problem}
        </Notice>
      )}
      <Button variant="primary" loading={busy} onClick={() => void accept()}>
        Join the team
      </Button>
    </div>
  );
}
