import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthCard } from '@/features/auth/auth-card';
import { ResetPasswordForm } from '@/features/auth/reset-password-form';
import { Notice } from '@/ui/notice';

export const metadata: Metadata = {
  title: 'Choose a new password',
  // The address holds a one-time token: keep it out of Referer headers and search engines.
  referrer: 'no-referrer',
  robots: { index: false },
};

export default async function ResetPasswordPage({ searchParams }: PageProps<'/reset-password'>) {
  const { token } = await searchParams;

  return (
    <AuthCard
      title="Choose a new password"
      intro="You'll be signed out everywhere, then you can sign in with the new password."
    >
      {typeof token === 'string' && token ? (
        <ResetPasswordForm token={token} />
      ) : (
        <div role="alert">
          <Notice
            tone="danger"
            title="This link is incomplete"
            action={
              <Link href="/forgot-password" className="text-compact font-medium">
                Get a new link
              </Link>
            }
          >
            Open the link from the email again, or ask for a new one.
          </Notice>
        </div>
      )}
    </AuthCard>
  );
}
