'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { useToast } from '@/ui/toast';

const api = createApiClient();

/** Register, or withdraw before the start (CON-7). */
export function RegistrationButton({
  slug,
  registered,
  canWithdraw,
}: {
  slug: string;
  registered: boolean;
  canWithdraw: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function act(kind: 'register' | 'withdraw') {
    setBusy(true);
    setProblem(null);
    try {
      if (kind === 'register')
        await api.post('/api/v1/contests/{slug}/registration', undefined, { params: { slug } });
      else
        await api.delete('/api/v1/contests/{slug}/registration', undefined, { params: { slug } });
      toast({ title: kind === 'register' ? 'You’re registered' : 'Registration withdrawn' });
      router.refresh();
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {registered ? (
        canWithdraw && (
          <div>
            <Button loading={busy} onClick={() => void act('withdraw')}>
              Withdraw
            </Button>
          </div>
        )
      ) : (
        <div>
          <Button variant="primary" loading={busy} onClick={() => void act('register')}>
            Register
          </Button>
        </div>
      )}
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}
