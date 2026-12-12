import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { AccountArea } from '@/features/auth/account-area';
import { getCurrentUser } from '@/features/auth/current-user';
import { VerifyBanner } from '@/features/auth/verify-banner';
import { ThemeSwitcher } from '@/ui/theme-switcher';

const footerLinks = [
  ['/guides', 'Guides'],
  ['/support', 'Support'],
  ['/terms', 'Terms'],
  ['/privacy', 'Privacy'],
  ['/refunds', 'Refunds'],
] as const;

/** Site style: clean and quiet pages for reading and managing. */
export default async function SiteLayout({ children }: { children: ReactNode }) {
  const me = await getCurrentUser();
  const unverified = me?.emails.find((e) => e.isPrimary && !e.verified)?.email;

  return (
    <div data-style="site" className="flex min-h-dvh flex-col bg-bg text-text">
      <a
        href="#main"
        className="sr-only rounded-control bg-surface px-3 py-2 focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex min-h-14 max-w-page flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2 md:px-6">
          <nav aria-label="Main" className="flex flex-wrap items-center gap-x-6 gap-y-1">
            <Link href="/" className="text-heading font-semibold text-text no-underline">
              CodePlatform
            </Link>
            <Link
              href="/questions"
              className="text-compact font-medium text-text no-underline hover:underline"
            >
              Questions
            </Link>
            <Link
              href="/contests"
              className="text-compact font-medium text-text no-underline hover:underline"
            >
              Contests
            </Link>
            <Link
              href="/rankings"
              className="text-compact font-medium text-text no-underline hover:underline"
            >
              Rankings
            </Link>
            <Link
              href="/mock-tests"
              className="text-compact font-medium text-text no-underline hover:underline"
            >
              Mock tests
            </Link>
          </nav>
          <Suspense>
            <AccountArea
              username={me?.user.username ?? null}
              isAdmin={me?.user.role === 'ADMIN'}
              isReviewer={me?.user.role === 'ADMIN' || me?.user.role === 'REVIEWER'}
              workspaces={me?.workspaces ?? []}
            />
          </Suspense>
        </div>
      </header>
      {unverified && (
        <Suspense>
          <VerifyBanner email={unverified} />
        </Suspense>
      )}
      <main id="main" className="mx-auto w-full max-w-page flex-1 px-4 py-8 md:px-6">
        {children}
      </main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-page flex-wrap items-center justify-between gap-4 px-4 py-4 text-small text-muted md:px-6">
          <span>CodePlatform</span>
          <nav aria-label="Site" className="flex flex-wrap gap-x-4 gap-y-1">
            {footerLinks.map(([href, label]) => (
              <Link key={href} href={href} className="text-muted">
                {label}
              </Link>
            ))}
          </nav>
          <ThemeSwitcher />
        </div>
      </footer>
    </div>
  );
}
