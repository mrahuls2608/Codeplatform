# Data Model: CodePlatform

Last updated: 2026-12-08. Database: PostgreSQL 18. The SQL below is the target schema. In code it's defined with Drizzle and changed only through migrations.

## 1. Overview

```mermaid
erDiagram
    users ||--o{ user_emails : has
    users ||--o{ workspaces : owns
    workspaces ||--o{ workspace_members : has
    workspaces ||--o{ ownership_transfers : has
    workspaces ||--o{ events : runs
    workspaces ||--o{ orders : pays
    events ||--o{ event_questions : contains
    questions ||--o{ event_questions : used_in
    questions ||--o{ tests : has
    questions ||--o{ mcq_options : has
    events ||--o{ invites : sends
    events ||--o{ attempts : has
    users ||--o{ attempts : takes
    attempts ||--o{ submissions : contains
    attempts ||--o{ attempt_answers : contains
    users ||--o{ submissions : makes
    submissions ||--o{ submission_tests : has
    submissions ||--o| judge_jobs : queued_as
    users ||--o{ solves : earns
    events ||--o{ rating_changes : causes
```

| Idea | How it's stored |
| --- | --- |
| Contest or company account | `workspaces`, with `type` |
| Club contest, weekly contest, hiring test | `events`, with `kind` |
| Contest registration, mock test, hiring test session | `attempts`, with `kind` |
| Coding question or MCQ | `questions`, with `type` |

**Conventions.** IDs are UUIDv7. Times are `timestamptz` in UTC. Money is whole paise. Text enums use `CHECK`, so adding a value is a simple migration.

## 2. People and accounts

