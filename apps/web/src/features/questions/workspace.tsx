'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Tabs } from '@/ui/tabs';
import { CodeEditor } from './code-editor';
import {
  difficultyLabels,
  difficultyTones,
  languageLabels,
  languageOrder,
  showValue,
  topicLabel,
  type Language,
  type QuestionDetail,
} from './labels';
import { ResultPanel } from './result-panel';
import { loadCode, loadLanguage, saveCode, saveLanguage } from './saved-code';
import { Statement } from './statement';
import {
  statusText,
  verdictLabels,
  verdictTones,
  type Submission,
  type SubmissionSummary,
} from './verdicts';

const api = createApiClient();
const POLL_MS = 1000;
const POLL_LIMIT = 120;
const splitKey = 'cp:split';

export type WorkspaceProps = {
  question: QuestionDetail;
  userId: string | null;
  signInHref: string;
  /** Set inside a mock test: Submits count for the test, and hints stay hidden (AC-MOCK-2.2). */
  attemptId?: string;
  /** Told when a Submit is accepted for judging, so a test can mark the question answered. */
  onSubmitted?: () => void;
  /** Shown under the title instead of difficulty and topics (contests show points). */
  meta?: React.ReactNode;
  /** A way back, shown even inside a test (contests link to their page). */
  back?: { href: string; label: string };
  /** The question's chat room (CHAT-1); only on the public question page. */
  chat?: React.ReactNode;
};

/** The coding screen: question on the left, editor and result on the right. */
/** Reads browser storage after hydration; the server and first paint see `fallback`. */
function useStored<T>(read: () => T, fallback: T): T {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener('storage', onChange);
      return () => window.removeEventListener('storage', onChange);
    },
    read,
    () => fallback,
  );
}

