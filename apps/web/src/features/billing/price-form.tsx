'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient, type ApiResponse } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { TextArea } from '@/ui/text-area';
import { TextInput } from '@/ui/text-input';
import { useToast } from '@/ui/toast';
import { toPaise } from './labels';

type Price = ApiResponse<'get', '/api/v1/admin/prices'>['prices'][number];
const api = createApiClient();
const keys = ['basePaise', 'extraQuestionPaise', 'extraPersonPaise'] as const;
const labels: Record<(typeof keys)[number], string> = {
  basePaise: 'Base fee per event (₹)',
  extraQuestionPaise: 'Each question over 3 (₹)',
  extraPersonPaise: 'Each person over 30 (₹)',
};
const rupees = (paise: number) => (paise / 100).toFixed(2).replace(/\.00$/, '');

/** BILL-1: one account type's prices. A change only affects events quoted after it. */
export function PriceForm({ price, title }: { price: Price; title: string }) {
  const router = useRouter();
  const toast = useToast();
  const [values, setValues] = useState(() =>
    Object.fromEntries(keys.map((k) => [k, rupees(price[k])])),
  );
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    const body: Record<string, number> = {};
    for (const k of keys) {
      const paise = toPaise(values[k] ?? '');
      if (paise === null) next[k] = 'Enter an amount in rupees, like 499 or 2.50.';
      else body[k] = paise;
    }
    if (reason.trim().length < 3) next.reason = 'Say why, for the audit log.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.put(
        '/api/v1/admin/prices/{workspaceType}',
        {
          basePaise: body.basePaise ?? 0,
          extraQuestionPaise: body.extraQuestionPaise ?? 0,
          extraPersonPaise: body.extraPersonPaise ?? 0,
          reason: reason.trim(),
        },
        { params: { workspaceType: price.workspaceType } },
      );
      setReason('');
      toast({ title: `${title} prices saved` });
      router.refresh();
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void submit(e)}
      noValidate
      aria-label={`${title} prices`}
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-4"
    >
      <h2 className="text-heading font-semibold">{title}</h2>
      {problem && (
        <Notice tone="danger" title="Prices not saved">
          {problem}
        </Notice>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        {keys.map((k) => (
          <Field key={k} label={labels[k]} error={errors[k]}>
            <TextInput
              inputMode="decimal"
              value={values[k]}
              onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))}
            />
          </Field>
        ))}
      </div>
      <Field label="Reason" hint="Saved in the audit log." error={errors.reason}>
        <TextArea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <div>
        <Button type="submit" disabled={busy}>
          Save {title.toLowerCase()} prices
        </Button>
      </div>
    </form>
  );
}
