'use client';

import type { InputHTMLAttributes, Ref } from 'react';
import { cn } from './cn';
import { useField } from './field';

export type TextInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & {
  ref?: Ref<HTMLInputElement>;
};

/** A text input. Inside a Field it takes the Field's id, description and state. */
export function TextInput({ className, ref, ...rest }: TextInputProps) {
  const field = useField();

  return (
    <input
      ref={ref}
      type="text"
      id={field?.controlId}
      aria-describedby={field?.describedBy}
      aria-invalid={field?.invalid || undefined}
      required={field?.required}
      className={cn(
        'h-(--control-height) w-full rounded-control border border-control bg-surface px-3 text-body text-text',
        'placeholder:text-muted',
        'aria-invalid:border-danger',
        'disabled:cursor-not-allowed disabled:bg-sunken disabled:text-muted',
        className,
      )}
      {...rest}
    />
  );
}
