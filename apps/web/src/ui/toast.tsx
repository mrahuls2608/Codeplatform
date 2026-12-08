'use client';

import { X } from 'lucide-react';
import { Toast as Primitive } from 'radix-ui';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

export type ToastOptions = {
  title: string;
  description?: string;
  /** One action, usually Undo. `altText` says how to do it without the toast. */
  action?: { label: string; onClick: () => void; altText: string };
  durationMs?: number;
};

type ToastEntry = ToastOptions & { id: number; open: boolean };

const ToastContext = createContext<((options: ToastOptions) => void) | null>(null);

/** Shows a short confirmation. Not for errors that need action. */
export function useToast(): (options: ToastOptions) => void {
  const show = useContext(ToastContext);
  if (!show) throw new Error('useToast must be used inside <ToastProvider>');
  return show;
}

let nextId = 1;

/**
 * Renders toasts in a polite live region at the bottom of the screen.
 * F8 moves focus to the newest toast, so its action is reachable by keyboard.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);

  const show = useCallback((options: ToastOptions) => {
    setToasts((current) => [...current, { ...options, id: nextId++, open: true }]);
  }, []);

  const setOpen = (id: number, open: boolean) => {
    setToasts((current) =>
      open ? current : current.map((t) => (t.id === id ? { ...t, open: false } : t)),
    );
  };

  return (
    <ToastContext value={show}>
      <Primitive.Provider swipeDirection="down" label="Notification">
        {children}
        {toasts.map((toast) => (
          <Primitive.Root
            key={toast.id}
            open={toast.open}
            onOpenChange={(open) => setOpen(toast.id, open)}
            duration={toast.durationMs ?? 6000}
            className="flex items-start gap-3 rounded-panel border border-line bg-surface p-4 text-text shadow-float data-[state=open]:animate-[fade-in_var(--duration-overlay)_ease-out]"
          >
            <div className="flex flex-1 flex-col gap-0.5">
              <Primitive.Title className="text-compact font-semibold">
                {toast.title}
              </Primitive.Title>
              {toast.description && (
                <Primitive.Description className="text-small text-muted">
                  {toast.description}
                </Primitive.Description>
              )}
            </div>
            {toast.action && (
              <Primitive.Action
                altText={toast.action.altText}
                onClick={toast.action.onClick}
                className="h-8 cursor-pointer rounded-control px-3 text-compact font-medium text-accent hover:bg-sunken"
              >
                {toast.action.label}
              </Primitive.Action>
            )}
            <Primitive.Close
              aria-label="Dismiss"
              className="rounded-control p-1 text-muted hover:bg-sunken hover:text-text"
            >
              <X aria-hidden="true" size={16} strokeWidth={1.75} />
            </Primitive.Close>
          </Primitive.Root>
        ))}
        <Primitive.Viewport className="fixed right-0 bottom-0 z-50 flex w-full max-w-sm flex-col gap-2 p-4 outline-none" />
      </Primitive.Provider>
    </ToastContext>
  );
}
