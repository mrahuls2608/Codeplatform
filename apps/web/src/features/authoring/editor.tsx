'use client';

import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { CodeEditor } from '@/features/questions/code-editor';
import {
  languageLabels,
  languageOrder,
  showValue,
  type Language,
} from '@/features/questions/labels';
import { ResultPanel } from '@/features/questions/result-panel';
import { Statement } from '@/features/questions/statement';
import type { Submission } from '@/features/questions/verdicts';
import { ApiError, createApiClient } from '@/lib/api-client';
import type { components } from '@/lib/api-types';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { TextArea } from '@/ui/text-area';
import { TextInput } from '@/ui/text-input';
import { RejudgeQuestion } from '@/features/admin/system-actions';
import { useToast } from '@/ui/toast';
import {
  decisionLabels,
  statusLabels,
  statusTones,
  valueTypes,
  type AuthoredQuestion,
} from './labels';

const api = createApiClient();

const selectClass =
  'h-(--control-height) rounded-control border border-control bg-surface px-3 text-body';

type Errors = Record<string, string>;
type UpdateBody = components['schemas']['UpdateQuestion'];

function errorsOf(e: unknown): { message: string; fields: Errors } {
  if (e instanceof ApiError) return { message: e.message, fields: e.fields };
  return { message: 'Something went wrong. Try again.', fields: {} };
}

/** Parses JSON typed by a person, or explains what's wrong. */
function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

