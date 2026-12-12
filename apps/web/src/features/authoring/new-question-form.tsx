'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { TextInput } from '@/ui/text-input';

const api = createApiClient();

/**
 * Starts a draft and opens it in the editor. With `workspaceId` the question
 * belongs to that contest or company account and stays private to it.
 */
export function NewQuestionForm({
  workspaceId,
  codingOnly = false,
}: {
  workspaceId?: string;
  codingOnly?: boolean;
} = {}) {
  const router = useRouter();
  const [type, setType] = useState<'CODING' | 'MCQ'>('CODING');
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const q = await api.post('/api/v1/authoring/questions', {
        type,
        title,
        ...(workspaceId ? { workspaceId } : {}),
      });
      router.push(`/my-questions/${q.id}`);
    } catch (e) {
      setError(e instanceof ApiError ? (e.fields.title ?? e.message) : 'Something went wrong.');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void create(e)} className="flex flex-wrap items-end gap-3" noValidate>
      <div className="min-w-60 flex-1">
        <Field label="Title" error={error}>
          <TextInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
        </Field>
      </div>
      {!codingOnly && (
        <label className="flex flex-col gap-1 text-compact font-medium">
          Kind
          <select
            value={type}
            onChange={(e) => setType(e.target.value as 'CODING' | 'MCQ')}
            className="h-(--control-height) rounded-control border border-control bg-surface px-3 text-body"
          >
            <option value="CODING">Coding question</option>
            <option value="MCQ">Multiple choice</option>
          </select>
        </label>
      )}
      <Button type="submit" variant="primary" loading={busy}>
        Start a draft
      </Button>
    </form>
  );
}
