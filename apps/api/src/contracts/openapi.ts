import {
  chatMessageSchema,
  chatPageSchema,
  chatQuerySchema,
  chatReportListSchema,
  postMessageBodySchema,
  reportBodySchema,
  resolveReportBodySchema,
  roomSchema,
} from './chat.js';
import {
  adminOrderListSchema,
  adminOrderQuerySchema,
  checkoutSchema,
  createOrderBodySchema,
  orderListSchema,
  orderSchema,
  priceListSchema,
  priceSchema,
  refundBodySchema,
  setPriceBodySchema,
} from './billing.js';
import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import {
  oauthCompleteBodySchema,
  oauthCompleteSchema,
  oauthProviderKeySchema,
  oauthProvidersSchema,
  oauthSignupSchema,
  emailBodySchema,
  loginBodySchema,
  meSchema,
  registerBodySchema,
  resetPasswordBodySchema,
  userEmailSchema,
  userSchema,
  verifyEmailBodySchema,
} from './auth.js';
import {
  changePasswordBodySchema,
  deleteMeBodySchema,
  profileSchema,
  updateMeBodySchema,
} from './account.js';
import {
  adminUserListSchema,
  adminUserPatchSchema,
  adminUserQuerySchema,
  adminUserSchema,
  auditLogQuerySchema,
  auditLogSchema,
} from './admin.js';
import {
  authoredListSchema,
  authoredQuestionSchema,
  authoringQuerySchema,
  createQuestionBodySchema,
  decisionBodySchema,
  importResultSchema,
  optionsBodySchema,
  questionIdParamsSchema,
  reasonBodySchema,
  testBodySchema,
  testIdParamsSchema,
  updateQuestionBodySchema,
  updateTestBodySchema,
} from './authoring.js';
import {
  activityBodySchema,
  answerBodySchema,
  answerParamsSchema,
  attemptSchema,
  mockCheckSchema,
  mockListSchema,
  mockSettingsSchema,
  notesBodySchema,
  reportSchema,
} from './mock.js';
import {
  candidateReportSchema,
  hiringInviteSchema,
  hiringResultsSchema,
  hiringStartedSchema,
  inviteCheckSchema,
  inviteEmailsBodySchema,
  inviteListSchema,
  startHiringBodySchema,
} from './hiring.js';
import {
  inviteMemberBodySchema,
  memberAcceptedSchema,
  memberRoleBodySchema,
  teamSchema,
  adminStartTransferBodySchema,
  adminTransferListSchema,
  adminWorkspaceListSchema,
  adminWorkspacePatchSchema,
  adminWorkspaceQuerySchema,
  adminWorkspaceSchema,
  createWorkspaceBodySchema,
  startTransferBodySchema,
  transferConfirmedSchema,
  transferDecisionBodySchema,
  transferSchema,
  transferTokenBodySchema,
  updateWorkspaceBodySchema,
  workspaceSchema,
} from './workspaces.js';
import {
  createEventBodySchema,
  eventQuestionsBodySchema,
  managedEventListSchema,
  createEventBodySchema as weeklyCreateSchema,
  eventQuestionsBodySchema as weeklyQuestionsSchema,
  extendEventBodySchema,
  managedEventListSchema as weeklyListSchema,
  managedEventSchema,
  updateEventBodySchema as weeklyUpdateSchema,
  quoteSchema,
  updateEventBodySchema,
} from './events.js';
import {
  contestDetailSchema,
  contestListSchema,
  contestQuerySchema,
  contestQuestionListSchema,
  appliedRatingsSchema,
  publishedQuestionsSchema,
  contestQuestionSchema,
  eventResultsSchema,
  rankingsQuerySchema,
  rankingsSchema,
  ratingHistorySchema,
  leaderboardQuerySchema,
  leaderboardSchema,
  registrationSchema,
} from './contests.js';
import { errorBodySchema } from './errors.js';
import {
  rejudgeResultSchema,
  submissionIdOnlySchema,
  systemPatchSchema,
  systemSchema,
} from './system.js';
import { healthSchema, readinessSchema } from './health.js';
import {
  hintParamsSchema,
  hintSchema,
  questionDetailSchema,
  questionListSchema,
  questionQuerySchema,
  slugParamsSchema,
  solutionSchema,
  topicListSchema,
} from './questions.js';
import {
  createSubmissionBodySchema,
  submissionIdParamsSchema,
  submissionListSchema,
  submissionQuerySchema,
  submissionSchema,
  submissionSummarySchema,
} from './submissions.js';

/**
 * Every endpoint is registered here with its Zod schemas. `pnpm openapi`
 * writes the result to openapi.json, which the web app generates types from.
 */
