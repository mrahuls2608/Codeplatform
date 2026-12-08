import Link from 'next/link';
import type { ReactNode } from 'react';

type Swatch = { token: string; use: string };

export const surfaceSwatches: Swatch[] = [
  { token: 'bg', use: 'Page' },
  { token: 'surface', use: 'Tables, forms, panels' },
  { token: 'sunken', use: 'Table headers, hover' },
  { token: 'line', use: 'Dividers' },
  { token: 'control', use: 'Input borders' },
  { token: 'text', use: 'Main text' },
  { token: 'muted', use: 'Secondary text' },
  { token: 'accent', use: 'Links, main buttons, focus' },
];

const statuses = [
  { token: 'success', label: 'Accepted' },
  { token: 'warning', label: 'Running test 5 of 12' },
  { token: 'danger', label: 'Wrong answer on test 7' },
  { token: 'info', label: 'Upcoming' },
] as const;

const typeScale = [
  { token: 'title', sample: 'Page title', className: 'text-title' },
  { token: 'heading', sample: 'Section heading', className: 'text-heading' },
  { token: 'body', sample: 'Reading text and forms', className: 'text-body' },
  { token: 'compact', sample: 'Tables, coding screen, controls', className: 'text-compact' },
  { token: 'small', sample: 'Hints and times', className: 'text-small' },
  { token: 'code', sample: 'def two_sum_closest(nums, target):', className: 'text-code font-mono' },
];

export function PreviewSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <h2 className="text-heading font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function Swatches({ items = surfaceSwatches }: { items?: Swatch[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {items.map(({ token, use }) => (
        <li key={token} className="overflow-hidden rounded-panel border border-line bg-surface">
          <div
            aria-hidden="true"
            className="h-12 border-b border-line"
            style={{ background: `var(--${token})` }}
          />
          <div className="p-3">
            <code className="text-compact">{token}</code>
            <p className="text-small text-muted">{use}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function StatusSamples() {
  return (
    <ul className="flex flex-wrap gap-3">
      {statuses.map(({ token, label }) => (
        <li
          key={token}
          className="rounded-control px-2 py-1 text-compact font-medium"
          style={{ color: `var(--${token})`, background: `var(--${token}-bg)` }}
        >
          {label}
        </li>
      ))}
    </ul>
  );
}

export function TypeScale() {
  return (
    <dl className="flex flex-col gap-3">
      {typeScale.map(({ token, sample, className }) => (
        <div key={token} className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <dt className="w-20 text-small text-muted">
            <code>{token}</code>
          </dt>
          <dd className={className}>{sample}</dd>
        </div>
      ))}
    </dl>
  );
}

export function StyleLinks({ current }: { current: 'site' | 'arena' | 'code' | 'components' }) {
  const links = [
    { style: 'site', href: '/design', label: 'Site' },
    { style: 'arena', href: '/design/arena', label: 'Arena' },
    { style: 'code', href: '/design/code', label: 'Code' },
    { style: 'components', href: '/design/components', label: 'Components' },
  ] as const;
  return (
    <nav aria-label="Styles">
      <ul className="flex gap-4 text-compact">
        {links.map(({ style, href, label }) => (
          <li key={style}>
            <Link href={href} aria-current={style === current ? 'page' : undefined}>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
