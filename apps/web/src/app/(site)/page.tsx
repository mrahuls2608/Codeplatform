import Link from 'next/link';
import { Notice } from '@/ui/notice';

const areas = [
  {
    href: '/questions',
    title: 'Practice',
    text: 'Complete-a-function questions in six languages, with hints, solutions and streaks.',
  },
  {
    href: '/mock-tests',
    title: 'Mock tests',
    text: 'Timed tests with coding and multiple-choice questions, and a report.',
  },
  {
    href: '/contests',
    title: 'Contests',
    text: 'Weekly rated contests and club contests with a live leaderboard.',
  },
  {
    href: '/guides/hiring',
    title: 'Hiring tests',
    text: 'Private invites and candidate reports for companies.',
  },
];

export default async function HomePage({ searchParams }: PageProps<'/'>) {
  const deleted = (await searchParams).deleted === '1';
  return (
    <div className="flex flex-col gap-12">
      {deleted && (
        <div role="status">
          <Notice tone="success" title="Your account was deleted">
            Your personal data is gone. Thanks for practising with us.
          </Notice>
        </div>
      )}
      <section className="flex max-w-prose flex-col gap-4">
        <h1 className="text-title font-semibold">Practice, test yourself and compete</h1>
        <p className="text-body text-muted">
          Solve questions in six languages, take timed mock tests, and join weekly rated contests.
          Clubs and companies can run their own events.
        </p>
      </section>
      <section aria-labelledby="areas-heading" className="flex flex-col gap-4">
        <h2 id="areas-heading" className="text-heading font-semibold">
          Start here
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2">
          {areas.map((area) => (
            <li key={area.title} className="rounded-panel border border-line bg-surface p-6">
              <h3 className="text-body font-semibold">
                <Link href={area.href}>{area.title}</Link>
              </h3>
              <p className="mt-1 text-compact text-muted">{area.text}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
