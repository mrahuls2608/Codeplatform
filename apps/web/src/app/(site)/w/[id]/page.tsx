import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { authHref } from '@/features/auth/return-to';
import { serverApi } from '@/features/auth/server-api';
import { NewQuestionForm } from '@/features/authoring/new-question-form';
import { QuestionTable } from '@/features/authoring/question-table';
import { EventList } from '@/features/events/event-list';
import { NewEventForm } from '@/features/events/new-event-form';
import { SettingsSection } from '@/features/settings/section';
import { roleLabel, statusLabel, statusTone, typeLabel } from '@/features/workspaces/labels';
import { PaymentsSection } from '@/features/billing/payments-section';
import { TeamPanel } from '@/features/workspaces/team-panel';
import { TransferPanel } from '@/features/workspaces/transfer-panel';
import { CloseWorkspace, WorkspaceDetailsForm } from '@/features/workspaces/workspace-settings';
import { ApiError } from '@/lib/api-client';
import { Badge } from '@/ui/badge';
import { Notice } from '@/ui/notice';

export const metadata: Metadata = { title: 'Account', robots: { index: false } };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Home of a contest or company account (ACC-2). Another organization's account is "not found". */
export default async function WorkspacePage({ params }: PageProps<'/w/[id]'>) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const me = await getCurrentUser();
  if (!me) redirect(authHref('/signin', `/w/${id}`));

  const api = await serverApi();
  let workspace;
  try {
    workspace = await api.get('/api/v1/workspaces/{id}', { params: { id } });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const isOwner = workspace.role === 'OWNER';
  const canEdit = workspace.role !== 'VIEWER' && workspace.status !== 'CLOSED';
  const hiring = workspace.type === 'COMPANY';
  const [{ events: list }, { questions }, team, payments] = await Promise.all([
    api.get('/api/v1/workspaces/{wid}/events', { params: { wid: id } }),
    api.get('/api/v1/authoring/questions', { query: { workspaceId: id } }),
    hiring ? api.get('/api/v1/workspaces/{id}/members', { params: { id } }) : null,
    isOwner ? api.get('/api/v1/workspaces/{wid}/orders', { params: { wid: id } }) : null,
  ]);
  const verified = me.emails.some((e) => e.verified);
  const events = workspace.type === 'CONTEST' ? 'contests' : 'hiring tests';

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <p className="text-compact text-muted">{typeLabel[workspace.type]}</p>
        <h1 className="text-title font-semibold">{workspace.name}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={statusTone[workspace.status]}>{statusLabel[workspace.status]}</Badge>
          <Badge>{roleLabel[workspace.role]}</Badge>
          {workspace.domain && <span className="text-small text-muted">{workspace.domain}</span>}
        </div>
      </div>

      {workspace.status === 'PENDING' && (
        <Notice tone="warning" title="Waiting for approval">
          You registered with a personal email, so we check the club before it can publish. You can
          prepare {events} meanwhile. This usually takes a working day.
        </Notice>
      )}
      {workspace.status === 'SUSPENDED' && (
        <Notice tone="danger" title="Suspended">
          This account can&rsquo;t publish or invite right now. Contact us to sort it out.
        </Notice>
      )}

      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-panel border border-line bg-surface p-4">
          <dt className="text-small text-muted">Free {events} left</dt>
          <dd className="text-title font-semibold tabular-nums">{workspace.freeEventsLeft} of 3</dd>
        </div>
        <div className="rounded-panel border border-line bg-surface p-4">
          <dt className="text-small text-muted">Created</dt>
          <dd className="text-title font-semibold">
            {new Intl.DateTimeFormat('en-IN', {
              dateStyle: 'medium',
              timeZone: me.user.timeZone,
            }).format(new Date(workspace.createdAt))}
          </dd>
        </div>
      </dl>

      <SettingsSection
        id="events"
        title={hiring ? 'Hiring tests' : 'Contests'}
        intro={
          hiring
            ? 'Each candidate gets their own timed attempt while the test is open.'
            : 'Everyone starts together and ranks on one leaderboard.'
        }
      >
        <EventList
          events={list}
          workspaceId={id}
          timeZone={me.user.timeZone}
          empty={`No ${events} yet.`}
        />
        {canEdit && (
          <NewEventForm
            workspaceId={id}
            hiring={hiring}
            timeZone={me.user.timeZone}
            now={new Date().toISOString()}
          />
        )}
      </SettingsSection>

      <SettingsSection
        id="questions"
        title="Questions"
        intro={`Private to this account. Use them in your ${events}.${hiring ? '' : ' Contests use coding questions.'}`}
      >
        <QuestionTable
          questions={questions}
          base="/my-questions"
          showAuthor
          empty="No questions yet."
        />
        {canEdit &&
          (verified ? (
            <NewQuestionForm workspaceId={id} codingOnly={!hiring} />
          ) : (
            <Notice tone="info" title="Verify your email to write questions">
              We send a link when you sign up. You can ask for a new one in Settings.
            </Notice>
          ))}
      </SettingsSection>

      {team && (
        <SettingsSection
          id="team"
          title="Team"
          intro="Recruiters build tests and invite candidates. Viewers see results."
        >
          <TeamPanel workspaceId={id} team={team} isOwner={isOwner} myId={me.user.id} />
        </SettingsSection>
      )}

      {isOwner && (
        <>
          {payments && (
            <SettingsSection id="payments" title="Payments">
              <PaymentsSection
                list={payments}
                workspaceId={id}
                timeZone={me.user.timeZone}
                noun={events}
              />
            </SettingsSection>
          )}
          <SettingsSection id="details" title="Details">
            <WorkspaceDetailsForm workspace={workspace} />
          </SettingsSection>
          <SettingsSection
            id="transfer"
            title="Hand over ownership"
            intro="Your registered email confirms, the new owner accepts, then we approve it."
          >
            <TransferPanel workspace={workspace} hasPassword={me.signIn.includes('PASSWORD')} />
          </SettingsSection>
          <SettingsSection
            id="close"
            title="Close account"
            intro="Closing is for good unless an admin reopens it."
          >
            <CloseWorkspace workspace={workspace} />
          </SettingsSection>
        </>
      )}
    </div>
  );
}
