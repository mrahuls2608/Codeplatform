'use client';

import { ChevronDown } from 'lucide-react';
import type { Ref, SelectHTMLAttributes } from 'react';
import { cn } from './cn';
import { useField } from './field';

export type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> & {
  ref?: Ref<HTMLSelectElement>;
};

/** The browser's own select, styled. Inside a Field it takes the Field's label and state. */
export function Select({ className, ref, children, ...rest }: SelectProps) {
  const field = useField();
  return (
    <div className="relative">
      <select
        ref={ref}
        id={field?.controlId}
        aria-describedby={field?.describedBy}
        aria-invalid={field?.invalid || undefined}
        className={cn(
          'h-(--control-height) w-full appearance-none rounded-control border border-control bg-surface pr-9 pl-3 text-body text-text',
          'disabled:cursor-not-allowed disabled:bg-sunken disabled:text-muted aria-invalid:border-danger',
          className,
        )}
        {...rest}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        size={16}
        strokeWidth={1.75}
        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted"
      />
    </div>
  );
}
