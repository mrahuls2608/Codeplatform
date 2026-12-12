'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { AuthoredSummary } from '@/features/authoring/labels';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { TextArea } from '@/ui/text-area';
import { TextInput } from '@/ui/text-input';
import { useToast } from '@/ui/toast';
import { formatPaise, kindNoun, type ManagedEvent, type Quote } from './labels';
import { payFor } from '@/features/billing/checkout';
import { MorePlaces } from '@/features/billing/more-places';
import { eventApi } from './event-api';
import { PublishedPanel } from './published-panel';
import { fromLocalInput, toLocalInput } from './time';

type Errors = Record<string, string>;

function messageOf(e: unknown) {
  return e instanceof ApiError ? e.message : 'Something went wrong. Try again.';
}

/** Title, description, window, scoring or duration, and the people limit. */
function DetailsForm({
  event,
  workspaceId,
  timeZone,
  locked,
  onSaved,
}: {
  event: ManagedEvent;
  workspaceId: string;
  timeZone: string;
  locked: boolean;
  onSaved: (e: ManagedEvent) => void;
}) {
  const hiring = event.kind === 'HIRING';
  const weekly = event.kind === 'WEEKLY';
  const [title, setTitle] = useState(event.title);
  const [description, setDescription] = useState(event.description);
  const [scoring, setScoring] = useState(event.scoring ?? 'POINTS');
  const [startsAt, setStartsAt] = useState(toLocalInput(event.startsAt, timeZone));
  const [endsAt, setEndsAt] = useState(toLocalInput(event.endsAt, timeZone));
  const [duration, setDuration] = useState(String(event.durationMinutes ?? 60));
  const [maxPeople, setMaxPeople] = useState(String(event.maxPeople ?? 30));
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const s = fromLocalInput(startsAt, timeZone);
    const end = fromLocalInput(endsAt, timeZone);
    const local: Errors = {};
    if (!s) local.startsAt = 'Choose a date and time.';
    if (!end) local.endsAt = 'Choose a date and time.';
    if (!weekly && !/^\d+$/.test(maxPeople)) local.maxPeople = 'Use a whole number.';
    if (hiring && !/^\d+$/.test(duration)) local.durationMinutes = 'Use a whole number.';
    setErrors(local);
    setProblem(null);
    if (Object.keys(local).length > 0 || !s || !end) return;
    setBusy(true);
    try {
      const saved = await eventApi(workspaceId).update(event.id, {
        title,
        description,
        startsAt: s,
        endsAt: end,
        ...(!weekly && { maxPeople: Number(maxPeople) }),
        ...(hiring ? { durationMinutes: Number(duration) } : { scoring }),
      });
      onSaved(saved);
      toast({ title: 'Saved' });
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length > 0) setErrors(err.fields);
      else setProblem(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4" noValidate>
      <fieldset disabled={locked} className="flex flex-col gap-4">
        <Field label="Title" error={errors.title}>
          <TextInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} />
        </Field>
        <Field
          label="Description"
          optional
          hint="Shown on the public page. Markdown works."
          error={errors.description}
        >
          <TextArea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
            maxLength={5000}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={hiring ? 'Opens' : 'Starts'} hint={timeZone} error={errors.startsAt}>
            <TextInput
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />
          </Field>
          <Field label={hiring ? 'Closes' : 'Ends'} hint={timeZone} error={errors.endsAt}>
            <TextInput
              type="datetime-local"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
            />
          </Field>
          {hiring ? (
            <Field
              label="Time for each candidate"
              hint="Minutes, 10 to 240. The clock starts when they begin."
              error={errors.durationMinutes}
            >
              <TextInput
                inputMode="numeric"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
              />
            </Field>
          ) : (
            <label className="flex flex-col gap-1 text-compact font-medium">
              Scoring
              <select
                value={scoring}
                onChange={(e) => setScoring(e.target.value as 'POINTS' | 'PENALTY')}
                className="h-(--control-height) rounded-control border border-control bg-surface px-3 text-body"
              >
                <option value="POINTS">Points, then time</option>
                <option value="PENALTY">Solved, then time with penalties</option>
              </select>
            </label>
          )}
          {!weekly && (
            <Field
              label={hiring ? 'Candidates' : 'Places'}
              hint="Up to 30 are included; more cost extra."
              error={errors.maxPeople}
            >
              <TextInput
                inputMode="numeric"
                value={maxPeople}
                onChange={(e) => setMaxPeople(e.target.value)}
              />
            </Field>
          )}
        </div>
      </fieldset>
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      {!locked && (
        <div>
          <Button type="submit" loading={busy}>
            Save details
          </Button>
        </div>
      )}
    </form>
  );
}

