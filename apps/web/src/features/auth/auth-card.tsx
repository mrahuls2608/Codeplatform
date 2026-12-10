import type { ReactNode } from 'react';

/** The narrow, centred panel around the account forms. */
export function AuthCard({
  title,
  intro,
  footer,
  children,
}: {
  title: string;
  intro?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-form flex-col gap-6 py-4 sm:py-8">
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold">{title}</h1>
        {intro && <p className="text-body text-muted">{intro}</p>}
      </div>
      <div className="rounded-panel border border-line bg-surface p-6">{children}</div>
      {footer && <p className="text-center text-compact text-muted">{footer}</p>}
    </div>
  );
}
