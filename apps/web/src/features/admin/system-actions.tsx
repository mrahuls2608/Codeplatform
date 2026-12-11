'use client';

import { createApiClient } from '@/lib/api-client';
import { ReasonDialog } from './reason-dialog';

const api = createApiClient();

export function JudgeSwitch({ id, enabled }: { id: string; enabled: boolean }) {
  return (
    <ReasonDialog
      label={enabled ? 'Turn off' : 'Turn on'}
      ariaLabel={`${enabled ? 'Turn off' : 'Turn on'} ${id}`}
      title={`${enabled ? 'Turn off' : 'Turn on'} ${id}`}
      description={
        enabled
          ? 'It stops taking jobs at once. Jobs it is running go back in the queue when their lease ends.'
          : 'It starts taking jobs again the next time it asks.'
      }
      confirm={enabled ? 'Turn off' : 'Turn on'}
      danger={enabled}
      run={async (reason) => {
        await api.patch('/api/v1/admin/system', { judgeId: id, enabled: !enabled, reason });
        return enabled ? `${id} turned off` : `${id} turned on`;
      }}
    />
  );
}

export function RejudgeSubmission({ id }: { id: string }) {
  return (
    <ReasonDialog
      label="Rejudge"
      ariaLabel={`Rejudge submission ${id.slice(0, 8)}`}
      title="Rejudge this submission"
      description="It goes back in the queue and is judged against the current tests. Its sent time stays."
      confirm="Rejudge"
      run={async (reason) => {
        await api.post('/api/v1/admin/submissions/{id}/rejudge', { reason }, { params: { id } });
        return 'Back in the queue';
      }}
    />
  );
}

export function RejudgeQuestion({ id, title }: { id: string; title: string }) {
  return (
    <ReasonDialog
      label="Rejudge all"
      title={`Rejudge “${title}”`}
      description="Every judged Submit goes back in the queue on the current tests. Solves, streaks and scores follow the new verdicts and keep their original times."
      confirm="Rejudge all"
      run={async (reason) => {
        const { queued } = await api.post(
          '/api/v1/admin/questions/{id}/rejudge',
          { reason },
          { params: { id } },
        );
        return queued === 1 ? '1 submission queued' : `${queued} submissions queued`;
      }}
    />
  );
}
