'use client';

import { ChevronDown, CircleUser } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Menu } from '@/ui/menu';
import { useToast } from '@/ui/toast';
import { authHref } from './return-to';

const api = createApiClient();

const linkButton =
  'inline-flex h-9 items-center rounded-control border px-3 text-compact font-medium no-underline whitespace-nowrap';

/** Right side of the top bar: Sign in and Sign up, or the account menu. */
export type SwitchTarget = { id: string; type: 'CONTEST' | 'COMPANY'; name: string };

export function AccountArea({
  username,
  isAdmin = false,
  isReviewer = false,
  workspaces = [],
}: {
  username: string | null;
  isAdmin?: boolean;
  /** Reviewers and admins. */
  isReviewer?: boolean;
  /** Contest and company accounts to switch to (ACC-2). */
  workspaces?: SwitchTarget[];
}) {
  return username ? (
    <AccountMenu
      username={username}
      isAdmin={isAdmin}
      isReviewer={isReviewer}
      workspaces={workspaces}
    />
  ) : (
    <SignInLinks />
  );
}

function SignInLinks() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const here = search ? `${pathname}?${search}` : pathname;

  return (
    <nav aria-label="Account" className="flex flex-wrap items-center gap-2">
      <Link
        href={authHref('/signin', here)}
        className={cn(linkButton, 'border-transparent text-accent hover:bg-sunken')}
      >
        Sign in
      </Link>
      <Link
        href={authHref('/signup', here)}
        className={cn(linkButton, 'border-accent bg-accent text-on-accent hover:brightness-110')}
      >
        Sign up
      </Link>
    </nav>
  );
}

const typeShort = { CONTEST: 'Contest', COMPANY: 'Company' } as const;

function AccountMenu({
  username,
  isAdmin,
  isReviewer,
  workspaces,
}: {
  username: string;
  isAdmin: boolean;
  isReviewer: boolean;
  workspaces: SwitchTarget[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    try {
      await api.post('/api/v1/auth/logout');
    } catch (error) {
      // Already signed out somewhere else: the result is the same.
      if (!(error instanceof ApiError && error.code === 'NOT_SIGNED_IN')) {
        setSigningOut(false);
        toast({
          title: "We couldn't sign you out",
          description: error instanceof ApiError ? error.message : undefined,
        });
        return;
      }
    }
    toast({ title: 'Signed out' });
    router.refresh();
  }

  return (
    <Menu
      trigger={
        <Button variant="quiet" size="sm" loading={signingOut} aria-label={`Account: ${username}`}>
          <CircleUser aria-hidden="true" size={18} strokeWidth={1.75} />
          <span className="max-w-40 truncate">{username}</span>
          <ChevronDown aria-hidden="true" size={16} strokeWidth={1.75} />
        </Button>
      }
      items={[
        { type: 'label', label: `Personal · ${username}` },
        { type: 'separator' },
        { label: 'Profile', onSelect: () => router.push(`/users/${encodeURIComponent(username)}`) },
        { label: 'Submissions', onSelect: () => router.push('/submissions') },
        { label: 'My questions', onSelect: () => router.push('/my-questions') },
        ...(isReviewer ? [{ label: 'Review', onSelect: () => router.push('/review') }] : []),
        { label: 'Settings', onSelect: () => router.push('/settings') },
        ...(isAdmin ? [{ label: 'Admin', onSelect: () => router.push('/admin/users') }] : []),
        { type: 'separator' },
        { type: 'label', label: 'Switch to' },
        ...workspaces.map((w) => ({
          label: `${w.name} · ${typeShort[w.type]}`,
          onSelect: () => router.push(`/w/${w.id}`),
        })),
        {
          label: 'New contest or company account',
          onSelect: () => router.push('/organizations/new'),
        },
        { type: 'separator' },
        { label: 'Sign out', onSelect: () => void signOut() },
      ]}
    />
  );
}
