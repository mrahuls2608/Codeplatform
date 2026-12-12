'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Dialog, DialogClose } from '@/ui/dialog';
import { Notice } from '@/ui/notice';
import { useToast } from '@/ui/toast';

const api = createApiClient();

/** The owner deletes one candidate's data on request (HIRE-7). */
export function DeleteCandidate({
  workspaceId,
  eventId,
  attemptId,
  email,
}: {
  workspaceId: string;
  eventId: string;
  attemptId: string;
  email: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setProblem(null);
    try {
      await api.delete('/api/v1/workspaces/{wid}/events/{id}/candidates/{attemptId}', undefined, {
        params: { wid: workspaceId, id: eventId, attemptId },
      });
      toast({ title: `Deleted ${email}’s data` });
      router.push(`/w/${workspaceId}/events/${eventId}`);
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Delete this candidate’s data?"
      description={`${email}’s answers, code and recordings are deleted for good.`}
      trigger={<Button variant="danger">Delete candidate data</Button>}
      actions={
        <>
          <DialogClose asChild>
            <Button variant="secondary">Keep data</Button>
          </DialogClose>
          <Button variant="danger" loading={busy} onClick={() => void remove()}>
            Delete for good
          </Button>
        </>
      }
    >
      {problem && (
        <Notice tone="danger" title="Couldn’t delete">
          {problem}
        </Notice>
      )}
    </Dialog>
  );
}
