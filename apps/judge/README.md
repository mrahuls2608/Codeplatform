# ⚖️ CodePlatform judge

The worker that claims submissions from the API, runs them in a sandbox and sends back the verdict. It has **no database access** and talks to the API only over HTTP ([D-19](../../docs/decisions.md#d-19-separate-apps-no-shared-code)).

> ✅ **Phase 1.** It compiles once, runs each test in a fresh `isolate` box, judges every language the API's harness writes, and sends heartbeats and results. On a sandbox failure it gives the job back, so it never invents a verdict.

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
    W->>A: POST /api/v1/internal/judge/claim
    alt 204 No job
      W->>W: Wait 1 s
    else 200 Job
      W->>A: GET tests (cached per question and revision)
      W->>W: Compile in its own box (15 s, 512 MB)
      loop Each test, samples first
        W->>W: Run in a fresh box, judge the output
      end
      W-->>A: heartbeat every 10 s with progress
      W->>A: result, or release after a sandbox failure
    else Error
      W->>W: Wait 1 s, 2 s, 4 s … up to 30 s
    end
  end
```

- One loop per slot (`JUDGE_SLOTS`), so it never holds more jobs than it can run.
- On `SIGTERM` or `SIGINT` it stops claiming at once and lets running jobs finish. A second signal stops it straight away.
- Logs are JSON. Code, expected values and tokens are never logged.
- Each slot has its own two boxes (compile and run), so slots never share one.
- Hidden tests send back only their verdict, time and memory (JUDGE-4).

### Verdicts

The first match wins (docs/architecture.md, section 5):

| Check                                                          | Verdict                           |
| -------------------------------------------------------------- | --------------------------------- |
| Compiler or syntax check failed                                | `COMPILE_ERROR`, with its message |
| More than 1 MB of output                                       | `OUTPUT_LIMIT`                    |
| Killed for memory, or Java, Node or Python ran out of heap     | `MEMORY_LIMIT`                    |
| CPU time over the limit, or wall time over twice that plus 1 s | `TIME_LIMIT`                      |
| Crash, non-zero exit or no result marker                       | `RUNTIME_ERROR`                   |
| A different value (doubles within 1e-6)                        | `WRONG_ANSWER`                    |
| Otherwise                                                      | `ACCEPTED`                        |

Limits per language: C and C++ ×1 time; Java ×2 time and +128 MB; Python ×3 time; JavaScript and TypeScript ×2 time and +64 MB.

## ⚙️ Settings

| Name                                                                                                    | Example                    | What it is                                                                           |
| ------------------------------------------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------ |
| `API_INTERNAL_URL`                                                                                      | `http://api.internal:4000` | Private API address                                                                  |
| `JUDGE_ID`                                                                                              | `judge-1`                  | Name on the admin system page                                                        |
| `JUDGE_TOKEN`                                                                                           | 32+ characters             | Token the API gave this judge                                                        |
| `JUDGE_SLOTS`                                                                                           | `1`                        | Submissions run at once (1–16)                                                       |
| `LOG_LEVEL`                                                                                             | `info`                     | `fatal` … `trace`, or `silent`                                                       |
| `JUDGE_SANDBOX`                                                                                         | `isolate`                  | `process` runs code unsandboxed, for local use only; production refuses it           |
| `JUDGE_ISOLATE`                                                                                         | `isolate`                  | Path to the isolate binary                                                           |
| `JUDGE_OPT`, `JUDGE_GCC`, `JUDGE_GXX`, `JUDGE_JAVA_HOME`, `JUDGE_PYTHON`, `JUDGE_NODE`, `JUDGE_ESBUILD` | see `toolchains.env`       | Toolchains; `judge-setup.sh` writes them to `/etc/codeplatform-judge/toolchains.env` |

A missing or wrong setting stops the worker at startup with a list of every problem, never the secret values.

## 🧰 Commands

| Command                     | What it does                                                                                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm bootstrap`            | Creates `.env` and installs                                                                                                                                |
| `pnpm dev`                  | Runs the worker and restarts on changes                                                                                                                    |
| `pnpm check`                | Types, lint and formatting                                                                                                                                 |
| `pnpm test`                 | Unit tests                                                                                                                                                 |
| `pnpm test:programs`        | Reference and hostile programs through the whole judge. `JUDGE_TEST_SANDBOX=isolate` uses the real sandbox; without it the sandbox-only checks are skipped |
| `pnpm build` / `pnpm start` | Production build and run                                                                                                                                   |

## 🗂️ Layout

```text
src/
├── main.ts             Settings, logger, signals, starts the worker
├── worker.ts           One claim-and-run loop per slot, with back-off
├── api-client.ts       Judge endpoints, with its own Zod schemas
├── judge-job.ts        Tests, compile, run each test, verdicts, heartbeats, result
├── sandbox.ts          isolate (production) and a plain process (local use only)
├── languages.ts        Compile and run commands, time and memory per language
├── compare.ts          Reads the result after the marker and compares it
├── toolchains.ts       Finds folders a toolchain needs inside the sandbox
├── config.ts           Settings checked with Zod
└── logger.ts           JSON logs with redaction
tests/programs/         Reference and hostile programs with expected verdicts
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
