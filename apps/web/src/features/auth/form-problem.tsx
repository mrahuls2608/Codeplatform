import { Notice } from '@/ui/notice';
import type { FormProblem as Problem } from './use-auth-form';

/** A problem with the whole form, read out by screen readers when it appears. */
export function FormProblem({ problem }: { problem: Problem | null }) {
  return (
    // Always in the page, so screen readers watch it; spaced only when filled.
    <div role="alert" aria-live="assertive" className="not-empty:mb-4">
      {problem && (
        <Notice tone="danger" title={problem.title}>
          {problem.text}
        </Notice>
      )}
    </div>
  );
}