type Pick = {
  questionId: string;
  title: string;
  type: 'CODING' | 'MCQ';
  points: number;
  global?: boolean;
};

type GlobalHit = { id: string; title: string; difficulty: string };

/** Hiring tests may also use published global coding questions (AC-HIRE-1.1). */
function GlobalSearch({ chosen, onAdd }: { chosen: Set<string>; onAdd: (q: GlobalHit) => void }) {
  const [text, setText] = useState('');
  const [hits, setHits] = useState<GlobalHit[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function search(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const found = await createApiClient().get('/api/v1/questions', {
        query: text.trim() ? { q: text.trim() } : {},
      });
      setHits(found.questions.slice(0, 10));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void search(e)} className="flex flex-col gap-2">
      <h3 className="text-compact font-semibold">Add a published global question</h3>
      <p className="text-small text-muted">
        Anyone can practise these, so candidates may have seen them.
      </p>
      <div className="flex gap-2">
        <label className="sr-only" htmlFor="global-search">
          Search global questions
        </label>
        <input
          id="global-search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search by title"
          className="h-(--control-height) min-w-0 flex-1 rounded-control border border-control bg-surface px-3"
        />
        <Button type="submit" size="sm" loading={busy}>
          Search
        </Button>
      </div>
      {hits && hits.filter((h) => !chosen.has(h.id)).length === 0 && (
        <p className="text-small text-muted">No questions found.</p>
      )}
      {hits && (
        <ul className="flex flex-wrap gap-2">
          {hits
            .filter((h) => !chosen.has(h.id))
            .map((h) => (
              <li key={h.id}>
                <Button size="sm" onClick={() => onAdd(h)}>
                  + {h.title}
                </Button>
              </li>
            ))}
        </ul>
      )}
    </form>
  );
}

