import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import type { QuestionDetail } from '@/features/questions/labels';
import { Workspace } from '@/features/questions/workspace';
import { ApiError } from '@/lib/api-client';
import { Badge } from '@/ui/badge';

export const metadata: Metadata = { title: 'Contest question', robots: { index: false } };

/** One contest question on the coding screen; Submits count for the contest (CON-9). */
export default async function ContestQuestionPage({
  params,
}: PageProps<'/contests/[slug]/[position]'>) {
  const { slug, position } = await params;
  if (!/^[a-z0-9-]{1,120}$/.test(slug) || !/^[1-9]\d?$/.test(position)) notFound();
  const here = `/contests/${slug}/${position}`;
  const me = await getCurrentUser();
  if (!me) redirect(authHref('/signin', here));
  const api = await serverApi();
  let contest, question;
  try {
    [contest, question] = await Promise.all([
      api.get('/api/v1/contests/{slug}', { params: { slug } }),
      api.get('/api/v1/contests/{slug}/questions/{position}', { params: { slug, position } }),
    ]);
  } catch (error) {
    // Not registered, not started yet or no such question: the contest page explains.
    if (error instanceof ApiError && [403, 409].includes(error.status))
      redirect(`/contests/${slug}`);
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  // The coding screen's shape, without the practice-only parts.
  const asDetail: QuestionDetail = {
    ...question,
    id: question.questionId,
    slug,
    difficulty: 'EASY',
    topics: [],
    solved: null,
    hintCount: 0,
    hasSolution: false,
  };
  return (
    <Workspace
      question={asDetail}
      userId={me.user.id}
      signInHref={authHref('/signin', here)}
      attemptId={contest.registration?.attemptId}
      back={{ href: `/contests/${slug}`, label: contest.title }}
      meta={
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="info">
            {question.points} {question.points === 1 ? 'point' : 'points'}
          </Badge>
          <span className="text-small text-muted">Question {question.position}</span>
          {contest.phase === 'ENDED' && <Badge>Ended</Badge>}
        </div>
      }
    />
  );
}
