import Link from 'next/link';
import { Badge } from '@/ui/badge';
import {
  eventHref,
  eventStatusLabel,
  eventStatusTone,
  formatRange,
  type EventSummary,
} from './labels';

/** An account's contests or hiring tests, newest first. */
export function EventList({
  events,
  workspaceId,
  timeZone,
  empty,
}: {
  events: EventSummary[];
  workspaceId: string;
  timeZone: string;
  empty: string;
}) {
  if (events.length === 0)
    return <p className="rounded-panel border border-line p-4 text-muted">{empty}</p>;
  return (
    <ul className="flex flex-col divide-y divide-line rounded-panel border border-line">
      {events.map((e) => (
        <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-4">
          <Link href={eventHref(workspaceId, e.id)} className="font-medium">
            {e.title}
          </Link>
          <Badge tone={eventStatusTone[e.status]}>{eventStatusLabel[e.status]}</Badge>
          <span className="w-full text-small text-muted">
            {formatRange(e.startsAt, e.endsAt, timeZone)} · {e.questionCount}{' '}
            {e.questionCount === 1 ? 'question' : 'questions'}
            {e.status === 'PUBLISHED' && ` · ${e.registered} registered`}
          </span>
        </li>
      ))}
    </ul>
  );
}
