import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AdminNav } from '@/features/admin/admin-nav';
import { requireAdmin } from '@/features/admin/require-admin';

export const metadata: Metadata = {
  title: { template: '%s · Admin', default: 'Admin' },
  robots: { index: false },
};

/**
 * Admin pages. Anyone else gets the normal "not found" page, so the pages
 * don't announce themselves. The API checks the role again on every request.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requireAdmin();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <h1 className="text-title font-semibold">Admin</h1>
        <AdminNav />
      </div>
      {children}
    </div>
  );
}
