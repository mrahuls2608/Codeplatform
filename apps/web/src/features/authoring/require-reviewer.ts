import { notFound } from 'next/navigation';
import { getCurrentUser, type Me } from '@/features/auth/current-user';

/** Reviewer pages are "not found" for everyone else, like the admin pages. */
export async function requireReviewer(): Promise<Me> {
  const me = await getCurrentUser();
  if (me?.user.role !== 'REVIEWER' && me?.user.role !== 'ADMIN') notFound();
  return me;
}
