import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import { TestScreen } from '@/features/mock/test-screen';
import { ApiError } from '@/lib/api-client';

export const metadata: Metadata = { title: 'Mock test' };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The test screen. A finished test opens its report instead. */
export default async function MockTestPage({ params }: PageProps<'/mock-tests/[id]'>) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const me = await getCurrentUser();
  if (!me) redirect(authHref('/signin', `/mock-tests/${id}`));
  let attempt;
  try {
    attempt = await (await serverApi()).get('/api/v1/attempts/{id}', { params: { id } });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  if (attempt.finishedAt !== null || attempt.kind !== 'MOCK') redirect(`/mock-tests/${id}/report`);
  return (
    <TestScreen
      initial={attempt}
      userId={me.user.id}
      signInHref={authHref('/signin', `/mock-tests/${id}`)}
    />
  );
}