```sql
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  username      text NOT NULL,
  password_hash text,
  role          text NOT NULL DEFAULT 'USER' CHECK (role IN ('USER','REVIEWER','ADMIN')),
  time_zone     text NOT NULL DEFAULT 'Asia/Kolkata',
  rating        integer,
  rated_contests integer NOT NULL DEFAULT 0,
  muted_until   timestamptz,
  banned_at     timestamptz,
  deleted_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_username_key ON users (lower(username));
CREATE INDEX users_rating_idx ON users (rating DESC) WHERE rating IS NOT NULL;

CREATE TABLE user_emails (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id     uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  email       text NOT NULL CHECK (email = lower(email)),
  is_primary  boolean NOT NULL DEFAULT false,
  verified_at timestamptz
);
CREATE UNIQUE INDEX user_emails_email_key ON user_emails (email);
CREATE UNIQUE INDEX user_emails_primary_key ON user_emails (user_id) WHERE is_primary;

CREATE TABLE oauth_identities (
  provider    text NOT NULL CHECK (provider IN ('GOOGLE','GITHUB')),
  provider_id text NOT NULL,              -- Google sub or GitHub user ID, never the email
  user_id     uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, provider_id)
);
CREATE UNIQUE INDEX oauth_identities_user_provider_key ON oauth_identities (user_id, provider);

-- A first Google or GitHub sign-in waiting for a username; 30 minutes.
CREATE TABLE oauth_signups (
  token_hash         bytea PRIMARY KEY,
  provider           text NOT NULL CHECK (provider IN ('GOOGLE','GITHUB')),
  provider_id        text NOT NULL,
  email              text NOT NULL,        -- verified by the provider
  suggested_username text,
  return_to          text NOT NULL,
  expires_at         timestamptz NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()  -- the sign-in time, for "recent sign-in" checks
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE email_tokens (
  token_hash bytea PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  email      text NOT NULL,
  purpose    text NOT NULL CHECK (purpose IN ('VERIFY','RESET')),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_tokens_user_idx ON email_tokens (user_id, purpose);

CREATE TABLE workspaces (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  type             text NOT NULL CHECK (type IN ('CONTEST','COMPANY')),
  name             text NOT NULL,
  website          text,
  domain           text CHECK (domain = lower(domain)),
  domain_exception boolean NOT NULL DEFAULT false,
  status           text NOT NULL CHECK (status IN ('PENDING','ACTIVE','SUSPENDED','CLOSED')),
  owner_id         uuid NOT NULL REFERENCES users,
  owner_email      text NOT NULL,
  free_events_used smallint NOT NULL DEFAULT 0 CHECK (free_events_used BETWEEN 0 AND 3),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (type = 'CONTEST' OR domain IS NOT NULL)
);
CREATE UNIQUE INDEX workspaces_domain_key ON workspaces (type, domain)
  WHERE domain IS NOT NULL AND NOT domain_exception;
CREATE UNIQUE INDEX workspaces_owner_key ON workspaces (type, owner_id)
  WHERE status <> 'CLOSED';

CREATE TABLE workspace_members (
  workspace_id uuid NOT NULL REFERENCES workspaces,
  user_id      uuid NOT NULL REFERENCES users,
  role         text NOT NULL CHECK (role IN ('RECRUITER','VIEWER')),
  PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE member_invites (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  workspace_id uuid NOT NULL REFERENCES workspaces,
  email        text NOT NULL CHECK (email = lower(email)),
  role         text NOT NULL CHECK (role IN ('RECRUITER','VIEWER')),
  token_hash   bytea NOT NULL UNIQUE,
  expires_at   timestamptz NOT NULL,
  UNIQUE (workspace_id, email)
);

CREATE TABLE ownership_transfers (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  workspace_id       uuid NOT NULL REFERENCES workspaces,
  from_user_id       uuid NOT NULL REFERENCES users,
  to_email           text NOT NULL CHECK (to_email = lower(to_email)),
  to_user_id         uuid REFERENCES users,
  started_by_admin   boolean NOT NULL DEFAULT false,
  status             text NOT NULL DEFAULT 'OPEN'
                     CHECK (status IN ('OPEN','APPROVED','REJECTED','CANCELLED','EXPIRED')),
  owner_confirmed_at timestamptz,
  accepted_at        timestamptz,
  not_before         timestamptz,
  decided_by         uuid REFERENCES users,
  decided_at         timestamptz,
  reason             text,
  expires_at         timestamptz NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT started_by_admin OR not_before IS NOT NULL),
  CHECK (status <> 'APPROVED' OR (
    accepted_at IS NOT NULL AND to_user_id IS NOT NULL AND decided_by IS NOT NULL
    AND (owner_confirmed_at IS NOT NULL OR started_by_admin)))
);
CREATE UNIQUE INDEX ownership_transfers_open_key ON ownership_transfers (workspace_id)
  WHERE status = 'OPEN';
```

- `domain` is the main domain, worked out with the Public Suffix List. `priya@tech.acme.in` gives `acme.in`.
- The unique domain index includes closed accounts on purpose.
- The transfer checks make it impossible to approve one that is missing a step.

## 3. Questions

