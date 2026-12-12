# Tech Stack: CodePlatform

Last updated: 2026-12-08. npm versions are the latest published on that date. Pin exact versions in the lockfile when you start. The reasons behind the main choices are in [decisions.md](decisions.md).

## 1. Summary

| Layer | Choice |
| --- | --- |
| Language | TypeScript everywhere |
| Web | Next.js and React |
| API | Express |
| Database and queue | PostgreSQL |
| Code runner | Our own judge using `isolate`, with a hosted backup |
| Payments | Razorpay |
| Hosting | Two small Linux servers. The app server uses Docker Compose, Caddy 2.11.9 and PostgreSQL 18.7; images are in GitHub Container Registry |

There is no Redis, message broker or Kubernetes in release 1.

## 2. Shared

| Tool | Version | Use |
| --- | --- | --- |
| Node.js | 24 LTS | Web, API and judge worker |
| TypeScript | 6.0.3 | Strict mode. 7.0 is out, but the ESLint TypeScript plugin supports up to 6.0; move when it does. |
| pnpm | 12.26.0 | Packages, one lockfile per app |
| Zod | 4.6.7 | Validation, in each app |
| ESLint, Prettier | 10.16.0 (web: 9.39.5), 3.10.2 | Code checks and formatting. The web app stays on ESLint 9 until the Next.js ESLint plugins support 10. |

Checked in phase 0: `typescript-eslint` 8.75 supports TypeScript below 6.1, so every app uses 6.0.3.

## 3. Web

| Package | Version | Use |
| --- | --- | --- |
| `next` | 16.5.1 | Pages and routing |
| `react` | 19.3.1 | UI |
| `tailwindcss` | 4.3.5 | Styling from design tokens |
| `radix-ui` | 1.8.4 | Accessible dialogs, menus, tabs |
| `@tanstack/react-query` | 5.108.7 | Server data and polling |
| `react-hook-form`, `@hookform/resolvers` | 7.93.0, 7.0.12 | Forms with Zod |
| `codemirror` | 6.0.2 | Code editor, with its C++, Java, Python and JavaScript packages |
| `react-markdown`, `remark-math`, `rehype-katex` | 10.1.0, 6.0.0, 7.0.1 | Statements and math, with HTML turned off |
| `lucide-react` | 1.89.0 | Icons |
| `openapi-typescript` | 7.13.0 | Types generated from the API's OpenAPI file. Declares TypeScript 5 as a peer; it only generates code and works with 6.0. |
| `@fontsource/ibm-plex-sans`, `-mono`, `archivo` | 5.3.x | Fonts hosted with the app |

## 4. API

| Package | Version | Use |
| --- | --- | --- |
| `express` | 5.3.0 | HTTP server; passes errors from async handlers on by itself |
| `helmet` | 8.3.0 | Security headers |
| `cookie-parser` | 1.4.7 | Reads the session cookie |
| `drizzle-orm`, `drizzle-kit` | 0.45.4, 0.31.11 | Typed SQL and migrations |
| `pg` | 8.23.1 | PostgreSQL driver |
| `@node-rs/argon2` | 2.2.2 | Password hashing |
| `openid-client` | 6.9.1 | Google and GitHub sign-in |
| `tldts` | 7.6.6 | Finds the main domain of an email |
| `multer`, `yauzl` | 2.5.0, 3.4.0 | Uploads and safe ZIP reading |
| `nodemailer` | 10.6.4 | Email through SMTP |
| `@asteasolutions/zod-to-openapi` | 9.1.0 | OpenAPI file |
| `pino` | 10.4.0 | JSON logs |

Drizzle is before version 1.0, so read its release notes before every upgrade. Rate limits use a PostgreSQL table and a small middleware.

## 5. Judge

| Tool | Version | Use |
| --- | --- | --- |
| `isolate` | 2.7, pinned to its commit | Sandbox with CPU, memory and process limits |
| GCC | 14 | C17 and C++20 |
| Java (Temurin) | 21 | Java |
| Python | 3.13 | Python |
| Node.js | 24.23.0 | JavaScript and TypeScript |
| `esbuild` | 0.28.2 | Removes TypeScript types |

Confirm on the real server that every toolchain and `isolate` work on Arm. This is the first task in the judge phase: `apps/judge/deploy/judge-setup.sh` installs them on Ubuntu 24.04, and `judge-trial.sh` checks them ([apps/judge/deploy/README.md](../apps/judge/deploy/README.md)).

## 6. Testing

| Tool | Version | Use |
| --- | --- | --- |
| Vitest | 5.1.2 | Unit and API tests |
| Supertest | 7.3.2 | Calls the Express app |
| Testcontainers (PostgreSQL) | 12.2.2 | A real database for tests |
| Playwright, `@axe-core/playwright` | 1.65.2, 4.14.1 | Browser and accessibility tests |
| k6 | Current stable | Load tests; installed as a program, not from npm |

## 7. Services

| Need | Start with | Cost |
| --- | --- | --- |
| Servers | Oracle Always Free, 2 Arm cores and 12 GB | Free, but not guaranteed |
| Paid judge server | Any small Linux server, before the first paid event | Monthly |
| Backups | Object storage outside the app server | Free or very low |
| Email | Gmail SMTP with an app password (staging); any SMTP provider later | Free, about 500 a day; Mailpit catches email locally and in tests |
| Payments | Razorpay | A fee per payment; needs business verification |
| Hosted code runner | Not chosen. Compare free limits, terms and all six languages first. | Free tier at first |
| Code and CI | GitHub and GitHub Actions | Free tier |
| Images | GitHub Container Registry (amd64 and arm64) | Free for public images |

## 8. Settings

| Variable | Used by | Meaning |
| --- | --- | --- |
| `APP_URL` | Web, API | Public address |
| `API_INTERNAL_URL` | Web, judge | Private API address |
| `DATABASE_URL` | API, tasks | PostgreSQL connection |
| `SMTP_URL`, `EMAIL_FROM` | API | Sending email |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | API | Google sign-in |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | API | GitHub sign-in |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | API, Tasks | Payments; all three or none. Razorpay's REST API is called with `fetch`, so there is no SDK |
| `BACKUP_RUNNER_URL`, `BACKUP_RUNNER_KEY` | Tasks | Hosted code runner; leave empty to turn it off |
| `JUDGE_ID`, `JUDGE_TOKEN`, `JUDGE_SLOTS` | Judge | Identity and capacity |
| `LOG_LEVEL` | All | `info` by default |

Each program checks its settings with Zod at startup and stops with a clear message if one is missing.
