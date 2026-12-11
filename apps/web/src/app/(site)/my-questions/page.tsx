import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import { NewQuestionForm } from '@/features/authoring/new-question-form';
import { QuestionTable } from '@/features/authoring/question-table';
import { Notice } from '@/ui/notice';

export const metadata: Metadata = { title: 'My questions' };

export default async function MyQuestionsPage() {
  const me = await getCurrentUser();
  if (!me) redirect(authHref('/signin', '/my-questions'));
  const verified = me.emails.some((e) => e.verified);
  const { questions } = await (await serverApi()).get('/api/v1/authoring/questions');
  const isAdmin = me.user.role === 'ADMIN';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold">
          {isAdmin ? 'Platform questions' : 'My questions'}
        </h1>
        <p className="max-w-prose text-muted">
          Write a coding question or a multiple-choice question. When it’s ready, propose it: a
          reviewer checks it, and once approved it appears for everyone.
        </p>
      </div>
      {verified ? (
        <NewQuestionForm />
      ) : (
        <Notice tone="info" title="Verify your email to write questions">
          We send a link when you sign up. You can ask for a new one in Settings.
        </Notice>
      )}
      <QuestionTable
        questions={questions}
        base="/my-questions"
        showAuthor={isAdmin}
        empty="No questions yet. Start a draft above."
      />
    </div>
  );
}
