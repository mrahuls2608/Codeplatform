'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, createApiClient, type ApiResponse } from '@/lib/api-client';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Dialog, DialogClose } from '@/ui/dialog';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { TextArea } from '@/ui/text-area';
import { useToast } from '@/ui/toast';
import { mergeMessages, type ChatMessage } from './messages';

const api = createApiClient();
type Page = ApiResponse<'get', '/api/v1/chat/{room}/messages'>;
type Room = Page['room'];

const blocked: Partial<Record<string, string>> = {
  BEING_TESTED: 'Chat for this question is off while it’s in your mock test.',
  NOT_REGISTERED: 'Register for this contest to join its chat.',
};

export type ChatPanelProps = {
  room: string;
  /** The reader's time zone, for message times. */
  timeZone: string;
};

/**
 * A chat room (CHAT-1 to CHAT-4): newest messages, live updates by Server-Sent
 * Events, posting, deleting and reporting. Bodies are shown as text, never HTML.
 */
export function ChatPanel({ room, timeZone }: ChatPanelProps) {
  const toast = useToast();
  const [info, setInfo] = useState<Room | null>(null);
  const [items, setItems] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [closed, setClosed] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [announce, setAnnounce] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<ChatMessage | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const time = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  });

  useEffect(() => {
    let source: EventSource | null = null;
    let cancelled = false;
    void (async () => {
      try {
        const page = await api.get('/api/v1/chat/{room}/messages', { params: { room } });
        if (cancelled) return;
        setInfo(page.room);
        setItems(page.items);
        setHasMore(page.hasMore);
        source = new EventSource(`/api/v1/chat/${room}/stream`);
        source.addEventListener('message', (e) => {
          const m = JSON.parse((e as MessageEvent<string>).data) as ChatMessage;
          setItems((now) => mergeMessages(now, [m]));
        });
        source.addEventListener('deleted', (e) => {
          const { id } = JSON.parse((e as MessageEvent<string>).data) as { id: string };
          setItems((now) => now.filter((m) => m.id !== id));
        });
        source.addEventListener('closed', (e) => {
          const { reason } = JSON.parse((e as MessageEvent<string>).data) as { reason: string };
          setClosed(reason);
          source?.close();
        });
      } catch (err) {
        if (cancelled) return;
        setProblem(
          err instanceof ApiError
            ? (blocked[err.code] ?? err.message)
            : 'Chat didn’t load. Refresh to try again.',
        );
      }
    })();
    return () => {
      cancelled = true;
      source?.close();
    };
  }, [room]);

  // Keep the newest message in view when one arrives at the bottom.
  const last = items.at(-1)?.id;
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [last]);

  const earlier = useCallback(async () => {
    const first = items[0];
    if (!first) return;
    const page = await api.get('/api/v1/chat/{room}/messages', {
      params: { room },
      query: { before: first.id },
    });
    setItems((now) => mergeMessages(page.items, now));
    setHasMore(page.hasMore);
  }, [items, room]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setSendError(null);
    if (!draft.trim()) return setSendError('Write something first.');
    setSending(true);
    try {
      const m = await api.post(
        '/api/v1/chat/{room}/messages',
        { body: draft, ...(announce && { announcement: true }) },
        { params: { room } },
      );
      setItems((now) => mergeMessages(now, [m]));
      setDraft('');
      setAnnounce(false);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MUTED' && err.fields.mutedUntil) {
        setSendError(`You’re muted until ${time.format(new Date(err.fields.mutedUntil))}.`);
      } else if (err instanceof ApiError && err.status === 429) {
        setSendError(`Slow down: try again in ${err.retryAfterSeconds ?? 60} seconds.`);
      } else {
        setSendError(err instanceof ApiError ? err.message : 'Not sent. Try again.');
      }
    } finally {
      setSending(false);
    }
  }

  async function remove(m: ChatMessage) {
    try {
      await api.delete('/api/v1/chat/messages/{id}', undefined, { params: { id: m.id } });
      setItems((now) => now.filter((x) => x.id !== m.id));
      toast({ title: 'Message deleted' });
    } catch (err) {
      toast({ title: err instanceof ApiError ? err.message : 'Not deleted. Try again.' });
    }
  }

  if (problem) return <Notice tone="info" title={problem} />;
  if (!info) return <p className="text-muted">Loading chat…</p>;

  const offReason = closed ?? (info.canAnnounce ? null : info.closedReason);
  const remaining = 1000 - draft.length;

  return (
    <section aria-label={`Chat: ${info.title}`} className="flex min-h-0 flex-col gap-3">
      {info.kind === 'QUESTION' && (
        <p className="text-small text-muted">
          Be kind, and don’t post full solutions. Messages are public to everyone signed in.
        </p>
      )}
      {hasMore && (
        <div>
          <Button size="sm" variant="quiet" onClick={() => void earlier()}>
            Show earlier messages
          </Button>
        </div>
      )}
      <div
        ref={listRef}
        role="log"
        aria-live="polite"
        aria-label="Messages"
        tabIndex={0}
        className="max-h-96 min-h-24 overflow-y-auto rounded-panel border border-line bg-surface p-3"
      >
        <ol className="flex flex-col gap-3">
          {items.length === 0 && <li className="text-muted">No messages yet. Say hello.</li>}
          {items.map((m) => {
            const mine = m.author === info.me;
            return (
              <li
                key={m.id}
                className={
                  m.announcement
                    ? 'flex flex-col gap-1 rounded-control border border-accent bg-sunken p-2'
                    : 'flex flex-col gap-1'
                }
              >
                <div className="flex flex-wrap items-baseline gap-2 text-small">
                  <span className="font-semibold">{m.author ?? 'Deleted account'}</span>
                  {m.announcement && <Badge tone="info">Announcement</Badge>}
                  <time dateTime={m.createdAt} className="text-muted">
                    {time.format(new Date(m.createdAt))}
                  </time>
                  <span className="flex-1" />
                  {(mine || info.canModerate) && (
                    <Button
                      size="sm"
                      variant="quiet"
                      aria-label={`Delete message from ${m.author ?? 'deleted account'}`}
                      onClick={() => void remove(m)}
                    >
                      Delete
                    </Button>
                  )}
                  {!mine && (
                    <Button
                      size="sm"
                      variant="quiet"
                      aria-label={`Report message from ${m.author ?? 'deleted account'}`}
                      onClick={() => setReporting(m)}
                    >
                      Report
                    </Button>
                  )}
                </div>
                <p className="break-words whitespace-pre-wrap">{m.body}</p>
              </li>
            );
          })}
        </ol>
      </div>

      {offReason ? (
        <Notice tone="info" title={offReason} />
      ) : (
        <form onSubmit={(e) => void send(e)} noValidate className="flex flex-col gap-2">
          <Field
            label="Message"
            error={sendError ?? undefined}
            {...(remaining < 100 && { hint: `${remaining} characters left` })}
          >
            <TextArea
              rows={2}
              maxLength={1000}
              value={draft}
              placeholder="Write a message"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {info.canAnnounce ? (
              <label className="flex items-center gap-2 text-small">
                <input
                  type="checkbox"
                  checked={announce}
                  onChange={(e) => setAnnounce(e.target.checked)}
                />
                Post as an announcement
              </label>
            ) : (
              <span className="text-small text-muted">Enter sends · Shift+Enter adds a line</span>
            )}
            <Button type="submit" variant="primary" size="sm" loading={sending}>
              Send
            </Button>
          </div>
        </form>
      )}

      {reporting && <ReportDialog message={reporting} onClose={() => setReporting(null)} />}
    </section>
  );
}

function ReportDialog({ message, onClose }: { message: ChatMessage; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError(null);
    if (reason.trim().length < 3) return setError('Say what is wrong.');
    setBusy(true);
    try {
      await api.post(
        '/api/v1/chat/messages/{id}/report',
        { reason },
        { params: { id: message.id } },
      );
      toast({ title: 'Reported. An admin will look at it.' });
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Not sent. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Report this message"
      description={`From ${message.author ?? 'a deleted account'}: “${message.body.slice(0, 120)}”`}
      actions={
        <>
          <DialogClose asChild>
            <Button variant="secondary">Cancel</Button>
          </DialogClose>
          <Button variant="danger" loading={busy} onClick={() => void submit()}>
            Report
          </Button>
        </>
      }
    >
      <Field label="What’s wrong?" error={error ?? undefined}>
        <TextArea
          rows={3}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
    </Dialog>
  );
}
