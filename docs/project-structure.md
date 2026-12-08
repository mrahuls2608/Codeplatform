# Project Structure: CodePlatform

Last updated: 2026-12-08. This is the planned layout of one repository.

## 1. Top level

```text
codeplatform/
├── apps/
│   ├── web/                 Next.js app
│   ├── api/                 Express API and scheduled tasks
│   └── judge/               Judge worker
├── packages/
│   ├── contracts/           Zod schemas, error codes and shared types
│   ├── domain/              Scoring, ratings, streaks, prices: plain functions
│   ├── harness/             Starter code and wrappers per language
│   └── ui/                  Shared components and design tokens
├── infra/
│   ├── compose.yml          Local PostgreSQL, mail catcher and judge
│   ├── compose.prod.yml     App server
│   ├── Caddyfile
│   ├── judge-setup.sh       Installs isolate and pinned toolchains
│   └── backup/              Backup and restore scripts
├── tests/
│   ├── e2e/                 Playwright
│   ├── load/                k6
│   └── judge-programs/      Reference programs with expected verdicts
├── docs/                    These documents
├── .github/workflows/
├── .env.example
├── package.json
├── pnpm-workspace.yaml
└── turbo.json
```

## 2. API

```text
apps/api/src/
├── server.ts                Starts HTTP
├── tasks.ts                 Starts scheduled tasks
├── app.ts                   Middleware and routes
├── config.ts                Checked settings
├── db/
│   ├── schema/              Drizzle tables, one file per area
│   ├── migrations/
│   ├── client.ts            Connection and transaction helper
│   └── seed.ts              Local users, questions and events
├── http/
│   ├── session.ts           Loads the user
│   ├── permissions.ts       requireUser, requireRole, requireWorkspace
│   ├── validate.ts          Checks body, query and params with Zod
│   ├── origin.ts
│   ├── rate-limit.ts
│   └── errors.ts            AppError and the one error handler
├── integrations/
│   ├── email/
│   ├── oauth/
│   ├── razorpay/
│   └── backup-runner/
└── modules/
    ├── auth/
    ├── workspaces/
    ├── questions/
    ├── submissions/
    ├── attempts/
    ├── events/
    ├── ranking/
    ├── chat/
    ├── billing/
    └── admin/
```

Every module has the same shape:

```text
modules/events/
├── events.routes.ts         URL, validation, permission, calls a service
├── events.service.ts        Rules and transactions
├── events.repository.ts     SQL only
├── leaderboard.service.ts   Extra service when one file gets too big
├── events.tasks.ts          Scheduled work, if any
├── events.service.test.ts
└── index.ts                 What other modules may use
```

## 3. Web

```text
apps/web/src/
├── app/
│   ├── (site)/              Clean style
│   │   ├── page.tsx                         /
│   │   ├── questions/page.tsx               /questions
│   │   ├── mock-tests/                      /mock-tests, /mock-tests/new, /mock-tests/[id]/report
│   │   ├── submissions/                     /submissions, /submissions/[id]
│   │   ├── my-questions/                    /my-questions, /my-questions/[id]
│   │   ├── users/[username]/page.tsx        /users/ravi
│   │   ├── settings/page.tsx                /settings
│   │   └── (auth)/                          /login, /register, /verify-email, /reset-password
│   ├── (arena)/             Bold style
│   │   ├── contests/                        /contests, /contests/[slug], …/leaderboard, …/chat
│   │   └── rankings/page.tsx                /rankings
│   ├── (code)/              Dark coding style
│   │   ├── questions/[slug]/page.tsx        /questions/two-sum-closest
│   │   ├── contests/[slug]/questions/[position]/page.tsx
│   │   └── attempts/[id]/page.tsx           Mock and hiring tests
│   ├── contest-account/                     Contest account pages
│   ├── company/                             Company account pages
│   ├── invite/[token]/page.tsx              Hiring test start page
│   ├── review/                              Reviewer pages
│   └── admin/                               Admin pages
├── features/                One folder per area, matching the API modules
│   └── submissions/
│       ├── api.ts           Queries and mutations
│       ├── components/
│       └── hooks/
├── lib/                     API client, time, formatting
└── styles/
```

Folders in brackets don't appear in the URL. They choose one of the three visual styles in [design-system.md](design-system.md).

## 4. Judge

```text
apps/judge/src/
├── main.ts                  Claims jobs while slots are free
├── api-client.ts
├── run-submission.ts        Compile, run tests, decide the verdict
├── test-cache.ts            Keeps tests by question and revision
├── compare.ts
├── sandbox/isolate.ts
└── languages/               One file per language
```

## 5. What can import what

| From | Can import |
| --- | --- |
| `apps/web` | `contracts`, `ui`, `domain` (for display only) |
| `apps/api` | `contracts`, `domain`, `harness` |
| `apps/judge` | `contracts`, `harness` |
| `packages/domain`, `packages/harness` | `contracts` |
| `packages/ui` | React only |
| `packages/contracts` | Zod only |

Apps never import each other. An ESLint rule checks this.

## 6. Naming

| Thing | Style | Example |
| --- | --- | --- |
| Files and folders | `kebab-case` | `submission-result.tsx` |
| Components and types | `PascalCase` | `SubmissionResult` |
| Functions and variables | `camelCase` | `calculatePenalty` |
| Tables and columns | `snake_case` | `rating_changes` |
| Enum values and error codes | `UPPER_SNAKE_CASE` | `EVENT_FULL` |
| API paths | `kebab-case` | `/mock-tests` |
| Branches | `type/short-name` | `feat/mock-report` |
| Commits | Conventional Commits | `feat(events): add extend` |

## 7. Commands

| Command | What it does |
| --- | --- |
| `pnpm bootstrap` | Creates `.env`, starts local services, migrates and seeds |
| `pnpm dev` | Runs web, API, tasks and judge |
| `pnpm check` | Types, lint and formatting |
| `pnpm test` | Unit and API tests |
| `pnpm test:judge` | Reference programs; needs Linux or the judge container |
| `pnpm test:e2e` | Playwright |
| `pnpm db:generate`, `pnpm db:migrate` | Creates and runs migrations |

These are the commands to build in phase 0. They don't exist yet.
