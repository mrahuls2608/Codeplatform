import type { Metadata } from 'next';
import Link from 'next/link';
import {
  roleLabels,
  roleTones,
  signInLabels,
  formatWhen,
  type AdminUser,
  type Role,
} from '@/features/admin/labels';
import { ManageUserDialog } from '@/features/admin/manage-user-dialog';
import { requireAdmin } from '@/features/admin/require-admin';
import { serverApi } from '@/features/auth/server-api';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { TextInput } from '@/ui/text-input';

export const metadata: Metadata = { title: 'People' };

const one = (value: string | string[] | undefined) =>
  typeof value === 'string' ? value : undefined;

/** Muted right now; a mute that ran out doesn't count. */
function isMuted(user: AdminUser): boolean {
  return user.mutedUntil !== null && new Date(user.mutedUntil).getTime() > Date.now();
}

export default async function AdminUsersPage({ searchParams }: PageProps<'/admin/users'>) {
  const params = await searchParams;
  const me = await requireAdmin();
  const timeZone = me.user.timeZone;
  const filters = {
    q: one(params.q)?.trim(),
    role: (['USER', 'REVIEWER', 'ADMIN'] as const).find((r) => r === one(params.role)),
    status: (['banned', 'muted'] as const).find((s) => s === one(params.status)),
  };

  const api = await serverApi();
  const { users, nextCursor } = await api.get('/api/v1/admin/users', {
    query: { ...filters, before: one(params.before) },
  });

  const nextHref = nextCursor
    ? `/admin/users?${new URLSearchParams(
        Object.entries({ ...filters, before: nextCursor }).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '',
        ),
      ).toString()}`
    : null;

  return (
    <section aria-labelledby="people-title" className="flex flex-col gap-4">
      <h2 id="people-title" className="sr-only">
        People
      </h2>
      {/* A plain GET form: works before scripts load, and the filters live in the address. */}
      <form role="search" action="/admin/users" className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-60 flex-1 flex-col gap-1 text-compact font-medium">
          Username or email
          <TextInput name="q" type="search" defaultValue={filters.q ?? ''} autoComplete="off" />
        </label>
        <label className="flex flex-col gap-1 text-compact font-medium">
          Role
          <select
            name="role"
            defaultValue={filters.role ?? ''}
            className="h-(--control-height) rounded-control border border-control bg-surface px-3 text-body"
          >
            <option value="">Any role</option>
            {(Object.keys(roleLabels) as Role[]).map((r) => (
              <option key={r} value={r}>
                {roleLabels[r]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-compact font-medium">
          Status
          <select
            name="status"
            defaultValue={filters.status ?? ''}
            className="h-(--control-height) rounded-control border border-control bg-surface px-3 text-body"
          >
            <option value="">Anyone</option>
            <option value="banned">Banned</option>
            <option value="muted">Muted</option>
          </select>
        </label>
        <Button type="submit" variant="primary">
          Search
        </Button>
      </form>

      {users.length === 0 ? (
        <p className="rounded-panel border border-line bg-surface p-6 text-muted">
          No one matches. Try part of a username or email.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-panel border border-line bg-surface">
          <table className="w-full text-left text-compact">
            <thead className="border-b border-line text-small text-muted">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">
                  Person
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Role
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Status
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Signs in with
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Joined
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const muted = isMuted(user);
                return (
                  <tr key={user.id} className="border-b border-line last:border-0">
                    <th scope="row" className="px-4 py-3 font-normal">
                      <span className="block font-medium">{user.username}</span>
                      <span className="block text-small text-muted">
                        {user.email ?? 'No email'}
                        {user.email && !user.emailVerified && ' · not verified'}
                      </span>
                    </th>
                    <td className="px-4 py-3">
                      <Badge tone={roleTones[user.role]}>{roleLabels[user.role]}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex flex-wrap gap-1">
                        {user.bannedAt && <Badge tone="danger">Banned</Badge>}
                        {muted && (
                          <Badge tone="warning">
                            Muted until {formatWhen(user.mutedUntil!, timeZone)}
                          </Badge>
                        )}
                        {!user.bannedAt && !muted && <Badge tone="success">Active</Badge>}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {user.signIn.map((m) => signInLabels[m]).join(', ') || '—'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted">
                      {formatWhen(user.createdAt, timeZone)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center justify-end gap-2">
                        <Link
                          href={`/admin/audit-log?targetId=${user.id}`}
                          aria-label={`History of ${user.username}`}
                          className="text-compact whitespace-nowrap"
                        >
                          History
                        </Link>
                        <ManageUserDialog
                          user={user}
                          isSelf={user.id === me.user.id}
                          timeZone={timeZone}
                        />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {nextHref && (
        <div>
          <Link href={nextHref}>Older people</Link>
        </div>
      )}
    </section>
  );
}
