'use client';

import type { Ref, TextareaHTMLAttributes } from 'react';
import { cn } from './cn';
import { useField } from './field';

export type TextAreaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  ref?: Ref<HTMLTextAreaElement>;
};

/** Several lines of text. Inside a Field it takes the Field's label and state. */
export function TextArea({ className, ref, rows = 3, ...rest }: TextAreaProps) {
  const field = useField();
  return (
    <textarea
      ref={ref}
      rows={rows}
      id={field?.controlId}
      aria-describedby={field?.describedBy}
      aria-invalid={field?.invalid || undefined}
      required={field?.required}
      className={cn(
        'w-full rounded-control border border-control bg-surface px-3 py-2 text-body text-text',
        'placeholder:text-muted aria-invalid:border-danger',
        'disabled:cursor-not-allowed disabled:bg-sunken disabled:text-muted',
        className,
      )}
      {...rest}
    />
  );
}
