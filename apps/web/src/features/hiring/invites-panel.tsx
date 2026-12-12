'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useSave } from '@/features/settings/use-save';
import { createApiClient, type ApiResponse } from '@/lib/api-client';
import { Badge, type Tone } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { TextArea } from '@/ui/text-area';
import { useToast } from '@/ui/toast';

const api = createApiClient();

type InviteList = ApiResponse<'get', '/api/v1/workspaces/{wid}/events/{id}/invites'>;
type Check = ApiResponse<'post', '/api/v1/workspaces/{wid}/events/{id}/invites/check'>;

const stateLabel: Record<InviteList['invites'][number]['state'], [string, Tone]> = {
  INVITED: ['Invited', 'info'],
  IN_PROGRESS: ['Taking it', 'warning'],
  FINISHED: ['Finished', 'success'],
};

/** Split a pasted list or a CSV file: one address per line, comma or semicolon. */
export function splitEmails(text: string): string[] {
  return text
    .split(/[\n\r,;\t]+/)
    .map((s) => s.trim().replace(/^"|"$/g, ''))
    .filter((s) => s !== '' && s.toLowerCase() !== 'email');
}

/** Invite candidates to a hiring test (HIRE-2): check the list, then send. */
export function InvitesPanel({
  workspaceId,
  eventId,
  list,
  canInvite,
}: {
  workspaceId: string;
  eventId: string;
  list: InviteList;
  canInvite: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [text, setText] = useState('');
  const [check, setCheck] = useState<Check | null>(null);
  const save = useSave<'emails'>();
  const params = { params: { wid: workspaceId, id: eventId } };

  async function onFile(file: File | undefined) {
    if (!file) return;
    setText((await file.text()).slice(0, 200_000));
    setCheck(null);
  }

  async function runCheck(event: FormEvent) {
    event.preventDefault();
    const emails = splitEmails(text);
    if (emails.length === 0) return save.setErrors({ emails: 'Add at least one email.' });
    await save.run(async () => {
      setCheck(
        await api.post('/api/v1/workspaces/{wid}/events/{id}/invites/check', { emails }, params),
      );
    });
  }

  async function send() {
    if (!check) return;
    const ok = await save.run(async () => {
      await api.post(
        '/api/v1/workspaces/{wid}/events/{id}/invites',
        { emails: [...check.valid, ...check.alreadyInvited] },
        params,
      );
    });
    if (ok) {
      const n = check.valid.length + check.alreadyInvited.length;
      toast({ title: `Sent ${n} ${n === 1 ? 'invitation' : 'invitations'}` });
      setText('');
      setCheck(null);
      router.refresh();
    }
  }

  async function withdraw(inviteId: string, email: string) {
    const ok = await save.run(async () => {
      await api.delete('/api/v1/workspaces/{wid}/events/{id}/invites/{inviteId}', undefined, {
        params: { wid: workspaceId, id: eventId, inviteId },
      });
    });
    if (ok) {
      toast({ title: `Withdrew the invitation to ${email}` });
      router.refresh();
    }
  }

  const sending = check ? check.valid.length + check.alreadyInvited.length : 0;

  return (
    <section aria-labelledby="invites-title" className="flex flex-col gap-3">
      <h2 id="invites-title" className="text-heading font-semibold">
        Candidates invited{' '}
        <span className="text-compact font-normal text-muted">
          {list.invites.length} · {list.placesLeft} places left
        </span>
      </h2>
      {save.problem && (
        <Notice tone="danger" title="That didn’t work">
          {save.problem}
        </Notice>
      )}
      {canInvite && (
        <form onSubmit={(e) => void runCheck(e)} noValidate className="flex flex-col gap-3">
          <Field
            label="Emails"
            hint="One per line, or separated by commas. You can also upload a CSV file."
            error={save.errors.emails}
          >
            <TextArea
              rows={5}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setCheck(null);
              }}
            />
          </Field>
          <label className="flex flex-col gap-1 text-compact">
            <span>Upload a CSV file</span>
            <input
              type="file"
              accept=".csv,text/csv,text/plain"
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
          </label>
          <div>
            <Button type="submit" variant="secondary" loading={save.saving && !check}>
              Check the list
            </Button>
          </div>
        </form>
      )}
      {check && (
        <div className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-4">
          <h3 className="font-semibold">Ready to send</h3>
          <ul className="flex flex-col gap-1 text-compact">
            <li>{check.valid.length} new</li>
            {check.alreadyInvited.length > 0 && (
              <li>{check.alreadyInvited.length} already invited: they get a new link</li>
            )}
            {check.repeated.length > 0 && (
              <li>Listed more than once: {check.repeated.join(', ')}</li>
            )}
            {check.invalid.length > 0 && (
              <li className="text-danger">
                Not email addresses, so not sent: {check.invalid.join(', ')}
              </li>
            )}
          </ul>
          {check.valid.length > check.placesLeft ? (
            <Notice tone="warning" title="Not enough places">
              This test has {check.placesLeft} places left. Remove some addresses first.
            </Notice>
          ) : (
            <div>
              <Button
                variant="primary"
                loading={save.saving}
                disabled={sending === 0}
                onClick={() => void send()}
              >
                Send {sending} {sending === 1 ? 'invitation' : 'invitations'}
              </Button>
            </div>
          )}
        </div>
      )}
      {list.invites.length === 0 ? (
        <p className="text-muted">Nobody invited yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-panel border border-line">
          {list.invites.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 p-3">
              <span className="min-w-0 flex-1 truncate">{i.email}</span>
              <Badge tone={stateLabel[i.state][1]}>{stateLabel[i.state][0]}</Badge>
              {canInvite && i.state === 'INVITED' && (
                <Button size="sm" variant="secondary" onClick={() => void withdraw(i.id, i.email)}>
                  Withdraw<span className="sr-only"> the invitation to {i.email}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
