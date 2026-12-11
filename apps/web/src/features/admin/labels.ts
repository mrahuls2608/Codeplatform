import type { components } from '@/lib/api-types';
import type { Tone } from '@/ui/badge';

export type AdminUser = components['schemas']['AdminUser'];
export type AuditEntry = components['schemas']['AuditEntry'];
export type Role = AdminUser['role'];

export const roleLabels: Record<Role, string> = {
  USER: 'User',
  REVIEWER: 'Reviewer',
  ADMIN: 'Admin',
};

export const roleTones: Record<Role, Tone> = {
  USER: 'neutral',
  REVIEWER: 'info',
  ADMIN: 'warning',
};

export const signInLabels: Record<AdminUser['signIn'][number], string> = {
  PASSWORD: 'Password',
  GOOGLE: 'Google',
  GITHUB: 'GitHub',
};

/** Dates in the person's own time zone, written out so they can't be misread. */
export function formatWhen(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(iso));
}

/** One line for an audit entry, such as "Changed role from User to Reviewer". */
export function describeAction(entry: Pick<AuditEntry, 'action' | 'details'>, timeZone: string) {
  const details = entry.details ?? {};
  const role = (value: unknown) =>
    typeof value === 'string' && value in roleLabels ? roleLabels[value as Role] : String(value);
  switch (entry.action) {
    case 'user.role':
      return `Changed role from ${role(details.from)} to ${role(details.to)}`;
    case 'user.ban':
      return 'Banned';
    case 'user.unban':
      return 'Lifted the ban';
    case 'user.mute':
      return typeof details.until === 'string'
        ? `Muted until ${formatWhen(details.until, timeZone)}`
        : 'Muted';
    case 'user.unmute':
      return 'Unmuted';
    default:
      return entry.action;
  }
}

/** Filters for the audit log, in the order shown. */
export const auditActions = [
  { value: 'user.role', label: 'Role changes' },
  { value: 'user.ban', label: 'Bans' },
  { value: 'user.unban', label: 'Bans lifted' },
  { value: 'user.mute', label: 'Mutes' },
  { value: 'user.unmute', label: 'Unmutes' },
] as const;
