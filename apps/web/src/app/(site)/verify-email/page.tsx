import type { Metadata } from 'next';
import { AuthCard } from '@/features/auth/auth-card';
import { getCurrentUser } from '@/features/auth/current-user';
import { VerifyEmail } from '@/features/auth/verify-email';

export const metadata: Metadata = {
  title: 'Verify your email',
  // The address holds a one-time token: keep it out of Referer headers and search engines.
  referrer: 'no-referrer',
  robots: { index: false },
};

export default async function VerifyEmailPage({ searchParams }: PageProps<'/verify-email'>) {
  const { token } = await searchParams;
  const me = await getCurrentUser();
  const account = me && {
    unverifiedEmail: me.emails.find((e) => e.isPrimary && !e.verified)?.email ?? null,
  };

  return (
    <AuthCard title="Verify your email">
      <VerifyEmail token={typeof token === 'string' && token ? token : null} account={account} />
    </AuthCard>
  );
}
