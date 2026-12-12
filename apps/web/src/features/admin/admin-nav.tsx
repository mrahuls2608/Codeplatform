'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/ui/cn';

const links = [
  { href: '/admin/users', label: 'People' },
  { href: '/admin/workspaces', label: 'Accounts' },
  { href: '/admin/weekly-contests', label: 'Weekly contests' },
  { href: '/admin/transfers', label: 'Transfers' },
  { href: '/admin/chat-reports', label: 'Chat reports' },
  { href: '/admin/prices', label: 'Prices' },
  { href: '/admin/payments', label: 'Payments' },
  { href: '/admin/audit-log', label: 'Audit log' },
  { href: '/admin/system', label: 'System' },
] as const;

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin" className="flex gap-1 border-b border-line">
      {links.map((link) => {
        const current = pathname.startsWith(link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={current ? 'page' : undefined}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-compact font-medium no-underline',
              current ? 'border-accent text-text' : 'border-transparent text-muted hover:text-text',
            )}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
