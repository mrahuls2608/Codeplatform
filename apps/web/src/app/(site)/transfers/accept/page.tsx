import type { Metadata } from 'next';
import { AuthCard } from '@/features/auth/auth-card';
import { getCurrentUser } from '@/features/auth/current-user';
import { TransferLink } from '@/features/workspaces/transfer-link';

export const metadata: Metadata = {
  title: 'Accept ownership',
  // The address holds a one-time token: keep it out of Referer headers and search engines.
  referrer: 'no-referrer',
  robots: { index: false },
};

export default async function Page({ searchParams }: PageProps<'/transfers/accept'>) {
  const { token } = await searchParams;
  const me = await getCurrentUser();
  return (
    <AuthCard title="Accept ownership">
      <TransferLink
        kind="accept"
        token={typeof token === 'string' && token ? token : null}
        signedIn={me !== null}
      />
    </AuthCard>
  );
}
