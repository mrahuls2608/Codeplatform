# ⚙️ CodePlatform API

Express API and scheduled tasks for CodePlatform. It owns every rule, permission and piece of data; the web app and the judge reach it only over HTTP.

This app is **self-contained**: its own dependencies, lockfile, settings, Docker image and CI. It shares no code with `apps/web` or `apps/judge` ([D-19](../../docs/decisions.md#d-19-separate-apps-no-shared-code)).

## 🚀 Quick start

Needs **Node.js 24+**, **pnpm** (via `corepack enable`) and **Docker**.

```bash
cd apps/api
pnpm bootstrap   # .env, dependencies, PostgreSQL + mail catcher, migrations, seed
pnpm dev         # API on http://localhost:4000 and the scheduled tasks
```

Check it: `curl localhost:4000/readyz` → `{"status":"ok","database":"ok"}`. Emails land in the inbox at http://localhost:8025.

## 🧰 Commands

| Command            | What it does                                                        |
| ------------------ | ------------------------------------------------------------------- |
| `pnpm bootstrap`   | Creates `.env`, installs, starts local services, migrates and seeds |
| `pnpm dev`         | Runs the API and scheduled tasks with reload                        |
| `pnpm check`       | Types, lint and formatting                                          |
| `pnpm test`        | Unit tests and API tests against a real PostgreSQL (needs Docker)   |
| `pnpm build`       | Compiles to `dist/`                                                 |
| `pnpm db:generate` | Creates a migration from schema changes                             |
| `pnpm db:migrate`  | Runs migrations                                                     |
| `pnpm db:seed`     | Adds local sample data; refuses to run in production                |
| `pnpm openapi`     | Writes `openapi.json` from the Zod schemas                          |
| `pnpm audit`       | Must report no known vulnerabilities; CI fails otherwise            |

## 🗂️ Layout

```text
src/
├── server.ts          Starts HTTP, stops gracefully on SIGTERM
├── tasks.ts           Scheduled tasks, each under a PostgreSQL advisory lock
├── app.ts             Middleware order and routes
├── config.ts          Settings checked with Zod at startup
├── logger.ts          JSON logs with secrets redacted
├── contracts/         Zod schemas, error codes, OpenAPI document
├── db/                Drizzle schema, migrations, client, migrate and seed
├── http/              Errors, validation, origin check, rate limits, request IDs
└── modules/           One folder per area (health today; auth, questions … next)
tests/
├── api/               Supertest against the real app and database
└── support/           Testcontainers setup and helpers
deploy/                Production image; compose and scripts for the app server
```

## 🔒 What every request gets

```mermaid
flowchart LR
    R[Request] --> ID[Request ID] --> L[JSON log] --> H[Security headers]
    H --> HC{/healthz<br/>/readyz?}
    HC -- yes --> OK[Health response]
    HC -- no --> J[JSON body ≤ 100 kB] --> O[Origin check<br/>on writes] --> RL[Rate limit<br/>300/min] --> M[Module routes]
    M -. any error .-> E[One error handler<br/>standard Error body]
```

- **Errors** always look like `{ "error": { "code", "message", "fields?", "requestId" } }`, with codes from [api-spec.md](../../docs/api-spec.md#15-error-codes). Unknown errors are logged and returned as `INTERNAL` with no detail.
- **Writes** must come from `APP_URL`'s origin. `/api/v1/internal/*` is exempt, because those endpoints are for servers and use their own tokens.
- **Rate limits** are stored in PostgreSQL, so every API process shares the same counts.

## 🐳 Docker

```bash
docker build -f deploy/Dockerfile -t codeplatform-api .
docker run --rm --env-file .env codeplatform-api node dist/db/migrate.js   # migrations
docker run -d  --env-file .env -p 4000:4000 codeplatform-api               # API
docker run -d  --env-file .env codeplatform-api node dist/tasks.js         # scheduled tasks
```

The image runs as the non-root `node` user and has a built-in health check.

## 🚀 Staging

Every merge to `main` that changes this app is published to GHCR for amd64 and arm64, then deployed: migrations first, then the API and scheduled tasks restart. `deploy/compose.yml` runs PostgreSQL, the API and tasks on the app server. The full guide, including the one-time setup, is in [apps/web/deploy/README.md](../web/deploy/README.md), next to Caddy.

## ⚙️ Settings

All settings are listed, with comments, in [`.env.example`](.env.example). A missing or wrong setting stops the program with a message naming each problem.

## 📦 pnpm settings

`pnpm-workspace.yaml` holds pnpm settings for **this app only**: which packages may run install scripts, and pinned security overrides for vulnerable transitive dependencies (each with its advisory ID). It doesn't link to other apps.
