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
  const title = typeof details.title === 'string' ? details.title : 'a question';
  const count = (value: unknown) => (typeof value === 'number' ? value : 0);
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
    case 'question.approved':
    case 'question.publish':
      return `Published “${title}”`;
    case 'question.changes-requested':
      return `Asked for changes to “${title}”`;
    case 'question.rejected':
      return `Rejected “${title}”`;
    case 'question.archive':
      return `Archived “${title}”`;
    case 'question.rejudge':
      return `Rejudged “${title}” (${count(details.submissions)} submissions)`;
    case 'submission.rejudge':
      return 'Rejudged one submission';
    case 'question.seeded':
      return `Loaded the starter set (${count(details.added)} questions)`;
    case 'judge.enable':
      return 'Turned a judge on';
    case 'judge.disable':
      return 'Turned a judge off';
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
  { value: 'question.approved', label: 'Questions approved' },
  { value: 'question.publish', label: 'Questions published' },
  { value: 'question.archive', label: 'Questions archived' },
  { value: 'question.rejudge', label: 'Question rejudges' },
  { value: 'submission.rejudge', label: 'Submission rejudges' },
  { value: 'judge.disable', label: 'Judges turned off' },
  { value: 'judge.enable', label: 'Judges turned on' },
  { value: 'question.seeded', label: 'Starter set loaded' },
] as const;
