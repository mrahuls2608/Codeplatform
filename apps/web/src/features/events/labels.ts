import type { ApiResponse } from '@/lib/api-client';

export type ManagedEvent = ApiResponse<'get', '/api/v1/workspaces/{wid}/events/{id}'>;
export type EventSummary = ApiResponse<'get', '/api/v1/workspaces/{wid}/events'>['events'][number];
export type Quote = ApiResponse<'get', '/api/v1/workspaces/{wid}/events/{id}/quote'>;

export const eventStatusLabel: Record<ManagedEvent['status'], string> = {
  DRAFT: 'Draft',
  AWAITING_PAYMENT: 'Waiting for payment',
  PUBLISHED: 'Published',
  CANCELLED: 'Cancelled',
};

export const eventStatusTone = {
  DRAFT: 'neutral',
  AWAITING_PAYMENT: 'warning',
  PUBLISHED: 'success',
  CANCELLED: 'danger',
} as const;

export const kindNoun = (kind: ManagedEvent['kind']) =>
  kind === 'HIRING' ? 'hiring test' : 'contest';

/** `workspaceId` is `'weekly'` for the weekly contests admins run. */
export const eventHref = (workspaceId: string, eventId: string) =>
  workspaceId === 'weekly'
    ? `/admin/weekly-contests/${eventId}`
    : `/w/${workspaceId}/events/${eventId}`;

const rupees = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

/** Amounts are kept in paise; ₹1 = 100 paise. */
export const formatPaise = (paise: number) => rupees.format(paise / 100);

export function formatRange(startsAt: string, endsAt: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).formatRange(new Date(startsAt), new Date(endsAt));
}