```sql
CREATE TABLE questions (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  workspace_id    uuid REFERENCES workspaces,
  author_id       uuid NOT NULL REFERENCES users,
  type            text NOT NULL CHECK (type IN ('CODING','MCQ')),
  status          text NOT NULL CHECK (status IN
                  ('DRAFT','SUBMITTED','CHANGES_REQUESTED','REJECTED','PUBLISHED','ARCHIVED','PRIVATE')),
  slug            text UNIQUE,
  title           text NOT NULL,
  statement       text NOT NULL DEFAULT '',
  difficulty      text CHECK (difficulty IN ('EASY','MEDIUM','HARD')),
  topics          text[] NOT NULL DEFAULT '{}',
  signature       jsonb,
  compare         text NOT NULL DEFAULT 'EXACT' CHECK (compare IN ('EXACT','UNORDERED')),
  time_limit_ms   integer NOT NULL DEFAULT 2000 CHECK (time_limit_ms BETWEEN 500 AND 10000),
  memory_limit_mb integer NOT NULL DEFAULT 256 CHECK (memory_limit_mb BETWEEN 64 AND 512),
  hints           text[] NOT NULL DEFAULT '{}',
  solution        text,
  source          text,
  revision        integer NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (workspace_id IS NULL OR status = 'PRIVATE'),
  CHECK (status <> 'PUBLISHED' OR (slug IS NOT NULL AND difficulty IS NOT NULL))
);
CREATE INDEX questions_published_idx ON questions (type, difficulty) WHERE status = 'PUBLISHED';
CREATE INDEX questions_topics_idx ON questions USING gin (topics);

CREATE TABLE tests (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  question_id uuid NOT NULL REFERENCES questions ON DELETE CASCADE,
  position    smallint NOT NULL,
  is_sample   boolean NOT NULL,
  args        jsonb NOT NULL,
  expected    jsonb NOT NULL,
  explanation text,
  UNIQUE (question_id, position) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE mcq_options (
  question_id uuid NOT NULL REFERENCES questions ON DELETE CASCADE,
  position    smallint NOT NULL CHECK (position BETWEEN 1 AND 6),
  body        text NOT NULL,
  is_correct  boolean NOT NULL,
  PRIMARY KEY (question_id, position)
);

CREATE TABLE question_reviews (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  question_id uuid NOT NULL REFERENCES questions ON DELETE CASCADE,
  reviewer_id uuid NOT NULL REFERENCES users,
  decision    text NOT NULL CHECK (decision IN ('APPROVED','REJECTED','CHANGES_REQUESTED')),
  comment     text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
```

- `workspace_id` is empty for questions owned by the platform. Weekly contest questions are platform-owned and `PRIVATE` until they're published. A workspace question can never be `PUBLISHED`; proposing it makes a platform copy.
- `revision` goes up whenever tests, the signature, the comparison or limits change. A reference solution counts only for the current revision.
- For an MCQ, `solution` holds the explanation.

A signature looks like this:

```json
{
  "name": "twoSumClosest",
  "params": [
    { "name": "nums", "type": "int[]" },
    { "name": "target", "type": "int" }
  ],
  "returns": "int"
}
```

Types are `int` (32-bit), `long` (64-bit), `double`, `bool` and `string`, plus lists (`int[]`) and lists of lists (`int[][]`) of any of them. `long` values are stored as JSON strings so they keep their precision.

## 4. Events, attempts and submissions

