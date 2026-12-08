import type { ReactNode } from 'react';

/**
 * Code style: dark, dense and focused, for solving questions and taking
 * tests. Always dark and full width; panels are square and touching.
 */
export default function CodeLayout({ children }: { children: ReactNode }) {
  return (
    <div data-style="code" className="flex min-h-dvh flex-col bg-bg text-compact text-text">
      <main id="main" className="flex flex-1 flex-col">
        {children}
      </main>
    </div>
  );
}
