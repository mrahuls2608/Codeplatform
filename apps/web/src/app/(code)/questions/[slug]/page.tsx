import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import { ChatPanel } from '@/features/chat/chat-panel';
import { Workspace } from '@/features/questions/workspace';
import Link from 'next/link';
import { ApiError } from '@/lib/api-client';

async function load(slug: string) {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) notFound();
  try {
    return await (await serverApi()).get('/api/v1/questions/{slug}', { params: { slug } });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}

export async function generateMetadata({
  params,
}: PageProps<'/questions/[slug]'>): Promise<Metadata> {
  return { title: (await load((await params).slug)).title };
}

export default async function QuestionPage({ params }: PageProps<'/questions/[slug]'>) {
  const { slug } = await params;
  const [question, me] = await Promise.all([load(slug), getCurrentUser()]);
  return (
    <Workspace
      question={question}
      userId={me?.user.id ?? null}
      signInHref={authHref('/signin', `/questions/${slug}`)}
      chat={
        me ? (
          <ChatPanel room={`question-${slug}`} timeZone={me.user.timeZone} />
        ) : (
          <p className="text-muted">
            <Link href={authHref('/signin', `/questions/${slug}`)}>Sign in</Link> to read and join
            this question’s chat.
          </p>
        )
      }
    />
  );
}
