'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { useSave } from '@/features/settings/use-save';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { Select } from '@/ui/select';
import { TextInput } from '@/ui/text-input';
import { useToast } from '@/ui/toast';
import { workspaceHref, type WorkspaceType } from './labels';

const api = createApiClient();

const types: { value: WorkspaceType; title: string; text: string }[] = [
  {
    value: 'CONTEST',
    title: 'Contest account',
    text: 'For clubs, colleges and communities that run coding contests.',
  },
  {
    value: 'COMPANY',
    title: 'Company account',
    text: 'For companies that send hiring tests. Needs a work email.',
  },
];

/** Registers a contest or company account (ACC-1). The API decides the domain rule. */
export function RegisterForm({
  emails,
  initialType,
}: {
  /** The person's verified emails, main one first. */
  emails: string[];
  initialType: WorkspaceType;
}) {
  const router = useRouter();
  const toast = useToast();
  const [type, setType] = useState<WorkspaceType>(initialType);
  const [name, setName] = useState('');
  const [website, setWebsite] = useState('');
  const [email, setEmail] = useState(emails[0] ?? '');
  const { errors, setErrors, problem, setProblem, saving, run } = useSave<
    'name' | 'website' | 'email' | 'type'
  >();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (name.trim().length < 2) {
      setErrors({ name: 'Use at least 2 characters.' });
      return;
    }
    let created: { id: string; status: string } | null = null;
    const ok = await run(async () => {
      try {
        created = await api.post('/api/v1/workspaces', {
          type,
          name: name.trim(),
          email,
          website: website.trim() || null,
        });
      } catch (error) {
        // These two have no field, but belong next to the email.
        if (error instanceof ApiError && error.code === 'ORGANIZATION_REGISTERED') {
          setProblem(error.message);
          return;
        }
        throw error;
      }
    });
    if (ok && created) {
      const { id, status } = created;
      toast({
        title: status === 'PENDING' ? 'Account created, waiting for approval' : 'Account created',
      });
      router.push(workspaceHref(id));
      router.refresh();
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex max-w-form flex-col gap-5">
      {problem && (
        <div role="alert">
          <Notice tone="danger" title={problem} />
        </div>
      )}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-compact font-medium">Account type</legend>
        {types.map((t) => (
          <label
            key={t.value}
            className="rounded-card has-checked:bg-accent-subtle flex cursor-pointer gap-3 border border-line p-3 has-checked:border-accent"
          >
            <input
              type="radio"
              name="type"
              value={t.value}
              checked={type === t.value}
              onChange={() => setType(t.value)}
              className="mt-1 accent-(--color-accent)"
            />
            <span className="flex flex-col">
              <span className="font-medium">{t.title}</span>
              <span className="text-compact text-muted">{t.text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <Field
        label="Name"
        hint="Your club, college or company, as people know it."
        error={errors.name}
      >
        <TextInput value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
      </Field>
      <Field
        label="Website"
        hint="Optional. Helps us approve a club quickly."
        error={errors.website}
      >
        <TextInput
          type="url"
          inputMode="url"
          placeholder="https://"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
          maxLength={200}
        />
      </Field>
      <Field
        label="Registered email"
        hint="One account per organization: its domain decides which one. A club with a personal email waits for us to approve it."
        error={errors.email}
      >
        <Select value={email} onChange={(e) => setEmail(e.target.value)}>
          {emails.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </Select>
      </Field>
      <div>
        <Button type="submit" variant="primary" loading={saving}>
          Create account
        </Button>
      </div>
    </form>
  );
}
