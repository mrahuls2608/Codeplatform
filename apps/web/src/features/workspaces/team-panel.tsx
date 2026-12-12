'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useSave } from '@/features/settings/use-save';
import { createApiClient, type ApiResponse } from '@/lib/api-client';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { Select } from '@/ui/select';
import { TextInput } from '@/ui/text-input';
import { useToast } from '@/ui/toast';

const api = createApiClient();

type Team = ApiResponse<'get', '/api/v1/workspaces/{id}/members'>;
type Role = 'RECRUITER' | 'VIEWER';

const roleName = { OWNER: 'Owner', RECRUITER: 'Recruiter', VIEWER: 'Viewer' } as const;

/** Who works on a company account (HIRE-1). Only the owner changes it. */
export function TeamPanel({
  workspaceId,
  team,
  isOwner,
  myId,
}: {
  workspaceId: string;
  team: Team;
  isOwner: boolean;
  myId: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('RECRUITER');
  const save = useSave<'email' | 'role'>();
  const params = { params: { id: workspaceId } };

  async function invite(event: FormEvent) {
    event.preventDefault();
    const ok = await save.run(async () => {
      await api.post('/api/v1/workspaces/{id}/members', { email, role }, params);
    });
    if (ok) {
      toast({ title: `Invitation sent to ${email}` });
      setEmail('');
      router.refresh();
    }
  }

  async function act(work: () => Promise<unknown>, done: string) {
    const ok = await save.run(async () => {
      await work();
    });
    if (ok) {
      toast({ title: done });
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {save.problem && (
        <Notice tone="danger" title="That didn’t work">
          {save.problem}
        </Notice>
      )}
      <ul className="flex flex-col divide-y divide-line rounded-panel border border-line">
        {team.members.map((m) => (
          <li key={m.userId} className="flex flex-wrap items-center gap-3 p-3">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">
                {m.username}
                {m.userId === myId && <span className="text-muted"> (you)</span>}
              </span>
              <span className="truncate text-small text-muted">{m.email}</span>
            </div>
            {isOwner && m.role !== 'OWNER' ? (
              <>
                <label className="sr-only" htmlFor={`role-${m.userId}`}>
                  Role for {m.username}
                </label>
                <Select
                  id={`role-${m.userId}`}
                  className="w-40"
                  value={m.role}
                  onChange={(e) =>
                    void act(
                      () =>
                        api.patch(
                          '/api/v1/workspaces/{id}/members/{userId}',
                          { role: e.target.value as Role },
                          { params: { id: workspaceId, userId: m.userId } },
                        ),
                      `${m.username} is now a ${roleName[e.target.value as Role].toLowerCase()}`,
                    )
                  }
                >
                  <option value="RECRUITER">Recruiter</option>
                  <option value="VIEWER">Viewer</option>
                </Select>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    void act(
                      () =>
                        api.delete('/api/v1/workspaces/{id}/members/{userId}', undefined, {
                          params: { id: workspaceId, userId: m.userId },
                        }),
                      `${m.username} was removed`,
                    )
                  }
                >
                  Remove<span className="sr-only"> {m.username}</span>
                </Button>
              </>
            ) : (
              <Badge>{roleName[m.role]}</Badge>
            )}
          </li>
        ))}
        {team.invites.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-3 p-3">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{i.email}</span>
              <span className="text-small text-muted">Invited as {roleName[i.role]}</span>
            </div>
            <Badge tone="info">Waiting</Badge>
            {isOwner && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void act(
                    () =>
                      api.delete('/api/v1/workspaces/{id}/member-invites/{inviteId}', undefined, {
                        params: { id: workspaceId, inviteId: i.id },
                      }),
                    'Invitation withdrawn',
                  )
                }
              >
                Withdraw<span className="sr-only"> the invitation to {i.email}</span>
              </Button>
            )}
          </li>
        ))}
      </ul>

      {isOwner && (
        <form
          onSubmit={(e) => void invite(e)}
          noValidate
          className="flex flex-col gap-3"
          aria-label="Invite a teammate"
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
            <Field
              label="Email"
              hint="They sign in with this address to accept."
              error={save.errors.email}
            >
              <TextInput
                type="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field label="Role" error={save.errors.role}>
              <Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                <option value="RECRUITER">Recruiter: builds tests, invites</option>
                <option value="VIEWER">Viewer: sees results</option>
              </Select>
            </Field>
          </div>
          <div>
            <Button type="submit" variant="primary" loading={save.saving}>
              Send invitation
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
