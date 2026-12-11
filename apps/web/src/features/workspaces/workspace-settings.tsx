'use client';

import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { useSave } from '@/features/settings/use-save';
import { Button } from '@/ui/button';
import { Dialog } from '@/ui/dialog';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { TextInput } from '@/ui/text-input';
import { useToast } from '@/ui/toast';
import type { Workspace } from './labels';

const api = createApiClient();

/** Name and website, for the owner. */
export function WorkspaceDetailsForm({ workspace }: { workspace: Workspace }) {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState(workspace.name);
  const [website, setWebsite] = useState(workspace.website ?? '');
  const { errors, problem, saving, run } = useSave<'name' | 'website'>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    const ok = await run(async () => {
      await api.patch(
        '/api/v1/workspaces/{id}',
        { name: name.trim(), website: website.trim() || null },
        { params: { id: workspace.id } },
      );
    });
    if (ok) {
      toast({ title: 'Account saved' });
      router.refresh();
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex max-w-form flex-col gap-4">
      {problem && (
        <div role="alert">
          <Notice tone="danger" title={problem} />
        </div>
      )}
      <Field label="Name" error={errors.name}>
        <TextInput value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
      </Field>
      <Field label="Website" error={errors.website}>
        <TextInput
          type="url"
          inputMode="url"
          placeholder="https://"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
          maxLength={200}
        />
      </Field>
      <div>
        <Button type="submit" loading={saving}>
          Save
        </Button>
      </div>
    </form>
  );
}

/** Closes the account after the owner types its name. */
export function CloseWorkspace({ workspace }: { workspace: Workspace }) {
  const router = useRouter();
  const toast = useToast();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (typed.trim() !== workspace.name) {
      setError('Type the account name exactly.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/api/v1/workspaces/{id}/close', undefined, { params: { id: workspace.id } });
      toast({ title: 'Account closed' });
      router.push('/');
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setTyped('');
          setError(undefined);
        }
      }}
      trigger={<Button variant="danger">Close account</Button>}
      title="Close this account?"
      description="Your team loses access. Your organization can't register a new account with fresh free events; ask us to reopen this one instead."
      actions={
        <>
          <Button onClick={() => setOpen(false)}>Keep it</Button>
          <Button type="submit" form={formId} variant="danger" loading={busy}>
            Close account
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(e) => void submit(e)}>
        <Field label={`Type “${workspace.name}” to confirm`} error={error}>
          <TextInput value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </Field>
      </form>
    </Dialog>
  );
}
