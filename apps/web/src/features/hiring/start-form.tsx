'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';

const api = createApiClient();

/** Agree, then start: the questions are sent only after consent (AC-HIRE-4.1). */
export function StartForm({ token, minutes }: { token: string; minutes: number }) {
  const router = useRouter();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function start(event: React.FormEvent) {
    event.preventDefault();
    if (!agreed) return setProblem('Agree to the notice to start.');
    setBusy(true);
    setProblem(null);
    try {
      const { attemptId } = await api.post(
        '/api/v1/hiring-invites/{token}/start',
        { consent: true },
        { params: { token } },
      );
      router.push(`/hiring/attempts/${attemptId}`);
    } catch (err) {
      setProblem(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void start(e)} noValidate className="flex flex-col gap-3">
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-1"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          aria-describedby="notice"
        />
        <span>I’ve read what is recorded and agree.</span>
      </label>
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      <div>
        <Button type="submit" variant="primary" loading={busy}>
          Start the test ({minutes} minutes)
        </Button>
      </div>
    </form>
  );
}
