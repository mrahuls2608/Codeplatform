'use client';

import { createContext, useContext, useId, type ReactNode } from 'react';

type FieldContextValue = {
  controlId: string;
  describedBy: string | undefined;
  invalid: boolean;
  required: boolean;
};

const FieldContext = createContext<FieldContextValue | null>(null);

/** Used by form controls to connect to their Field's label, hint and error. */
export function useField(): FieldContextValue | null {
  return useContext(FieldContext);
}

export type FieldProps = {
  label: string;
  /** Short help shown under the label. */
  hint?: ReactNode;
  /** Says what's wrong and how to fix it. */
  error?: ReactNode;
  /** Optional fields are marked; required ones aren't (docs/ui-guidelines.md). */
  optional?: boolean;
  children: ReactNode;
};

/**
 * Label, hint and error around one control, connected with
 * aria-describedby. The label is always visible and above the control.
 */
export function Field({ label, hint, error, optional = false, children }: FieldProps) {
  const id = useId();
  const controlId = `${id}-control`;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <FieldContext value={{ controlId, describedBy, invalid: !!error, required: !optional }}>
      <div className="flex flex-col gap-1">
        <label htmlFor={controlId} className="text-compact font-medium text-text">
          {label}
          {optional && <span className="font-normal text-muted"> (optional)</span>}
        </label>
        {hint && (
          <p id={hintId} className="text-small text-muted">
            {hint}
          </p>
        )}
        {children}
        {error && (
          <p id={errorId} className="text-small font-medium text-danger">
            {error}
          </p>
        )}
      </div>
    </FieldContext>
  );
}
