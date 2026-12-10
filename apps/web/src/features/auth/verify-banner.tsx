'use client';

import { usePathname } from 'next/navigation';
import { ResendButton } from './resend-button';

/**
 * Shown under the top bar until the person verifies their email
 * (AC-AUTH-4.1). Some features, such as chat, need a verified email.
 */
export function VerifyBanner({ email }: { email: string }) {
  // The verify page has its own message and button.
  if (usePathname() === '/verify-email') return null;

  return (
    <section aria-label="Verify your email" className="border-b border-warning bg-warning-bg">
      <div className="mx-auto flex max-w-page flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 md:px-6">
        <p className="text-compact text-text">
          <span className="font-semibold">Verify your email.</span> We sent a link to{' '}
          <span className="font-medium break-all">{email}</span>.
        </p>
        <ResendButton email={email} />
      </div>
    </section>
  );
}
