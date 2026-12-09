# ⚖️ CodePlatform judge

The worker that claims submissions from the API, runs them in a sandbox and sends back the verdict. It has **no database access** and talks to the API only over HTTP ([D-19](../../docs/decisions.md#d-19-separate-apps-no-shared-code)).

> 🚧 **Phase 0.** The worker loop, settings, API client, Docker image and CI are ready. Compiling, running and judging arrive in phase 1. Until then it gives every claimed job back, so it never invents a verdict.

## 🚀 Start

```bash
pnpm bootstrap   # creates .env and installs
pnpm dev         # runs the worker; start the API first
```

## 🔁 How it works

```mermaid
sequenceDiagram
  participant W as ⚖️ Judge slot
  participant A as 🧠 API
  loop Each slot, until stopped
    W->>A: POST /internal/judge/claim
    alt 204 No job
      W->>W: Wait 1 s
    else 200 Job
      W->>W: Run it (phase 1)
      W->>A: result, or release
    else Error
      W->>W: Wait 1 s, 2 s, 4 s … up to 30 s
    end
  end
```

- One loop per slot (`JUDGE_SLOTS`), so it never holds more jobs than it can run.
- On `SIGTERM` or `SIGINT` it stops claiming at once and lets running jobs finish. A second signal stops it straight away.
- Logs are JSON. Code, expected values and tokens are never logged.

## ⚙️ Settings

| Name               | Example                    | What it is                     |
| ------------------ | -------------------------- | ------------------------------ |
| `API_INTERNAL_URL` | `http://api.internal:4000` | Private API address            |
| `JUDGE_ID`         | `judge-1`                  | Name on the admin system page  |
| `JUDGE_TOKEN`      | 32+ characters             | Token the API gave this judge  |
| `JUDGE_SLOTS`      | `1`                        | Submissions run at once (1–16) |
| `LOG_LEVEL`        | `info`                     | `fatal` … `trace`, or `silent` |

A missing or wrong setting stops the worker at startup with a list of every problem, never the secret values.

## 🧰 Commands

| Command                     | What it does                                             |
| --------------------------- | -------------------------------------------------------- |
| `pnpm bootstrap`            | Creates `.env` and installs                              |
| `pnpm dev`                  | Runs the worker and restarts on changes                  |
| `pnpm check`                | Types, lint and formatting                               |
| `pnpm test`                 | Unit tests                                               |
| `pnpm test:programs`        | Reference programs; needs Linux with `isolate` (phase 1) |
| `pnpm build` / `pnpm start` | Production build and run                                 |

## 🗂️ Layout

```text
src/
├── main.ts             Settings, logger, signals, starts the worker
├── worker.ts           One claim-and-run loop per slot, with back-off
├── api-client.ts       Judge endpoints, with its own Zod schemas
├── run-submission.ts   Phase 0: releases the job. Phase 1: compile, run, verdict
├── config.ts           Settings checked with Zod
└── logger.ts           JSON logs with redaction
tests/programs/         Reference programs with expected verdicts (phase 1)
deploy/Dockerfile       Worker image; phase 1 adds isolate and the toolchains
deploy/judge-setup.sh   Installs isolate and the six toolchains on Ubuntu 24.04
deploy/judge-trial.sh   Task 1.1: checks them and writes a report (deploy/README.md)
```

## 🐳 Docker

```bash
docker build -f deploy/Dockerfile -t codeplatform-judge .
docker run --env-file .env codeplatform-judge
```

The image runs as the `node` user and opens no port.
