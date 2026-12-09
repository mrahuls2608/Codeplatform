import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthCard } from '@/features/auth/auth-card';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref, safeReturnTo } from '@/features/auth/return-to';
import { SignUpForm } from '@/features/auth/sign-up-form';

export const metadata: Metadata = { title: 'Create your account' };

export default async function SignUpPage({ searchParams }: PageProps<'/signup'>) {
  const returnTo = safeReturnTo((await searchParams).returnTo);
  if (await getCurrentUser()) redirect(returnTo);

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
      <SignUpForm returnTo={returnTo} />
    </AuthCard>
  );
}
