import type { Metadata } from 'next';
import { AuthCard } from '@/features/auth/auth-card';
import { getCurrentUser } from '@/features/auth/current-user';
import { TeamInviteLink } from '@/features/workspaces/team-invite-link';

export const metadata: Metadata = {
  title: 'Join a team',
  // The address holds a one-time token: keep it out of Referer headers and search engines.
  referrer: 'no-referrer',
  robots: { index: false },
};

export default async function Page({ searchParams }: PageProps<'/team-invites/accept'>) {
  const { token } = await searchParams;
  const me = await getCurrentUser();
  return (
    <AuthCard title="Join a hiring team">
      <TeamInviteLink
        token={typeof token === 'string' && token ? token : null}
        signedIn={me !== null}
      />
    </AuthCard>
  );
}
