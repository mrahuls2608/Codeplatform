'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { TextInput } from '@/ui/text-input';
import { useToast } from '@/ui/toast';
import { payFor } from './checkout';

/**
 * BILL-3: when places run out, the owner buys more. The first 30 are
 * included; extra ones cost what they did when the event was published.
 */
export function MorePlaces({
  workspaceId,
  eventId,
  maxPeople,
  taken,
  noun,
}: {
  workspaceId: string;
  eventId: string;
  maxPeople: number;
  taken: number;
  noun: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [value, setValue] = useState(String(maxPeople + 10));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function buy(event: FormEvent) {
    event.preventDefault();
    const wanted = Number(value);
    if (!Number.isInteger(wanted) || wanted <= maxPeople) {
      return setError(`Choose more than ${maxPeople}.`);
    }
    setBusy(true);
    setError(null);
    try {
      const outcome = await payFor(workspaceId, eventId, {
        kind: 'MORE_PLACES',
        maxPeople: wanted,
      });
      if (!outcome.done) return setError(outcome.message);
      toast({ title: `Now ${wanted} places` });
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? (err.fields.maxPeople ?? err.message) : 'Something went wrong.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void buy(e)} noValidate className="flex flex-wrap items-end gap-3">
      <div className="min-w-60">
        <Field
          label="Places"
          hint={`${taken} of ${maxPeople} taken. People already in keep their place.`}
          error={error}
        >
          <TextInput
            type="number"
            inputMode="numeric"
            min={maxPeople + 1}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </Field>
      </div>
      <Button type="submit" loading={busy}>
        Add places to this {noun}
      </Button>
    </form>
  );
}
