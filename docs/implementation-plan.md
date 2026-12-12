# Implementation Plan: CodePlatform

Last updated: 2026-12-08. Phases are in order. Each one ends with something that works.

**Size:** S is about 2–4 hours, M 5–10 hours, L 11–20 hours. These are rough guesses for one experienced developer. After phase 1, compare them with the real time and adjust.

## 1. Order

```mermaid
flowchart LR
    P0[0 Foundation] --> P1[1 Judge]
    P0 --> P2[2 Accounts]
    P1 --> P3[3 Questions]
    P2 --> P3
    P3 --> P4[4 Mock tests]
    P4 --> B[Private beta]
    B --> P5[5 Contests and ratings]
    P5 --> P6[6 Chat]
    P5 --> P7[7 Hiring tests]
    P5 --> P8[8 Payments]
    P6 --> P9[9 Launch]
    P7 --> P9
    P8 --> P9
```

| Milestone | After phase | What people can do |
| --- | --- | --- |
| Private beta | 4 | Practice, take mock tests, build streaks |
| Public beta | 6 | Join weekly and free club contests, get ratings, chat |
| Full release | 9 | Run hiring tests and pay for bigger events |

Starting with the beta matters. It tests the judge and questions with real people before contests depend on them.

## 2. Phases

### Phase 0: Foundation

| Task | Size | Covers |
| --- | --- | --- |
| 0.1 Repository conventions, and the three apps with their commands in [project-structure.md](project-structure.md) | M | — |
| 0.2 Local PostgreSQL and mail catcher, migrations and seed | M | — |
| 0.3 Express app: settings, validation, errors, logs, health checks | M | — |
| 0.4 Web app with design tokens and three layouts | M | — |
| 0.5 CI for each app, run only when that app changes | S | — |
| 0.6 Deploy an empty app to staging with HTTPS. Ready in `apps/web/deploy`; switches on when the server and GitHub settings exist | M | — |

**Done when:** a change merged to main appears on staging, and each app starts from a new clone with `pnpm bootstrap` and `pnpm dev` in its own folder.

### Phase 1: Judge

| Task | Size | Covers |
| --- | --- | --- |
| 1.1 **Trial:** run `isolate` and all six toolchains on the real Arm server. Kit ready in `apps/judge/deploy`; passes in CI on amd64, needs the Arm server | M | JUDGE-5 |
| 1.2 Harness for Python: starter code, input, result marker | M | JUDGE-1 |
| 1.3 Harness for JavaScript, TypeScript, Java, C++ and C | L | JUDGE-1, JUDGE-3 |
| 1.4 Compile, run, limits, comparison and verdicts | L | JUDGE-2, JUDGE-3, JUDGE-5 |
| 1.5 Submissions, queue, leases and retries | L | JUDGE-6, JUDGE-8 |
| 1.6 Hidden data rules in the judge, API and database | M | JUDGE-4 |
| 1.7 Reference and hostile programs | L | JUDGE-3, JUDGE-4, JUDGE-5 |

