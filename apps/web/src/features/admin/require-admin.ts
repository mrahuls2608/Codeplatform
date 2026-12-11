import { notFound } from 'next/navigation';
import { getCurrentUser, type Me } from '@/features/auth/current-user';

/**
 * The signed-in admin, or the normal "not found" page for anyone else. Every
 * admin page calls it before asking the API for anything: Next renders a page
 * at the same time as its layout, so the layout's check alone comes too late.
 */
export async function requireAdmin(): Promise<Me> {
  const me = await getCurrentUser();
  if (me?.user.role !== 'ADMIN') notFound();
  return me;
}
