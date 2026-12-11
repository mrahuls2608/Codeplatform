import type { ApiResponse } from '@/lib/api-client';

export type Workspace = ApiResponse<'get', '/api/v1/workspaces/{id}'>;
export type WorkspaceType = Workspace['type'];

export const typeLabel: Record<WorkspaceType, string> = {
  CONTEST: 'Contest account',
  COMPANY: 'Company account',
};

export const statusLabel: Record<Workspace['status'], string> = {
  PENDING: 'Waiting for approval',
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  CLOSED: 'Closed',
};

export const statusTone = {
  PENDING: 'warning',
  ACTIVE: 'success',
  SUSPENDED: 'danger',
  CLOSED: 'neutral',
} as const;

export const roleLabel: Record<Workspace['role'], string> = {
  OWNER: 'Owner',
  RECRUITER: 'Recruiter',
  VIEWER: 'Viewer',
};

/** Where an account's pages live. Each has its own address, so switching needs no new sign-in. */
export const workspaceHref = (id: string) => `/w/${id}`;
