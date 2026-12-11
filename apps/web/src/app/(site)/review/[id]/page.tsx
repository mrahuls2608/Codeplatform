import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { serverApi } from '@/features/auth/server-api';
import { DecisionForm } from '@/features/authoring/decision-form';
import { QuestionEditor } from '@/features/authoring/editor';
import { requireReviewer } from '@/features/authoring/require-reviewer';
import { ApiError } from '@/lib/api-client';

export const metadata: Metadata = { title: 'Review a question' };

export default async function ReviewQuestionPage({ params }: PageProps<'/review/[id]'>) {
  const me = await requireReviewer();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  let question;
  try {
    question = await (await serverApi()).get('/api/v1/review/questions/{id}', { params: { id } });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const canDecide = question.status === 'SUBMITTED' && question.author !== me.user.username;
  return (
    <div className="flex flex-col gap-4">
      <Link href="/review" className="text-small">
        ← Questions to review
      </Link>
      <h1 className="text-title font-semibold">{question.title}</h1>
      <QuestionEditor
        initial={{ ...question, canEdit: false }}
        isAdmin={false}
        isAuthor={false}
        footer={canDecide ? <DecisionForm questionId={question.id} /> : undefined}
      />
    </div>
  );
}
