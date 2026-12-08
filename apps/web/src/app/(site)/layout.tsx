import Link from 'next/link';
import type { ReactNode } from 'react';
import { ThemeSwitcher } from '@/ui/theme-switcher';

/** Site style: clean and quiet pages for reading and managing. */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div data-style="site" className="flex min-h-dvh flex-col bg-bg text-text">
      <a
        href="#main"
        className="sr-only rounded-control bg-surface px-3 py-2 focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-14 max-w-page items-center justify-between px-4 md:px-6">
          <Link href="/" className="text-heading font-semibold text-text no-underline">
            CodePlatform
          </Link>
          {/* Questions · Mock tests · Contests · Rankings arrive with their pages. */}
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-page flex-1 px-4 py-8 md:px-6">
        {children}
      </main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-page flex-wrap items-center justify-between gap-4 px-4 py-4 text-small text-muted md:px-6">
          <span>CodePlatform</span>
          <ThemeSwitcher />
        </div>
      </footer>
    </div>
  );
}
