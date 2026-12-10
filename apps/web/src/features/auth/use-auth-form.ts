'use client';

import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '@/lib/api-client';
import { waitMessage, type FieldErrors } from './rules';

export type FormProblem = { title: string; text?: ReactNode };

type Options<K extends string> = {
  initial: Record<K, string>;
  /** Field order, used to focus the first field with an error. */
  order: readonly K[];
  /** Checks one field; used when the person leaves it. */
  checkField: (name: K, value: string) => string | undefined;
  /** Checks the whole form before sending. */
  checkAll: (values: Record<K, string>) => FieldErrors<K>;
  /** Sends the form. Throws ApiError when the API refuses. */
  send: (values: Record<K, string>) => Promise<void>;
  /**
   * Handles API errors that aren't about one field (wrong password, for
   * example). Return a problem to show, or undefined for the default.
   */
  onApiError?: (
    error: ApiError,
    tools: { clear: (name: K) => void; focus: (name: K) => void },
  ) => FormProblem | undefined;
};

/**
 * State for the account forms (sign in, sign up, forgot and reset password) (docs/ui-guidelines.md, section 5):
 * check a field when the person leaves it, everything on submit, move focus
 * to the first error, and keep what they typed when something goes wrong.
 */
export function useAuthForm<K extends string>({
  initial,
  order,
  checkField,
  checkAll,
  send,
  onApiError,
}: Options<K>) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors<K>>({});
  const [problem, setProblem] = useState<FormProblem | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inputs = useRef(new Map<K, HTMLInputElement>());

  const focus = (name: K) => inputs.current.get(name)?.focus();
  const focusFirst = (found: FieldErrors<K>) => {
    const first = order.find((name) => found[name]);
    if (first) focus(first);
  };

  function field(name: K) {
    return {
      ref: (el: HTMLInputElement | null) => {
        if (el) inputs.current.set(name, el);
        else inputs.current.delete(name);
      },
      name,
      value: values[name],
      onChange: (e: { target: { value: string } }) => {
        const value = e.target.value;
        setValues((v) => ({ ...v, [name]: value }));
        // Clear an error as soon as it's fixed, so nothing jumps on blur.
        if (errors[name] && !checkField(name, value)) {
          setErrors((e) => without(e, name));
        }
      },
      onBlur: (e: { relatedTarget: EventTarget | null }) => {
        // Empty fields are only reported on submit, so tabbing past is quiet.
        if (values[name] === '') return;
        // Heading for the submit button: the submit checks everything. An
        // error shown now would push the button down mid-click, and the
        // click would miss it.
        if (e.relatedTarget instanceof HTMLButtonElement && e.relatedTarget.type === 'submit') {
          return;
        }
        const message = checkField(name, values[name]);
        setErrors((e) => (message ? { ...e, [name]: message } : without(e, name)));
      },
    };
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit();
  }

  async function submit() {
    if (submitting) return;
    setProblem(null);

    const found = checkAll(values);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      focusFirst(found);
      return;
    }

    setSubmitting(true);
    try {
      await send(values);
      // Leave `submitting` on: the page is navigating away.
    } catch (error) {
      setSubmitting(false);
      if (!(error instanceof ApiError)) throw error;
      handleApiError(error);
    }
  }

  function handleApiError(error: ApiError) {
    const known = Object.fromEntries(
      Object.entries(error.fields).filter(([name]) => order.includes(name as K)),
    ) as FieldErrors<K>;
    if (Object.keys(known).length > 0) {
      setErrors(known);
      focusFirst(known);
      return;
    }

    const clear = (name: K) => setValues((v) => ({ ...v, [name]: '' }));
    const custom = onApiError?.(error, { clear, focus });
    if (custom) return setProblem(custom);

    if (error.code === 'TOO_MANY_REQUESTS') {
      return setProblem({ title: 'Too many attempts', text: waitMessage(error.retryAfterSeconds) });
    }
    setProblem({ title: error.message });
  }

  return { values, errors, problem, submitting, field, onSubmit };
}

function without<K extends string>(errors: FieldErrors<K>, name: K): FieldErrors<K> {
  const copy = { ...errors };
  delete copy[name];
  return copy;
}
