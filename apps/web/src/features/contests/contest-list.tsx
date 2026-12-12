import Link from 'next/link';
import { Badge } from '@/ui/badge';
import { phaseLabel, phaseTone, placesText, type ContestSummary } from './labels';

/** Contest cards: title, host, when, places (CON-7). */
export function ContestList({
  contests,
  timeZone,
  empty,
}: {
  contests: ContestSummary[];
  timeZone: string;
  empty: string;
}) {
  if (contests.length === 0)
    return <p className="rounded-panel border border-line bg-surface p-6 text-muted">{empty}</p>;
  const when = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  });
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {contests.map((c) => (
        <li
          key={c.slug}
          className="flex flex-col gap-2 rounded-panel border border-line bg-surface p-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            {c.cancelled ? (
              <Badge tone="danger">Cancelled</Badge>
            ) : (
              <Badge tone={phaseTone[c.phase]}>{phaseLabel[c.phase]}</Badge>
            )}
            {c.kind === 'WEEKLY' && <Badge tone="info">Weekly · rated</Badge>}
          </div>
          <Link href={`/contests/${c.slug}`} className="text-heading font-semibold">
            {c.title}
          </Link>
          <p className="text-small text-muted">
            {c.host ?? 'CodePlatform'} ·{' '}
            {when.formatRange(new Date(c.startsAt), new Date(c.endsAt))}
          </p>
          <p className="text-small text-muted">
            {c.questionCount} {c.questionCount === 1 ? 'question' : 'questions'}
            {!c.cancelled && c.phase !== 'ENDED' && ` · ${placesText(c)}`}
          </p>
        </li>
      ))}
    </ul>
  );
}
