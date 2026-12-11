import type { components } from '@/lib/api-types';
import type { Tone } from '@/ui/badge';

export type AuthoredQuestion = components['schemas']['AuthoredQuestion'];
export type AuthoredSummary = components['schemas']['AuthoredQuestionSummary'];
export type QuestionStatus = AuthoredSummary['status'];

export const statusLabels: Record<QuestionStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Waiting for review',
  CHANGES_REQUESTED: 'Changes requested',
  REJECTED: 'Rejected',
  PUBLISHED: 'Published',
  ARCHIVED: 'Archived',
  PRIVATE: 'Private',
};
export const statusTones: Record<QuestionStatus, Tone> = {
  DRAFT: 'neutral',
  SUBMITTED: 'info',
  CHANGES_REQUESTED: 'warning',
  REJECTED: 'danger',
  PUBLISHED: 'success',
  ARCHIVED: 'neutral',
  PRIVATE: 'neutral',
};
export const decisionLabels = {
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CHANGES_REQUESTED: 'Changes requested',
} as const;

export const valueTypes = ['int', 'long', 'double', 'bool', 'string'].flatMap((t) => [
  t,
  `${t}[]`,
  `${t}[][]`,
]);
