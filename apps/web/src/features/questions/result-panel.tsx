import { Badge } from '@/ui/badge';
import { showValue } from './labels';
import { statusText, verdictLabels, verdictTones, type Submission } from './verdicts';

/** What the judge said about one Run or Submit. */
export function ResultPanel({ submission }: { submission: Submission | null }) {
  if (!submission)
    return (
      <p className="text-muted">
        Run checks your code against the examples. Submit checks every test.
      </p>
    );
  const done = submission.status === 'DONE';
  // Hiring tests keep Submit results from the candidate (HIRE-6).
  if (done && submission.mode === 'SUBMIT' && submission.verdict === null)
    return (
      <p className="text-muted" aria-live="polite">
        Submitted. The company sees how it did; you can keep improving it and submit again.
      </p>
    );
  return (
    <div className="flex flex-col gap-3" aria-live="polite" aria-busy={!done}>
      <div className="flex flex-wrap items-center gap-3">
        {done && submission.verdict ? (
          <Badge tone={verdictTones[submission.verdict]}>{verdictLabels[submission.verdict]}</Badge>
        ) : (
          <span className="text-muted">{statusText(submission)}</span>
        )}
        {done && submission.verdict !== 'COMPILE_ERROR' && (
          <span className="text-small text-muted">
            {submission.testsPassed} of {submission.testsTotal} tests passed
            {submission.timeMs !== null && ` · ${submission.timeMs} ms`}
            {submission.memoryKb !== null && ` · ${Math.round(submission.memoryKb / 1024)} MB`}
          </span>
        )}
      </div>
      {submission.compileOutput && (
        <pre className="max-h-60 overflow-auto rounded-control bg-sunken p-3 text-small whitespace-pre-wrap">
          {submission.compileOutput}
        </pre>
      )}
      {submission.tests.length > 0 && (
        <ol className="flex flex-col gap-2">
          {submission.tests.map((t) => (
            <li key={t.position} className="rounded-control border border-line p-3">
              <div className="flex items-center gap-2">
                <span className="font-medium">
                  {t.isSample ? `Example ${t.position}` : `Test ${t.position}`}
                </span>
                <Badge tone={verdictTones[t.verdict]}>{verdictLabels[t.verdict]}</Badge>
                {t.timeMs !== null && <span className="text-small text-muted">{t.timeMs} ms</span>}
              </div>
              {t.isSample && (
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-small">
                  {t.args && (
                    <>
                      <dt className="text-muted">Input</dt>
                      <dd className="font-mono break-all">{t.args.map(showValue).join(', ')}</dd>
                    </>
                  )}
                  <dt className="text-muted">Expected</dt>
                  <dd className="font-mono break-all">{showValue(t.expected)}</dd>
                  <dt className="text-muted">Returned</dt>
                  <dd className="font-mono break-all">
                    {t.returned === undefined || t.returned === null ? '—' : showValue(t.returned)}
                  </dd>
                  {t.printed ? (
                    <>
                      <dt className="text-muted">Printed</dt>
                      <dd>
                        <pre className="font-mono whitespace-pre-wrap">{t.printed}</pre>
                      </dd>
                    </>
                  ) : null}
                  {t.errorText ? (
                    <>
                      <dt className="text-muted">Error</dt>
                      <dd>
                        <pre className="font-mono whitespace-pre-wrap text-danger">
                          {t.errorText}
                        </pre>
                      </dd>
                    </>
                  ) : null}
                </dl>
              )}
            </li>
          ))}
        </ol>
      )}
      {done && submission.mode === 'SUBMIT' && submission.tests.some((t) => !t.isSample) && (
        <p className="text-small text-muted">Hidden tests show only their verdict.</p>
      )}
    </div>
  );
}
