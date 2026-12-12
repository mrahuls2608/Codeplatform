# API Specification: CodePlatform

Last updated: 2026-12-08. Base path: `/api/v1`. The final OpenAPI file, `apps/api/openapi.json`, is generated from the API's Zod schemas; this document is the design those schemas follow.

## 1. Conventions

| Topic | Rule |
| --- | --- |
| Format | JSON in and out, `camelCase`. File uploads use `multipart/form-data`. |
| Sign-in | `__Host-session` cookie |
| Writes | `Origin` must match the site. Unknown fields are refused. |
| Success | The resource itself, for example `{ "id": "…", "title": "…" }` |
| Lists | `{ "items": [], "nextCursor": "…" }`, with `?limit=` (default 20, at most 100) and `?cursor=` |
| Times | ISO 8601 in UTC |
| Money | Whole paise, such as `amountPaise: 49900` |
| Hidden things | 404 instead of 403 when the caller shouldn't know it exists |

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Check the highlighted fields.",
    "fields": { "title": "Enter a title." },
    "requestId": "req_8f2c"
  }
}
```

**Who can call it**

| Word | Meaning |
| --- | --- |
| Public | Anyone |
| User | Signed in |
| Verified | Signed in with a verified email |
| Contest | Owner of the contest account |
| Company edit | Owner or Recruiter of the company account |
| Company view | Company edit, or Viewer |
| Reviewer, Admin | Platform roles. Admins can do everything a reviewer can. |

## 2. Sign-in and personal account

| Method and path | Who | What it does |
| --- | --- | --- |
| `POST /auth/register` | Public | `{ username, email, password }` → user, and signs in |
| `POST /auth/login` | Public | `{ email, password }` → user |
| `POST /auth/logout` | User | Ends the session |
| `GET /auth/oauth/providers` | Public | The providers whose keys are set, in button order |
| `GET /auth/oauth/:provider` | Public | Starts Google or GitHub sign-in, with `?returnTo=` (a page link, not a fetch) |
| `GET /auth/oauth/:provider/callback` | Public | Finishes it; redirects to `returnTo`, `/signup/finish` or `/signin?error=` |
| `GET /auth/oauth/signup` | Public | The first sign-in waiting for a username: provider, email, suggested username |
| `POST /auth/oauth/complete` | Public | `{ username }` for a first sign-in → `{ user, returnTo }`, and signs in |
| `GET /auth/me` | User | User, emails, role and workspaces |
| `POST /auth/emails` | User | Adds an email and sends a link |
| `POST /auth/emails/verify` | Public | `{ token }` |
| `POST /auth/emails/resend` | User | `{ email }` |
| `POST /auth/password/forgot` | Public | `{ email }` → always 202 |
| `POST /auth/password/reset` | Public | `{ token, password }` |
| `POST /auth/password/change` | User | `{ currentPassword?, newPassword }`; a first password for Google or GitHub accounts needs a recent sign-in; other sessions end |
| `DELETE /auth/emails/:email` | User | Removes an extra address; never the main one |
| `PATCH /users/me` | User | `{ username?, timeZone?, primaryEmail? }`; the main email must be verified |
| `DELETE /users/me` | User | `{ confirmUsername, password? }`: the password, or a sign-in from the last 15 minutes without one |
| `GET /users/:username` | Public | Public profile |

Rules for sign-up and sign-in:

| Field | Rule |
| --- | --- |
| `username` | 3 to 20 letters, digits, `-` or `_`, starting with a letter. Unique without letter case. A few names (such as `admin`, `support`) and the `deleted-` prefix are reserved. |
| `email` | Trimmed and stored in lower case, at most 254 characters, unique |
| `password` | See docs/security.md, section 5 |

Sign-up reports every field problem at once in `error.fields`, and emails a verification link to the new address.

Email links:

| Rule | Value |
| --- | --- |
| Link pages | `/verify-email?token=…` and `/reset-password?token=…` on the site; the page needs a click before it calls the API |
| Lifetime | Verification 24 hours, reset 1 hour; single use; a new link replaces the older unused one |
| Wrong link | `400 BAD_TOKEN` for unknown, used or expired links, so the page can offer a new one |
| Resend and add | 5 emails an hour per person (`429`); an address already verified gets `202` and no email |
| Extra addresses | Up to 5 per person |
| Forgot password | Always `202`, sent before any lookup; at most 3 reset emails an hour to one address; none for admins, banned or deleted people |
| Reset | Ends every session, marks that address verified, returns `204` |

Deleting an account (AUTH-6):

| Rule | Value |
| --- | --- |
| What goes | Emails, password, Google and GitHub links, sessions, links in flight. Later phases add code and answers. |
| What stays | The `users` row, renamed `deleted-` and 12 hex digits, so leaderboards keep the score under an anonymous name (AC-AUTH-6.1) |
| Refused | Admins (another admin removes the role first); owners of contest or company accounts once phase 5 adds them (`409 OWNS_WORKSPACE`, AC-AUTH-6.2) |
| Afterwards | The email and username are free to register again |

## 3. Contest and company accounts

| Method and path | Who | What it does |
| --- | --- | --- |
| `POST /workspaces` | Verified | `{ type, name, website?, email }` → `ACTIVE` or `PENDING` workspace |
| `GET /workspaces/:id` | Contest, Company view | Details, allowance and role |
| `PATCH /workspaces/:id` | Owner | Name and website |
| `POST /workspaces/:id/close` | Owner | Closes it; refused with upcoming or running events |
| `GET /workspaces/:id/members` | Company view | Team and pending invites |
| `POST /workspaces/:id/members` | Company owner | `{ email, role }` |
| `PATCH /workspaces/:id/members/:userId` | Company owner | `{ role }` |
| `DELETE /workspaces/:id/members/:userId` | Company owner | Removes access; their next request is refused |
| `DELETE /workspaces/:id/member-invites/:inviteId` | Company owner | Withdraws an invite |
| `POST /member-invites/accept` | Verified, with the invited email | `{ token }`; the link from the email, valid 7 days |
| `POST /workspaces/:id/transfer` | Owner | `{ toEmail }` → open transfer |
| `DELETE /workspaces/:id/transfer` | Owner | Cancels it |
| `POST /transfers/confirm` | Public | `{ token }` from the registered owner's email |
| `POST /transfers/object` | Public | `{ token }` when an admin started it |
| `POST /transfers/accept` | Verified | `{ token }` from the new owner's email |

## 4. Global questions

| Method and path | Who | What it does |
| --- | --- | --- |
| `GET /questions` | Public | `?q=&difficulty=&topic=&solved=`; published coding questions |
| `GET /questions/:slug` | Public | Statement, signature, samples, limits, starter code |
| `GET /questions/:slug/hints/:number` | User | One hint |
| `GET /questions/:slug/solution` | User | Written solution |
| `GET /topics` | Public | Topics with counts |

```json
{
  "id": "0198…",
  "slug": "two-sum-closest",
  "title": "Two Sum Closest",
  "difficulty": "EASY",
  "topics": ["arrays", "two-pointers"],
  "statement": "Markdown text",
  "signature": {
    "name": "twoSumClosest",
    "params": [{ "name": "nums", "type": "int[]" }, { "name": "target", "type": "int" }],
    "returns": "int"
  },
  "samples": [{ "args": [[1, 4, 7], 6], "expected": 5, "explanation": null }],
  "starterCode": { "PYTHON": "def twoSumClosest(nums, target):\n    pass\n" },
  "timeLimitMs": 2000,
  "memoryLimitMb": 256,
  "hintCount": 2,
  "hasSolution": true,
  "solved": false
}
```

## 5. Submissions

| Method and path | Who | What it does |
| --- | --- | --- |
| `POST /submissions` | User | Needs an `Idempotency-Key` header with a UUID |
| `GET /submissions` | User | Own only. `?questionId=&attemptId=&mode=` |
| `GET /submissions/:id` | User | Own only, with code and results |

```json
{
  "questionId": "0198…",
  "attemptId": null,
  "reference": false,
  "mode": "SUBMIT",
  "language": "PYTHON",
  "code": "def twoSumClosest(nums, target): ..."
}
```

The server works out the purpose. No attempt means practice, and the question must be published. With an attempt, the question must belong to it and the time must be open. `reference: true` needs edit access to the question.

A new submission returns 201. The same key and body returns 200 with the first one. The same key with a different body returns 409.

```json
{
  "id": "0198…",
  "status": "DONE",
  "verdict": "WRONG_ANSWER",
  "testsPassed": 6,
  "testsTotal": 12,
  "timeMs": 41,
  "memoryKb": 11240,
  "compileOutput": null,
  "receivedAt": "2026-12-11T12:42:00Z",
  "tests": [
    { "position": 1, "isSample": true, "verdict": "ACCEPTED", "timeMs": 38,
      "args": [[1, 4, 7], 6], "expected": 5, "returned": 5, "printed": "", "errorText": null },
    { "position": 7, "isSample": false, "verdict": "WRONG_ANSWER", "timeMs": 41 }
  ]
}
```

Hidden tests have only those four fields. While it runs, `testsPassed` shows progress.

## 6. Mock tests and attempts

| Method and path | Who | What it does |
| --- | --- | --- |
| `POST /mock-tests/check` | User | Same body as below → how many questions match |
| `POST /mock-tests` | User | `{ minutes, codingCount, mcqCount, difficulty, topics }` → attempt |
| `GET /mock-tests` | User | Own history with scores |
| `GET /attempts/:id` | Attempt owner | Questions, saved answers, deadline and server time |
| `PUT /attempts/:id/answers/:questionId` | Attempt owner | `{ chosen: [2] }` |
| `POST /attempts/:id/activity` | Attempt owner | Time per question; tab and paste signals in a hiring test |
| `POST /attempts/:id/finish` | Attempt owner | Ends it |
| `GET /attempts/:id/report` | Attempt owner | Mock tests only, after the end |
| `PATCH /attempts/:id/notes` | Attempt owner | Mock tests only |

MCQ questions never include `isCorrect` or an explanation, except in a finished mock test's report.

## 7. Contests for participants

| Method and path | Who | What it does |
| --- | --- | --- |
| `GET /contests` | Public | `?phase=UPCOMING\|RUNNING\|ENDED&kind=CLUB\|WEEKLY` |
| `GET /contests/:slug` | Public | Details, scoring, places left, `serverTime`, own registration |
| `POST /contests/:slug/registration` | User | Registers and returns the attempt; repeating it changes nothing |
| `DELETE /contests/:slug/registration` | User | Before the start only |
| `GET /contests/:slug/questions` | Registered | After the start |
| `GET /contests/:slug/questions/:position` | Registered | After the start |
| `GET /contests/:slug/leaderboard` | Public | After the start |

```json
{
  "state": "PROVISIONAL",
  "pending": 4,
  "scoring": "PENALTY",
  "items": [
    { "rank": 1, "username": "priya", "solved": 2, "points": null, "penalty": 75, "lastSolvedSeconds": null,
      "questions": [{ "position": 1, "solvedSeconds": 900, "wrongAttempts": 0 }] }
  ],
  "nextCursor": null
}
```

## 8. Running contests and hiring tests

`:wid` is the workspace ID. Club contests and hiring tests share these endpoints; the workspace type decides which one is created. Writes need Contest or Company edit.

| Method and path | What it does |
| --- | --- |
| `GET /workspaces/:wid/events` | Lists its events |
| `POST /workspaces/:wid/events` | Creates a draft |
| `GET /workspaces/:wid/events/:id` | Full event and publish checklist |
| `PATCH /workspaces/:wid/events/:id` | Edits it, within the locking rules |
| `DELETE /workspaces/:wid/events/:id` | Deletes a draft |
| `PUT /workspaces/:wid/events/:id/questions` | `[{ questionId, points }]` in order |
| `GET /workspaces/:wid/events/:id/quote` | Price, line by line |
| `POST /workspaces/:wid/events/:id/publish` | Publishes a free event, or returns 402 with the quote |
| `POST /workspaces/:wid/events/:id/extend` | `{ endsAt }`, later only |
| `POST /workspaces/:wid/events/:id/cancel` | Before the start, or before any candidate begins |
| `GET /workspaces/:wid/events/:id/results` | Contest standings or candidate list |
| `GET /workspaces/:wid/events/:id/results.csv` | Same data as CSV |

**Hiring tests only**

| Method and path | Who | What it does |
| --- | --- | --- |
| `GET /workspaces/:wid/events/:id/invites` | Company view | Invites, their state and places left |
| `POST /workspaces/:wid/events/:id/invites` | Company edit | `{ emails: [] }`; published and open tests only. A repeat sends a fresh link |
| `POST /workspaces/:wid/events/:id/invites/check` | Company edit | Checks a CSV without sending |
| `DELETE /workspaces/:wid/events/:id/invites/:inviteId` | Company edit | Frees the place if unused |
| `GET /workspaces/:wid/events/:id/candidates` | Company view | Ranked list: score, time, tab switches, pastes |
| `GET /workspaces/:wid/events/:id/candidates.csv` | Company view | The same list as CSV |
| `GET /workspaces/:wid/events/:id/candidates/:attemptId` | Company view | Full candidate report, once finished |
| `DELETE /workspaces/:wid/events/:id/candidates/:attemptId` | Company owner | Deletes the candidate's data |
| `GET /hiring-invites/:token` | User | Company, title, length and rules, if the email matches |
| `POST /hiring-invites/:token/start` | User | `{ consent: true }` → attempt, with the full length; once only |

Hiring tests may use the company's own questions and published global ones. Candidates use the attempt endpoints in section 6; their Submits come back without a verdict, and `/attempts/:id/report` is refused (HIRE-6). Tab switches and pastes are sent with `/attempts/:id/activity` as `signals: [{ kind, size? }]`; pasted text is never sent. Candidate data is deleted 180 days after the test closes.

## 9. Writing questions

These work for a user's own proposals, a workspace's questions and, for admins, platform questions.

| Method and path | What it does |
| --- | --- |
| `GET /authoring/questions` | `?workspaceId=&status=` |
| `POST /authoring/questions` | `{ type, title, workspaceId? }` |
| `GET /authoring/questions/:id` | Everything, including tests and correct options |
| `PATCH /authoring/questions/:id` | Edits it |
| `DELETE /authoring/questions/:id` | Drafts, or private questions never used in a published event |
| `PUT /authoring/questions/:id/options` | MCQ options |
| `POST /authoring/questions/:id/tests` | Adds a test |
| `PATCH /authoring/questions/:id/tests/:testId` | Edits a test |
| `DELETE /authoring/questions/:id/tests/:testId` | Removes a test |
| `POST /authoring/questions/:id/tests/import` | ZIP of `01.in.json` and `01.out.json` pairs; `?dryRun=true` checks only |
| `POST /authoring/questions/:id/propose` | Sends for review. A workspace question is copied first. |

## 10. Chat

`:room` is `question-<slug>` or `contest-<slug>`. Message bodies are plain text: the API stores and returns them as sent, and pages must never render them as HTML.

| Method and path | Who | What it does |
| --- | --- | --- |
| `GET /chat/:room/messages` | User with access | `{ room, items, hasMore }`: the 50 newest, oldest first. `?before=<id>` pages back; `?after=<id>` returns up to 200 missed messages |
| `GET /chat/:room/stream` | User with access | Server-Sent Events: `message`, `deleted`, `closed`. Sends what was missed after `Last-Event-ID`; access is checked again every minute |
| `POST /chat/:room/messages` | Verified, with access | `{ body (1–1000), announcement? }`. 10 a minute. `MUTED` (with `fields.mutedUntil`), `CHAT_CLOSED` while a contest runs, announcements by organizers only |
| `DELETE /chat/messages/:id` | Author, Admin, or the contest's organizers in its room | Deletes it |
| `POST /chat/messages/:id/report` | User with access, not the author | `{ reason }`; a second report by the same person does nothing |
| `GET /admin/chat-reports` | Admin | Open reports, one row per message, with a count |
| `POST /admin/chat-reports/:id/resolve` | Admin | `{ deleteMessage, muteUntil?, reason }`; closes every open report on that message |

Access: question rooms are open to signed-in users except while that question is in their running mock test (`BEING_TESTED`). Contest rooms are for registered people and the contest's organizers (`NOT_REGISTERED` otherwise); hiring tests have no chat.

## 11. Rankings

| Method and path | Who | What it does |
| --- | --- | --- |
| `GET /rankings` | Public | Global ranking by rating |
| `GET /users/:username/ratings` | Public | Rating history |

## 12. Billing

| Method and path | Who | What it does |
| --- | --- | --- |
| `POST /workspaces/:wid/events/:id/orders` | Owner | `{ kind: PUBLISH }` for a draft over the allowance, or `{ kind: MORE_PLACES, maxPeople }` for a published event → `201 { order, checkout }` with what Razorpay Checkout needs. Places still within the 30 included are added at once: `200 { order: null, checkout: null }` |
| `GET /workspaces/:wid/orders` | Owner | Paid and refunded orders (receipts), newest first, and free events left |
| `GET /workspaces/:wid/orders/:orderId` | Owner | Status, for polling; an unpaid order is checked with Razorpay first |
| `DELETE /workspaces/:wid/orders/:orderId` | Owner | Cancels an unpaid order |
| `POST /webhooks/razorpay` | Razorpay | Checked by `X-Razorpay-Signature` over the raw body; each `X-Razorpay-Event-Id` is handled once. `payment.captured` and `order.paid` apply the order; `refund.processed` marks it refunded |

Rules:

- An order is priced when it is made and lasts an hour. Changing the draft, or ordering again, closes the open order.
- A payment applies the order: `PUBLISH` publishes the draft, `MORE_PLACES` raises the places. If the event changed or closed in the meantime, the money is kept as paid with `applied: false`, and an admin refunds it from the audit log entry `billing.unapplied-payment`.
- A draft with a payment can't be deleted until it is refunded.
- `503 PAYMENTS_UNAVAILABLE` means Razorpay didn't answer; nothing was charged.

## 13. Reviewers and admins

| Method and path | Who | What it does |
| --- | --- | --- |
| `GET /review/questions` | Reviewer | Questions waiting |
| `GET /review/questions/:id` | Reviewer | Full question and past reviews |
| `POST /review/questions/:id/decision` | Reviewer | `{ decision, comment }` |
| `POST /admin/questions/:id/publish` | Admin | Publishes a platform question |
| `POST /admin/questions/:id/archive` | Admin | Archives it |
| `POST /admin/questions/:id/rejudge` | Admin | `{ reason }` for all its submissions |
| `POST /admin/submissions/:id/rejudge` | Admin | `{ reason }` |
| `GET /admin/weekly-contests` | Admin | Same event shapes as section 8 |
| `POST /admin/weekly-contests` | Admin | Creates one |
| `PATCH /admin/weekly-contests/:id` | Admin | Edits it |
| `PUT /admin/weekly-contests/:id/questions` | Admin | Sets its questions |
| `POST /admin/weekly-contests/:id/publish` | Admin | Opens registration |
| `POST /admin/weekly-contests/:id/extend` | Admin | Later end only |
| `POST /admin/weekly-contests/:id/cancel` | Admin | Before the start |
| `POST /admin/weekly-contests/:id/apply-ratings` | Admin | Once, when final |
| `GET /admin/users` | Admin | `?q=&role=&status=banned\|muted&before=`: part of a username or email, newest first, 25 a page |
| `GET /admin/users/:id` | Admin | One person; deleted people are 404 |
| `PATCH /admin/users/:id` | Admin | `{ role?, banned?, mutedUntil?, reason }` (rules below) |
| `GET /admin/workspaces` | Admin | `?status=PENDING` |
| `PATCH /admin/workspaces/:id` | Admin | `{ status?, domainException?, reason }` |
| `GET /admin/transfers` | Admin | Transfers waiting |
| `POST /admin/transfers` | Admin | Starts one for a lost email; `{ workspaceId, toEmail, reason }` |
| `POST /admin/transfers/:id/decision` | Admin | `{ approve, reason }` |
| `GET /admin/chat-reports` | Admin | Open reports |
| `POST /admin/chat-reports/:id/resolve` | Admin | `{ deleteMessage, muteUntil?, reason }` |
| `GET /admin/prices` | Admin | Current prices |
| `PUT /admin/prices/:workspaceType` | Admin | `{ basePaise, extraQuestionPaise, extraPersonPaise, reason }` |
| `GET /admin/orders` | Admin | `?status=`, latest 200 |
| `POST /admin/orders/:id/refund` | Admin | Refunds a paid order in full; `{ reason }` |
| `GET /admin/system` | Admin | Judges, queue, errors, backup switch |
| `PATCH /admin/system` | Admin | Turns a judge or the hosted backup on or off |
| `GET /admin/audit-log` | Admin | `?actorId=&targetId=&action=&before=`, newest first, 50 a page |

Rules for `PATCH /admin/users/:id`:

| Rule | Answer |
| --- | --- |
| Every change | Needs a `reason` of 3 to 500 characters, and is saved with its audit entry in one transaction. A value that doesn't change isn't logged. |
| The only admin steps down | `403 NOT_ALLOWED` (AC-ADMIN-2.2). Role changes take turns, so two admins can't demote each other at once. |
| A new admin | Needs Google or GitHub connected (`403` otherwise). Their sessions end, so they sign in again with it. |
| Ban | Ends every session at once (AC-ADMIN-2.1). Refused for yourself and for admins: remove the role first. |
| Mute | `mutedUntil` must be in the future; `null` unmutes |

The first admin is made on the server with `node dist/scripts/set-role.js <email> ADMIN "<reason>"`, under the same rules (apps/web/deploy/README.md, step 8).

## 14. Judge endpoints

Reachable only from the judge's private network, with a token for each judge. Caddy doesn't route them.

| Method and path | What it does |
| --- | --- |
| `POST /internal/judge/claim` | A job, or 204 |
| `GET /internal/judge/questions/:id/tests` | Tests for `?revision=` |
| `POST /internal/judge/jobs/:submissionId/heartbeat` | Extends the lease and saves progress |
| `POST /internal/judge/jobs/:submissionId/release` | Gives the job back after a sandbox failure |
| `POST /internal/judge/jobs/:submissionId/result` | Saves the result |

The last three need the lease token. An old token gets 409 `LEASE_LOST`.

- Paths are under `/api/v1`, like every other endpoint, and send `Authorization: Bearer <judge token>`. They skip the browser session, the origin check and per-person limits.
- Add a judge, or give it a new token, on the app server: `docker compose exec api node dist/scripts/add-judge.js <judge-id> [slots]`. The token is printed once; only its SHA-256 is stored.
- A claim returns the full program (the person's code inside the harness wrapper), the source file name, a new random marker, the return type, the comparison, the limits, the question's test revision, and whether to use samples only (Run) and stop at the first failure (Submit).
- Tests come with their arguments already written in the wrapper's input format, samples first. A revision that is no longer current gets 409, and the judge gives the job back.
- A result lists each test that ran. Returned values, printed output and errors are kept for samples only; anything sent for a hidden test is dropped, and the database refuses it too.

## 15. Error codes

| Status | Codes |
| --- | --- |
| 400 | `VALIDATION_FAILED`, `BAD_IMPORT`, `BAD_TOKEN` |
| 401 | `NOT_SIGNED_IN`, `WRONG_CREDENTIALS` |
| 402 | `PAYMENT_REQUIRED` |
| 403 | `EMAIL_NOT_VERIFIED`, `NOT_ALLOWED`, `NOT_REGISTERED`, `CANNOT_COMPETE`, `BEING_TESTED`, `MUTED`, `CHAT_CLOSED`, `BAD_ORIGIN` |
| 404 | `NOT_FOUND` |
| 409 | `USERNAME_TAKEN`, `EMAIL_TAKEN`, `ORGANIZATION_REGISTERED`, `WORK_EMAIL_REQUIRED`, `OWNS_WORKSPACE`, `TRANSFER_OPEN`, `NOT_READY_TO_PUBLISH`, `EVENT_LOCKED`, `EVENT_FULL`, `EVENT_NOT_STARTED`, `EVENT_ENDED`, `ATTEMPT_FINISHED`, `NOT_ENOUGH_QUESTIONS`, `ALREADY_DECIDED`, `PAID_EVENTS_OFF`, `IDEMPOTENCY_CONFLICT`, `LEASE_LOST` |
| 413 | `TOO_LARGE` |
| 429 | `TOO_MANY_REQUESTS`, with a `Retry-After` header |
| 500 | `INTERNAL`, with the request ID and no other detail |
| 503 | `PAYMENTS_UNAVAILABLE` |