```sql
CREATE TABLE events (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  kind              text NOT NULL CHECK (kind IN ('CLUB','WEEKLY','HIRING')),
  workspace_id      uuid REFERENCES workspaces,
  slug              text NOT NULL UNIQUE,
  title             text NOT NULL,
  description       text NOT NULL DEFAULT '',
  status            text NOT NULL DEFAULT 'DRAFT'
                    CHECK (status IN ('DRAFT','AWAITING_PAYMENT','PUBLISHED','CANCELLED')),
  scoring           text CHECK (scoring IN ('POINTS','PENALTY')),
  starts_at         timestamptz NOT NULL,
  ends_at           timestamptz NOT NULL,
  duration_minutes  smallint,
  max_people        integer CHECK (max_people > 0),
  max_questions     smallint CHECK (max_questions > 0),
  used_free_event   boolean NOT NULL DEFAULT false,
  price_snapshot    jsonb,
  ratings_applied_at timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK ((kind = 'WEEKLY') = (workspace_id IS NULL)),
  CHECK ((kind = 'HIRING') = (duration_minutes IS NOT NULL)),
  CHECK ((kind = 'HIRING') = (scoring IS NULL)),
  CHECK (kind = 'WEEKLY' OR (max_people IS NOT NULL AND max_questions IS NOT NULL)),
  CHECK (kind = 'WEEKLY' OR ratings_applied_at IS NULL)
);
CREATE INDEX events_public_idx ON events (starts_at DESC) WHERE status = 'PUBLISHED' AND kind <> 'HIRING';
CREATE INDEX events_workspace_idx ON events (workspace_id, created_at DESC);

CREATE TABLE event_questions (
  event_id    uuid NOT NULL REFERENCES events ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES questions,
  position    smallint NOT NULL,
  points      integer NOT NULL DEFAULT 1 CHECK (points > 0),
  PRIMARY KEY (event_id, question_id),
  UNIQUE (event_id, position) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE attempts (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  kind        text NOT NULL CHECK (kind IN ('MOCK','CONTEST','HIRING')),
  user_id     uuid NOT NULL REFERENCES users,
  event_id    uuid REFERENCES events,
  settings    jsonb,
  consent_at  timestamptz,
  started_at  timestamptz,
  deadline_at timestamptz,
  finished_at timestamptz,
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, user_id),
  CHECK ((kind = 'MOCK') = (event_id IS NULL)),
  CHECK (kind = 'CONTEST' OR (started_at IS NOT NULL AND deadline_at IS NOT NULL)),
  CHECK (kind <> 'HIRING' OR consent_at IS NOT NULL)
);
CREATE INDEX attempts_user_idx ON attempts (user_id, created_at DESC);
CREATE UNIQUE INDEX attempts_one_mock_key ON attempts (user_id) WHERE kind = 'MOCK' AND finished_at IS NULL;

CREATE TABLE attempt_questions (
  attempt_id  uuid NOT NULL REFERENCES attempts ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES questions,
  position    smallint NOT NULL,
  points      integer NOT NULL CHECK (points > 0),
  PRIMARY KEY (attempt_id, question_id)
);

CREATE TABLE attempt_answers (
  attempt_id    uuid NOT NULL REFERENCES attempts ON DELETE CASCADE,
  question_id   uuid NOT NULL REFERENCES questions,
  chosen        smallint[] NOT NULL DEFAULT '{}',
  seconds_spent integer NOT NULL DEFAULT 0,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (attempt_id, question_id)
);

CREATE TABLE invites (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  event_id   uuid NOT NULL REFERENCES events ON DELETE CASCADE,
  email      text NOT NULL CHECK (email = lower(email)),
  token_hash bytea NOT NULL UNIQUE,
  attempt_id uuid UNIQUE REFERENCES attempts ON DELETE SET NULL,
  sent_at    timestamptz,
  UNIQUE (event_id, email)
);

CREATE TABLE integrity_signals (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  attempt_id  uuid NOT NULL REFERENCES attempts ON DELETE CASCADE,
  question_id uuid REFERENCES questions,
  kind        text NOT NULL CHECK (kind IN ('TAB_HIDDEN','PASTE')),
  size        integer,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE submissions (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id          uuid NOT NULL REFERENCES users,
  question_id      uuid NOT NULL REFERENCES questions,
  attempt_id       uuid REFERENCES attempts ON DELETE CASCADE,
  purpose          text NOT NULL CHECK (purpose IN ('PRACTICE','MOCK','CONTEST','HIRING','REFERENCE')),
  mode             text NOT NULL CHECK (mode IN ('RUN','SUBMIT')),
  language         text NOT NULL CHECK (language IN ('JAVASCRIPT','TYPESCRIPT','PYTHON','JAVA','C','CPP')),
  code             text NOT NULL CHECK (octet_length(code) <= 65536),
  idempotency_key  uuid NOT NULL,
  status           text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','RUNNING','DONE')),
  verdict          text CHECK (verdict IN ('ACCEPTED','WRONG_ANSWER','TIME_LIMIT','MEMORY_LIMIT',
                   'OUTPUT_LIMIT','RUNTIME_ERROR','COMPILE_ERROR','JUDGE_ERROR')),
  tests_passed     smallint NOT NULL DEFAULT 0,
  tests_total      smallint NOT NULL,
  time_ms          integer,
  memory_kb        integer,
  compile_output   text,
  judge_note       text,
  revision         integer NOT NULL,
  received_at      timestamptz NOT NULL DEFAULT now(),
  judged_at        timestamptz,
  UNIQUE (user_id, idempotency_key),
  CHECK ((status = 'DONE') = (verdict IS NOT NULL)),
  CHECK ((purpose IN ('PRACTICE','REFERENCE')) = (attempt_id IS NULL))
);
CREATE INDEX submissions_history_idx ON submissions (user_id, received_at DESC);
CREATE INDEX submissions_attempt_idx ON submissions (attempt_id, question_id, received_at) WHERE mode = 'SUBMIT';
CREATE INDEX submissions_question_idx ON submissions (question_id);
CREATE INDEX submissions_old_runs_idx ON submissions (received_at) WHERE mode = 'RUN';

CREATE TABLE submission_tests (
  submission_id uuid NOT NULL REFERENCES submissions ON DELETE CASCADE,
  position      smallint NOT NULL,
  is_sample     boolean NOT NULL,
  verdict       text NOT NULL,
  time_ms       integer,
  memory_kb     integer,
  args          jsonb,
  expected      jsonb,
  returned      jsonb,
  printed       text,
  error_text    text,
  PRIMARY KEY (submission_id, position),
  CHECK (is_sample OR num_nonnulls(args, expected, returned, printed, error_text) = 0)
);
```

