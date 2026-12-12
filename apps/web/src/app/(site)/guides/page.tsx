import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Guides' };

const guides = [
  {
    href: '/guides/contests',
    title: 'Running a contest',
    text: 'For clubs and colleges: questions, scoring, publishing and results.',
  },
  {
    href: '/guides/hiring',
    title: 'Running a hiring test',
    text: 'For companies: your team, invites, what candidates see, and reports.',
  },
];

export default function GuidesPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-title font-semibold">Guides</h1>
      <ul className="grid gap-4 sm:grid-cols-2">
        {guides.map((g) => (
          <li key={g.href} className="rounded-panel border border-line bg-surface p-6">
            <h2 className="text-body font-semibold">
              <Link href={g.href}>{g.title}</Link>
            </h2>
            <p className="mt-1 text-compact text-muted">{g.text}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
