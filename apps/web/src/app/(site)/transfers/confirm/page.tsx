import type { Metadata } from 'next';
import { AuthCard } from '@/features/auth/auth-card';
import { getCurrentUser } from '@/features/auth/current-user';
import { TransferLink } from '@/features/workspaces/transfer-link';

export const metadata: Metadata = {
  title: 'Confirm the transfer',
  // The address holds a one-time token: keep it out of Referer headers and search engines.
  referrer: 'no-referrer',
  robots: { index: false },
};

export default async function Page({ searchParams }: PageProps<'/transfers/confirm'>) {
  const { token } = await searchParams;
  const me = await getCurrentUser();
  return (
    <AuthCard title="Confirm the transfer">
      <TransferLink
        kind="confirm"
        token={typeof token === 'string' && token ? token : null}
        signedIn={me !== null}
      />
    </AuthCard>
  );
}