/** Which of the account's questions the event uses, in order, with points. */
function QuestionPicker({
  event,
  workspaceId,
  available,
  locked,
  onSaved,
}: {
  event: ManagedEvent;
  workspaceId: string;
  available: AuthoredSummary[];
  locked: boolean;
  onSaved: (e: ManagedEvent) => void;
}) {
  const penalty = event.scoring === 'PENALTY';
  const [picks, setPicks] = useState<Pick[]>(
    event.questions.map((q) => ({
      questionId: q.questionId,
      title: q.title,
      type: q.type,
      points: q.points,
      global: q.global,
    })),
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const usable = available.filter((q) => event.kind === 'HIRING' || q.type === 'CODING');
  const chosen = new Set(picks.map((p) => p.questionId));
  const missing = new Map(event.questions.map((q) => [q.questionId, q.missing]));

  function move(i: number, by: -1 | 1) {
    setPicks((p) => {
      const next = [...p];
      const [item] = next.splice(i, 1);
      next.splice(i + by, 0, item!);
      return next;
    });
  }

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      const saved = await eventApi(workspaceId).setQuestions(
        event.id,
        picks.map((p) => ({ questionId: p.questionId, points: penalty ? 1 : p.points })),
      );
      onSaved(saved);
      toast({ title: 'Questions saved' });
    } catch (err) {
      setProblem(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {picks.length === 0 ? (
        <p className="text-muted">No questions yet. Add some from the list below.</p>
      ) : (
        <ol className="flex flex-col divide-y divide-line rounded-panel border border-line">
          {picks.map((p, i) => (
            <li key={p.questionId} className="flex flex-wrap items-center gap-3 p-3">
              <span className="w-6 text-muted tabular-nums">{i + 1}.</span>
              <span className="min-w-40 flex-1">
                {p.global ? (
                  <span className="font-medium">{p.title}</span>
                ) : (
                  <a href={`/my-questions/${p.questionId}`} className="font-medium">
                    {p.title}
                  </a>
                )}
                {p.global && (
                  <span className="block text-small text-warning">
                    Global question: anyone can practise it, so candidates may have seen it.
                  </span>
                )}
                {(missing.get(p.questionId)?.length ?? 0) > 0 && (
                  <span className="block text-small text-warning">
                    Not ready: {missing.get(p.questionId)!.join(', ')}
                  </span>
                )}
              </span>
              {!penalty && (
                <label className="flex items-center gap-2 text-small">
                  Points
                  <input
                    inputMode="numeric"
                    value={p.points}
                    disabled={locked}
                    aria-label={`Points for ${p.title}`}
                    onChange={(e) => {
                      const v = Number(e.target.value.replace(/\D/g, '')) || 0;
                      setPicks((all) =>
                        all.map((x) => (x.questionId === p.questionId ? { ...x, points: v } : x)),
                      );
                    }}
                    className="h-8 w-20 rounded-control border border-control bg-surface px-2 text-body tabular-nums"
                  />
                </label>
              )}
              {!locked && (
                <span className="flex gap-1">
                  <Button
                    size="sm"
                    variant="quiet"
                    disabled={i === 0}
                    aria-label={`Move ${p.title} up`}
                    onClick={() => move(i, -1)}
                  >
                    ↑
                  </Button>
                  <Button
                    size="sm"
                    variant="quiet"
                    disabled={i === picks.length - 1}
                    aria-label={`Move ${p.title} down`}
                    onClick={() => move(i, 1)}
                  >
                    ↓
                  </Button>
                  <Button
                    size="sm"
                    variant="quiet"
                    aria-label={`Remove ${p.title}`}
                    onClick={() =>
                      setPicks((all) => all.filter((x) => x.questionId !== p.questionId))
                    }
                  >
                    Remove
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {!locked && (
        <>
          <div className="flex flex-col gap-2">
            <h3 className="text-compact font-semibold">Add from this account’s questions</h3>
            {usable.filter((q) => !chosen.has(q.id)).length === 0 ? (
              <p className="text-small text-muted">
                {usable.length === 0
                  ? 'This account has no questions yet. Write one under Questions.'
                  : 'All of this account’s questions are in.'}
              </p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {usable
                  .filter((q) => !chosen.has(q.id))
                  .map((q) => (
                    <li key={q.id}>
                      <Button
                        size="sm"
                        onClick={() =>
                          setPicks((all) => [
                            ...all,
                            { questionId: q.id, title: q.title, type: q.type, points: 100 },
                          ])
                        }
                      >
                        + {q.title}
                      </Button>
                    </li>
                  ))}
              </ul>
            )}
          </div>
          {event.kind === 'HIRING' && (
            <GlobalSearch
              chosen={chosen}
              onAdd={(q) =>
                setPicks((all) => [
                  ...all,
                  { questionId: q.id, title: q.title, type: 'CODING', points: 100, global: true },
                ])
              }
            />
          )}
          {problem && (
            <p role="alert" className="text-danger">
              {problem}
            </p>
          )}
          <div>
            <Button onClick={() => void save()} loading={busy}>
              Save questions
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

/** The publishing checks, the price and the Publish button (CON-4, BILL-1). */
function PublishPanel({
  event,
  workspaceId,
  quote,
  onPublished,
}: {
  event: ManagedEvent;
  workspaceId: string;
  quote: Quote | null;
  onPublished: (e: ManagedEvent) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const ready = event.checklist.every((c) => c.ok);

  const paid = quote !== null && quote.totalPaise > 0 && quote.payable;

  async function publish() {
    setBusy(true);
    setProblem(null);
    try {
      if (paid) {
        // BILL-2: the draft publishes only once the payment is confirmed.
        const outcome = await payFor(workspaceId, event.id, { kind: 'PUBLISH' });
        if (!outcome.done) return setProblem(outcome.message);
        onPublished(await eventApi(workspaceId).get(event.id));
        toast({ title: 'Paid and published' });
        return;
      }
      const done = await eventApi(workspaceId).publish(event.id);
      onPublished(done);
      toast({ title: `Published` });
    } catch (err) {
      setProblem(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-1" aria-label="Checks">
        {event.checklist.map((c) => (
          <li key={c.key} className="flex items-start gap-2">
            <span aria-hidden className={c.ok ? 'text-success' : 'text-muted'}>
              {c.ok ? '✓' : '○'}
            </span>
            <span>
              {c.label}
              <span className="sr-only">{c.ok ? ' (done)' : ' (not yet)'}</span>
            </span>
          </li>
        ))}
      </ul>
      {quote && (
        <div className="rounded-panel border border-line p-4">
          {quote.usesFreeEvent ? (
            <p>
              Free: this uses one of your free {kindNoun(event.kind)}s ({quote.freeEventsLeft}{' '}
              left).
            </p>
          ) : (
            <table className="w-full text-compact">
              <tbody>
                {quote.lines.map((l) => (
                  <tr key={l.label}>
                    <td className="py-1">{l.label}</td>
                    <td className="py-1 text-right tabular-nums">{formatPaise(l.amountPaise)}</td>
                  </tr>
                ))}
                <tr className="border-t border-line font-semibold">
                  <td className="py-1">Total</td>
                  <td className="py-1 text-right tabular-nums">{formatPaise(quote.totalPaise)}</td>
                </tr>
              </tbody>
            </table>
          )}
          {!quote.usesFreeEvent && !quote.payable && (
            <p className="mt-2 text-small text-muted">
              Paid {kindNoun(event.kind)}s aren’t open yet. Stay within the free limits to publish
              now.
            </p>
          )}
        </div>
      )}
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      <div>
        <Button variant="primary" disabled={!ready} loading={busy} onClick={() => void publish()}>
          {paid ? `Pay ${formatPaise(quote.totalPaise)} and publish` : 'Publish'}
        </Button>
        {paid && (
          <p className="mt-2 text-small text-muted">
            Razorpay takes the payment: UPI, cards and net banking. It publishes once paid.
          </p>
        )}
      </div>
    </div>
  );
}

/** Everything about a draft contest or hiring test, on one page. */
export function EventEditor({
  initial,
  initialQuote,
  workspaceId,
  available,
  canEdit,
  timeZone,
  started = false,
  results,
  isOwner = false,
}: {
  /** Only the owner pays (docs/api-spec.md, section 12). */
  isOwner?: boolean;
  /** Has the event started? From the server clock. */
  started?: boolean;
  /** Shown under the editor once the contest has started (CON-11). */
  results?: React.ReactNode;
  initial: ManagedEvent;
  initialQuote: Quote | null;
  workspaceId: string;
  available: AuthoredSummary[];
  canEdit: boolean;
  timeZone: string;
}) {
  const router = useRouter();
  const [event, setEvent] = useState(initial);
  const [quote, setQuote] = useState(initialQuote);
  const [problem, setProblem] = useState<string | null>(null);
  const locked = !canEdit || event.status !== 'DRAFT';

  async function changed(next: ManagedEvent) {
    setEvent(next);
    if (next.status !== 'DRAFT' || !canEdit) return;
    try {
      setQuote(await eventApi(workspaceId).quote(next.id));
    } catch {
      setQuote(null);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete this draft ${kindNoun(event.kind)}? This can’t be undone.`)) return;
    try {
      const calls = eventApi(workspaceId);
      await calls.remove(event.id);
      router.push(calls.listHref);
    } catch (err) {
      setProblem(messageOf(err));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {event.status === 'PUBLISHED' && (
        <Notice tone="success" title="Published">
          Its details and questions are locked. You can still move the end later
          {started ? '' : `, or cancel it before it starts`}.
        </Notice>
      )}
      {event.status === 'CANCELLED' && (
        <Notice tone="danger" title="Cancelled">
          This {kindNoun(event.kind)} won’t take place.
        </Notice>
      )}
      {event.status === 'PUBLISHED' && canEdit && (
        <section aria-labelledby="manage-title" className="flex flex-col gap-3">
          <h2 id="manage-title" className="text-heading font-semibold">
            Timing
          </h2>
          <PublishedPanel
            event={event}
            workspaceId={workspaceId}
            timeZone={timeZone}
            started={started}
            onChanged={setEvent}
          />
        </section>
      )}
      {event.status === 'PUBLISHED' &&
        isOwner &&
        event.maxPeople !== null &&
        new Date(event.endsAt) > new Date() && (
          <section aria-labelledby="places-title" className="flex flex-col gap-3">
            <h2 id="places-title" className="text-heading font-semibold">
              Places
            </h2>
            <MorePlaces
              workspaceId={workspaceId}
              eventId={event.id}
              maxPeople={event.maxPeople}
              taken={event.registered}
              noun={kindNoun(event.kind)}
            />
          </section>
        )}
      {results}
      <section aria-labelledby="details-title" className="flex flex-col gap-3">
        <h2 id="details-title" className="text-heading font-semibold">
          Details
        </h2>
        <DetailsForm
          event={event}
          workspaceId={workspaceId}
          timeZone={timeZone}
          locked={locked}
          onSaved={(e) => void changed(e)}
        />
      </section>
      <section aria-labelledby="questions-title" className="flex flex-col gap-3">
        <h2 id="questions-title" className="text-heading font-semibold">
          Questions
        </h2>
        <QuestionPicker
          key={event.scoring ?? 'none'}
          event={event}
          workspaceId={workspaceId}
          available={available}
          locked={locked}
          onSaved={(e) => void changed(e)}
        />
      </section>
      {event.status === 'DRAFT' && canEdit && (
        <section aria-labelledby="publish-title" className="flex flex-col gap-3">
          <h2 id="publish-title" className="text-heading font-semibold">
            Publish
          </h2>
          <PublishPanel
            event={event}
            workspaceId={workspaceId}
            quote={quote}
            onPublished={(e) => {
              setEvent(e);
              router.refresh();
            }}
          />
          {problem && (
            <p role="alert" className="text-danger">
              {problem}
            </p>
          )}
          <div>
            <Button variant="danger" size="sm" onClick={() => void remove()}>
              Delete draft
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
