import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import { TestScreen } from '@/features/mock/test-screen';
import { ApiError } from '@/lib/api-client';

export const metadata: Metadata = { title: 'Hiring test', robots: { index: false } };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A candidate's running test. Finished ones show no report (HIRE-6). */
export default async function HiringAttemptPage({ params }: PageProps<'/hiring/attempts/[id]'>) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const me = await getCurrentUser();
  if (!me) redirect(authHref('/signin', `/hiring/attempts/${id}`));
  let attempt;
  try {
    attempt = await (await serverApi()).get('/api/v1/attempts/{id}', { params: { id } });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  if (attempt.kind !== 'HIRING') notFound();
  if (attempt.finishedAt !== null) redirect('/hiring/finished');
  return (
    <TestScreen
      initial={attempt}
      userId={me.user.id}
      signInHref={authHref('/signin', `/hiring/attempts/${id}`)}
    />
  );
}
