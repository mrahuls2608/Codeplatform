'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { TextArea } from '@/ui/text-area';
import { useToast } from '@/ui/toast';

const api = createApiClient();
type Decision = 'APPROVED' | 'REJECTED' | 'CHANGES_REQUESTED';

/** Approve, reject or ask for changes, always with a comment (REQ-2). */
export function DecisionForm({ questionId }: { questionId: string }) {
  const router = useRouter();
  const toast = useToast();
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Decision | null>(null);

  async function decide(decision: Decision) {
    setBusy(decision);
    setError(null);
    try {
      await api.post(
        '/api/v1/review/questions/{id}/decision',
        { decision, comment },
        { params: { id: questionId } },
      );
      toast({
        title:
          decision === 'APPROVED'
            ? 'Approved and published'
            : decision === 'REJECTED'
              ? 'Rejected'
              : 'Sent back for changes',
      });
      router.push('/review');
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? (e.fields.comment ?? e.message) : 'Something went wrong.');
      setBusy(null);
    }
  }

  return (
    <section
      aria-labelledby="decision-title"
      className="flex flex-col gap-4 rounded-panel border border-accent bg-surface p-6"
    >
      <h2 id="decision-title" className="text-heading font-semibold">
        Your decision
      </h2>
      <Field label="Comment" hint="The author sees this. Say what to change, or why." error={error}>
        <TextArea rows={4} value={comment} onChange={(e) => setComment(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          loading={busy === 'APPROVED'}
          disabled={busy !== null}
          onClick={() => void decide('APPROVED')}
        >
          Approve and publish
        </Button>
        <Button
          loading={busy === 'CHANGES_REQUESTED'}
          disabled={busy !== null}
          onClick={() => void decide('CHANGES_REQUESTED')}
        >
          Ask for changes
        </Button>
        <Button
          variant="danger"
          loading={busy === 'REJECTED'}
          disabled={busy !== null}
          onClick={() => void decide('REJECTED')}
        >
          Reject
        </Button>
      </div>
    </section>
  );
}
