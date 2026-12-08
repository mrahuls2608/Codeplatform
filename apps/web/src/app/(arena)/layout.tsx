import type { ReactNode } from 'react';

/**
 * Arena style: bold and competitive pages for contests and rankings. Pages
 * open with a navy header band (see features/design-preview for an example).
 */
export default function ArenaLayout({ children }: { children: ReactNode }) {
  return (
    <div data-style="arena" className="min-h-dvh bg-bg text-text">
      <main id="main">{children}</main>
    </div>
  );
}
