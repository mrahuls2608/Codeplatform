import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthCard } from '@/features/auth/auth-card';
import { getCurrentUser } from '@/features/auth/current-user';
import { FinishSignupForm } from '@/features/auth/finish-signup-form';
import { getPendingSignup } from '@/features/auth/oauth';
import { Notice } from '@/ui/notice';

export const metadata: Metadata = { title: 'Choose your username', robots: { index: false } };

const providerName = { GOOGLE: 'Google', GITHUB: 'GitHub' } as const;

/** The last step of a first Google or GitHub sign-in (AC-AUTH-2.1). */
export default async function FinishSignupPage() {
  if (await getCurrentUser()) redirect('/');
  const pending = await getPendingSignup();

  if (!pending) {
    return (
      <AuthCard title="Choose your username">
        <div role="alert">
          <Notice
            tone="danger"
            title="This sign-in has expired"
            action={
              <Link href="/signin" className="text-compact font-medium">
                Go to sign in
              </Link>
            }
          >
            The username step lasts 30 minutes. Press the Google or GitHub button again.
          </Notice>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Choose your username"
      intro={
        <>
          Signing up with {providerName[pending.provider]} as{' '}
          <span className="font-medium break-all text-text">{pending.email}</span>. Your email is
          already verified.
        </>
      }
      footer={
        <>
          Not you? <Link href="/signin">Start again</Link>
        </>
      }
    >
      <FinishSignupForm suggested={pending.suggestedUsername} />
    </AuthCard>
  );
}
