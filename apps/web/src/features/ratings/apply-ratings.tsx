'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Dialog } from '@/ui/dialog';
import { useToast } from '@/ui/toast';

const api = createApiClient();

/** RANK-2: once, after the end, with final results. */
export function ApplyRatings({
  id,
  ended,
  final,
  applied,
}: {
  id: string;
  ended: boolean;
  final: boolean;
  applied: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (applied)
    return <p className="text-compact text-muted">Ratings are applied for this contest.</p>;
  if (!ended || !final)
    return (
      <p className="text-compact text-muted">
        Ratings can be applied once the contest has ended and every Submit is judged.
      </p>
    );

  async function apply() {
    setBusy(true);
    setProblem(null);
    try {
      const done = await api.post('/api/v1/admin/weekly-contests/{id}/apply-ratings', undefined, {
        params: { id },
      });
      setOpen(false);
      toast({ title: `Ratings applied for ${done.participants} people` });
      router.refresh();
    } catch (err) {
      setOpen(false);
      setProblem(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button onClick={() => setOpen(true)}>Apply ratings</Button>
      </div>
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Apply ratings?"
        description="Everyone in the results gets a new rating. This is done once; a later rejudge recalculates it automatically."
        actions={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Not now
            </Button>
            <Button loading={busy} onClick={() => void apply()}>
              Apply ratings
            </Button>
          </>
        }
      />
    </div>
  );
}
