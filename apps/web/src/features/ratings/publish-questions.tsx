'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient, type ApiResponse } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Notice } from '@/ui/notice';
import { useToast } from '@/ui/toast';

const api = createApiClient();
type Outcome = ApiResponse<'post', '/api/v1/admin/weekly-contests/{id}/publish-questions'>;

/** RANK-4: after the end, put the contest's questions on the global list. */
export function PublishQuestions({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setProblem(null);
    try {
      const done = await api.post(
        '/api/v1/admin/weekly-contests/{id}/publish-questions',
        undefined,
        { params: { id } },
      );
      setOutcome(done);
      toast({
        title:
          done.published.length === 1
            ? '1 question published'
            : `${done.published.length} questions published`,
      });
      router.refresh();
    } catch (err) {
      setProblem(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted">
        Put this contest’s questions on the global list, so everyone can practise them.
      </p>
      <div>
        <Button variant="secondary" loading={busy} onClick={() => void run()}>
          Publish questions
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      {outcome && outcome.skipped.length > 0 && (
        <Notice tone="info" title="Not published">
          <ul className="list-disc pl-5">
            {outcome.skipped.map((s) => (
              <li key={s.title}>
                {s.title}: {s.reason}
              </li>
            ))}
          </ul>
        </Notice>
      )}
    </div>
  );
}
