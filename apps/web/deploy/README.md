# 🚀 Staging: the app server

Task 0.6: every merge to `main` appears on staging over HTTPS. One small Linux server runs **Caddy, web, API, scheduled tasks and PostgreSQL** ([architecture.md §11](../../../docs/architecture.md#11-deployment)). The judge has its own server ([apps/judge/deploy](../../judge/deploy/README.md)).

## 🗺️ What runs where

```mermaid
flowchart LR
  U[🌍 Browser] -->|"HTTPS :443"| C
  subgraph server["🖥️ App server · Docker Compose"]
    subgraph webapp["apps/web/deploy"]
      C[🔒 Caddy] -->|"/"| W[🌐 web :3000]
    end
    subgraph apiapp["apps/api/deploy"]
      A[⚙️ api :4000] --> P[(🐘 PostgreSQL)]
      T[⏰ tasks] --> P
    end
    C -->|"/api/*"| A
    C -.->|"/internal/* → 404"| X[🚫]
  end
  J[⚖️ Judge server] -.->|"private network, later"| A
```

|                 | Web app (`apps/web/deploy`)      | API (`apps/api/deploy`)                                                                                                                     |
| --------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Compose project | `codeplatform-server-web`        | `codeplatform-server-api`                                                                                                                   |
| Containers      | `caddy`, `web`                   | `postgres`, `api`, `tasks`, `migrate` (once per deploy)                                                                                     |
| Server folder   | `/srv/codeplatform/web`          | `/srv/codeplatform/api`                                                                                                                     |
| Public ports    | 80, 443 (Caddy only)             | None. The API binds to `API_PRIVATE_BIND` (127.0.0.1 for now)                                                                               |
| Settings        | `.env` from `server.env.example` | `.env` from `.env.example`, with a random database password; add the email settings (step 4b) and, if you like, Google and GitHub (step 4c) |

The two projects meet only on the `codeplatform-edge` Docker network (172.30.0.0/24). The API trusts `X-Forwarded-For` from that range only.

## 🔁 What happens after a merge

```mermaid
sequenceDiagram
  participant G as 🐙 GitHub Actions
  participant R as 📦 GHCR
  participant S as 🖥️ App server
  G->>G: Check, test, build, smoke test
  par amd64 and arm64 runners
    G->>R: push sha-1a2b3c4-amd64 / -arm64
  end
  G->>R: sha-1a2b3c4 and main (both architectures)
  G->>S: scp compose.yml, deploy.sh (and Caddyfile)
  G->>S: ssh: bash deploy.sh sha-1a2b3c4
  S->>R: pull
  S->>S: API: migrate, then restart · Web: restart, reload Caddy
  G->>S: check /readyz (API) or https://…/healthz (web)
```

Each app publishes and deploys only when its own files change. Deploys never run two at a time.

## 🧰 One-time setup

**1. A server.** Ubuntu 24.04, arm64 or amd64, about 1 core and 6 GB. Open ports 22, 80 and 443 in the provider's firewall too (on Oracle: the subnet's security list).

**2. DNS.** Point an A record (for example `staging.example.com`) at the server's public IP.

**3. A deploy key.** On your computer:

```bash
ssh-keygen -t ed25519 -N '' -C github-actions -f codeplatform-deploy
```

**4. Prepare the server.** On the server:

```bash
git clone https://github.com/mrahuls2608/Codeplatform.git
cd Codeplatform
sudo bash apps/web/deploy/app-server-setup.sh \
  --domain staging.example.com --email you@example.com \
  --ssh-key "$(cat codeplatform-deploy.pub)"      # paste the .pub contents
sudo bash apps/api/deploy/server-setup.sh --app-url https://staging.example.com
```

This installs Docker from its signed repository, turns on security updates and a firewall (SSH, HTTP, HTTPS), creates the `deploy` user with your key, and writes both `.env` files.

**4b. Email.** The API sends sign-up and password reset emails through Gmail's SMTP server, and won't start until these two lines are set in `/srv/codeplatform/api/.env`:

1. Turn on **2-Step Verification** for the Google account that sends the emails.
2. Create an **app password** at <https://myaccount.google.com/apppasswords> (name it `CodePlatform`). Google shows 16 letters in 4 groups.
3. Edit the file (`sudo nano /srv/codeplatform/api/.env`):

```bash
# The @ in the address becomes %40; the app password has no spaces.
SMTP_URL=smtps://you%40gmail.com:abcdefghijklmnop@smtp.gmail.com:465
EMAIL_FROM=CodePlatform <you@gmail.com>
```

Gmail allows about 500 emails a day and always sends from the Google address. To send from your own domain later, change only these two lines to another SMTP provider (for example Brevo: `smtp://login:key@smtp-relay.brevo.com:587`).

**4c. Google and GitHub sign-in (optional).** Each button appears once its two lines are in `/srv/codeplatform/api/.env`. Both are free. Replace `staging.example.com` with your domain.

_Google_ ([Google Cloud Console](https://console.cloud.google.com/)):

1. Create a project, then **APIs & Services → OAuth consent screen**: External, app name `CodePlatform`, your support email, scopes `openid`, `email` and `profile` only.
2. **Credentials → Create credentials → OAuth client ID** → Web application.
3. Authorized redirect URI: `https://staging.example.com/api/v1/auth/oauth/google/callback`
4. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

While the consent screen is in _Testing_, only the test users you list can sign in; press **Publish app** when you're ready for everyone (basic scopes need no Google review).

_GitHub_ (your profile → **Settings → Developer settings → OAuth Apps → New OAuth App**):

1. Homepage URL: `https://staging.example.com`
2. Authorization callback URL: `https://staging.example.com/api/v1/auth/oauth/github/callback`
3. **Generate a new client secret**, then copy both into `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.

If the API is already running, rerun the latest `API` workflow on `main` so it starts again with the new settings (a plain restart keeps the old ones). Each environment (staging, production) needs its own apps, because the callback address must match exactly.

**4d. Razorpay payments (optional).** Without these, only events within the free allowance publish. Use **Test Mode** keys on staging; live keys need Razorpay's business verification.

1. [Razorpay Dashboard](https://dashboard.razorpay.com/) → **Account & Settings → API Keys** → **Generate Key**. Copy the key ID and secret into `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
2. **Account & Settings → Payment capture**: set **Automatic capture**, so a paid order is applied straight away.
3. **Account & Settings → Webhooks → Add New Webhook**:
   - URL: `https://staging.example.com/api/v1/webhooks/razorpay`
   - Secret: a long random value (`openssl rand -hex 32`); put the same value in `RAZORPAY_WEBHOOK_SECRET`.
   - Active events: `payment.captured`, `order.paid` and `refund.processed`.
4. Restart the API as above, then sign in as an admin and set the prices on **Admin → Prices**. Until prices are set, paid events stay off.

If a webhook is missed, the scheduled tasks ask Razorpay about unpaid orders every five minutes, and the checkout page asks once the person has paid. Refunds are made by an admin on **Admin → Payments**; cancelling a paid event doesn't refund it by itself.

**5. GitHub settings** (Settings → Secrets and variables → Actions):

| Kind     | Name                  | Value                                               |
| -------- | --------------------- | --------------------------------------------------- |
| Variable | `STAGING_HOST`        | The server's IP or domain                           |
| Variable | `STAGING_URL`         | `https://staging.example.com`                       |
| Variable | `STAGING_USER`        | `deploy` (the default, so optional)                 |
| Secret   | `STAGING_SSH_KEY`     | Contents of `codeplatform-deploy` (the private key) |
| Secret   | `STAGING_KNOWN_HOSTS` | Output of `ssh-keyscan -t ed25519 <server>`         |

Set them at repository level: a job's `if` can't see environment-level variables.

**6. Images.** After the first merge publishes them, make the `codeplatform-web` and `codeplatform-api` packages public (your GitHub profile → Packages → Package settings → Change visibility). Or run `docker login ghcr.io` as `deploy` with a token that can only read packages.

**7. Deploy.** Rerun the latest `Web` and `API` workflows on `main`, or merge anything. The deploy jobs stay skipped until `STAGING_HOST` exists.

**8. First admin.** Admins sign in with Google or GitHub only, so this needs step 4c.

1. Open the site and choose **Continue with Google** (or GitHub) to create your account.
2. On the server, give it the admin role:

   ```bash
   cd /srv/codeplatform/api
   docker compose exec api node dist/scripts/set-role.js you@example.com ADMIN "First admin"
   ```

3. Sign in again with Google or GitHub. **Admin** now appears in the account menu.

The audit log records the change with no actor ("Server command line"). From then on, admins change roles on the **Admin → People** page.

**9. Starter questions.** Publish the 30 coding questions and 110 MCQs as the first admin:

```bash
cd /srv/codeplatform/api
docker compose exec api node dist/scripts/load-starter-set.js <your username>
```

Questions that already exist are skipped, so running it again is safe. It also queues each coding question's Python reference solution, so once the judge server runs, the editor shows every reference as accepted. Read through the questions before the beta: the tests check every coding answer automatically, but the wording and the MCQ answers need a person's eye.

**10. Backups and alerts.** Make a free bucket (Cloudflare R2 or Oracle Object Storage), add its key and `ALERT_EMAIL` to the API's `.env`, and deploy again. Steps, the alert list and how to restore: [apps/api/deploy/backup/README.md](../../api/deploy/backup/README.md). Then do one practice restore, as the security checklist asks.

### 4e. Support email (optional)

Set `SUPPORT_EMAIL` in `/srv/codeplatform/web/.env`. It appears on `/support`
and in the terms, privacy and refund policies. Until then those pages point to
`/support`, which says the address is coming.

> ⚖️ The terms, privacy and refund policies in `apps/web/src/features/legal/documents.ts`
> are drafts. Have them reviewed before taking real payments (OPEN-7 in `docs/prd.md`).

## 🩺 Day to day

```bash
ssh deploy@staging.example.com
cd /srv/codeplatform/api && docker compose ps          # or /srv/codeplatform/web
docker compose logs -f api                             # caddy, web, tasks, postgres
bash deploy.sh sha-1a2b3c4                             # roll back to an earlier image
```

## 📝 Not yet

- ⛔ **Event freeze**: no deploys from 1 hour before an event until it's final. Needs events first.
- ⚖️ **Judge on staging**: the judge server connects over the private network once phase 1 works on it.
