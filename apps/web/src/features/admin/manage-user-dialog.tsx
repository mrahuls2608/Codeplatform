'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type FormEvent } from 'react';
import { ApiError, createApiClient, type ApiBody } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Dialog } from '@/ui/dialog';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { Select } from '@/ui/select';
import { TextArea } from '@/ui/text-area';
import { useToast } from '@/ui/toast';
import { formatWhen, roleLabels, type AdminUser, type Role } from './labels';

const api = createApiClient();

type Patch = ApiBody<'patch', '/api/v1/admin/users/{id}'>;

const muteChoices = [
  { value: '1h', label: '1 hour', hours: 1 },
  { value: '1d', label: '1 day', hours: 24 },
  { value: '7d', label: '7 days', hours: 24 * 7 },
  { value: '30d', label: '30 days', hours: 24 * 30 },
] as const;

type Errors = Partial<Record<'role' | 'banned' | 'mutedUntil' | 'reason', string>>;

/**
 * Change one person's role, ban or mute, with a reason for the audit log
 * (ADMIN-2, ADMIN-5). Only what changed is sent.
 */
export function ManageUserDialog({
  user,
  isSelf,
  timeZone,
}: {
  user: AdminUser;
  isSelf: boolean;
  timeZone: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const formId = useId();
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const isMuted = user.mutedUntil !== null && new Date(user.mutedUntil) > new Date();

  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<Role>(user.role);
  const [banned, setBanned] = useState(user.bannedAt !== null);
  const [mute, setMute] = useState('keep');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function reset(next: boolean) {
    setOpen(next);
    if (next) {
      setRole(user.role);
      setBanned(user.bannedAt !== null);
      setMute('keep');
      setReason('');
      setErrors({});
      setProblem(null);
    }
  }

  function changes(): Omit<Patch, 'reason'> {
    const patch: Omit<Patch, 'reason'> = {};
    if (role !== user.role) patch.role = role;
    if (banned !== (user.bannedAt !== null)) patch.banned = banned;
    if (mute === 'none') patch.mutedUntil = null;
    const choice = muteChoices.find((c) => c.value === mute);
    if (choice) patch.mutedUntil = new Date(Date.now() + choice.hours * 3600_000).toISOString();
    return patch;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const patch = changes();
    setProblem(null);
    if (Object.keys(patch).length === 0) {
      setProblem('Nothing has changed yet.');
      return;
    }
    if (reason.trim().length < 3) {
      setErrors({ reason: 'Say why, for the audit log.' });
      reasonRef.current?.focus();
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      await api.patch(
        '/api/v1/admin/users/{id}',
        { ...patch, reason: reason.trim() },
        { params: { id: user.id } },
      );
      setOpen(false);
      toast({ title: `Saved changes to ${user.username}` });
      router.refresh();
    } catch (error) {
      if (error instanceof ApiError) {
        if (Object.keys(error.fields).length > 0) setErrors(error.fields);
        else setProblem(error.message);
      } else {
        setProblem('Something went wrong. Try again.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={reset}
      trigger={
        <Button size="sm" aria-label={`Manage ${user.username}`}>
          Manage
        </Button>
      }
      title={`Manage ${user.username}`}
      description="Every change is saved in the audit log with your reason."
      actions={
        <>
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            type="submit"
            form={formId}
            variant={banned && user.bannedAt === null ? 'danger' : 'primary'}
            loading={saving}
          >
            {banned && user.bannedAt === null ? 'Ban and save' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        {problem && (
          <div role="alert">
            <Notice tone="danger" title={problem} />
          </div>
        )}
        <Field
          label="Role"
          hint={
            role === 'ADMIN' && user.role !== 'ADMIN'
              ? 'New admins sign in again with Google or GitHub.'
              : undefined
          }
          error={errors.role}
        >
          <Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {(Object.keys(roleLabels) as Role[]).map((r) => (
              <option key={r} value={r}>
                {roleLabels[r]}
              </option>
            ))}
          </Select>
        </Field>

        <label className="flex items-start gap-3 text-compact">
          <input
            type="checkbox"
            checked={banned}
            disabled={isSelf}
            onChange={(e) => setBanned(e.target.checked)}
            className="mt-0.5 size-4 accent-(--danger)"
          />
          <span>
            <span className="font-medium">Banned</span>
            <span className="block text-small text-muted">
              {isSelf
                ? "You can't ban yourself."
                : 'Signs them out everywhere and stops them signing in.'}
            </span>
          </span>
        </label>

        <Field label="Chat mute" error={errors.mutedUntil}>
          <Select value={mute} onChange={(e) => setMute(e.target.value)}>
            <option value="keep">
              {isMuted
                ? `Keep: muted until ${formatWhen(user.mutedUntil!, timeZone)}`
                : 'Not muted'}
            </option>
            {isMuted && <option value="none">Unmute now</option>}
            {muteChoices.map((c) => (
              <option key={c.value} value={c.value}>
                Mute for {c.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Reason" hint="Seen by other admins in the audit log." error={errors.reason}>
          <TextArea
            ref={reasonRef}
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </form>
    </Dialog>
  );
}
