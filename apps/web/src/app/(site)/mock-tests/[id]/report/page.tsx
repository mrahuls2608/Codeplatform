import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import { ReportView } from '@/features/mock/report-view';
import { ApiError } from '@/lib/api-client';

export const metadata: Metadata = { title: 'Test report' };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A finished test's report. While the test runs, it goes back to the test (AC-MOCK-4.2). */
export default async function ReportPage({ params }: PageProps<'/mock-tests/[id]/report'>) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const me = await getCurrentUser();
  if (!me) redirect(authHref('/signin', `/mock-tests/${id}/report`));
  let report;
  try {
    report = await (await serverApi()).get('/api/v1/attempts/{id}/report', { params: { id } });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    if (error instanceof ApiError && error.status === 403) redirect(`/mock-tests/${id}`);
    throw error;
  }
  return <ReportView report={report} />;
}