export function buildOpenApiDocument() {
  const registry = new OpenAPIRegistry();
  // Listed even before an endpoint returns it, so clients can import the type.
  // The schema has `id: 'Error'`, so Zod files it under $defs.
  const errorJsonSchema = z.toJSONSchema(errorBodySchema).$defs?.Error;
  if (!errorJsonSchema) throw new Error('Error schema did not convert');
  type SchemaObject = Parameters<typeof registry.registerComponent<'schemas'>>[2];
  registry.registerComponent('schemas', 'Error', errorJsonSchema as SchemaObject);

  registry.registerPath({
    method: 'get',
    path: '/healthz',
    tags: ['Health'],
    summary: 'The process is running',
    responses: {
      200: { description: 'Running', content: { 'application/json': { schema: healthSchema } } },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/readyz',
    tags: ['Health'],
    summary: 'The process can reach the database',
    responses: {
      200: { description: 'Ready', content: { 'application/json': { schema: readinessSchema } } },
      503: {
        description: 'Not ready',
        content: { 'application/json': { schema: readinessSchema } },
      },
    },
  });

  const session = registry.registerComponent('securitySchemes', 'session', {
    type: 'apiKey',
    in: 'cookie',
    name: '__Host-session',
    description: 'Set by register and login. HttpOnly, Secure, SameSite=Lax, 14 days.',
  });
  const json = <T extends z.ZodType>(schema: T) => ({ 'application/json': { schema } });
  const error = (description: string) => ({ description, content: json(errorBodySchema) });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/register',
    tags: ['Sign-in'],
    summary: 'Register with a username, email and password, and sign in',
    request: { body: { content: json(registerBodySchema) } },
    responses: {
      201: {
        description: 'Registered and signed in; sets the session cookie',
        content: json(userSchema),
      },
      400: error('VALIDATION_FAILED, with a message per field'),
      409: error('EMAIL_TAKEN or USERNAME_TAKEN'),
      429: error('TOO_MANY_REQUESTS: 5 per hour per IP'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/login',
    tags: ['Sign-in'],
    summary: 'Sign in with email and password',
    request: { body: { content: json(loginBodySchema) } },
    responses: {
      200: { description: 'Signed in; sets the session cookie', content: json(userSchema) },
      400: error('VALIDATION_FAILED'),
      401: error('WRONG_CREDENTIALS: the same for an unknown email and a wrong password'),
      403: error('NOT_ALLOWED: banned, or an admin (admins use Google or GitHub)'),
      429: error('TOO_MANY_REQUESTS: 10 per minute per IP, 5 failures per 15 minutes'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/logout',
    tags: ['Sign-in'],
    summary: 'Sign out: ends the session on the server',
    security: [{ [session.name]: [] }],
    responses: {
      204: { description: 'Signed out; clears the session cookie' },
      401: error('NOT_SIGNED_IN'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/auth/me',
    tags: ['Sign-in'],
    summary: 'The signed-in person, their emails and accounts',
    security: [{ [session.name]: [] }],
    responses: {
      200: { description: 'Signed in', content: json(meSchema) },
      401: error('NOT_SIGNED_IN'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/emails/verify',
    tags: ['Email links'],
    summary: 'Verify an email with the token from its link',
    request: { body: { content: json(verifyEmailBodySchema) } },
    responses: {
      200: { description: 'Verified', content: json(userEmailSchema) },
      400: error('BAD_TOKEN when the link is unknown, used or expired; VALIDATION_FAILED'),
      429: error('TOO_MANY_REQUESTS'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/emails/resend',
    tags: ['Email links'],
    summary: 'Send a new verification link to one of your emails',
    security: [{ [session.name]: [] }],
    request: { body: { content: json(emailBodySchema) } },
    responses: {
      202: { description: 'Sent, or already verified' },
      401: error('NOT_SIGNED_IN'),
      404: error("NOT_FOUND when the email isn't on your account"),
      429: error('TOO_MANY_REQUESTS: 5 emails an hour per person'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/emails',
    tags: ['Email links'],
    summary: 'Add an email to your account and send it a verification link',
    security: [{ [session.name]: [] }],
    request: { body: { content: json(emailBodySchema) } },
    responses: {
      201: { description: 'Added, unverified', content: json(userEmailSchema) },
      400: error('VALIDATION_FAILED, including more than 5 emails'),
      401: error('NOT_SIGNED_IN'),
      409: error('EMAIL_TAKEN'),
      429: error('TOO_MANY_REQUESTS'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/password/forgot',
    tags: ['Email links'],
    summary: 'Email a password reset link, if the address has an account',
    request: { body: { content: json(emailBodySchema) } },
    responses: {
      202: { description: 'Always, whether or not the address has an account' },
      400: error('VALIDATION_FAILED'),
      429: error('TOO_MANY_REQUESTS'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/password/reset',
    tags: ['Email links'],
    summary: 'Set a new password with the token from the reset link; ends every session',
    request: { body: { content: json(resetPasswordBodySchema) } },
    responses: {
      204: { description: 'Password changed; every session ended; clears the session cookie' },
      400: error('BAD_TOKEN, or VALIDATION_FAILED with the password rule'),
      429: error('TOO_MANY_REQUESTS'),
    },
  });

  const providerParam = z.object({
    provider: oauthProviderKeySchema.meta({ description: 'google or github' }),
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/auth/oauth/providers',
    tags: ['Google and GitHub'],
    summary: 'The sign-in providers turned on; buttons for the others are hidden',
    responses: { 200: { description: 'In button order', content: json(oauthProvidersSchema) } },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/auth/oauth/signup',
    tags: ['Google and GitHub'],
    summary: 'The first sign-in waiting for a username (from the __Host-oauth-signup cookie)',
    responses: {
      200: { description: 'Who is signing up', content: json(oauthSignupSchema) },
      400: error('BAD_TOKEN when there is none, or it is over 30 minutes old'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/oauth/complete',
    tags: ['Google and GitHub'],
    summary: 'Choose a username and make the account (AC-AUTH-2.1); signs in',
    request: { body: { content: json(oauthCompleteBodySchema) } },
    responses: {
      201: {
        description: 'Account made; sets the session cookie',
        content: json(oauthCompleteSchema),
      },
      400: error('BAD_TOKEN, or VALIDATION_FAILED with the username rule'),
      409: error('USERNAME_TAKEN, or EMAIL_TAKEN if the address was registered meanwhile'),
      429: error('TOO_MANY_REQUESTS'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/auth/oauth/{provider}',
    tags: ['Google and GitHub'],
    summary: 'Start signing in: redirects to the provider. A page link, not a fetch.',
    request: {
      params: providerParam,
      query: z.object({ returnTo: z.string().optional() }),
    },
    responses: {
      303: {
        description: 'To the provider, or to /signin?error=off|too-many when it is off or overused',
      },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/auth/oauth/{provider}/callback',
    tags: ['Google and GitHub'],
    summary: 'Where the provider sends the person back. Never called by the web app.',
    request: { params: providerParam },
    responses: {
      303: {
        description:
          'Signed in → returnTo; new person → /signup/finish; otherwise → /signin?error=cancelled|expired|failed|no-email|email-in-use|other-account|banned|unavailable|too-many',
      },
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/users/me',
    tags: ['Settings'],
    summary: 'Change your username, time zone or main email',
    security: [{ [session.name]: [] }],
    request: { body: { content: json(updateMeBodySchema) } },
    responses: {
      200: { description: 'Saved', content: json(userSchema) },
      400: error('VALIDATION_FAILED, with a message per field'),
      401: error('NOT_SIGNED_IN'),
      409: error('USERNAME_TAKEN'),
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/users/me',
    tags: ['Settings'],
    summary: 'Delete your account. Results stay under deleted-…; everything personal goes.',
    security: [{ [session.name]: [] }],
    request: { body: { content: json(deleteMeBodySchema) } },
    responses: {
      204: { description: 'Deleted and signed out everywhere' },
      400: error('VALIDATION_FAILED: wrong password or username'),
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED: admins, or no sign-in in the last 15 minutes without a password'),
      409: error('OWNS_WORKSPACE: close or hand over your contest or company account first'),
      429: error('TOO_MANY_REQUESTS'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/password/change',
    tags: ['Settings'],
    summary: 'Change or set your password; your other sessions end',
    security: [{ [session.name]: [] }],
    request: { body: { content: json(changePasswordBodySchema) } },
    responses: {
      204: { description: 'Changed' },
      400: error('VALIDATION_FAILED'),
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED: admins, or a first password without a recent sign-in'),
      429: error('TOO_MANY_REQUESTS'),
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/auth/emails/{email}',
    tags: ['Settings'],
    summary: 'Remove one of your extra emails',
    security: [{ [session.name]: [] }],
    request: { params: z.object({ email: z.email() }) },
    responses: {
      204: { description: 'Removed' },
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED: your main email'),
      404: error('NOT_FOUND'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/users/{username}',
    tags: ['Profiles'],
    summary: "A person's public profile",
    request: { params: z.object({ username: z.string() }) },
    responses: {
      200: { description: 'The profile', content: json(profileSchema) },
      404: error('NOT_FOUND, also for deleted and banned people'),
    },
  });

  const adminErrors = {
    401: error('NOT_SIGNED_IN'),
    403: error('NOT_ALLOWED: not an admin'),
  };
  const userIdParam = z.object({ id: z.uuid() });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/admin/users',
    tags: ['Admin'],
    summary: 'Search people by username or email, newest first, 25 a page',
    security: [{ [session.name]: [] }],
    request: { query: adminUserQuerySchema },
    responses: {
      200: { description: 'A page of people', content: json(adminUserListSchema) },
      400: error('VALIDATION_FAILED'),
      ...adminErrors,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/admin/users/{id}',
    tags: ['Admin'],
    summary: 'One person',
    security: [{ [session.name]: [] }],
    request: { params: userIdParam },
    responses: {
      200: { description: 'The person', content: json(adminUserSchema) },
      ...adminErrors,
      404: error('NOT_FOUND, also for deleted people'),
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/admin/users/{id}',
    tags: ['Admin'],
    summary: 'Change a role, ban or unban, mute or unmute. Each change is in the audit log.',
    security: [{ [session.name]: [] }],
    request: { params: userIdParam, body: { content: json(adminUserPatchSchema) } },
    responses: {
      200: { description: 'The person after the change', content: json(adminUserSchema) },
      400: error('VALIDATION_FAILED, for example with no reason'),
      401: error('NOT_SIGNED_IN'),
      403: error(
        'NOT_ALLOWED: not an admin; the only admin stepping down; banning yourself or an admin; a new admin without Google or GitHub',
      ),
      404: error('NOT_FOUND'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/admin/audit-log',
    tags: ['Admin'],
    summary: 'Admin and reviewer actions, newest first, 50 a page',
    security: [{ [session.name]: [] }],
    request: { query: auditLogQuerySchema },
    responses: {
      200: { description: 'A page of entries', content: json(auditLogSchema) },
      400: error('VALIDATION_FAILED'),
      ...adminErrors,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/questions',
    tags: ['Questions'],
    summary: 'Published coding questions; filters combine',
    description: 'solved filters only for signed-in people. 50 a page, oldest first.',
    request: { query: questionQuerySchema },
    responses: {
      200: { description: 'One page', content: json(questionListSchema) },
      400: error('VALIDATION_FAILED'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/topics',
    tags: ['Questions'],
    summary: 'Topics of published coding questions, with counts',
    responses: { 200: { description: 'Every topic', content: json(topicListSchema) } },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/questions/{slug}',
    tags: ['Questions'],
    summary: 'A published question with samples and starter code in every language',
    request: { params: slugParamsSchema },
    responses: {
      200: { description: 'The question', content: json(questionDetailSchema) },
      404: error('NOT_FOUND: drafts, private and archived questions too'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/questions/{slug}/hints/{number}',
    tags: ['Questions'],
    summary: 'One hint, by number',
    security: [{ [session.name]: [] }],
    request: { params: hintParamsSchema },
    responses: {
      200: { description: 'The hint', content: json(hintSchema) },
      401: error('NOT_SIGNED_IN'),
      404: error('NOT_FOUND'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/questions/{slug}/solution',
    tags: ['Questions'],
    summary: 'The written solution',
    security: [{ [session.name]: [] }],
    request: { params: slugParamsSchema },
    responses: {
      200: { description: 'The solution', content: json(solutionSchema) },
      401: error('NOT_SIGNED_IN'),
      404: error('NOT_FOUND'),
    },
  });

  // Writing, reviewing and publishing questions (docs/api-spec.md, sections 9 and 13).
  const authored = {
    description: 'The question with tests, options and reviews',
    content: json(authoredQuestionSchema),
  };
  const signedIn = [{ [session.name]: [] }];
  const editErrors = {
    400: error('VALIDATION_FAILED'),
    401: error('NOT_SIGNED_IN'),
    403: error('NOT_ALLOWED: waiting for review, published, or not yours to change'),
    404: error('NOT_FOUND'),
  };
  const authoring: [
    'get' | 'post' | 'patch' | 'put' | 'delete',
    string,
    string,
    Record<string, unknown>,
    Record<string, unknown>,
  ][] = [
    [
      'get',
      '/api/v1/authoring/questions',
      'Your questions; admins see every platform question',
      { query: authoringQuerySchema },
      {
        200: { description: 'Newest first', content: json(authoredListSchema) },
        401: error('NOT_SIGNED_IN'),
      },
    ],
    [
      'post',
      '/api/v1/authoring/questions',
      'Starts a draft (verified email)',
      { body: { content: json(createQuestionBodySchema) } },
      { ...editErrors, 201: authored },
    ],
    [
      'get',
      '/api/v1/authoring/questions/{id}',
      'Everything, including hidden tests and correct options',
      { params: questionIdParamsSchema },
      { 200: authored, 401: error('NOT_SIGNED_IN'), 404: error('NOT_FOUND') },
    ],
    [
      'patch',
      '/api/v1/authoring/questions/{id}',
      'Edits it; function, comparison or limit changes start a new revision',
      { params: questionIdParamsSchema, body: { content: json(updateQuestionBodySchema) } },
      { ...editErrors, 200: authored },
    ],
    [
      'delete',
      '/api/v1/authoring/questions/{id}',
      'Deletes an unpublished question nobody has answered',
      { params: questionIdParamsSchema },
      {
        204: { description: 'Deleted' },
        401: error('NOT_SIGNED_IN'),
        403: error('NOT_ALLOWED'),
        404: error('NOT_FOUND'),
      },
    ],
    [
      'put',
      '/api/v1/authoring/questions/{id}/options',
      'Sets an MCQ’s 2–6 options',
      { params: questionIdParamsSchema, body: { content: json(optionsBodySchema) } },
      { ...editErrors, 200: authored },
    ],
    [
      'post',
      '/api/v1/authoring/questions/{id}/tests',
      'Adds a test, checked against the function',
      { params: questionIdParamsSchema, body: { content: json(testBodySchema) } },
      { ...editErrors, 201: authored },
    ],
    [
      'post',
      '/api/v1/authoring/questions/{id}/tests/import',
      'ZIP of 01.in.json and 01.out.json pairs, added as hidden tests; ?dryRun=true checks only',
      {
        params: questionIdParamsSchema,
        body: { content: { 'application/zip': { schema: { type: 'string', format: 'binary' } } } },
      },
      { ...editErrors, 200: { description: 'How many tests', content: json(importResultSchema) } },
    ],
    [
      'patch',
      '/api/v1/authoring/questions/{id}/tests/{testId}',
      'Edits a test',
      { params: testIdParamsSchema, body: { content: json(updateTestBodySchema) } },
      { ...editErrors, 200: authored },
    ],
    [
      'delete',
      '/api/v1/authoring/questions/{id}/tests/{testId}',
      'Removes a test; later ones move up',
      { params: testIdParamsSchema },
      { ...editErrors, 200: authored },
    ],
    [
      'post',
      '/api/v1/authoring/questions/{id}/propose',
      'Sends it for review once nothing is missing',
      { params: questionIdParamsSchema },
      { ...editErrors, 200: authored },
    ],
    [
      'get',
      '/api/v1/review/questions',
      'Questions waiting for review, oldest first; never your own',
      {},
      {
        200: { description: 'The queue', content: json(authoredListSchema) },
        401: error('NOT_SIGNED_IN'),
        403: error('NOT_ALLOWED'),
      },
    ],
    [
      'get',
      '/api/v1/review/questions/{id}',
      'A question with its tests and past reviews',
      { params: questionIdParamsSchema },
      {
        200: authored,
        401: error('NOT_SIGNED_IN'),
        403: error('NOT_ALLOWED'),
        404: error('NOT_FOUND'),
      },
    ],
    [
      'post',
      '/api/v1/review/questions/{id}/decision',
      'Approve (publishes it), reject, or ask for changes',
      { params: questionIdParamsSchema, body: { content: json(decisionBodySchema) } },
      { ...editErrors, 200: authored },
    ],
    [
      'post',
      '/api/v1/admin/questions/{id}/publish',
      'Publishes a platform question once nothing is missing',
      { params: questionIdParamsSchema, body: { content: json(reasonBodySchema) } },
      { ...editErrors, 200: authored },
    ],
    [
      'post',
      '/api/v1/admin/questions/{id}/rejudge',
      'Judges every submit of the question again on its current tests; original times stay',
      { params: questionIdParamsSchema, body: { content: json(reasonBodySchema) } },
      {
        ...editErrors,
        200: { description: 'How many were queued', content: json(rejudgeResultSchema) },
      },
    ],
    [
      'post',
      '/api/v1/admin/submissions/{id}/rejudge',
      'Judges one submission again',
      { params: submissionIdOnlySchema, body: { content: json(reasonBodySchema) } },
      { ...editErrors, 200: { description: 'Queued', content: json(rejudgeResultSchema) } },
    ],
    [
      'get',
      '/api/v1/admin/system',
      'Judges, the queue and recent errors',
      {},
      {
        200: { description: 'Now', content: json(systemSchema) },
        401: error('NOT_SIGNED_IN'),
        403: error('NOT_ALLOWED'),
      },
    ],
    [
      'patch',
      '/api/v1/admin/system',
      'Turns a judge on or off',
      { body: { content: json(systemPatchSchema) } },
      { ...editErrors, 200: { description: 'Now', content: json(systemSchema) } },
    ],
    [
      'post',
      '/api/v1/admin/questions/{id}/archive',
      'Archives a published question; solves stay',
      { params: questionIdParamsSchema, body: { content: json(reasonBodySchema) } },
      { ...editErrors, 200: authored },
    ],
  ];
  for (const [method, path, summary, request, responses] of authoring) {
    const area = path.split('/')[3];
    registry.registerPath({
      method,
      path,
      tags: [area === 'authoring' ? 'Writing questions' : area === 'review' ? 'Review' : 'Admin'],
      summary,
      security: signedIn,
      request,
      responses,
    } as Parameters<typeof registry.registerPath>[0]);
  }

  registry.registerPath({
    method: 'post',
    path: '/api/v1/submissions',
    tags: ['Submissions'],
    summary: 'Run code against the samples, or Submit it against every test',
    description:
      'Practice only until attempts arrive. Same Idempotency-Key and body returns the first submission with 200.',
    security: [{ [session.name]: [] }],
    request: {
      headers: z.object({ 'idempotency-key': z.uuid() }),
      body: { content: json(createSubmissionBodySchema) },
    },
    responses: {
      201: { description: 'Queued', content: json(submissionSummarySchema) },
      200: {
        description: 'A repeat of an earlier request',
        content: json(submissionSummarySchema),
      },
      400: error('VALIDATION_FAILED'),
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED: a reference solution from someone who cannot edit the question'),
      404: error('NOT_FOUND: no such published question'),
      409: error('IDEMPOTENCY_CONFLICT: the key was used with a different body'),
      429: error('TOO_MANY_REQUESTS: 20 runs or 6 submits a minute'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/submissions',
    tags: ['Submissions'],
    summary: 'Your own submissions, newest first',
    security: [{ [session.name]: [] }],
    request: { query: submissionQuerySchema },
    responses: {
      200: { description: 'One page', content: json(submissionListSchema) },
      401: error('NOT_SIGNED_IN'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/submissions/{id}',
    tags: ['Submissions'],
    summary: 'One of your submissions with code and results; hidden tests show four fields',
    security: [{ [session.name]: [] }],
    request: { params: submissionIdParamsSchema },
    responses: {
      200: { description: 'The submission', content: json(submissionSchema) },
      401: error('NOT_SIGNED_IN'),
      404: error('NOT_FOUND'),
    },
  });

  const attemptParams = z.object({ id: z.uuid() });
  const mockErrors = {
    401: error('NOT_SIGNED_IN'),
    404: error('NOT_FOUND: not yours, or no such test'),
  };
  const over = error('ATTEMPT_FINISHED: the test has ended');
  const mock: [
    'get' | 'post' | 'patch' | 'put',
    string,
    string,
    Record<string, unknown>,
    Record<number, unknown>,
  ][] = [
    [
      'post',
      '/api/v1/mock-tests/check',
      'How many questions match these choices',
      { body: { content: json(mockSettingsSchema) } },
      {
        200: { description: 'Counts', content: json(mockCheckSchema) },
        400: error('VALIDATION_FAILED'),
        ...mockErrors,
      },
    ],
    [
      'post',
      '/api/v1/mock-tests',
      'Chooses the questions and starts the clock (MOCK-1, MOCK-2)',
      { body: { content: json(mockSettingsSchema) } },
      {
        201: { description: 'The running test', content: json(attemptSchema) },
        400: error('VALIDATION_FAILED'),
        401: error('NOT_SIGNED_IN'),
        409: error('NOT_ENOUGH_QUESTIONS or MOCK_RUNNING'),
      },
    ],
    [
      'get',
      '/api/v1/mock-tests',
      'Your mock tests with scores, newest first (MOCK-5)',
      {},
      {
        200: { description: 'History', content: json(mockListSchema) },
        401: error('NOT_SIGNED_IN'),
      },
    ],
    [
      'get',
      '/api/v1/attempts/{id}',
      'Questions without answers, saved choices, deadline and server time',
      { params: attemptParams },
      { 200: { description: 'The test', content: json(attemptSchema) }, ...mockErrors },
    ],
    [
      'put',
      '/api/v1/attempts/{id}/answers/{questionId}',
      'Saves an MCQ choice',
      { params: answerParamsSchema, body: { content: json(answerBodySchema) } },
      { 204: { description: 'Saved' }, 400: error('VALIDATION_FAILED'), ...mockErrors, 409: over },
    ],
    [
      'post',
      '/api/v1/attempts/{id}/activity',
      'Adds time spent on a question',
      { params: attemptParams, body: { content: json(activityBodySchema) } },
      { 204: { description: 'Added' }, 400: error('VALIDATION_FAILED'), ...mockErrors, 409: over },
    ],
    [
      'post',
      '/api/v1/attempts/{id}/finish',
      'Ends the test now',
      { params: attemptParams },
      { 200: { description: 'The ended test', content: json(attemptSchema) }, ...mockErrors },
    ],
    [
      'get',
      '/api/v1/attempts/{id}/report',
      'Score, time, attempts and MCQ answers, after the end (MOCK-4)',
      { params: attemptParams },
      {
        200: { description: 'The report', content: json(reportSchema) },
        ...mockErrors,
        403: error('NOT_ALLOWED: the test is still running'),
      },
    ],
    [
      'patch',
      '/api/v1/attempts/{id}/notes',
      'Saves your notes on a mock test',
      { params: attemptParams, body: { content: json(notesBodySchema) } },
      { 204: { description: 'Saved' }, 400: error('VALIDATION_FAILED'), ...mockErrors },
    ],
  ];
  for (const [method, path, summary, request, responses] of mock)
    registry.registerPath({
      method,
      path,
      tags: ['Mock tests'],
      summary,
      security: signedIn,
      request,
      responses,
    } as Parameters<typeof registry.registerPath>[0]);

  const workspaceParam = z.object({ id: z.uuid() });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/workspaces',
    tags: ['Accounts'],
    summary:
      'Register a contest or company account with one of your verified emails. A club with a personal email waits for an admin.',
    security: signedIn,
    request: { body: { content: json(createWorkspaceBodySchema) } },
    responses: {
      201: { description: 'The new account, ACTIVE or PENDING', content: json(workspaceSchema) },
      400: error('VALIDATION_FAILED, for example an email that is not yours or not verified'),
      401: error('NOT_SIGNED_IN'),
      403: error('EMAIL_NOT_VERIFIED; NOT_ALLOWED when you already own one of this type'),
      409: error(
        'ORGANIZATION_REGISTERED (never shows who owns it); WORK_EMAIL_REQUIRED for a company with a personal email',
      ),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/workspaces/{id}',
    tags: ['Accounts'],
    summary: 'An account you own or belong to',
    security: signedIn,
    request: { params: workspaceParam },
    responses: {
      200: { description: 'The account and your role in it', content: json(workspaceSchema) },
      401: error('NOT_SIGNED_IN'),
      404: error("NOT_FOUND, also for another organization's account or a closed one"),
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/workspaces/{id}',
    tags: ['Accounts'],
    summary: 'Rename the account or change its website',
    security: signedIn,
    request: { params: workspaceParam, body: { content: json(updateWorkspaceBodySchema) } },
    responses: {
      200: { description: 'The account after the change', content: json(workspaceSchema) },
      400: error('VALIDATION_FAILED'),
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED: not the owner'),
      404: error('NOT_FOUND'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/workspaces/{id}/close',
    tags: ['Accounts'],
    summary: 'Close the account. Its domain cannot register again with a new free allowance.',
    security: signedIn,
    request: { params: workspaceParam },
    responses: {
      204: { description: 'Closed' },
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED: not the owner'),
      404: error('NOT_FOUND'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/admin/workspaces',
    tags: ['Admin'],
    summary: 'Contest and company accounts, those waiting for approval first',
    security: signedIn,
    request: { query: adminWorkspaceQuerySchema },
    responses: {
      200: { description: 'Accounts', content: json(adminWorkspaceListSchema) },
      400: error('VALIDATION_FAILED'),
      ...adminErrors,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/admin/workspaces/{id}',
    tags: ['Admin'],
    summary: 'Approve, suspend, close or reopen an account, or let it share a domain. Audited.',
    security: signedIn,
    request: { params: workspaceParam, body: { content: json(adminWorkspacePatchSchema) } },
    responses: {
      200: { description: 'The account after the change', content: json(adminWorkspaceSchema) },
      400: error('VALIDATION_FAILED, for example with no reason'),
      ...adminErrors,
      404: error('NOT_FOUND'),
      409: error('ORGANIZATION_REGISTERED when reopening would clash with another account'),
    },
  });

  const transferErrors = {
    401: error('NOT_SIGNED_IN'),
    403: error('NOT_ALLOWED: not the owner'),
    404: error('NOT_FOUND'),
  };

  const memberParam = z.object({ id: z.uuid(), userId: z.uuid() });
  const teamErrors = {
    401: error('NOT_SIGNED_IN'),
    403: error('NOT_ALLOWED: not the owner, or not a company account'),
    404: error('NOT_FOUND'),
  };

  registry.registerPath({
    method: 'get',
    path: '/api/v1/workspaces/{id}/members',
    tags: ['Accounts'],
    summary: 'The company team and invites not yet accepted (ACC-3). Anyone on the team.',
    security: signedIn,
    request: { params: workspaceParam },
    responses: { 200: { description: 'The team', content: json(teamSchema) }, ...teamErrors },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/workspaces/{id}/members',
    tags: ['Accounts'],
    summary:
      'Invite someone as Recruiter or Viewer; the link works only for that email. Owner only.',
    security: signedIn,
    request: { params: workspaceParam, body: { content: json(inviteMemberBodySchema) } },
    responses: {
      201: { description: 'The team, with the new invite', content: json(teamSchema) },
      400: error('VALIDATION_FAILED: already on the team'),
      ...teamErrors,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/workspaces/{id}/members/{userId}',
    tags: ['Accounts'],
    summary: "Change a team member's role. Owner only.",
    security: signedIn,
    request: { params: memberParam, body: { content: json(memberRoleBodySchema) } },
    responses: { 200: { description: 'The team', content: json(teamSchema) }, ...teamErrors },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/workspaces/{id}/members/{userId}',
    tags: ['Accounts'],
    summary: 'Remove a team member; their next request is refused (AC-ACC-3.2). Owner only.',
    security: signedIn,
    request: { params: memberParam },
    responses: { 204: { description: 'Removed' }, ...teamErrors },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/workspaces/{id}/member-invites/{inviteId}',
    tags: ['Accounts'],
    summary: 'Withdraw an invite. Owner only.',
    security: signedIn,
    request: { params: z.object({ id: z.uuid(), inviteId: z.uuid() }) },
    responses: { 204: { description: 'Withdrawn' }, ...teamErrors },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/member-invites/accept',
    tags: ['Accounts'],
    summary: 'Join the team, signed in with the invited and verified email',
    security: signedIn,
    request: { body: { content: json(transferTokenBodySchema) } },
    responses: {
      200: { description: 'Joined', content: json(memberAcceptedSchema) },
      400: error('BAD_TOKEN: used, expired or unknown'),
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED: signed in with another email; EMAIL_NOT_VERIFIED'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/workspaces/{id}/transfer',
    tags: ['Accounts'],
    summary:
      'Step 1 of handing the account over: the registered email gets a confirmation link. Needs your password, or a recent sign-in.',
    security: signedIn,
    request: { params: workspaceParam, body: { content: json(startTransferBodySchema) } },
    responses: {
      201: { description: 'The open transfer', content: json(transferSchema) },
      400: error('VALIDATION_FAILED: another domain (AC-ACC-6.3) or a wrong password'),
      ...transferErrors,
      409: error('TRANSFER_OPEN'),
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/workspaces/{id}/transfer',
    tags: ['Accounts'],
    summary: 'Cancel the open transfer before an admin decides',
    security: signedIn,
    request: { params: workspaceParam },
    responses: { 204: { description: 'Cancelled' }, ...transferErrors },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/transfers/confirm',
    tags: ['Accounts'],
    summary: "Step 2: the link from the registered owner's email. The new owner is then invited.",
    request: { body: { content: json(transferTokenBodySchema) } },
    responses: {
      200: { description: 'Confirmed', content: json(transferConfirmedSchema) },
      400: error('BAD_TOKEN: used, expired or unknown'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/transfers/object',
    tags: ['Accounts'],
    summary: 'The registered email stops a transfer an admin started (AC-ACC-6.4)',
    request: { body: { content: json(transferTokenBodySchema) } },
    responses: { 204: { description: 'Stopped' }, 400: error('BAD_TOKEN') },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/transfers/accept',
    tags: ['Accounts'],
    summary: 'Step 3: the new owner accepts, signed in with the invited email verified',
    security: signedIn,
    request: { body: { content: json(transferTokenBodySchema) } },
    responses: {
      200: { description: 'Accepted; waits for an admin', content: json(transferSchema) },
      400: error('BAD_TOKEN'),
      401: error('NOT_SIGNED_IN'),
      403: error('EMAIL_NOT_VERIFIED; NOT_ALLOWED when the invited email is not yours'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/admin/transfers',
    tags: ['Admin'],
    summary: 'Open transfers, oldest first',
    security: signedIn,
    responses: {
      200: { description: 'Transfers', content: json(adminTransferListSchema) },
      ...adminErrors,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/admin/transfers',
    tags: ['Admin'],
    summary:
      'Start a transfer for an owner who lost their email. It waits 7 days; the registered email can object.',
    security: signedIn,
    request: { body: { content: json(adminStartTransferBodySchema) } },
    responses: {
      201: { description: 'The open transfer', content: json(transferSchema) },
      400: error('VALIDATION_FAILED'),
      ...adminErrors,
      404: error('NOT_FOUND'),
      409: error('TRANSFER_OPEN'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/admin/transfers/{id}/decision',
    tags: ['Admin'],
    summary: 'Step 4: approve or reject. Approval needs every earlier step (AC-ACC-6.1). Audited.',
    security: signedIn,
    request: { params: workspaceParam, body: { content: json(transferDecisionBodySchema) } },
    responses: {
      200: { description: 'Decided', content: json(transferSchema) },
      400: error('VALIDATION_FAILED'),
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED: not an admin, or a step is still missing'),
      404: error('NOT_FOUND'),
      409: error('ALREADY_DECIDED, also when it expired or the owner objected'),
    },
  });

  const eventParams = z.object({ wid: z.uuid(), id: z.uuid() });
  const eventErrors = {
    401: error('NOT_SIGNED_IN'),
    403: error('NOT_ALLOWED: viewers cannot change anything'),
    404: error("NOT_FOUND, also for another account's event (AC-CON-1.1)"),
  };

  registry.registerPath({
    method: 'get',
    path: '/api/v1/workspaces/{wid}/events',
    tags: ['Events'],
    summary: "The account's contests or hiring tests, newest first",
    security: signedIn,
    request: { params: z.object({ wid: z.uuid() }) },
    responses: {
      200: { description: 'Events', content: json(managedEventListSchema) },
      401: error('NOT_SIGNED_IN'),
      404: error('NOT_FOUND'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/workspaces/{wid}/events',
    tags: ['Events'],
    summary: 'Create a draft. A contest account makes contests; a company account, hiring tests.',
    security: signedIn,
    request: {
      params: z.object({ wid: z.uuid() }),
      body: { content: json(createEventBodySchema) },
    },
    responses: {
      201: { description: 'The draft', content: json(managedEventSchema) },
      400: error('VALIDATION_FAILED'),
      ...eventErrors,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/workspaces/{wid}/events/{id}',
    tags: ['Events'],
    summary: 'The event with its questions and publishing checks',
    security: signedIn,
    request: { params: eventParams },
    responses: {
      200: { description: 'The event', content: json(managedEventSchema) },
      ...eventErrors,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/workspaces/{wid}/events/{id}',
    tags: ['Events'],
    summary: 'Edit a draft',
    security: signedIn,
    request: { params: eventParams, body: { content: json(updateEventBodySchema) } },
    responses: {
      200: { description: 'The event', content: json(managedEventSchema) },
      400: error('VALIDATION_FAILED'),
      ...eventErrors,
      409: error('EVENT_LOCKED'),
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/workspaces/{wid}/events/{id}',
    tags: ['Events'],
    summary: 'Delete a draft',
    security: signedIn,
    request: { params: eventParams },
    responses: { 204: { description: 'Deleted' }, ...eventErrors, 409: error('EVENT_LOCKED') },
  });

  registry.registerPath({
    method: 'put',
    path: '/api/v1/workspaces/{wid}/events/{id}/questions',
    tags: ['Events'],
    summary:
      "Set the questions in order with their points. Only the account's own questions; with solved and penalty each is worth 1.",
    security: signedIn,
    request: { params: eventParams, body: { content: json(eventQuestionsBodySchema) } },
    responses: {
      200: { description: 'The event', content: json(managedEventSchema) },
      400: error('VALIDATION_FAILED'),
      ...eventErrors,
      409: error('EVENT_LOCKED'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/workspaces/{wid}/events/{id}/quote',
    tags: ['Events'],
    summary: 'What publishing costs, line by line (docs/prd.md, section 6.6)',
    security: signedIn,
    request: { params: eventParams },
    responses: { 200: { description: 'The quote', content: json(quoteSchema) }, ...eventErrors },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/workspaces/{wid}/events/{id}/publish',
    tags: ['Events'],
    summary: 'Publish when every check passes, using a free event if one is left',
    security: signedIn,
    request: { params: eventParams },
    responses: {
      200: { description: 'Published', content: json(managedEventSchema) },
      402: error('PAYMENT_REQUIRED: get the quote and pay'),
      ...eventErrors,
      409: error('NOT_READY_TO_PUBLISH (lists every failed check); EVENT_LOCKED; PAID_EVENTS_OFF'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/workspaces/{wid}/events/{id}/extend',
    tags: ['Events'],
    summary: 'Move the end later (never earlier), before or during the event',
    security: signedIn,
    request: { params: eventParams, body: { content: json(extendEventBodySchema) } },
    responses: {
      200: { description: 'Extended', content: json(managedEventSchema) },
      400: error('VALIDATION_FAILED: not later, or past the format’s limit'),
      ...eventErrors,
      409: error('EVENT_LOCKED: not published; EVENT_ENDED'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/api/v1/workspaces/{wid}/events/{id}/cancel',
    tags: ['Events'],
    summary:
      'Cancel before the start (contests) or before any candidate begins; frees a free event',
    security: signedIn,
    request: { params: eventParams },
    responses: {
      200: { description: 'Cancelled', content: json(managedEventSchema) },
      ...eventErrors,
      409: error('EVENT_LOCKED: not published, or already started'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/workspaces/{wid}/events/{id}/results',
    tags: ['Events'],
    summary: 'Every contestant’s standing, from the start',
    security: signedIn,
    request: { params: eventParams },
    responses: {
      200: { description: 'Results', content: json(eventResultsSchema) },
      ...eventErrors,
      409: error('EVENT_NOT_STARTED'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/workspaces/{wid}/events/{id}/results.csv',
    tags: ['Events'],
    summary: 'The same results as a CSV file',
    security: signedIn,
    request: { params: eventParams },
    responses: {
      200: {
        description: 'CSV, one row per contestant',
        content: { 'text/csv': { schema: z.string() } },
      },
      ...eventErrors,
      409: error('EVENT_NOT_STARTED'),
    },
  });

  // Hiring tests only (HIRE-2 to HIRE-7).
  const inviteParams = z.object({ wid: z.uuid(), id: z.uuid(), inviteId: z.uuid() });
  const candidateParams = z.object({ wid: z.uuid(), id: z.uuid(), attemptId: z.uuid() });
  const tokenParams = z.object({ token: z.string() });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/workspaces/{wid}/events/{id}/invites',
    tags: ['Hiring'],
    summary: 'Invited candidates and places left',
    security: signedIn,
    request: { params: eventParams },
    responses: { 200: { description: 'Invites', content: json(inviteListSchema) }, ...eventErrors },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/workspaces/{wid}/events/{id}/invites/check',
    tags: ['Hiring'],
    summary: 'Check a pasted or uploaded list without sending (AC-HIRE-2.2)',
    security: signedIn,
    request: { params: eventParams, body: { content: json(inviteEmailsBodySchema) } },
    responses: {
      200: {
        description: 'Valid, invalid, repeated and already invited',
        content: json(inviteCheckSchema),
      },
      ...eventErrors,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/workspaces/{wid}/events/{id}/invites',
    tags: ['Hiring'],
    summary: 'Send private links; one per address, and a repeat sends a fresh link (HIRE-2)',
    security: signedIn,
    request: { params: eventParams, body: { content: json(inviteEmailsBodySchema) } },
    responses: {
      201: { description: 'Invites', content: json(inviteListSchema) },
      400: error('VALIDATION_FAILED: invalid addresses'),
      ...eventErrors,
      409: error('EVENT_LOCKED: not published, or closed; EVENT_FULL'),
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/workspaces/{wid}/events/{id}/invites/{inviteId}',
    tags: ['Hiring'],
    summary: 'Withdraw an invite the candidate hasn’t used, freeing the place',
    security: signedIn,
    request: { params: inviteParams },
    responses: { 204: { description: 'Withdrawn' }, ...eventErrors },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/workspaces/{wid}/events/{id}/candidates',
    tags: ['Hiring'],
    summary: 'Every candidate, ranked by score then time (HIRE-5)',
    security: signedIn,
    request: { params: eventParams },
    responses: {
      200: { description: 'Ranked list', content: json(hiringResultsSchema) },
      ...eventErrors,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/workspaces/{wid}/events/{id}/candidates.csv',
    tags: ['Hiring'],
    summary: 'The same list as a CSV file (AC-HIRE-5.1)',
    security: signedIn,
    request: { params: eventParams },
    responses: {
      200: {
        description: 'CSV, one row per candidate',
        content: { 'text/csv': { schema: z.string() } },
      },
      ...eventErrors,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/workspaces/{wid}/events/{id}/candidates/{attemptId}',
    tags: ['Hiring'],
    summary: 'One candidate’s answers, code, time and signals, once finished',
    security: signedIn,
    request: { params: candidateParams },
    responses: {
      200: { description: 'Report', content: json(candidateReportSchema) },
      ...eventErrors,
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/workspaces/{wid}/events/{id}/candidates/{attemptId}',
    tags: ['Hiring'],
    summary: 'Delete a candidate’s answers, code, signals and invite now (HIRE-7). Owner only.',
    security: signedIn,
    request: { params: candidateParams },
    responses: { 204: { description: 'Deleted' }, ...eventErrors },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/hiring-invites/{token}',
    tags: ['Hiring'],
    summary: 'The start page, for the invited, verified email only (AC-HIRE-2.1)',
    security: signedIn,
    request: { params: tokenParams },
    responses: {
      200: { description: 'Test and recording notice', content: json(hiringInviteSchema) },
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED: signed in with another email'),
      404: error('NOT_FOUND'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/hiring-invites/{token}/start',
    tags: ['Hiring'],
    summary: 'Start once, after agreeing to the notice, with the full length (HIRE-3, HIRE-4)',
    security: signedIn,
    request: { params: tokenParams, body: { content: json(startHiringBodySchema) } },
    responses: {
      201: { description: 'The attempt', content: json(hiringStartedSchema) },
      400: error('VALIDATION_FAILED: no consent'),
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED: signed in with another email'),
      404: error('NOT_FOUND'),
      409: error('ATTEMPT_FINISHED; EVENT_NOT_STARTED; EVENT_LOCKED: closed'),
    },
  });

  // Billing (docs/api-spec.md, section 12).
  const orderParams = z.object({ wid: z.uuid(), orderId: z.uuid() });
  registry.registerPath({
    method: 'post',
    path: '/api/v1/workspaces/{wid}/events/{id}/orders',
    tags: ['Billing'],
    summary:
      'Owner: price a draft to publish, or more places, and open a Razorpay order (BILL-2, BILL-3)',
    security: signedIn,
    request: {
      params: z.object({ wid: z.uuid(), id: z.uuid() }),
      body: { content: json(createOrderBodySchema) },
    },
    responses: {
      200: {
        description: 'Nothing to pay: places within the 30 included were added',
        content: json(checkoutSchema),
      },
      201: {
        description: 'The order and what Razorpay Checkout needs',
        content: json(checkoutSchema),
      },
      400: error('VALIDATION_FAILED: maxPeople not above the current places'),
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED: not the owner; account not active; nothing to pay'),
      404: error('NOT_FOUND'),
      409: error('NOT_READY_TO_PUBLISH; EVENT_LOCKED; EVENT_ENDED; PAID_EVENTS_OFF'),
      503: error('PAYMENTS_UNAVAILABLE: Razorpay did not answer'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/workspaces/{wid}/orders',
    tags: ['Billing'],
    summary: 'Owner: payments and receipts, and free events left (BILL-5)',
    security: signedIn,
    request: { params: z.object({ wid: z.uuid() }) },
    responses: {
      200: {
        description: 'Paid and refunded orders, newest first',
        content: json(orderListSchema),
      },
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED: not the owner'),
      404: error('NOT_FOUND'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/workspaces/{wid}/orders/{orderId}',
    tags: ['Billing'],
    summary: 'Owner: one order; an unpaid one is checked with Razorpay first',
    security: signedIn,
    request: { params: orderParams },
    responses: {
      200: { description: 'The order', content: json(orderSchema) },
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED: not the owner'),
      404: error('NOT_FOUND'),
    },
  });
  registry.registerPath({
    method: 'delete',
    path: '/api/v1/workspaces/{wid}/orders/{orderId}',
    tags: ['Billing'],
    summary: 'Owner: cancel an unpaid order',
    security: signedIn,
    request: { params: orderParams },
    responses: {
      204: { description: 'Cancelled' },
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED: not the owner'),
      404: error('NOT_FOUND'),
      409: error('ALREADY_DECIDED: already paid or closed'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/api/v1/webhooks/razorpay',
    tags: ['Billing'],
    summary:
      'Razorpay only: payment and refund events, checked by X-Razorpay-Signature over the raw body',
    responses: {
      200: { description: 'Handled, or seen before' },
      403: error('NOT_ALLOWED: bad signature'),
      404: error('NOT_FOUND: payments are off'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/admin/prices',
    tags: ['Billing'],
    summary: 'Admin: current prices (BILL-4)',
    security: signedIn,
    responses: { 200: { description: 'Prices', content: json(priceListSchema) }, ...adminErrors },
  });
  registry.registerPath({
    method: 'put',
    path: '/api/v1/admin/prices/{workspaceType}',
    tags: ['Billing'],
    summary: 'Admin: set the prices for contest or company accounts, in paise',
    security: signedIn,
    request: {
      params: z.object({ workspaceType: z.enum(['CONTEST', 'COMPANY']) }),
      body: { content: json(setPriceBodySchema) },
    },
    responses: {
      200: { description: 'Saved', content: json(priceSchema) },
      400: error('VALIDATION_FAILED'),
      ...adminErrors,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/admin/orders',
    tags: ['Billing'],
    summary: 'Admin: the latest 200 orders',
    security: signedIn,
    request: { query: adminOrderQuerySchema },
    responses: {
      200: { description: 'Orders', content: json(adminOrderListSchema) },
      ...adminErrors,
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/api/v1/admin/orders/{id}/refund',
    tags: ['Billing'],
    summary: 'Admin: refund a paid order in full, with a reason in the audit log',
    security: signedIn,
    request: { params: z.object({ id: z.uuid() }), body: { content: json(refundBodySchema) } },
    responses: {
      200: { description: 'Refunded', content: json(orderSchema) },
      400: error('VALIDATION_FAILED'),
      ...adminErrors,
      409: error('ALREADY_DECIDED: not paid; PAID_EVENTS_OFF'),
      503: error('PAYMENTS_UNAVAILABLE'),
    },
  });

  const slugParams = z.object({ slug: z.string() });
  const contestQuestionParams = z.object({ slug: z.string(), position: z.int() });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/contests',
    tags: ['Contests'],
    summary: 'Club and weekly contests: upcoming and running first, then ended',
    request: { query: contestQuerySchema },
    responses: { 200: { description: 'Contests', content: json(contestListSchema) } },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/contests/{slug}',
    tags: ['Contests'],
    summary: 'Details, places left, server time and your registration',
    request: { params: slugParams },
    responses: {
      200: { description: 'The contest', content: json(contestDetailSchema) },
      404: error('NOT_FOUND'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/api/v1/contests/{slug}/registration',
    tags: ['Contests'],
    summary: 'Register until the end while there are places; repeating it changes nothing',
    security: signedIn,
    request: { params: slugParams },
    responses: {
      200: { description: 'Registered', content: json(registrationSchema) },
      401: error('NOT_SIGNED_IN'),
      403: error('CANNOT_COMPETE: you help run it'),
      404: error('NOT_FOUND'),
      409: error('EVENT_FULL; EVENT_ENDED'),
    },
  });
  registry.registerPath({
    method: 'delete',
    path: '/api/v1/contests/{slug}/registration',
    tags: ['Contests'],
    summary: 'Withdraw and free the place, before the start only',
    security: signedIn,
    request: { params: slugParams },
    responses: {
      204: { description: 'Withdrawn' },
      401: error('NOT_SIGNED_IN'),
      404: error('NOT_FOUND'),
      409: error('EVENT_LOCKED: it has started'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/contests/{slug}/questions',
    tags: ['Contests'],
    summary: 'The questions, for registered people, from the start',
    security: signedIn,
    request: { params: slugParams },
    responses: {
      200: { description: 'Questions in order', content: json(contestQuestionListSchema) },
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_REGISTERED'),
      404: error('NOT_FOUND'),
      409: error('EVENT_NOT_STARTED'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/contests/{slug}/questions/{position}',
    tags: ['Contests'],
    summary: 'One question with samples and starter code',
    security: signedIn,
    request: { params: contestQuestionParams },
    responses: {
      200: { description: 'The question', content: json(contestQuestionSchema) },
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_REGISTERED'),
      404: error('NOT_FOUND'),
      409: error('EVENT_NOT_STARTED'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/contests/{slug}/leaderboard',
    tags: ['Contests'],
    summary:
      'Public standings from the start; Provisional until everything is judged after the end',
    request: { params: slugParams, query: leaderboardQuerySchema },
    responses: {
      200: {
        description: 'Standings, 100 a page, plus your own row',
        content: json(leaderboardSchema),
      },
      404: error('NOT_FOUND'),
      409: error('EVENT_NOT_STARTED'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/rankings',
    tags: ['Rankings'],
    summary: 'Rated people by rating; equal ratings share a rank',
    request: { query: rankingsQuerySchema },
    responses: { 200: { description: '50 a page', content: json(rankingsSchema) } },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/users/{username}/ratings',
    tags: ['Rankings'],
    summary: 'Rating, stars, rank and history after each weekly contest',
    request: { params: z.object({ username: z.string() }) },
    responses: {
      200: { description: 'History, oldest first', content: json(ratingHistorySchema) },
      404: error('NOT_FOUND'),
    },
  });

  const chatRoom = z.object({ room: roomSchema });
  const chatErrors = {
    401: error('NOT_SIGNED_IN'),
    403: error('NOT_REGISTERED; BEING_TESTED'),
    404: error('NOT_FOUND'),
  };
  registry.registerPath({
    method: 'get',
    path: '/api/v1/chat/{room}/messages',
    tags: ['Chat'],
    summary:
      'The room and up to 50 messages, oldest first; ?after= catches up, ?before= reads back',
    request: { params: chatRoom, query: chatQuerySchema },
    responses: { 200: { description: 'Messages', content: json(chatPageSchema) }, ...chatErrors },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/chat/{room}/stream',
    tags: ['Chat'],
    summary:
      'Server-Sent Events: `message` (a ChatMessage), `deleted` ({ id }), `closed` ({ reason }). Send Last-Event-ID to catch up.',
    request: { params: chatRoom },
    responses: {
      200: {
        description: 'An event stream',
        content: { 'text/event-stream': { schema: z.string() } },
      },
      ...chatErrors,
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/api/v1/chat/{room}/messages',
    tags: ['Chat'],
    summary: 'Post; verified email, 10 a minute, not while muted or while a contest runs',
    request: { params: chatRoom, body: { content: json(postMessageBodySchema) } },
    responses: {
      201: { description: 'Posted', content: json(chatMessageSchema) },
      ...chatErrors,
      403: error('EMAIL_NOT_VERIFIED; MUTED (fields.mutedUntil); CHAT_CLOSED; NOT_ALLOWED'),
      429: error('TOO_MANY_REQUESTS'),
    },
  });
  registry.registerPath({
    method: 'delete',
    path: '/api/v1/chat/messages/{id}',
    tags: ['Chat'],
    summary: 'Delete: the author, an admin, or the people running the contest',
    request: { params: z.object({ id: z.uuid() }) },
    responses: { 204: { description: 'Deleted' }, ...chatErrors, 403: error('NOT_ALLOWED') },
  });
  registry.registerPath({
    method: 'post',
    path: '/api/v1/chat/messages/{id}/report',
    tags: ['Chat'],
    summary: 'Report someone else’s message, once',
    request: { params: z.object({ id: z.uuid() }), body: { content: json(reportBodySchema) } },
    responses: { 204: { description: 'Reported' }, ...chatErrors, 403: error('NOT_ALLOWED') },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/admin/chat-reports',
    tags: ['Chat'],
    summary: 'Open reports, oldest first (admins)',
    responses: {
      200: { description: 'Reports', content: json(chatReportListSchema) },
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/api/v1/admin/chat-reports/{id}/resolve',
    tags: ['Chat'],
    summary: 'Close every open report on the message; optionally delete it and mute its author',
    request: {
      params: z.object({ id: z.uuid() }),
      body: { content: json(resolveReportBodySchema) },
    },
    responses: {
      204: { description: 'Resolved' },
      401: error('NOT_SIGNED_IN'),
      403: error('NOT_ALLOWED'),
      404: error('NOT_FOUND'),
    },
  });

  const weeklyId = z.object({ id: z.uuid() });
  const weeklyErrors = {
    401: error('NOT_SIGNED_IN'),
    403: error('NOT_ALLOWED: admins only'),
    404: error('NOT_FOUND'),
  };
  const weekly = (
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
    summary: string,
    ok: { status: number; description: string; schema?: z.ZodType },
    request: Record<string, unknown> = {},
    extra: Record<number, ReturnType<typeof error>> = {},
  ) =>
    registry.registerPath({
      method,
      path: `/api/v1/admin/weekly-contests${path}`,
      tags: ['Weekly contests'],
      summary,
      security: signedIn,
      request: { ...(path.includes('{id}') && { params: weeklyId }), ...request },
      responses: {
        [ok.status]: {
          description: ok.description,
          ...(ok.schema && { content: json(ok.schema) }),
        },
        ...weeklyErrors,
        ...extra,
      },
    });
  weekly('get', '', 'Weekly contests, newest first', {
    status: 200,
    description: 'List',
    schema: weeklyListSchema,
  });
  weekly(
    'post',
    '',
    'Create a draft weekly contest',
    { status: 201, description: 'Draft', schema: managedEventSchema },
    { body: { content: json(weeklyCreateSchema) } },
  );
  weekly('get', '/{id}', 'One weekly contest with its checks', {
    status: 200,
    description: 'The contest',
    schema: managedEventSchema,
  });
  weekly(
    'patch',
    '/{id}',
    'Edit a draft',
    { status: 200, description: 'Saved', schema: managedEventSchema },
    { body: { content: json(weeklyUpdateSchema) } },
    { 409: error('EVENT_LOCKED') },
  );
  weekly(
    'delete',
    '/{id}',
    'Delete a draft',
    { status: 204, description: 'Deleted' },
    {},
    { 409: error('EVENT_LOCKED') },
  );
  weekly(
    'put',
    '/{id}/questions',
    'Set its platform coding questions, in order',
    { status: 200, description: 'Saved', schema: managedEventSchema },
    { body: { content: json(weeklyQuestionsSchema) } },
    { 409: error('EVENT_LOCKED') },
  );
  weekly(
    'post',
    '/{id}/publish',
    'Open registration when every check passes',
    { status: 200, description: 'Published', schema: managedEventSchema },
    {},
    { 409: error('NOT_READY_TO_PUBLISH; EVENT_LOCKED') },
  );
  weekly(
    'post',
    '/{id}/extend',
    'Move the end later',
    { status: 200, description: 'Extended', schema: managedEventSchema },
    { body: { content: json(extendEventBodySchema) } },
    { 409: error('EVENT_LOCKED; EVENT_ENDED') },
  );
  weekly(
    'post',
    '/{id}/cancel',
    'Cancel before the start',
    { status: 200, description: 'Cancelled', schema: managedEventSchema },
    {},
    { 409: error('EVENT_LOCKED') },
  );
  weekly(
    'get',
    '/{id}/results',
    'Everyone’s standing',
    { status: 200, description: 'Results', schema: eventResultsSchema },
    {},
    { 409: error('EVENT_NOT_STARTED') },
  );
  weekly(
    'post',
    '/{id}/apply-ratings',
    'Apply ratings once the standings are final; once only, in order',
    { status: 200, description: 'Applied', schema: appliedRatingsSchema },
    {},
    { 409: error('ALREADY_DECIDED; EVENT_NOT_STARTED') },
  );
  weekly(
    'post',
    '/{id}/publish-questions',
    'After the end, publish its questions to the global list (RANK-4)',
    {
      status: 200,
      description: 'What was published and what was skipped',
      schema: publishedQuestionsSchema,
    },
    {},
    { 403: error('NOT_ALLOWED') },
  );

  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'CodePlatform API',
      version: '0.1.0',
      description:
        'Business endpoints live under /api/v1. Errors always use the Error schema; see docs/api-spec.md.',
    },
    servers: [{ url: '/' }],
  });
}
