import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthCard } from '@/features/auth/auth-card';
import { getCurrentUser } from '@/features/auth/current-user';
import { getProviders } from '@/features/auth/oauth';
import { OAuthButtons } from '@/features/auth/oauth-buttons';
import { authHref, safeReturnTo } from '@/features/auth/return-to';
import { SignUpForm } from '@/features/auth/sign-up-form';

export const metadata: Metadata = { title: 'Create your account' };

export default async function SignUpPage({ searchParams }: PageProps<'/signup'>) {
  const returnTo = safeReturnTo((await searchParams).returnTo);
  if (await getCurrentUser()) redirect(returnTo);
  const providers = await getProviders();

  return (
    <AuthCard
      title="Create your account"
      intro="Solving is free. One account works for practice, mock tests and contests."
      footer={
        <>
          Already have an account? <Link href={authHref('/signin', returnTo)}>Sign in</Link>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <OAuthButtons providers={providers} returnTo={returnTo} />
        <SignUpForm returnTo={returnTo} />
      </div>
    </AuthCard>
  );
}
