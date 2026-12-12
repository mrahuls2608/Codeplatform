import { z } from 'zod';

/** One line of a pasted or uploaded list; checked before anything is sent (AC-HIRE-2.2). */
export const inviteEmailsBodySchema = z
  .strictObject({
    emails: z.array(z.string().max(320)).min(1, 'Add at least one email.').max(1000),
  })
  .meta({ id: 'InviteEmails' });

export const inviteCheckSchema = z
  .object({
    /** Valid, new addresses, in lower case, in the order given. */
    valid: z.array(z.string()),
    invalid: z.array(z.string()),
    /** Given more than once in this list; each uses one place. */
    repeated: z.array(z.string()),
    /** Already invited to this test; sending again gives them a new link. */
    alreadyInvited: z.array(z.string()),
    /** Places left before this list. */
    placesLeft: z.int(),
  })
  .meta({ id: 'InviteCheck' });

export const candidateStateSchema = z.enum(['INVITED', 'IN_PROGRESS', 'FINISHED']);

export const inviteSchema = z
  .object({
    id: z.uuid(),
    email: z.string(),
    state: candidateStateSchema,
    attemptId: z.uuid().nullable(),
    sentAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'Invite' });

export const inviteListSchema = z
  .object({ invites: z.array(inviteSchema), placesLeft: z.int() })
  .meta({ id: 'InviteList' });

export const inviteParamsSchema = z.object({
  wid: z.uuid(),
  id: z.uuid(),
  inviteId: z.uuid(),
});
export const candidateParamsSchema = z.object({
  wid: z.uuid(),
  id: z.uuid(),
  attemptId: z.uuid(),
});
export const hiringTokenParamsSchema = z.object({ token: z.string().min(20).max(200) });

/** What the candidate sees before starting (HIRE-4): who records what, and for how long. */
export const hiringInviteSchema = z
  .object({
    company: z.string(),
    title: z.string(),
    description: z.string(),
    durationMinutes: z.int(),
    opensAt: z.iso.datetime(),
    closesAt: z.iso.datetime(),
    questionCount: z.int(),
    state: z.enum(['NOT_OPEN', 'OPEN', 'CLOSED', 'IN_PROGRESS', 'FINISHED']),
    attemptId: z.uuid().nullable(),
    /** The recording notice the candidate agrees to. */
    notice: z.array(z.string()),
    serverTime: z.iso.datetime(),
  })
  .meta({ id: 'HiringInvite' });

export const startHiringBodySchema = z
  .strictObject({
    consent: z.literal(true, { error: 'Agree to the notice to start.' }),
  })
  .meta({ id: 'StartHiring' });

export const hiringStartedSchema = z.object({ attemptId: z.uuid() }).meta({ id: 'HiringStarted' });

const signalSchema = z.object({
  kind: z.enum(['TAB_HIDDEN', 'PASTE']),
  questionId: z.uuid().nullable(),
  size: z.int().nullable(),
  occurredAt: z.iso.datetime(),
});

/** A row of the ranked list (HIRE-5). */
export const candidateRowSchema = z.object({
  rank: z.int().nullable(),
  attemptId: z.uuid().nullable(),
  inviteId: z.uuid().nullable(),
  email: z.string(),
  username: z.string().nullable(),
  state: candidateStateSchema,
  score: z.int().nullable(),
  maxScore: z.int(),
  startedAt: z.iso.datetime().nullable(),
  secondsUsed: z.int().nullable(),
  tabSwitches: z.int(),
  pastes: z.int(),
});

export const hiringResultsSchema = z
  .object({
    maxScore: z.int(),
    closesAt: z.iso.datetime(),
    /** When candidate data is deleted (HIRE-7). */
    deleteAfter: z.iso.datetime(),
    items: z.array(candidateRowSchema),
  })
  .meta({ id: 'HiringResults' });

export const candidateReportSchema = z
  .object({
    attemptId: z.uuid(),
    email: z.string(),
    username: z.string(),
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime().nullable(),
    deadlineAt: z.iso.datetime(),
    score: z.int(),
    maxScore: z.int(),
    questions: z.array(
      z.object({
        position: z.int(),
        type: z.enum(['CODING', 'MCQ']),
        title: z.string(),
        points: z.int(),
        earned: z.int(),
        secondsSpent: z.int(),
        verdict: z.string().nullable(),
        submits: z.int().nullable(),
        /** The last Submit before the end, for coding questions. */
        code: z.string().nullable(),
        language: z.string().nullable(),
        options: z
          .array(
            z.object({
              position: z.int(),
              body: z.string(),
              isCorrect: z.boolean(),
              chosen: z.boolean(),
            }),
          )
          .nullable(),
      }),
    ),
    signals: z.array(signalSchema),
  })
  .meta({ id: 'CandidateReport' });

export type HiringResults = z.infer<typeof hiringResultsSchema>;
export type CandidateReport = z.infer<typeof candidateReportSchema>;
