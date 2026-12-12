import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import { phaseLabel, phaseTone, placesText, scoringLabel } from '@/features/contests/labels';
import { LiveCountdown } from '@/features/contests/live-countdown';
import { RegistrationButton } from '@/features/contests/registration-button';
import { ChatPanel } from '@/features/chat/chat-panel';
import { Statement } from '@/features/questions/statement';
import { ApiError } from '@/lib/api-client';
import { Badge } from '@/ui/badge';
import { Notice } from '@/ui/notice';

const guestZone = 'Asia/Kolkata';

async function load(slug: string) {
  try {
    return await (await serverApi()).get('/api/v1/contests/{slug}', { params: { slug } });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}

export async function generateMetadata({
  params,
}: PageProps<'/contests/[slug]'>): Promise<Metadata> {
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,120}$/.test(slug)) return { title: 'Contest' };
  return { title: (await load(slug)).title };
}

/** A contest's public page: when, rules, places, Register, then its questions (CON-7, CON-8). */
export default async function ContestPage({ params }: PageProps<'/contests/[slug]'>) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,120}$/.test(slug)) notFound();
  const me = await getCurrentUser();
  const contest = await load(slug);
  const timeZone = me?.user.timeZone ?? guestZone;
  const when = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone,
  });
  const registered = contest.registration !== null;
  const canSee = (registered || contest.organizer) && contest.phase !== 'UPCOMING';
  const questions =
    canSee && !contest.cancelled
      ? (await (await serverApi()).get('/api/v1/contests/{slug}/questions', { params: { slug } }))
          .questions
      : null;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <Link href="/contests" className="text-small">
        ← Contests
      </Link>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          {contest.cancelled ? (
            <Badge tone="danger">Cancelled</Badge>
          ) : (
            <Badge tone={phaseTone[contest.phase]}>{phaseLabel[contest.phase]}</Badge>
          )}
          {contest.kind === 'WEEKLY' && <Badge tone="info">Weekly · rated</Badge>}
        </div>
        <h1 className="text-title font-semibold">{contest.title}</h1>
        <p className="text-muted">Hosted by {contest.host ?? 'CodePlatform'}</p>
      </div>

      {contest.cancelled && (
        <Notice tone="danger" title="This contest was cancelled">
          It won’t take place. Registrations were released.
        </Notice>
      )}

      <dl className="grid gap-3 rounded-panel border border-line bg-surface p-4 sm:grid-cols-2">
        <div>
          <dt className="text-small text-muted">Starts</dt>
          <dd>{when.format(new Date(contest.startsAt))}</dd>
        </div>
        <div>
          <dt className="text-small text-muted">Ends</dt>
          <dd>{when.format(new Date(contest.endsAt))}</dd>
        </div>
        <div>
          <dt className="text-small text-muted">Scoring</dt>
          <dd>{scoringLabel[contest.scoring]}</dd>
        </div>
        <div>
          <dt className="text-small text-muted">Places</dt>
          <dd>{placesText(contest)}</dd>
        </div>
      </dl>

      {!contest.cancelled && contest.phase !== 'ENDED' && (
        <section
          aria-label="Your place"
          className="flex flex-wrap items-end justify-between gap-4 rounded-panel border border-line bg-surface p-4"
        >
          <LiveCountdown
            target={contest.phase === 'UPCOMING' ? contest.startsAt : contest.endsAt}
            serverTime={contest.serverTime}
            label={contest.phase === 'UPCOMING' ? 'Starts in' : 'Ends in'}
          />
          {contest.organizer ? (
            <p className="text-small text-muted">
              You help run this contest, so you can’t enter it.
            </p>
          ) : !me ? (
            <Link href={authHref('/signin', `/contests/${slug}`)} className="font-medium">
              Sign in to register
            </Link>
          ) : registered ? (
            <div className="flex flex-col items-end gap-2">
              <Badge tone="success">You’re registered</Badge>
              <RegistrationButton
                slug={slug}
                registered
                canWithdraw={contest.phase === 'UPCOMING'}
              />
            </div>
          ) : contest.placesLeft === 0 ? (
            <p className="font-medium">This contest is full.</p>
          ) : (
            <RegistrationButton slug={slug} registered={false} canWithdraw={false} />
          )}
        </section>
      )}

      {contest.description && (
        <section aria-labelledby="about-title" className="flex flex-col gap-2">
          <h2 id="about-title" className="text-heading font-semibold">
            About
          </h2>
          <Statement text={contest.description} />
        </section>
      )}

      <section aria-labelledby="questions-title" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="questions-title" className="text-heading font-semibold">
            Questions
          </h2>
          {contest.phase !== 'UPCOMING' && !contest.cancelled && (
            <Link href={`/contests/${slug}/leaderboard`} className="text-compact font-medium">
              Leaderboard
            </Link>
          )}
        </div>
        {questions ? (
          <ol className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
            {questions.map((q) => (
              <li key={q.position} className="flex items-center justify-between gap-3 p-4">
                <span>
                  <span className="text-muted tabular-nums">{q.position}. </span>
                  <Link href={`/contests/${slug}/${q.position}`} className="font-medium">
                    {q.title}
                  </Link>
                </span>
                <span className="text-small text-muted tabular-nums">{q.points} points</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-muted">
            {contest.phase === 'UPCOMING'
              ? `${contest.questionCount} ${contest.questionCount === 1 ? 'question opens' : 'questions open'} at the start, for registered people.`
              : 'Questions are open to registered people.'}
          </p>
        )}
      </section>

      {me && (registered || contest.organizer) && !contest.cancelled && (
        <section aria-labelledby="chat-title" className="flex flex-col gap-2">
          <h2 id="chat-title" className="text-heading font-semibold">
            Chat
          </h2>
          <ChatPanel room={`contest-${slug}`} timeZone={timeZone} />
        </section>
      )}
    </div>
  );
}
