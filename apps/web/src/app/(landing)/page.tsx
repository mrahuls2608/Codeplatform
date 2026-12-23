import { getCurrentUser } from '@/features/auth/current-user';
import { LandingPage } from '@/features/landing/landing-page';

export default async function HomePage({ searchParams }: PageProps<'/'>) {
  const deleted = (await searchParams).deleted === '1';
  const me = await getCurrentUser();
  const viewer = me
    ? {
        username: me.user.username,
        isAdmin: me.user.role === 'ADMIN',
        isReviewer: me.user.role === 'ADMIN' || me.user.role === 'REVIEWER',
        workspaces: me.workspaces,
        unverifiedEmail: me.emails.find((e) => e.isPrimary && !e.verified)?.email ?? null,
      }
    : null;
  return <LandingPage viewer={viewer} deleted={deleted} />;
}
