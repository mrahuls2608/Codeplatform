import type { Metadata } from 'next';
import { serverApi } from '@/features/auth/server-api';
import { QuestionTable } from '@/features/authoring/question-table';
import { requireReviewer } from '@/features/authoring/require-reviewer';

export const metadata: Metadata = { title: 'Review' };

export default async function ReviewPage() {
  await requireReviewer();
  const { questions } = await (await serverApi()).get('/api/v1/review/questions');
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold">Questions to review</h1>
        <p className="text-muted">Oldest first. Your own proposals go to someone else.</p>
      </div>
      <QuestionTable
        questions={questions}
        base="/review"
        showAuthor
        empty="Nothing is waiting. Thanks!"
      />
    </div>
  );
}