- The last check means the database refuses to store hidden test data in results, even if the code has a bug.
- A contest's registration is an attempt with no start time; the event's own times apply. Mock and hiring attempts have their own deadline.
- Mock questions are in `attempt_questions`. Contest and hiring questions are in `event_questions`.

## 5. Judging, progress, chat, billing and audit

```sql
CREATE TABLE judges (
  id           text PRIMARY KEY,
  token_hash   bytea NOT NULL,
  enabled      boolean NOT NULL DEFAULT true,
  slots        smallint NOT NULL DEFAULT 1,
  last_seen_at timestamptz
);

CREATE TABLE judge_jobs (
  submission_id    uuid PRIMARY KEY REFERENCES submissions ON DELETE CASCADE,
  priority         smallint NOT NULL,
  attempts         smallint NOT NULL DEFAULT 0,
  available_at     timestamptz NOT NULL DEFAULT now(),
  judge_id         text REFERENCES judges,
  lease_token      uuid,
  lease_expires_at timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX judge_jobs_claim_idx ON judge_jobs (priority, created_at);

CREATE TABLE solves (
  user_id       uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  question_id   uuid NOT NULL REFERENCES questions,
  solved_at     timestamptz NOT NULL,
  solved_on     date NOT NULL,
  PRIMARY KEY (user_id, question_id)
);
CREATE INDEX solves_days_idx ON solves (user_id, solved_on DESC);

CREATE TABLE rating_changes (
  event_id uuid NOT NULL REFERENCES events,
  user_id  uuid NOT NULL REFERENCES users,
  rank     integer NOT NULL,
  before   integer NOT NULL,
  after    integer NOT NULL,
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX rating_changes_user_idx ON rating_changes (user_id);

CREATE TABLE chat_messages (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  question_id     uuid REFERENCES questions,
  event_id        uuid REFERENCES events,
  user_id         uuid NOT NULL REFERENCES users,
  body            text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  is_announcement boolean NOT NULL DEFAULT false,
  deleted_at      timestamptz,
  deleted_by      uuid REFERENCES users,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(question_id, event_id) = 1)
);
CREATE INDEX chat_question_idx ON chat_messages (question_id, id DESC) WHERE question_id IS NOT NULL;
CREATE INDEX chat_event_idx ON chat_messages (event_id, id DESC) WHERE event_id IS NOT NULL;

CREATE TABLE chat_reports (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  message_id  uuid NOT NULL REFERENCES chat_messages,
  reporter_id uuid NOT NULL REFERENCES users,
  reason      text NOT NULL,
  resolved_by uuid REFERENCES users,
  resolved_at timestamptz,
  UNIQUE (message_id, reporter_id)
);

CREATE TABLE prices (
  workspace_type       text PRIMARY KEY CHECK (workspace_type IN ('CONTEST','COMPANY')),
  base_paise           integer NOT NULL CHECK (base_paise >= 0),
  extra_question_paise integer NOT NULL CHECK (extra_question_paise >= 0),
  extra_person_paise   integer NOT NULL CHECK (extra_person_paise >= 0)
);

CREATE TABLE orders (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  workspace_id        uuid NOT NULL REFERENCES workspaces,
  event_id            uuid NOT NULL REFERENCES events,
  kind                text NOT NULL CHECK (kind IN ('PUBLISH','MORE_PLACES')),
  status              text NOT NULL DEFAULT 'CREATED'
                      CHECK (status IN ('CREATED','PAID','EXPIRED','REFUNDED')),
  max_questions       smallint NOT NULL,
  max_people          integer NOT NULL,
  lines               jsonb NOT NULL,
  amount_paise        integer NOT NULL CHECK (amount_paise > 0),
  provider_order_id   text UNIQUE,
  provider_payment_id text UNIQUE,
  applied             boolean,          -- false: paid after the event changed; refund it
  created_at          timestamptz NOT NULL DEFAULT now(),
  paid_at             timestamptz,
  refunded_at         timestamptz,
  CHECK (status NOT IN ('PAID','REFUNDED') OR provider_payment_id IS NOT NULL)
);
CREATE UNIQUE INDEX orders_open_key ON orders (event_id) WHERE status = 'CREATED';

CREATE TABLE payment_webhooks (
  provider_event_id text PRIMARY KEY,
  received_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  actor_id    uuid REFERENCES users,
  action      text NOT NULL,
  target_type text NOT NULL,
  target_id   text NOT NULL,
  reason      text,
  details     jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_actor_idx ON audit_log (actor_id, id DESC);
CREATE INDEX audit_log_target_idx ON audit_log (target_type, target_id, id DESC);

CREATE TABLE rate_limits (
  key          text NOT NULL,
  window_start timestamptz NOT NULL,
  count        integer NOT NULL,
  PRIMARY KEY (key, window_start)
);
```