**Done when:** every judge test in [testing.md](testing.md#4-judge-tests) passes on the judge server. Do 1.1 first. If it fails, switch to the fallback in D-05 before building more.

✅ **Phase 1 is built** (1.2–1.7). The harness writes all six languages, the queue and judge endpoints are in the API, and the judge compiles and judges in `isolate`. CI's *Judge sandbox* workflow runs the reference and hostile programs in real isolate on amd64. Still open: **1.1 on the Arm server**, and the same program tests there (`JUDGE_TEST_SANDBOX=isolate pnpm test:programs`).

### Phase 2: Accounts

| Task | Size | Covers |
| --- | --- | --- |
| 2.1 Email registration, sign-in, sessions | M | AUTH-1, AUTH-3 |
| 2.2 Email verification, extra emails, password reset | M | AUTH-4, AUTH-5 |
| 2.3 Google and GitHub | M | AUTH-2 |
| 2.4 Roles, bans, audit log, permission test table | M | ADMIN-2, ADMIN-5 |
| 2.5 Settings and account deletion | M | AUTH-6 |

✅ Phase 2 is built: the account pages, the API and their tests are on `main`. AC-AUTH-6.2 (owners) waits for phase 5.

**Done when:** every AUTH criterion passes, except the one about owning an organization, which comes in phase 5.

### Phase 3: Global questions

| Task | Size | Covers |
| --- | --- | --- |
| 3.1 Question list, search and filters | M | PRAC-1 |
| 3.2 Coding screen: statement, editor, results, saved code | L | PRAC-2, PRAC-3, JUDGE-1, JUDGE-2 |
| 3.3 Submission history | S | JUDGE-7 |
| 3.4 Question editor: function, tests, ZIP import, MCQs, reference solution | L | ADMIN-1 |
| 3.5 Hints and solutions | S | PRAC-4 |
| 3.6 Proposals and reviewer pages | L | REQ-1, REQ-2 |
| 3.7 Solves, streaks and profile | M | STREAK-1, PROF-1 |
| 3.8 Rejudge and system page | M | ADMIN-3, ADMIN-4 |
| 3.9 Write 30 coding questions and 100 MCQs | L+ | — |

**Done when:** a new user can find, solve and keep solving questions, and an admin can add one without touching the database. Start 3.9 as soon as 3.4 works. Drafts may come from AI outside the app, but a person checks every answer and test.

✅ Phase 3 is built (3.1–3.9). The starter set lives in `apps/api/src/seed`: every coding answer is worked out by a TypeScript reference and checked against a Python reference through the real harness in CI. Still open: a person reads the 30 statements and 110 MCQs before the beta.

### Phase 4: Mock tests

| Task | Size | Covers |
| --- | --- | --- |
| 4.1 Choose questions and start an attempt | M | MOCK-1, MOCK-2 |
| 4.2 Test screen with timer, MCQs and saved answers | L | MOCK-3 |
| 4.3 "Being tested" check across hints, solutions and practice | S | PRAC-4 |
| 4.4 Marking, report, notes and history | M | MOCK-4, MOCK-5 |
| 4.5 Backups, alerts and a restore test | M | — |
| 4.6 Hosted backup runner | M | JUDGE-6 |

**Done when:** ten people use it for two weeks with no lost work or wrong verdict. **This is the private beta.**

✅ Phase 4 is built (4.1–4.6). Mock tests run end to end: setup with a live availability check, a timed test screen, marking, reports with notes, and history. Backups go off the server (daily full copy, log at least every 15 minutes), CI proves a restore on every change, alerts email `ALERT_EMAIL`, and the hosted Judge0 backup takes practice and mock jobs when no judge is seen. Still open: turning backups on and one real restore on the server, a Judge0 key, and the ten-person beta itself.

### Phase 5: Contests and ratings

| Task | Size | Covers |
| --- | --- | --- |
| 5.1 Contest and company accounts, switcher, domain rule | L | ACC-1, ACC-2, ACC-4, ACC-5 |
| 5.2 Ownership transfer | M | ACC-6, AUTH-6 |
| 5.3 Contest drafts, questions, checklist and free allowance | L | CON-1, CON-2, CON-3, CON-4, BILL-1 |
| 5.4 Registration, countdown, opening and places | M | CON-7, CON-8, BILL-3 |
| 5.5 Contest submissions, both scoring formats, leaderboard | L | CON-3, CON-9, CON-10 |
| 5.6 Locking, extending, cancelling and CSV | M | CON-5, CON-6, CON-11 |
| 5.7 Weekly contests, ratings, stars and ranking | L | RANK-1, RANK-2, RANK-3, RANK-4 |
| 5.8 Propose a question from an ended event | S | REQ-3 |

**Done when:** a 30-person practice contest runs from registration to final results, and the load test passes.

✅ Phase 5 is built (5.1–5.8). Contest and company accounts, ownership transfer, drafts with the publishing checklist and free allowance, registration and countdown, both scoring formats with a live leaderboard, extending, cancelling and CSV results, weekly contests with ratings, stars, rankings and publishing their questions afterwards, and proposing an account's question once its events end. Still open: the 30-person practice contest and the load test, which need the servers.

### Phase 6: Chat

| Task | Size | Covers |
| --- | --- | --- |
| 6.1 Messages, live updates and question rooms | M | CHAT-1 |
| 6.2 Contest room, announcements and locking | S | CHAT-2, CHAT-3 |
| 6.3 Delete, report and mute | M | CHAT-4 |

**Done when:** every CHAT criterion passes. **This is the public beta.**

✅ Phase 6 is built (6.1–6.3). A chat tab on every published coding question, one room per contest for registered people and organizers, live updates by Server-Sent Events, organizer announcements while a contest runs, delete, report, and an admin page that resolves reports with a delete and a mute.

### Phase 7: Hiring tests

| Task | Size | Covers |
| --- | --- | --- |
| 7.1 Company team and roles | M | ACC-3 |
| 7.2 Create a test with MCQ and coding questions | M | HIRE-1 |
| 7.3 Invites, CSV and start page with consent | L | HIRE-2, HIRE-4 |
| 7.4 Candidate session and signals | M | HIRE-3, HIRE-4, HIRE-6 |
| 7.5 Reports, ranking and CSV | L | HIRE-5 |
| 7.6 Deleting candidate data | S | HIRE-7 |

**Done when:** a friendly company runs a free test with at least 10 people and can use the results.

✅ Phase 7 is built (7.1–7.6). Company teams with recruiter and viewer roles, hiring tests that mix the account's own questions with global ones (with a warning), invites by pasted list or CSV checked before sending, a start page with the recording notice and consent, one timed attempt per candidate with tab-switch and paste signals and no score shown to them, a ranked list with CSV and per-candidate reports, and deletion on request or 180 days after the test closes. Still open: the trial with a friendly company, which needs the servers.

### Phase 8: Payments

| Task | Size | Covers |
| --- | --- | --- |
| 8.1 Prices and quotes | M | BILL-2, BILL-4 |
| 8.2 Razorpay orders, checkout and webhooks | L | BILL-2 |
| 8.3 More places, payment history and receipts | M | BILL-3, BILL-5 |
| 8.4 Expired orders, missed webhooks and refunds made by an admin | M | BILL-2 |

**Done when:** every BILL criterion passes in Razorpay's test mode, and one small real payment has been made and refunded.

✅ Phase 8 is built (8.1–8.4). Admin-set prices per account type, quotes that keep the price they were made at, Razorpay orders through its REST API (no SDK), Checkout loaded only when someone pays, signed webhooks handled once each, a server check for missed webhooks every 5 minutes, more places bought at the published rate, a payment list and printable receipts for owners, and refunds by admins with a reason. Without Razorpay keys the API still starts and only paid events are turned off. Still open: Razorpay test-mode checks and one small real payment and refund, which need your keys (step 4d of `apps/web/deploy/README.md`).

### Phase 9: Launch

| Task | Size | Covers |
| --- | --- | --- |
| 9.1 Paid judge server with at least 2 slots, or two judges | M | JUDGE-6 |
| 9.2 Full load, recovery and browser tests | M | NFR-1 to NFR-5, NFR-7, NFR-8 |
| 9.3 Accessibility fixes and manual checks | M | NFR-6 |
| 9.4 Security checklist and an outside test of the judge | L | — |
| 9.5 Terms, privacy policy, refund policy, support email | M | — |
| 9.6 Guides for contest and company accounts | S | — |

**Done when:** the release checklist in [testing.md](testing.md#9-ready-to-release) is complete.

✅ Phase 9's code is done (9.2–9.6). Load tests for contest start, the leaderboard and Submits run nightly and are under budget (the first run found the leaderboard too slow, now fixed). A judge restart loses nothing. Firefox and WebKit run nightly beside Chromium on every change. 400% zoom and forced-colour checks pass, and the three images are scanned nightly. The terms, privacy and refund policy drafts, the support page and the contest and hiring guides are live. Still needs you: the paid judge server (9.1), the load and screen-reader runs on production hardware, someone else trying to break the judge, a professional review of the policies, and turning on secret scanning.

## 3. Needs time or money outside coding

| Item | Needed by |
| --- | --- |
| Name, domain and email sending | Phase 2 |
| Google and GitHub app setup | Phase 2 |
| Razorpay business verification | Start during phase 5; it can take a while |
| Prices and refund rules | Phase 8 |
| Legal and tax advice | Before the first real candidate or payment |
| Paid judge server | Before the first paid event |

## 4. Main risks

| Risk | What to do |
| --- | --- |
| Too much work before anyone uses it | Stop at phase 4 and release the beta |
| Harness work for six languages runs long | Launch the beta with Python, JavaScript and Java; add the rest after |
| `isolate` doesn't work on the free server | Task 1.1 finds out first; use the D-05 fallback |
| Too few good questions | Start task 3.9 early; open proposals in the beta |
| The free server is taken away | Scripted setup, backups elsewhere, practiced restore |
| No one pays | Talk to three clubs and three companies before phase 8 |

## 5. Working on a task

1. Read the requirement, its criteria and the related rules.
2. Write the API's Zod schema and the rule tests first, then regenerate the web app's types.
3. Build the API, then the screen.
4. Add permission and hidden data tests.
5. Check keyboard use and both themes.
6. Update these documents in the same pull request if behavior changed.
