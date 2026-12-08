'use client';

import { X } from 'lucide-react';
import { Dialog as Primitive } from 'radix-ui';
import type { ReactNode } from 'react';

export type DialogProps = {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The element that opens the dialog; focus returns to it on close. */
  trigger?: ReactNode;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  /** Buttons that name the action, such as "Cancel contest" and "Keep contest". */
  actions: ReactNode;
};

/**
 * Confirmations and short forms. Focus moves in, stays in, and returns to the
 * trigger on close. Full screen on phones (docs/components.md).
 */
export function Dialog({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  children,
  actions,
}: DialogProps) {
  return (
    <Primitive.Root {...(open !== undefined && { open })} {...(onOpenChange && { onOpenChange })}>
      {trigger && <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>}
      <Primitive.Portal>
        <Primitive.Overlay className="fixed inset-0 z-40 bg-[rgb(16_21_27/0.5)] data-[state=open]:animate-[fade-in_var(--duration-overlay)_ease-out]" />
        <Primitive.Content
          {...(!description && { 'aria-describedby': undefined })}
          className="fixed inset-0 z-50 flex flex-col gap-4 bg-surface p-6 text-text shadow-float data-[state=open]:animate-[fade-in_var(--duration-overlay)_ease-out] sm:inset-auto sm:top-1/2 sm:left-1/2 sm:w-full sm:max-w-form sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-panel"
        >
          <div className="flex items-start justify-between gap-4">
            <Primitive.Title className="text-heading font-semibold">{title}</Primitive.Title>
            <Primitive.Close
              aria-label="Close"
              className="-m-1 rounded-control p-1 text-muted hover:bg-sunken hover:text-text"
            >
              <X aria-hidden="true" size={20} strokeWidth={1.75} />
            </Primitive.Close>
          </div>
          {description && (
            <Primitive.Description className="text-body text-muted">
              {description}
            </Primitive.Description>
          )}
          {children}
          <div className="mt-auto flex flex-col-reverse gap-2 sm:mt-2 sm:flex-row sm:justify-end">
            {actions}
          </div>
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}

/** Wrap a dialog button with this to close the dialog when it's chosen. */
export const DialogClose = Primitive.Close;