## 6. Stored and calculated values

| Value | Where it comes from |
| --- | --- |
| Solved counts and streaks | Calculated from `solves`. The primary key makes double counting impossible. |
| Leaderboards and test scores | Calculated from submissions, answers and points. Nothing to repair after a rejudge. |
| Rating | `users.rating` is a copy of the latest `rating_changes.after`, kept for fast sorting |
| Stars and global rank | Calculated from `users.rating` |
| Contest phase | Calculated from the event's times and the database clock |
| People in an event | Attempts for a contest, invites for a hiring test |

## 7. Changes that must happen together

Each row is one database transaction.

| Action | What it includes |
| --- | --- |
| Submit code | Check access and time, insert the submission, insert its job |
| Save a verdict | Check the lease, save results, delete the job, insert into `solves` if it applies |
| Register or invite | Lock the event row, count people, insert |
| Publish free | Lock the workspace row, check the allowance, use one, publish |
| Confirm payment | Record the webhook, mark the order paid, set the event's limits, publish |
| Approve a transfer | Change owner, remove the new owner's old member row, close the transfer, write the audit log |
| Apply ratings | Lock the event, insert all changes, update users, set `ratings_applied_at` |

## 8. Keeping and deleting data

| Data | Kept for |
| --- | --- |
| **Run** submissions | 30 days |
| Candidate attempts, code, signals and invites | 180 days after the test closes |
| Sessions, email tokens, rate limits | Until they expire, then removed daily |
| Deleted chat messages | Text removed after 30 days |
| Payments and audit log | Not deleted automatically; the period depends on OPEN-7 in the PRD |

**Deleting a user** replaces the username with `deleted-` and random characters, removes emails, password, sign-in links, sessions and code, and hides their chat messages. The row stays so leaderboards and payments remain correct.
