# Project Structure: CodePlatform

Last updated: 2026-12-08. This is the planned layout of one repository.

## 1. Top level

Web, API and judge are hosted separately, so each one is a self-contained project ([D-19](decisions.md#d-19-separate-apps-no-shared-code)). There is no `packages/` folder, no root `package.json` and no workspace: every app installs, tests, builds and deploys on its own.

```text
codeplatform/
├── apps/
│   ├── web/                 Next.js app
│   ├── api/                 Express API and scheduled tasks
│   └── judge/               Judge worker
├── docs/                    These documents
├── .github/
│   ├── workflows/           web.yml, api.yml, judge.yml, judge-sandbox.yml: each runs only when its files change
│   └── pull_request_template.md
├── .editorconfig
├── .gitattributes
├── .gitignore
├── CONTRIBUTING.md
└── README.md
```

Every app has the same top level:

```text
apps/<app>/
├── src/
├── tests/                   Tests that don't sit beside the code
├── deploy/                  Dockerfile and the files that host this app
├── .env.example             Every setting the app reads
├── package.json             Its own dependencies and commands
├── pnpm-lock.yaml           Its own lockfile
├── pnpm-workspace.yaml      pnpm settings for this app only, such as allowed install scripts
├── tsconfig.json
├── eslint.config.js
└── README.md                How to run, test and deploy this app
```

Extra folders per app:

| App | Folder | What |
| --- | --- | --- |
| `api` | `compose.yml` | Local PostgreSQL and mail catcher |
| `api` | `deploy/compose.yml`, `deploy/deploy.sh` | PostgreSQL, API and tasks on the app server |
| `web` | `deploy/Caddyfile`, `deploy/compose.yml` | Caddy (HTTPS, routing) and the web app on the app server |
| `web` | `deploy/app-server-setup.sh` | One-time app server setup: Docker, firewall, deploy user |
| `api` | `openapi.json` | Generated from the Zod schemas; committed so the web app and judge can read it |
| `api` | `tests/load/` | k6 load tests |
| `web` | `tests/e2e/` | Playwright, against a running API |
| `judge` | `deploy/judge-setup.sh` | Installs `isolate` and the pinned toolchains |
| `judge` | `deploy/judge-trial.sh` | Checks them on the server and writes a report |
| `judge` | `tests/programs/` | Reference programs with expected verdicts |

## 2. API

```text
apps/api/src/
├── server.ts                Starts HTTP
├── tasks.ts                 Starts scheduled tasks
├── app.ts                   Middleware and routes
├── config.ts                Checked settings
├── contracts/               Zod schemas and error codes; source of openapi.json
├── domain/                  Scoring, ratings, streaks, prices: plain functions
├── harness/                 Starter code and wrappers per language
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
├── ui/                      Generic components and tokens.css
├── lib/                     API client, generated api-types.ts, time, formatting
└── styles/
```

Folders in brackets don't appear in the URL. They choose one of the three visual styles in [design-system.md](design-system.md).

## 4. Judge

```text
apps/judge/src/
├── main.ts                  Settings, logs and signals; starts the worker
├── worker.ts                One claim-and-run loop per slot, with back-off
├── api-client.ts            Judge endpoints, with its own Zod schemas
├── run-submission.ts        Compile, run tests, decide the verdict
├── test-cache.ts            Keeps tests by question and revision
├── compare.ts
├── sandbox/isolate.ts
└── languages/               Compile and run settings per language
```

## 5. What can import what

| From | Can import |
| --- | --- |
| `apps/web` | Its own code and npm packages |
| `apps/api` | Its own code and npm packages |
| `apps/judge` | Its own code and npm packages |

Apps never import each other's files, even by relative path. Each app's ESLint config refuses imports that leave its folder. Apps reach each other only over HTTP:

| From | To | How |
| --- | --- | --- |
| Web | API | `/api/v1`, with types generated from `apps/api/openapi.json` |
| Judge | API | Judge endpoints, with a token per judge |

## 6. Naming

| Thing | Style | Example |
| --- | --- | --- |
| Files and folders | `kebab-case` | `submission-result.tsx` |
| Components and types | `PascalCase` | `SubmissionResult` |
| Functions and variables | `camelCase` | `calculatePenalty` |
| Tables and columns | `snake_case` | `rating_changes` |
| Enum values and error codes | `UPPER_SNAKE_CASE` | `EVENT_FULL` |
| API paths | `kebab-case` | `/mock-tests` |
| Branches | `feature/short-name`, one per feature | `feature/mock-report` |
| Commits | Conventional Commits | `feat(events): add extend` |

## 7. Commands

Each app has these commands. Run them inside the app's folder.

| Command | What it does |
| --- | --- |
| `pnpm bootstrap` | Creates `.env` from `.env.example` and prepares the app. In the API it also starts local services, migrates and seeds. |
| `pnpm dev` | Runs the app; in the API, also the scheduled tasks |
| `pnpm check` | Types, lint and formatting |
| `pnpm test` | Unit tests; in the API, also API tests |
| `pnpm build` | Production build |

Extra commands:

| App | Command | What it does |
| --- | --- | --- |
| `api` | `pnpm db:generate`, `pnpm db:migrate` | Creates and runs migrations |
| `api` | `pnpm openapi` | Writes `openapi.json` |
| `web` | `pnpm api-types` | Generates `src/lib/api-types.ts` from `../api/openapi.json` |
| `web` | `pnpm test:e2e` | Playwright |
| `judge` | `pnpm test:programs` | Reference programs; needs Linux or the judge container |

All three apps have these commands. `pnpm test:programs` finds no programs until phase 1 adds the sandbox.
