import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { RegisterForm } from '@/features/workspaces/register-form';
import { Notice } from '@/ui/notice';

export const metadata: Metadata = { title: 'New contest or company account' };

export default async function NewOrganizationPage({
  searchParams,
}: PageProps<'/organizations/new'>) {
  const me = await getCurrentUser();
  if (!me) redirect(authHref('/signin', '/organizations/new'));
  const type = (await searchParams).type === 'COMPANY' ? 'COMPANY' : 'CONTEST';
  const verified = me.emails.filter((e) => e.verified).map((e) => e.email);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold">New contest or company account</h1>
        <p className="text-muted">
          Run contests or send hiring tests as your organization. You keep your personal account and
          switch between them from the account menu. The first 3 events are free.
        </p>
      </div>
      {verified.length === 0 ? (
        <Notice tone="warning" title="Verify an email first">
          The account is tied to your organization&rsquo;s email domain.{' '}
          <Link href="/settings#emails">Go to Settings</Link>
        </Notice>
      ) : (
        <RegisterForm emails={verified} initialType={type} />
      )}
    </div>
  );
}
