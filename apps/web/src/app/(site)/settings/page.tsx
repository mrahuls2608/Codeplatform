import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { DeleteAccount } from '@/features/settings/delete-account';
import { EmailsPanel } from '@/features/settings/emails-panel';
import { PasswordForm } from '@/features/settings/password-form';
import { ProfileForm } from '@/features/settings/profile-form';
import { SettingsSection } from '@/features/settings/section';

export const metadata: Metadata = { title: 'Settings', robots: { index: false } };

const providerNames = { GOOGLE: 'Google', GITHUB: 'GitHub' } as const;

export default async function SettingsPage() {
  const me = await getCurrentUser();
  if (!me) redirect(authHref('/signin', '/settings'));
  const hasPassword = me.signIn.includes('PASSWORD');
  const providers = me.signIn.flatMap((m) => (m === 'PASSWORD' ? [] : [providerNames[m]]));
  const isAdmin = me.user.role === 'ADMIN';

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <h1 className="text-title font-semibold">Settings</h1>

      <SettingsSection id="profile" title="Profile">
        <ProfileForm username={me.user.username} timeZone={me.user.timeZone} />
      </SettingsSection>

      <SettingsSection
        id="emails"
        title="Emails"
        intro="Your main email gets sign-in links and contest news. Any verified email signs you in."
      >
        <EmailsPanel emails={me.emails} />
      </SettingsSection>

      <SettingsSection
        id="password"
        title="Password"
        intro={
          providers.length > 0
            ? `You also sign in with ${providers.join(' and ')}.`
            : 'Changing it signs you out on your other devices.'
        }
      >
        {isAdmin ? (
          <p className="text-compact text-muted">Admins sign in with Google or GitHub only.</p>
        ) : (
          <PasswordForm hasPassword={hasPassword} />
        )}
      </SettingsSection>

      <SettingsSection
        id="delete"
        title="Delete account"
        intro="Removes your personal data. Contest results stay under an anonymous name."
      >
        {isAdmin ? (
          <p className="text-compact text-muted">
            Ask another admin to remove your admin role first.
          </p>
        ) : (
          <div>
            <DeleteAccount username={me.user.username} hasPassword={hasPassword} />
          </div>
        )}
      </SettingsSection>
    </div>
  );
}
