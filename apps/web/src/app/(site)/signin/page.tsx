import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthCard } from '@/features/auth/auth-card';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref, safeReturnTo } from '@/features/auth/return-to';
import { SignInForm } from '@/features/auth/sign-in-form';
import { Notice } from '@/ui/notice';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage({ searchParams }: PageProps<'/signin'>) {
  const params = await searchParams;
  const returnTo = safeReturnTo(params.returnTo);
  if (await getCurrentUser()) redirect(returnTo);

  return (
    <AuthCard
      title="Sign in"
      intro="Welcome back. Pick up where you left off."
      footer={
        <>
          New to CodePlatform? <Link href={authHref('/signup', returnTo)}>Create an account</Link>
        </>
      }
    >
      {params.reset === '1' && (
        <div role="status" className="mb-4">
          <Notice tone="success" title="Password changed">
            Sign in with your new password. You were signed out everywhere else.
          </Notice>
        </div>
      )}
      <SignInForm returnTo={returnTo} />
    </AuthCard>
  );
}