function Section({ title, children, id }: { title: string; children: ReactNode; id: string }) {
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-6"
    >
      <h2 id={id} className="text-heading font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

export type EditorProps = {
  initial: AuthoredQuestion;
  isAdmin: boolean;
  isAuthor: boolean;
  /** Shown at the end, such as the reviewer's decision form. */
  footer?: ReactNode;
};

/** The question editor (ADMIN-1, REQ-1). Read-only when the question can't be changed now. */
export function QuestionEditor({ initial, isAdmin, isAuthor, footer }: EditorProps) {
  const [q, setQ] = useState(initial);
  const readOnly = !q.canEdit;

  return (
    <div className="flex flex-col gap-6">
      <StatusBar q={q} setQ={setQ} isAdmin={isAdmin} isAuthor={isAuthor} />
      <Details q={q} setQ={setQ} readOnly={readOnly} />
      {q.type === 'CODING' ? (
        <>
          <FunctionSection q={q} setQ={setQ} readOnly={readOnly} />
          <Tests q={q} setQ={setQ} readOnly={readOnly} />
          {(isAuthor || isAdmin) && <Reference q={q} setQ={setQ} />}
        </>
      ) : (
        <Options q={q} setQ={setQ} readOnly={readOnly} />
      )}
      {q.reviews.length > 0 && (
        <Section title="Reviews" id="reviews-title">
          <ol className="flex flex-col gap-3">
            {q.reviews.map((r) => (
              <li key={r.id} className="flex flex-col gap-1 border-l-2 border-line pl-3">
                <span className="flex items-center gap-2 text-small">
                  <Badge
                    tone={
                      r.decision === 'APPROVED'
                        ? 'success'
                        : r.decision === 'REJECTED'
                          ? 'danger'
                          : 'warning'
                    }
                  >
                    {decisionLabels[r.decision]}
                  </Badge>
                  <span className="text-muted">
                    {r.reviewer ?? 'A reviewer'} · {new Date(r.createdAt).toLocaleString()}
                  </span>
                </span>
                <p className="whitespace-pre-wrap">{r.comment}</p>
              </li>
            ))}
          </ol>
        </Section>
      )}
      {footer}
    </div>
  );
}

type Part = { q: AuthoredQuestion; setQ: (q: AuthoredQuestion) => void };

function StatusBar({ q, setQ, isAdmin, isAuthor }: Part & { isAdmin: boolean; isAuthor: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(run: () => Promise<AuthoredQuestion | undefined>, done: string) {
    setBusy(true);
    setError(null);
    try {
      const next = await run();
      if (next) setQ(next);
      if (done) toast({ title: done });
      router.refresh();
    } catch (e) {
      setError(errorsOf(e).message);
    } finally {
      setBusy(false);
    }
  }

  const askReason = (what: string) =>
    window.prompt(`Why ${what}? This goes in the audit log.`)?.trim();
  // An account's own questions stay private to it: never proposed, never published.
  const own = q.workspaceId !== null;
  const canPropose = !own && isAuthor && (q.status === 'DRAFT' || q.status === 'CHANGES_REQUESTED');
  const canPublish =
    !own &&
    isAdmin &&
    ['DRAFT', 'CHANGES_REQUESTED', 'SUBMITTED', 'ARCHIVED', 'PRIVATE'].includes(q.status);
  const canDelete = own
    ? q.canEdit
    : (isAuthor || isAdmin) && ['DRAFT', 'CHANGES_REQUESTED', 'REJECTED'].includes(q.status);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={statusTones[q.status]}>{statusLabels[q.status]}</Badge>
        <span className="text-small text-muted">
          {q.type === 'CODING' ? 'Coding question' : 'Multiple choice'} · revision {q.revision}
          {q.author && ` · by ${q.author}`}
        </span>
        {q.slug && q.status === 'PUBLISHED' && (
          <a href={`/questions/${q.slug}`} className="text-small">
            Open the public page
          </a>
        )}
        <span className="flex-1" />
        {canDelete && (
          <Button
            variant="danger"
            size="sm"
            disabled={busy}
            onClick={() => {
              if (!window.confirm('Delete this question? This can’t be undone.')) return;
              void act(async () => {
                await api.delete('/api/v1/authoring/questions/{id}', undefined, {
                  params: { id: q.id },
                });
                router.push(own ? `/w/${q.workspaceId}#questions` : '/my-questions');
                return undefined;
              }, 'Question deleted');
            }}
          >
            Delete
          </Button>
        )}
        {isAdmin && q.type === 'CODING' && ['PUBLISHED', 'ARCHIVED'].includes(q.status) && (
          <RejudgeQuestion id={q.id} title={q.title} />
        )}
        {isAdmin && q.status === 'PUBLISHED' && (
          <Button
            size="sm"
            disabled={busy}
            onClick={() => {
              const reason = askReason('archive it');
              if (reason)
                void act(
                  () =>
                    api.post(
                      '/api/v1/admin/questions/{id}/archive',
                      { reason },
                      { params: { id: q.id } },
                    ),
                  'Archived',
                );
            }}
          >
            Archive
          </Button>
        )}
        {canPublish && (
          <Button
            size="sm"
            variant={canPropose ? 'secondary' : 'primary'}
            disabled={busy || q.missing.length > 0}
            onClick={() => {
              const reason = askReason('publish it');
              if (reason)
                void act(
                  () =>
                    api.post(
                      '/api/v1/admin/questions/{id}/publish',
                      { reason },
                      { params: { id: q.id } },
                    ),
                  'Published',
                );
            }}
          >
            Publish
          </Button>
        )}
        {q.canProposeCopy && (
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                const copy = await api.post('/api/v1/authoring/questions/{id}/propose', undefined, {
                  params: { id: q.id },
                });
                toast({
                  title:
                    copy.status === 'SUBMITTED'
                      ? 'Copy sent for review'
                      : 'Copy saved to your proposals: finish it there',
                });
                router.push(`/my-questions/${copy.id}`);
                return undefined;
              }, '')
            }
          >
            Propose a copy for everyone
          </Button>
        )}
        {canPropose && (
          <Button
            variant="primary"
            size="sm"
            disabled={busy || q.missing.length > 0}
            onClick={() =>
              void act(
                () =>
                  api.post('/api/v1/authoring/questions/{id}/propose', undefined, {
                    params: { id: q.id },
                  }),
                'Sent for review',
              )
            }
          >
            Propose
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {q.missing.length > 0 && q.status !== 'PUBLISHED' && (
        <Notice
          tone="info"
          title={
            own
              ? 'Still needed before a contest can use it'
              : 'Still needed before it can be proposed'
          }
        >
          <ul className="list-disc pl-5">
            {q.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </Notice>
      )}
      {q.status === 'SUBMITTED' && isAuthor && (
        <p className="text-muted">
          A reviewer will look at it soon. It can’t be changed while it waits.
        </p>
      )}
    </div>
  );
}

function Details({ q, setQ, readOnly }: Part & { readOnly: boolean }) {
  const toast = useToast();
  const [form, setForm] = useState({
    title: q.title,
    statement: q.statement,
    difficulty: q.difficulty ?? '',
    topics: q.topics.join(', '),
    hints: q.hints.length ? q.hints : [''],
    solution: q.solution ?? '',
    compare: q.compare,
    timeLimitMs: String(q.timeLimitMs),
    memoryLimitMb: String(q.memoryLimitMb),
  });
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    setMessage(null);
    try {
      const next = await api.patch(
        '/api/v1/authoring/questions/{id}',
        {
          title: form.title,
          statement: form.statement,
          ...(form.difficulty && { difficulty: form.difficulty as 'EASY' | 'MEDIUM' | 'HARD' }),
          topics: form.topics
            .split(',')
            .map((t) => t.trim().toLowerCase().replaceAll(' ', '-'))
            .filter(Boolean),
          hints: form.hints.map((h) => h.trim()).filter(Boolean),
          solution: form.solution.trim() || null,
          ...(q.type === 'CODING' && {
            compare: form.compare,
            timeLimitMs: Number(form.timeLimitMs),
            memoryLimitMb: Number(form.memoryLimitMb),
          }),
        },
        { params: { id: q.id } },
      );
      setQ(next);
      toast({ title: 'Saved' });
    } catch (e) {
      const { message, fields } = errorsOf(e);
      setErrors(fields);
      setMessage(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Question" id="details-title">
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4" noValidate>
        <fieldset disabled={readOnly} className="flex flex-col gap-4">
          <Field label="Title" error={errors.title}>
            <TextInput
              value={form.title}
              onChange={(e) => set({ title: e.target.value })}
              maxLength={120}
            />
          </Field>
          <Field
            label="Statement"
            hint="Markdown. Use **bold**, `code`, lists and links. HTML isn’t shown."
            error={errors.statement}
          >
            <TextArea
              rows={10}
              value={form.statement}
              onChange={(e) => set({ statement: e.target.value })}
              className="font-mono text-small"
            />
          </Field>
          <div>
            <Button type="button" size="sm" variant="quiet" onClick={() => setPreview((p) => !p)}>
              {preview ? 'Hide the preview' : 'Preview the statement'}
            </Button>
            {preview && (
              <div className="mt-2 rounded-control border border-line p-4">
                <Statement text={form.statement || '_Nothing yet._'} />
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-4">
            <label className="flex flex-col gap-1 text-compact font-medium">
              Difficulty
              <select
                value={form.difficulty}
                onChange={(e) => set({ difficulty: e.target.value })}
                className={selectClass}
              >
                <option value="">Choose…</option>
                <option value="EASY">Easy</option>
                <option value="MEDIUM">Medium</option>
                <option value="HARD">Hard</option>
              </select>
            </label>
            <div className="min-w-60 flex-1">
              <Field
                label="Topics"
                hint="Up to 5, separated by commas, like arrays, hash-map."
                error={errors.topics}
              >
                <TextInput value={form.topics} onChange={(e) => set({ topics: e.target.value })} />
              </Field>
            </div>
          </div>
          {q.type === 'CODING' && (
            <div className="flex flex-wrap gap-4">
              <label className="flex flex-col gap-1 text-compact font-medium">
                Answers compared
                <select
                  value={form.compare}
                  onChange={(e) => set({ compare: e.target.value as 'EXACT' | 'UNORDERED' })}
                  className={selectClass}
                >
                  <option value="EXACT">Exactly</option>
                  <option value="UNORDERED">In any order (lists)</option>
                </select>
              </label>
              <Field label="Time limit (ms)" hint="500 to 10,000" error={errors.timeLimitMs}>
                <TextInput
                  inputMode="numeric"
                  value={form.timeLimitMs}
                  onChange={(e) => set({ timeLimitMs: e.target.value })}
                />
              </Field>
              <Field label="Memory (MB)" hint="64 to 512" error={errors.memoryLimitMb}>
                <TextInput
                  inputMode="numeric"
                  value={form.memoryLimitMb}
                  onChange={(e) => set({ memoryLimitMb: e.target.value })}
                />
              </Field>
            </div>
          )}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-compact font-medium">Hints, shown one at a time</legend>
            {form.hints.map((hint, i) => (
              <div key={i} className="flex items-start gap-2">
                <TextArea
                  aria-label={`Hint ${i + 1}`}
                  rows={2}
                  value={hint}
                  onChange={(e) =>
                    set({ hints: form.hints.map((h, j) => (j === i ? e.target.value : h)) })
                  }
                />
                <Button
                  type="button"
                  size="sm"
                  variant="quiet"
                  aria-label={`Remove hint ${i + 1}`}
                  onClick={() => set({ hints: form.hints.filter((_, j) => j !== i) })}
                >
                  Remove
                </Button>
              </div>
            ))}
            {form.hints.length < 5 && (
              <div>
                <Button type="button" size="sm" onClick={() => set({ hints: [...form.hints, ''] })}>
                  Add a hint
                </Button>
              </div>
            )}
          </fieldset>
          <Field
            label={q.type === 'CODING' ? 'Written solution' : 'Explanation'}
            optional={q.type === 'CODING'}
            hint={q.type === 'MCQ' ? 'Shown in the report after a mock test.' : 'Markdown.'}
            error={errors.solution}
          >
            <TextArea
              rows={5}
              value={form.solution}
              onChange={(e) => set({ solution: e.target.value })}
              className="font-mono text-small"
            />
          </Field>
        </fieldset>
        {message && (
          <p role="alert" className="text-danger">
            {message}
          </p>
        )}
        {!readOnly && (
          <div>
            <Button type="submit" variant="primary" loading={busy}>
              Save
            </Button>
          </div>
        )}
      </form>
    </Section>
  );
}

function FunctionSection({ q, setQ, readOnly }: Part & { readOnly: boolean }) {
  const toast = useToast();
  const start = q.signature ?? {
    name: 'solve',
    params: [{ name: 'nums', type: 'int[]' }],
    returns: 'int',
  };
  const [name, setName] = useState(start.name);
  const [params, setParams] = useState<{ name: string; type: string }[]>(start.params);
  const [returns, setReturns] = useState<string>(start.returns);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      setQ(
        await api.patch(
          '/api/v1/authoring/questions/{id}',
          { signature: { name, params, returns } as UpdateBody['signature'] },
          { params: { id: q.id } },
        ),
      );
      toast({ title: 'Function saved' });
    } catch (e) {
      const { message, fields } = errorsOf(e);
      setMessage(Object.values(fields)[0] ?? message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Function" id="function-title">
      <p className="text-muted">
        People write this one function. Names use camelCase; Python and C get snake_case
        automatically.
      </p>
      <fieldset disabled={readOnly} className="flex flex-col gap-3">
        <Field label="Function name">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} className="font-mono" />
        </Field>
        <table className="text-compact">
          <caption className="mb-1 text-left font-medium">Parameters</caption>
          <thead className="text-small text-muted">
            <tr>
              <th scope="col" className="pr-2 text-left font-medium">
                Name
              </th>
              <th scope="col" className="pr-2 text-left font-medium">
                Type
              </th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {params.map((p, i) => (
              <tr key={i}>
                <td className="py-1 pr-2">
                  <TextInput
                    aria-label={`Parameter ${i + 1} name`}
                    value={p.name}
                    className="font-mono"
                    onChange={(e) =>
                      setParams(
                        params.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                      )
                    }
                  />
                </td>
                <td className="py-1 pr-2">
                  <select
                    aria-label={`Parameter ${i + 1} type`}
                    value={p.type}
                    onChange={(e) =>
                      setParams(
                        params.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)),
                      )
                    }
                    className={selectClass}
                  >
                    {valueTypes.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </td>
                <td className="py-1">
                  {params.length > 1 && (
                    <Button
                      size="sm"
                      variant="quiet"
                      aria-label={`Remove parameter ${i + 1}`}
                      onClick={() => setParams(params.filter((_, j) => j !== i))}
                    >
                      Remove
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex flex-wrap items-end gap-3">
          {params.length < 8 && (
            <Button
              size="sm"
              onClick={() =>
                setParams([...params, { name: `arg${params.length + 1}`, type: 'int' }])
              }
            >
              Add a parameter
            </Button>
          )}
          <label className="flex flex-col gap-1 text-compact font-medium">
            Returns
            <select
              value={returns}
              onChange={(e) => setReturns(e.target.value)}
              className={selectClass}
            >
              {valueTypes.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>
      {message && (
        <p role="alert" className="text-danger">
          {message}
        </p>
      )}
      {!readOnly && (
        <div>
          <Button variant="primary" loading={busy} onClick={() => void save()}>
            Save the function
          </Button>
        </div>
      )}
    </Section>
  );
}

function Tests({ q, setQ, readOnly }: Part & { readOnly: boolean }) {
  const toast = useToast();
  const [args, setArgs] = useState('');
  const [expected, setExpected] = useState('');
  const [isSample, setIsSample] = useState(q.tests.length === 0);
  const [explanation, setExplanation] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [zipMessage, setZipMessage] = useState<string | null>(null);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const a = parseJson(args);
    const x = parseJson(expected);
    const local: Errors = {};
    if (!a.ok || !Array.isArray(a.value))
      local.args = 'Write the arguments as a JSON list, like [[1, 2], 3].';
    if (!x.ok) local.expected = 'Write the answer as JSON, like 5 or "abc".';
    setErrors(local);
    if (Object.keys(local).length > 0 || !a.ok || !x.ok) return;
    setBusy(true);
    try {
      setQ(
        await api.post(
          '/api/v1/authoring/questions/{id}/tests',
          {
            isSample,
            args: a.value as unknown[],
            expected: x.value,
            explanation: explanation.trim() || null,
          },
          { params: { id: q.id } },
        ),
      );
      setArgs('');
      setExpected('');
      setExplanation('');
      toast({ title: 'Test added' });
    } catch (e) {
      setErrors(errorsOf(e).fields);
    } finally {
      setBusy(false);
    }
  }

  async function remove(testId: string, position: number) {
    if (!window.confirm(`Remove test ${position}?`)) return;
    try {
      setQ(
        await api.delete('/api/v1/authoring/questions/{id}/tests/{testId}', undefined, {
          params: { id: q.id, testId },
        }),
      );
    } catch (e) {
      toast({ title: 'Couldn’t remove it', description: errorsOf(e).message });
    }
  }

  async function toggleSample(testId: string, next: boolean) {
    try {
      setQ(
        await api.patch(
          '/api/v1/authoring/questions/{id}/tests/{testId}',
          { isSample: next },
          { params: { id: q.id, testId } },
        ),
      );
    } catch (e) {
      toast({ title: 'Couldn’t change it', description: errorsOf(e).message });
    }
  }

  async function importZip(file: File, dryRun: boolean) {
    setZipMessage(null);
    const response = await fetch(
      `/api/v1/authoring/questions/${q.id}/tests/import${dryRun ? '?dryRun=true' : ''}`,
      { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: file },
    );
    const body = (await response.json().catch(() => null)) as
      { added: number } | { error: { message: string; fields?: Errors } } | null;
    if (!response.ok || !body || 'error' in body) {
      const err = body && 'error' in body ? body.error : null;
      setZipMessage(Object.values(err?.fields ?? {})[0] ?? err?.message ?? 'The import failed.');
      return;
    }
    if (dryRun) setZipMessage(`${body.added} tests look right. Import them when ready.`);
    else {
      setQ(await api.get('/api/v1/authoring/questions/{id}', { params: { id: q.id } }));
      setZipMessage(`${body.added} hidden tests added.`);
    }
  }

  return (
    <Section title={`Tests (${q.tests.length})`} id="tests-title">
      <p className="text-muted">
        Examples are shown with the question. Hidden tests are never shown to anyone solving it.
      </p>
      {q.tests.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-compact">
            <thead className="border-b border-line text-small text-muted">
              <tr>
                <th scope="col" className="py-2 pr-3 font-medium">
                  #
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Example
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Arguments
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Expected
                </th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {q.tests.map((t) => (
                <tr key={t.id} className="border-b border-line last:border-0">
                  <th scope="row" className="py-2 pr-3 font-normal">
                    {t.position}
                  </th>
                  <td className="py-2 pr-3">
                    <input
                      type="checkbox"
                      aria-label={`Test ${t.position} is an example`}
                      checked={t.isSample}
                      disabled={readOnly}
                      onChange={(e) => void toggleSample(t.id, e.target.checked)}
                    />
                  </td>
                  <td
                    className="max-w-80 truncate py-2 pr-3 font-mono"
                    title={JSON.stringify(t.args)}
                  >
                    {t.args.map(showValue).join(', ')}
                  </td>
                  <td className="max-w-40 truncate py-2 pr-3 font-mono">{showValue(t.expected)}</td>
                  <td className="py-2 text-right">
                    {!readOnly && (
                      <Button
                        size="sm"
                        variant="quiet"
                        aria-label={`Remove test ${t.position}`}
                        onClick={() => void remove(t.id, t.position)}
                      >
                        Remove
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!readOnly && (
        <>
          <form
            onSubmit={(e) => void add(e)}
            className="flex flex-col gap-3 border-t border-line pt-4"
            noValidate
          >
            <h3 className="font-semibold">Add a test</h3>
            <Field
              label="Arguments"
              hint="A JSON list with one value per parameter. long values go in quotes."
              error={errors.args}
            >
              <TextInput
                value={args}
                onChange={(e) => setArgs(e.target.value)}
                className="font-mono"
                placeholder="[[1, 4, 7], 6]"
              />
            </Field>
            <Field label="Expected answer" hint="JSON" error={errors.expected}>
              <TextInput
                value={expected}
                onChange={(e) => setExpected(e.target.value)}
                className="font-mono"
                placeholder="5"
              />
            </Field>
            <label className="flex items-center gap-2 text-compact">
              <input
                type="checkbox"
                checked={isSample}
                onChange={(e) => setIsSample(e.target.checked)}
              />
              Show it as an example
            </label>
            {isSample && (
              <Field label="Explanation" optional>
                <TextInput value={explanation} onChange={(e) => setExplanation(e.target.value)} />
              </Field>
            )}
            <div>
              <Button type="submit" loading={busy}>
                Add the test
              </Button>
            </div>
          </form>
          <ZipImport onImport={importZip} message={zipMessage} />
        </>
      )}
    </Section>
  );
}

function ZipImport({
  onImport,
  message,
}: {
  onImport: (file: File, dryRun: boolean) => Promise<void>;
  message: string | null;
}) {
  const [file, setFile] = useState<File | null>(null);
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-4">
      <h3 className="font-semibold">Import hidden tests from a ZIP</h3>
      <p className="text-small text-muted">
        Pairs named like <code>01.in.json</code> (the arguments list) and <code>01.out.json</code>{' '}
        (the answer), up to 200 tests in all.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="file"
          accept=".zip,application/zip"
          aria-label="ZIP file"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <Button size="sm" disabled={!file} onClick={() => file && void onImport(file, true)}>
          Check it
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={!file}
          onClick={() => file && void onImport(file, false)}
        >
          Import
        </Button>
      </div>
      {message && (
        <p role="status" className="text-small">
          {message}
        </p>
      )}
    </div>
  );
}

function Reference({ q, setQ }: Part) {
  const [language, setLanguage] = useState<Language>('PYTHON');
  const [code, setCode] = useState('');
  const [submission, setSubmission] = useState<Submission | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!code.trim()) return setError('Write the solution first.');
    setBusy(true);
    setError(null);
    try {
      const created = await api.post(
        '/api/v1/submissions',
        { questionId: q.id, attemptId: null, reference: true, mode: 'SUBMIT', language, code },
        { headers: { 'Idempotency-Key': crypto.randomUUID() } },
      );
      setSubmission({ ...created, code, compileOutput: null, tests: [] });
      for (let i = 0; i < 120; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const latest = await api.get('/api/v1/submissions/{id}', { params: { id: created.id } });
        setSubmission(latest);
        if (latest.status === 'DONE') break;
      }
      setQ(await api.get('/api/v1/authoring/questions/{id}', { params: { id: q.id } }));
    } catch (e) {
      setError(errorsOf(e).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Reference solution" id="reference-title">
      <p className="text-muted">
        A correct solution, judged against every test. It has to pass on the current tests before
        the question can be proposed.{' '}
        {q.referenceAccepted ? (
          <Badge tone="success">Accepted on revision {q.revision}</Badge>
        ) : (
          <Badge tone="warning">Not accepted yet</Badge>
        )}
      </p>
      <label className="flex w-fit flex-col gap-1 text-compact font-medium">
        Language
        <select
          value={language}
          onChange={(e) => setLanguage(e.target.value as Language)}
          className={selectClass}
        >
          {languageOrder.map((l) => (
            <option key={l} value={l}>
              {languageLabels[l]}
            </option>
          ))}
        </select>
      </label>
      <div data-style="code" className="h-72 overflow-hidden rounded-control border border-line">
        <CodeEditor
          value={code}
          language={language}
          onChange={setCode}
          onRun={() => void send()}
          onSubmit={() => void send()}
          label={`Reference solution in ${languageLabels[language]}`}
        />
      </div>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <div>
        <Button variant="primary" loading={busy} onClick={() => void send()}>
          Judge the reference solution
        </Button>
      </div>
      {submission && <ResultPanel submission={submission} />}
    </Section>
  );
}

function Options({ q, setQ, readOnly }: Part & { readOnly: boolean }) {
  const toast = useToast();
  const [options, setOptions] = useState(
    q.options.length
      ? q.options.map(({ body, isCorrect }) => ({ body, isCorrect }))
      : [
          { body: '', isCorrect: true },
          { body: '', isCorrect: false },
        ],
  );
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      setQ(
        await api.put(
          '/api/v1/authoring/questions/{id}/options',
          { options },
          { params: { id: q.id } },
        ),
      );
      toast({ title: 'Options saved' });
    } catch (e) {
      const { message, fields } = errorsOf(e);
      setMessage(Object.values(fields)[0] ?? message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Options" id="options-title">
      <fieldset disabled={readOnly} className="flex flex-col gap-2">
        <legend className="sr-only">Options</legend>
        {options.map((o, i) => (
          <div key={i} className="flex items-center gap-2">
            <input
              type="checkbox"
              aria-label={`Option ${i + 1} is correct`}
              checked={o.isCorrect}
              onChange={(e) =>
                setOptions(
                  options.map((x, j) => (j === i ? { ...x, isCorrect: e.target.checked } : x)),
                )
              }
            />
            <TextInput
              aria-label={`Option ${i + 1}`}
              value={o.body}
              onChange={(e) =>
                setOptions(options.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))
              }
            />
            {options.length > 2 && (
              <Button
                size="sm"
                variant="quiet"
                aria-label={`Remove option ${i + 1}`}
                onClick={() => setOptions(options.filter((_, j) => j !== i))}
              >
                Remove
              </Button>
            )}
          </div>
        ))}
      </fieldset>
      <p className="text-small text-muted">
        Tick every correct option. People must choose exactly those.
      </p>
      {message && (
        <p role="alert" className="text-danger">
          {message}
        </p>
      )}
      {!readOnly && (
        <div className="flex gap-2">
          {options.length < 6 && (
            <Button
              size="sm"
              onClick={() => setOptions([...options, { body: '', isCorrect: false }])}
            >
              Add an option
            </Button>
          )}
          <Button variant="primary" size="sm" loading={busy} onClick={() => void save()}>
            Save the options
          </Button>
        </div>
      )}
    </Section>
  );
}
