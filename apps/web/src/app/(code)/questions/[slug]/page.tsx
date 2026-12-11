import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import { Workspace } from '@/features/questions/workspace';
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
    />
  );
}
