'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState, type FormEvent } from 'react';
import { createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { Select } from '@/ui/select';
import { TextInput } from '@/ui/text-input';
import { useToast } from '@/ui/toast';
import { useSave } from './use-save';

const api = createApiClient();

/** Username and time zone. */
export function ProfileForm({ username, timeZone }: { username: string; timeZone: string }) {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState(username);
  const [zone, setZone] = useState(timeZone);
  const { errors, problem, saving, run } = useSave<'username' | 'timeZone'>();
  const zones = useMemo(() => {
    const all = Intl.supportedValuesOf('timeZone');
    return all.includes(timeZone) ? all : [timeZone, ...all];
  }, [timeZone]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const body = {
      ...(name.trim() !== username && { username: name.trim() }),
      ...(zone !== timeZone && { timeZone: zone }),
    };
    if (Object.keys(body).length === 0) {
      toast({ title: 'Nothing to save' });
      return;
    }
    const ok = await run(async () => {
      await api.patch('/api/v1/users/me', body);
    });
    if (ok) {
      toast({ title: 'Profile saved' });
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
      <Field
        label="Username"
        hint="Shown on leaderboards and in your profile link."
        error={errors.username}
      >
        <TextInput
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="username"
          spellCheck={false}
          autoCapitalize="none"
          maxLength={20}
        />
      </Field>
      <Field label="Time zone" hint="Contest times are shown in it." error={errors.timeZone}>
        <Select value={zone} onChange={(e) => setZone(e.target.value)}>
          {zones.map((z) => (
            <option key={z} value={z}>
              {z.replaceAll('_', ' ')}
            </option>
          ))}
        </Select>
      </Field>
      <div>
        <Button type="submit" variant="primary" loading={saving}>
          Save profile
        </Button>
      </div>
    </form>
  );
}