export function Workspace({
  question,
  userId,
  signInHref,
  attemptId,
  onSubmitted,
  meta,
  back,
  chat,
}: WorkspaceProps) {
  const inTest = attemptId !== undefined;
  const storedLanguage = useStored(loadLanguage, null);
  const [chosen, setChosen] = useState<Language | null>(null);
  const language = chosen ?? storedLanguage ?? 'PYTHON';
  // Edits made on this page, per language; otherwise the saved code, then the starter.
  const [edits, setEdits] = useState<Partial<Record<Language, string>>>({});
  const storedCode = useStored(() => loadCode(userId, question.id, language), null);
  const code = edits[language] ?? storedCode ?? question.starterCode[language];
  const [submission, setSubmission] = useState<Submission | null>(null);
  const [busy, setBusy] = useState<'RUN' | 'SUBMIT' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const storedSplit = useStored(() => Number(localStorage.getItem(splitKey)) || 50, 50);
  const [dragged, setDragged] = useState<number | null>(null);
  const split = dragged ?? (storedSplit >= 25 && storedSplit <= 75 ? storedSplit : 50);
  const [history, setHistory] = useState<SubmissionSummary[] | null>(null);
  const polling = useRef(0);

  const changeLanguage = (next: Language) => {
    setChosen(next);
    saveLanguage(next);
  };

  const changeCode = (next: string) => {
    setEdits((all) => ({ ...all, [language]: next }));
    saveCode(userId, question.id, language, next === question.starterCode[language] ? null : next);
  };

  const reset = () => {
    if (!window.confirm(`Replace your ${languageLabels[language]} code with the starter code?`))
      return;
    saveCode(userId, question.id, language, null);
    setEdits((all) => ({ ...all, [language]: question.starterCode[language] }));
  };

  const loadHistory = useCallback(async () => {
    if (!userId) return;
    try {
      const { submissions } = await api.get('/api/v1/submissions', {
        query: {
          questionId: question.id,
          mode: 'SUBMIT',
          ...(attemptId !== undefined && { attemptId }),
        },
      });
      setHistory(submissions);
    } catch {
      setHistory([]);
    }
  }, [attemptId, question.id, userId]);

  useEffect(() => () => void (polling.current += 1), []);

  async function follow(id: string) {
    const ticket = (polling.current += 1);
    for (let i = 0; i < POLL_LIMIT; i++) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      if (ticket !== polling.current) return;
      try {
        const latest = await api.get('/api/v1/submissions/{id}', { params: { id } });
        if (ticket !== polling.current) return;
        setSubmission(latest);
        if (latest.status === 'DONE') return latest;
      } catch (e) {
        if (e instanceof ApiError && e.code !== 'NETWORK_ERROR') throw e;
      }
    }
    setError('The judge is taking longer than usual. Your result will appear in Submissions.');
  }

  async function send(mode: 'RUN' | 'SUBMIT') {
    if (!userId || busy) return;
    if (code.trim() === '') return setError('Write some code first.');
    setBusy(mode);
    setError(null);
    try {
      const created = await api.post(
        '/api/v1/submissions',
        {
          questionId: question.id,
          attemptId: attemptId ?? null,
          reference: false,
          mode,
          language,
          code,
        },
        { headers: { 'Idempotency-Key': crypto.randomUUID() } },
      );
      setSubmission({ ...created, code, compileOutput: null, tests: [] });
      if (mode === 'SUBMIT') onSubmitted?.();
      const done = await follow(created.id);
      if (done && mode === 'SUBMIT') void loadHistory();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(null);
    }
  }

  async function open(id: string) {
    try {
      setSubmission(await api.get('/api/v1/submissions/{id}', { params: { id } }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not open that submission.');
    }
  }

  const moveSplit = (to: number) => {
    const clamped = Math.min(75, Math.max(25, Math.round(to)));
    setDragged(clamped);
    localStorage.setItem(splitKey, String(clamped));
  };

  const onDividerKey = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowLeft') moveSplit(split - 5);
    else if (event.key === 'ArrowRight') moveSplit(split + 5);
    else return;
    event.preventDefault();
  };

  const onDividerDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.parentElement!.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => moveSplit(((e.clientX - box.left) / box.width) * 100);
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  };

  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = mac ? '⌘' : 'Ctrl';

  const questionTab = (
    <div className="flex flex-col gap-5">
      <Statement text={question.statement} />
      {question.samples.map((sample, i) => (
        <section key={i} aria-label={`Example ${i + 1}`} className="flex flex-col gap-1">
          <h2 className="font-semibold">Example {i + 1}</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-control bg-sunken p-3 font-mono text-small">
            {question.signature.params.map((p, j) => (
              <div key={p.name} className="contents">
                <dt className="text-muted">{p.name}</dt>
                <dd className="break-all">{showValue(sample.args[j])}</dd>
              </div>
            ))}
            <dt className="text-muted">returns</dt>
            <dd className="break-all">{showValue(sample.expected)}</dd>
          </dl>
          {sample.explanation && <p className="text-small text-muted">{sample.explanation}</p>}
        </section>
      ))}
      <section aria-label="Limits" className="text-small text-muted">
        Time limit {question.timeLimitMs / 1000} s · Memory {question.memoryLimitMb} MB
        {question.compare === 'UNORDERED' && ' · Any order of the answer is accepted'}
        <span className="block">
          Java gets 2× the time, Python 3×, JavaScript and TypeScript 2×.
        </span>
      </section>
    </div>
  );

  const submissionsTab = !userId ? (
    <p className="text-muted">
      <Link href={signInHref}>Sign in</Link> to see your submissions.
    </p>
  ) : history === null ? (
    <p className="text-muted">Loading…</p>
  ) : history.length === 0 ? (
    <p className="text-muted">No submissions yet. Submit checks every test.</p>
  ) : (
    <ul className="flex flex-col divide-y divide-line">
      {history.map((s) => (
        <li key={s.id}>
          <button
            type="button"
            onClick={() => void open(s.id)}
            className="flex w-full cursor-pointer items-center gap-3 py-2 text-left hover:bg-sunken"
          >
            {s.verdict ? (
              <Badge tone={verdictTones[s.verdict]}>{verdictLabels[s.verdict]}</Badge>
            ) : (
              <span className="text-muted">{statusText(s)}</span>
            )}
            <span className="text-small">{languageLabels[s.language]}</span>
            <span className="flex-1" />
            <time className="text-small text-muted" dateTime={s.receivedAt}>
              {new Date(s.receivedAt).toLocaleString()}
            </time>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div
      className="grid flex-1 grid-rows-[auto_1fr] md:grid-cols-[var(--split)_auto_1fr] md:grid-rows-1"
      style={{ '--split': `${split}%` } as React.CSSProperties}
    >
      <section
        aria-labelledby="question-title"
        className="flex min-w-0 flex-col gap-3 overflow-auto p-4"
      >
        <div className="flex flex-col gap-2">
          {back ? (
            <Link href={back.href} className="text-small">
              ← {back.label}
            </Link>
          ) : (
            !inTest && (
              <Link href="/questions" className="text-small">
                ← Questions
              </Link>
            )
          )}
          <h1 id="question-title" className="text-heading font-semibold">
            {question.title}
          </h1>
          {meta ?? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={difficultyTones[question.difficulty]}>
                {difficultyLabels[question.difficulty]}
              </Badge>
              {question.solved && !inTest && <Badge tone="success">Solved</Badge>}
              <span className="text-small text-muted">
                {question.topics.map(topicLabel).join(', ')}
              </span>
            </div>
          )}
        </div>
        <Tabs
          label="Question"
          onValueChange={(tab) => tab === 'submissions' && void loadHistory()}
          tabs={[
            { value: 'question', label: 'Question', content: questionTab },
            ...(!inTest && (question.hintCount > 0 || question.hasSolution)
              ? [
                  {
                    value: 'help',
                    label: 'Hints',
                    content: (
                      <Help question={question} signInHref={signInHref} signedIn={!!userId} />
                    ),
                  },
                ]
              : []),
            { value: 'submissions', label: 'Submissions', content: submissionsTab },
            ...(chat && !inTest ? [{ value: 'chat', label: 'Chat', content: chat }] : []),
          ]}
        />
      </section>

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the question and the editor"
        aria-valuemin={25}
        aria-valuemax={75}
        aria-valuenow={split}
        tabIndex={0}
        onKeyDown={onDividerKey}
        onPointerDown={onDividerDrag}
        className="hidden w-1.5 cursor-col-resize bg-line hover:bg-accent focus-visible:bg-accent md:block"
      />

      <div className="flex min-w-0 flex-col border-t border-line md:border-t-0">
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <label className="flex items-center gap-2 text-small">
            <span className="sr-only">Language</span>
            <select
              value={language}
              onChange={(e) => changeLanguage(e.target.value as Language)}
              className="h-8 rounded-control border border-control bg-surface px-2"
            >
              {languageOrder.map((l) => (
                <option key={l} value={l}>
                  {languageLabels[l]}
                </option>
              ))}
            </select>
          </label>
          <span className="flex-1" />
          <Button size="sm" variant="quiet" onClick={reset}>
            Reset
          </Button>
        </div>
        <div className="min-h-80 flex-1 border-b border-line">
          <CodeEditor
            value={code}
            language={language}
            onChange={changeCode}
            onRun={() => void send('RUN')}
            onSubmit={() => void send('SUBMIT')}
            label={`${languageLabels[language]} code`}
          />
        </div>
        <section aria-label="Result" className="max-h-[45vh] overflow-auto bg-sunken p-4">
          {error && (
            <p role="alert" className="mb-3 text-danger">
              {error}
            </p>
          )}
          <ResultPanel submission={submission} />
        </section>
        <div className="flex items-center gap-2 border-t border-line px-3 py-2">
          {!userId && (
            <span className="text-small text-muted">
              <Link href={signInHref}>Sign in</Link> to run your code.
            </span>
          )}
          <span className="flex-1" />
          <Button
            onClick={() => void send('RUN')}
            disabled={!userId || busy !== null}
            title={`Run the examples (${mod} + ')`}
          >
            {busy === 'RUN' ? 'Running…' : 'Run'}
          </Button>
          <Button
            variant="primary"
            onClick={() => void send('SUBMIT')}
            disabled={!userId || busy !== null}
            title={`Submit (${mod} + Enter)`}
          >
            {busy === 'SUBMIT' ? 'Submitting…' : 'Submit'}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Hints one at a time, then the solution (AC-PRAC-4.1). */
function Help({
  question,
  signedIn,
  signInHref,
}: {
  question: QuestionDetail;
  signedIn: boolean;
  signInHref: string;
}) {
  const [hints, setHints] = useState<string[]>([]);
  const [solution, setSolution] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!signedIn)
    return (
      <p className="text-muted">
        <Link href={signInHref}>Sign in</Link> to see hints.
      </p>
    );

  const next = async () => {
    try {
      const hint = await api.get('/api/v1/questions/{slug}/hints/{number}', {
        params: { slug: question.slug, number: String(hints.length + 1) },
      });
      setHints([...hints, hint.text]);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load the hint.');
    }
  };
  const showSolution = async () => {
    if (!window.confirm('Show the solution? Try the hints first.')) return;
    try {
      setSolution(
        (await api.get('/api/v1/questions/{slug}/solution', { params: { slug: question.slug } }))
          .text,
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load the solution.');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {hints.map((text, i) => (
        <section key={i} aria-label={`Hint ${i + 1}`} className="rounded-control bg-sunken p-3">
          <h2 className="mb-1 text-small font-semibold">
            Hint {i + 1} of {question.hintCount}
          </h2>
          <Statement text={text} />
        </section>
      ))}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {hints.length < question.hintCount && (
          <Button onClick={() => void next()}>
            {hints.length === 0 ? 'Show a hint' : 'Show the next hint'}
          </Button>
        )}
        {question.hasSolution && solution === null && (
          <Button variant="quiet" onClick={() => void showSolution()}>
            Show the solution
          </Button>
        )}
      </div>
      {solution !== null && (
        <section aria-label="Solution" className="rounded-control border border-line p-3">
          <h2 className="mb-1 font-semibold">Solution</h2>
          <Statement text={solution} />
        </section>
      )}
    </div>
  );
}
