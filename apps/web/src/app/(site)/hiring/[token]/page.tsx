import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import { StartForm } from '@/features/hiring/start-form';
import { Statement } from '@/features/questions/statement';
import { ApiError } from '@/lib/api-client';
import { Notice } from '@/ui/notice';

export const metadata: Metadata = {
  title: 'Hiring test',
  // The address holds the invitation token: keep it out of Referer headers.
  referrer: 'no-referrer',
  robots: { index: false },
};

/** A candidate's start page (HIRE-2 to HIRE-4). Shown only to the invited, verified email. */
export default async function HiringStartPage({ params }: PageProps<'/hiring/[token]'>) {
  const { token } = await params;
  if (!/^[\w-]{20,200}$/.test(token)) notFound();
  const me = await getCurrentUser();
  if (!me) redirect(authHref('/signin', `/hiring/${token}`));

  let invite;
  try {
    invite = await (
      await serverApi()
    ).get('/api/v1/hiring-invites/{token}', {
      params: { token },
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    if (error instanceof ApiError && error.status === 403)
      return (
        <div className="mx-auto flex max-w-form flex-col gap-4">
          <h1 className="text-title font-semibold">This link is for someone else</h1>
          <Notice tone="warning" title="Wrong email address">
            {error.message}
          </Notice>
          <p>
            <Link href="/settings#emails">Add an email in Settings</Link>
          </p>
        </div>
      );
    throw error;
  }

  const when = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: me.user.timeZone,
  });

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <p className="text-compact text-muted">{invite.company} invited you</p>
        <h1 className="text-title font-semibold">{invite.title}</h1>
      </div>
      <dl className="grid gap-3 rounded-panel border border-line bg-surface p-4 sm:grid-cols-3">
        <div>
          <dt className="text-small text-muted">Length</dt>
          <dd>{invite.durationMinutes} minutes, once you start</dd>
        </div>
        <div>
          <dt className="text-small text-muted">Questions</dt>
          <dd>{invite.questionCount}</dd>
        </div>
        <div>
          <dt className="text-small text-muted">Open until</dt>
          <dd>{when.format(new Date(invite.closesAt))}</dd>
        </div>
      </dl>
      {invite.description && <Statement text={invite.description} />}

      {invite.state === 'FINISHED' ? (
        <Notice tone="success" title="You’ve taken this test">
          Your answers went to {invite.company}. You can’t start it again.
        </Notice>
      ) : invite.state === 'IN_PROGRESS' ? (
        <Notice tone="info" title="Your test is running">
          <Link href={`/hiring/attempts/${invite.attemptId}`}>Go back to the test</Link>
        </Notice>
      ) : invite.state === 'NOT_OPEN' ? (
        <Notice tone="info" title="Not open yet">
          It opens {when.format(new Date(invite.opensAt))}.
        </Notice>
      ) : invite.state === 'CLOSED' ? (
        <Notice tone="warning" title="This test has closed" />
      ) : (
        <section aria-labelledby="notice-title" className="flex flex-col gap-3">
          <h2 id="notice-title" className="text-heading font-semibold">
            Before you start
          </h2>
          <ul id="notice" className="flex list-disc flex-col gap-2 pl-5">
            {invite.notice.map((line) => (
              <li key={line}>{line}</li>
            ))}
            <li>You can start only once, and the clock doesn’t stop if you leave.</li>
          </ul>
          <StartForm token={token} minutes={invite.durationMinutes} />
        </section>
      )}
    </div>
  );
}
