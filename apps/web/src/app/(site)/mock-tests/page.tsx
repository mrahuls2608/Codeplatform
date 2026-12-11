import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import { isRunning } from '@/features/mock/labels';
import { MockHistory } from '@/features/mock/mock-history';
import { MockSetup } from '@/features/mock/mock-setup';
import { Notice } from '@/ui/notice';

export const metadata: Metadata = { title: 'Mock tests' };

/** Choose and start a timed test, or resume one; past scores below (MOCK-1, MOCK-5). */
export default async function MockTestsPage() {
  const me = await getCurrentUser();
  if (!me) redirect(authHref('/signin', '/mock-tests'));
  const api = await serverApi();
  const [{ mocks }, { topics }] = await Promise.all([
    api.get('/api/v1/mock-tests'),
    api.get('/api/v1/topics'),
  ]);
  const running = mocks.find((m) => isRunning(m));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold">Mock tests</h1>
        <p className="text-muted">
          A timed test of coding questions you haven&apos;t solved and MCQs, marked when you finish.
        </p>
      </div>
      {running ? (
        <Notice tone="info" title="You have a test running">
          Its clock keeps going while you&apos;re away.{' '}
          <Link href={`/mock-tests/${running.id}`} className="font-medium">
            Resume the test
          </Link>
        </Notice>
      ) : (
        <MockSetup topics={topics.map((t) => t.topic)} />
      )}
      <section aria-labelledby="history" className="flex flex-col gap-3">
        <h2 id="history" className="text-heading font-semibold">
          Your tests
        </h2>
        <MockHistory mocks={mocks} timeZone={me.user.timeZone} />
      </section>
    </div>
  );
}
