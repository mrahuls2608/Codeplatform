import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import { QuestionEditor } from '@/features/authoring/editor';
import { ApiError } from '@/lib/api-client';

export const metadata: Metadata = { title: 'Edit question' };

export default async function EditQuestionPage({ params }: PageProps<'/my-questions/[id]'>) {
  const { id } = await params;
  const me = await getCurrentUser();
  if (!me) redirect(authHref('/signin', `/my-questions/${id}`));
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  let question;
  try {
    question = await (
      await serverApi()
    ).get('/api/v1/authoring/questions/{id}', { params: { id } });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  return (
    <div className="flex flex-col gap-4">
      {question.workspaceId ? (
        <Link href={`/w/${question.workspaceId}#questions`} className="text-small">
          ← Account questions
        </Link>
      ) : (
        <Link href="/my-questions" className="text-small">
          ← {me.user.role === 'ADMIN' ? 'Platform questions' : 'My questions'}
        </Link>
      )}
      <h1 className="text-title font-semibold">{question.title}</h1>
      <QuestionEditor
        key={question.id}
        initial={question}
        isAdmin={me.user.role === 'ADMIN'}
        isAuthor={question.author === me.user.username}
      />
    </div>
  );
}
