'use client';

import { ReasonDialog } from '@/features/admin/reason-dialog';
import { createApiClient, type ApiBody } from '@/lib/api-client';

const api = createApiClient();

type Change = Omit<ApiBody<'patch', '/api/v1/admin/workspaces/{id}'>, 'reason'>;

/** Approve, suspend, close, reopen, or allow a shared domain. Each asks why (ADMIN-5). */
export function WorkspaceAdminActions({
  id,
  name,
  status,
  domainException,
}: {
  id: string;
  name: string;
  status: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
  domainException: boolean;
}) {
  const change = (body: Change, done: string) => async (reason: string) => {
    await api.patch('/api/v1/admin/workspaces/{id}', { ...body, reason }, { params: { id } });
    return done;
  };

  return (
    <div className="flex flex-wrap gap-2">
      {status === 'PENDING' && (
        <ReasonDialog
          label="Approve"
          ariaLabel={`Approve ${name}`}
          title={`Approve ${name}?`}
          description="It can publish contests once approved."
          confirm="Approve"
          run={change({ status: 'ACTIVE' }, `${name} approved`)}
        />
      )}
      {status === 'ACTIVE' && (
        <ReasonDialog
          label="Suspend"
          ariaLabel={`Suspend ${name}`}
          title={`Suspend ${name}?`}
          description="Its team keeps read access but can't publish or invite."
          confirm="Suspend"
          danger
          run={change({ status: 'SUSPENDED' }, `${name} suspended`)}
        />
      )}
      {(status === 'SUSPENDED' || status === 'CLOSED') && (
        <ReasonDialog
          label="Reopen"
          ariaLabel={`Reopen ${name}`}
          title={`Reopen ${name}?`}
          description="It keeps the free events it already used."
          confirm="Reopen"
          run={change({ status: 'ACTIVE' }, `${name} reopened`)}
        />
      )}
      {status !== 'CLOSED' && (
        <ReasonDialog
          label="Close"
          ariaLabel={`Close ${name}`}
          title={`Close ${name}?`}
          description="Its domain stays taken, so it can't register again with new free events."
          confirm="Close"
          danger
          run={change({ status: 'CLOSED' }, `${name} closed`)}
        />
      )}
      <ReasonDialog
        label={domainException ? 'Stop sharing domain' : 'Allow shared domain'}
        ariaLabel={`${domainException ? 'Stop sharing' : 'Allow shared'} domain for ${name}`}
        title={
          domainException ? 'Stop sharing this domain?' : 'Let another account use this domain?'
        }
        description="Use this for separate clubs or teams under one college or company domain."
        confirm={domainException ? 'Stop sharing' : 'Allow'}
        run={change(
          { domainException: !domainException },
          domainException ? 'Domain no longer shared' : 'Domain can be shared',
        )}
      />
    </div>
  );
}
