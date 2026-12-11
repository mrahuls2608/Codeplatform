# Architecture: CodePlatform

Last updated: 2026-12-08. Reasons for each choice are in [decisions.md](decisions.md). Tables are in [data-model.md](data-model.md).

## 1. System overview

```mermaid
flowchart LR
    B[Browser] -->|HTTPS| C[Caddy]
    subgraph App server
        C -->|/| W[Web: Next.js]
        C -->|/api| A[API: Express]
        A --> D[(PostgreSQL)]
        T[Scheduled tasks] --> D
    end
    subgraph Judge server
        J[Judge worker] --> S[isolate sandbox]
    end
    J -->|claim jobs, send results| A
    A -. practice and mock only .-> H[Hosted code runner]
    A --> G[Google and GitHub]
    A --> R[Razorpay]
    R -->|webhook| C
    A --> M[Email provider]
```

| Part | Job |
| --- | --- |
| **Web** | Pages and the editor. It calls the API and never touches the database. |
| **API** | All rules, permissions and data. One Express app, split into modules. |
| **PostgreSQL** | All data, including the judge queue |
| **Judge worker** | Compiles and runs code in a sandbox. It has no database access. |
| **Scheduled tasks** | A small process using the same modules as the API |

Web, API and judge are built and deployed separately ([D-19](decisions.md#d-19-separate-apps-no-shared-code)) and talk only over HTTP. The public entry point routes `/api` to the API, so the browser still sees one origin: there's no cross-origin setup and the session cookie stays simple.

## 2. API structure

```mermaid
flowchart LR
    R[Route: URL, validation, permission] --> S[Service: rules, transactions] --> P[Repository: SQL] --> D[(PostgreSQL)]
```

| Module | Owns |
| --- | --- |
| `auth` | Sign-in, sessions, emails, passwords |
| `workspaces` | Contest and company accounts, members, transfers |
| `questions` | Questions, tests, MCQs, requests and reviews |
| `submissions` | Run, Submit, queue, judge endpoints |
| `attempts` | Mock tests, hiring sessions, answers, timers |
| `events` | Club contests, weekly contests, hiring tests, leaderboards |
| `ranking` | Solves, streaks, ratings, profiles |
| `chat` | Rooms, messages, reports |
| `billing` | Allowance, prices, orders, webhooks |
| `admin` | Users, system health, audit log |

Rules that keep it tidy:

1. A module uses another module's service, never its tables or repository.
2. Routes contain no business rules. Services know nothing about HTTP.
3. Scoring, ratings, streaks and prices are plain functions in `apps/api/src/domain`, with no database or clock inside.
4. Every input and output has a Zod schema in the API. The API publishes them as an OpenAPI file, and the web app generates its types from it.
5. Only the database's `now()` decides whether something is in time.

## 3. Being tested

One check, `isBeingTestedOn(user, question)`, is true when the user has:

- an unfinished mock or hiring attempt that includes the question and hasn't passed its deadline; or
- a registration in a running contest that includes it.

Hints, solutions, chat and practice submissions for that question are refused while it's true. Each of those services calls this one check.

## 4. From Submit to verdict

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as API
    participant D as PostgreSQL
    participant J as Judge
    B->>A: POST /submissions with Idempotency-Key
    A->>D: One transaction: check access and time, save submission, save job
    A-->>B: 201, QUEUED
    loop every 500 ms when a slot is free
        J->>A: Claim a job
    end
    A->>D: Lease the job for 30 s
    A-->>J: Code, limits, test revision, lease token
    J->>A: Get tests, if this revision isn't cached
    J->>J: Compile once, run each test in a new sandbox
    J->>A: Heartbeat every 10 s with progress
    J->>A: Result with lease token
    A->>D: One transaction: check lease, save result, delete job, record solve
    B->>A: GET /submissions/:id, every 1 s, then every 3 s after 30 s
    A-->>B: DONE, ACCEPTED
```

**Claiming a job.** `SKIP LOCKED` lets several judges claim at once without clashing.

```sql
UPDATE judge_jobs SET
  judge_id = :judge_id,
  attempts = attempts + 1,
  lease_token = gen_random_uuid(),
  lease_expires_at = now() + interval '30 seconds'
WHERE submission_id = (
  SELECT submission_id FROM judge_jobs
  WHERE available_at <= now()
    AND attempts < 3
    AND (lease_expires_at IS NULL OR lease_expires_at < now())
  ORDER BY priority, created_at
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
RETURNING submission_id, lease_token, attempts;
```

| Priority | Jobs |
| --- | --- |
| 0 | Contest and hiring submissions |
| 1 | Mock tests |
| 2 | Practice |
| 3 | Reference solutions and rejudging |

**When something fails**

| Failure | What happens |
| --- | --- |
| Judge crashes | The lease expires and any judge can claim the job |
| Old judge reports late | Its lease token no longer matches, so the result is refused |
| Sandbox fails to start | The judge releases the job, and it's retried after 2 s, then 10 s |
| Three attempts fail | A task that runs every 10 s saves `JUDGE_ERROR` |
| API restarts | Jobs are in the database, so nothing is lost. The judge retries its calls. |

## 5. Judge

### Function-style questions

People write one function. The platform adds the rest.

```mermaid
flowchart LR
    Q[Question signature] --> G[Harness generator]
    G --> SC[Starter code]
    G --> H[Wrapper per language]
    U[User's function] --> P[Full program]
    H --> P
    T[Test arguments] -->|stdin| P
    P -->|stdout: printed text, then marked result| C[Compare in the judge]
    E[Expected value] --> C
```

- The harness in `apps/api/src/harness` creates the starter code and wrapper from the signature for each language. The API sends the full program with the job, so the judge needs no harness code.
- Arguments go in through standard input, in a simple format that C can read without a JSON library: one token per line, list lengths before items, and text as a byte length followed by the bytes.
- The wrapper prints the returned value after a random marker that is new for each run. Anything printed before it is the user's own output.
- No marker means the function never returned, so the verdict is `RUNTIME_ERROR`.
- The expected value stays in the judge process and never enters the sandbox.
- In C, a list parameter is a pointer plus a size, and a returned list sets its size through a pointer. The starter code shows this with a comment.
- The result after the marker uses the same format as the input, so the judge needs one small reader. `bool` is written `1` or `0` both ways, and `double` as the shortest text that reads back as the same number.
- Python, JavaScript and TypeScript check the returned type before printing it (a `float` returned for an `int` is a runtime error with a clear message), so a loosely typed answer can't pass by accident.
- Names: Python uses `snake_case` for the function and its parameters; every other language uses the signature's `camelCase`. Java and C++ put the function in `class Solution`.
- `tests/harness` in the API compiles every type in every language with the real compilers and checks the value comes back unchanged. CI runs it on each push.

### Languages

| Language | Compile or check | Run | Time | Extra memory |
| --- | --- | --- | --- | --- |
| C | GCC, C17, `-O2` | Binary | ×1 | 0 |
| C++ | GCC, C++20, `-O2` | Binary | ×1 | 0 |
| Java | `javac` | `java -Xmx` set to the question's limit | ×2 | 128 MB |
| Python | Syntax check | `python3` | ×3 | 0 |
| JavaScript | Syntax check | `node` | ×2 | 64 MB |
| TypeScript | Types removed with esbuild; type errors aren't checked | `node` | ×2 | 64 MB |

The time and memory factors are starting values. Tune them with the reference programs before launch. Exact tool versions are pinned in the judge's setup script and shown in the app.

### Sandbox

Each test runs in a new `isolate` box:

- no network, a read-only copy of the compiled program and a small scratch folder;
- CPU time from the question's limit, and a wall clock limit of twice that plus 1 s;
- memory from a control group, 1 MB of output, and a process limit suited to the language;
- compilation in its own box: 15 s, 512 MB, no network.

### Verdict order

The first match wins: sandbox failure → `JUDGE_ERROR` path, output over 1 MB → `OUTPUT_LIMIT`, killed for memory → `MEMORY_LIMIT`, CPU or wall time exceeded → `TIME_LIMIT`, crash, non-zero exit or no marker → `RUNTIME_ERROR`, different value → `WRONG_ANSWER`, otherwise passed. Java, Node and Python stop themselves at their heap limit before the control group does, so their out-of-memory errors count as `MEMORY_LIMIT` too. Doubles match within 1e-6, absolute or relative; `UNORDERED` ignores the order of the outer list only.

### Hosted backup

`ExecutionProvider` has two versions: our own judge and a hosted API. If no judge has been seen for 2 minutes, a scheduled task sends waiting **practice and mock** jobs to the hosted one. Contest and hiring jobs wait for our own judge, because their hidden tests shouldn't leave the system and their timing must be consistent. An admin can turn the backup off.

## 6. Contests and leaderboards

- The contest page includes the server's time. The browser works out the difference and counts down from it.
- The leaderboard is calculated from submissions by the API's domain functions, then kept in memory for 5 s. Pages refresh every 10 s.
- A contest is final when it has ended and has no unfinished **Submit** jobs. A rejudge makes it provisional again without any extra state.
- Ratings are applied by an admin, only for final weekly contests. The event row is locked, so it can't happen twice.

## 7. Timed tests

- The server sets `deadline_at` when the attempt starts. The browser timer is only a display.
- MCQ answers save on every change. An answer or submission received after the deadline is refused.
- A scheduled task finishes expired attempts every 30 s. Permission checks use the deadline directly, so a late task doesn't give extra time.
- A score shows as "Marking" until every submission in the attempt is judged.

## 8. Chat

```mermaid
sequenceDiagram
    participant P as Person posting
    participant A as API
    participant D as PostgreSQL
    participant O as Others in the room
    O->>A: Open event stream
    P->>A: POST message
    A->>D: Check access, mute and limits, then save
    A-->>O: New message
```

Server-Sent Events push new and deleted messages. When a connection drops, the browser reconnects and asks for anything after the last message it has. Access is checked again every minute, so a ban, mute or contest start takes effect on open streams. Streams are tracked in memory, which works for one API process; section 11 says when that changes.

## 9. Payments

```mermaid
sequenceDiagram
    participant O as Owner
    participant A as API
    participant R as Razorpay
    O->>A: Publish an event over the allowance
    A->>A: Calculate price, reserve a free event if one is left
    A->>R: Create order
    A-->>O: Open checkout
    O->>R: Pay
    R->>A: Signed webhook
    A->>A: Check signature, amount and order, then publish
    O->>A: Poll order status
    A-->>O: Published
```

- The price is always calculated on the server from the saved event.
- The event is locked as `AWAITING_PAYMENT` so it can't grow after the price is set. Cancelling the order unlocks it.
- An unpaid order expires after 30 minutes and returns any reserved free event.
- A scheduled task asks Razorpay about unfinished orders every 5 minutes, in case a webhook was missed. A payment that arrives after expiry is still recorded and shown to the admin.

## 10. Scheduled tasks

| Task | How often |
| --- | --- |
| Fail jobs that used all attempts | 10 s |
| Finish expired attempts | 30 s |
| Send waiting jobs to the backup | 30 s |
| Expire and check orders | 5 min |
| Expire transfers | 1 hour |
| Delete old data | Daily |

Each task takes a PostgreSQL advisory lock, so two copies never run together.

## 11. Deployment

| Server | Runs | Starting size |
| --- | --- | --- |
| App | Caddy, web, API, scheduled tasks, PostgreSQL | 1 core, 6 GB |
| Judge | Judge worker and toolchains | 1 core, 6 GB, 1 slot |

This fits Oracle's free Arm allowance of 2 cores and 12 GB as of December 2026. Free servers can be unavailable or reclaimed, so the setup must be scripted and movable to any Linux provider.

**Before the first paid event,** move the judge to a paid server with at least 2 slots, and decide the largest event you'll sell from a load test.

- GitHub Actions builds Arm and x86 images on native runners and publishes them to GitHub Container Registry. A deploy runs migrations, then restarts the services ([apps/web/deploy/README.md](../apps/web/deploy/README.md)).
- Migrations only add things first. Removing a column waits for the release after the code stops using it.
- Deploys and judge updates are blocked from 1 hour before an event until it's final.
- PostgreSQL sends a daily full backup and a log at least every 15 minutes to storage outside the server.

**When to change the design**

| Sign | Change |
| --- | --- |
| Wait for a verdict is regularly over target | Add judge slots or servers; no code change |
| The app server runs short of memory or CPU | Move PostgreSQL to its own or a managed server |
| One API process isn't enough | Run two, and send chat messages between them with PostgreSQL `LISTEN/NOTIFY` |

## 12. Watching the system

- JSON logs with request, user, submission and event IDs, but never code, test data, answers, tokens or emails.
- Measures: API time and errors, queue length, oldest waiting job, time to verdict by language, `JUDGE_ERROR` count, failed webhooks, backup age, disk space.
- Alerts by email: a job waiting over 60 s, no judge for 2 minutes, any `JUDGE_ERROR` during an event, a failed webhook, a backup older than 30 minutes, disk over 80%.
- `/healthz` says the process is running. `/readyz` also checks the database.
