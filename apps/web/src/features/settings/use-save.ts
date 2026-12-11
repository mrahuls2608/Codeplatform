'use client';

import { useState } from 'react';
import { ApiError } from '@/lib/api-client';
import { waitMessage } from '@/features/auth/rules';

/**
 * State for one settings form: field errors from the API, a problem for the
 * whole form, and a busy flag. `run` calls the API and sorts its errors.
 */
export function useSave<K extends string>() {
  const [errors, setErrors] = useState<Partial<Record<K, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function run(work: () => Promise<void>): Promise<boolean> {
    setSaving(true);
    setErrors({});
    setProblem(null);
    try {
      await work();
      return true;
    } catch (error) {
      if (!(error instanceof ApiError)) {
        setProblem('Something went wrong. Try again.');
      } else if (error.code === 'TOO_MANY_REQUESTS') {
        setProblem(waitMessage(error.retryAfterSeconds));
      } else if (Object.keys(error.fields).length > 0) {
        setErrors(error.fields as Partial<Record<K, string>>);
      } else {
        setProblem(error.message);
      }
      return false;
    } finally {
      setSaving(false);
    }
  }

  return { errors, setErrors, problem, setProblem, saving, run };
}
