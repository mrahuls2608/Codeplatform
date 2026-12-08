import { notFound } from 'next/navigation';
import { loadServerEnv } from '@/env';

/**
 * The /design pages preview tokens in each style. They are on in development
 * and hidden in production unless SHOW_DESIGN_PAGES=true.
 */
export function requireDesignPages(): void {
  const enabled = process.env.NODE_ENV !== 'production' || loadServerEnv().SHOW_DESIGN_PAGES;
  if (!enabled) notFound();
}
